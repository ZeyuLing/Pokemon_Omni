#!/usr/bin/env node
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const assert = require('node:assert/strict');
const {createHash} = require('node:crypto');
const {parseArgs} = require('node:util');
const {BattleEnvironment,digest,SCHEMA} = require('../environment.cjs');
const {randomSource,createAgent} = require('../agents.cjs');
const {verifyReplay} = require('../episode.cjs');
const {summarize} = require('../evaluate.cjs');
const {version} = require('../reference.cjs');
const {createPolicy,chooseOpponent,binary} = require('./agent.cjs');
const {library} = require('./library.cjs');
const {pairings,remixed} = require('./schedule.cjs');
const {rules} = require('./menu.cjs');
const formats = [...Array.from({length:9},(_,i) => 'gen'+(i+1)+'ou'),
  ...Array.from({length:7},(_,i) => 'gen'+(i+3)+'doublesou'),
  'gen6battlespottriples','gen8vgc2022','gen9vgc2025regi'];
const hash = file => createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const sides = ['p1','p2'];

function policy({name,seed}, inspect) {
  if (name === 'power') {
    const agent = createAgent('power',seed);
    return view => {
      if (view.format !== 'gen4ou') throw Error('Historical power baseline requires gen4ou');
      const actions = view.actions[0].options.map(p => ({...p,move:view.request.active?.[0].moves[p.slot]?.id}));
      return {id:agent({...view,actions})};
    };
  }
  return createPolicy(seed,['basic','hard','expert'].indexOf(name),inspect);
}

function play(config, specs, {inspect, replay=true, reverse=false}={}) {
  const agents = specs.map((spec,i) => policy(spec,inspect && (d => inspect(d,i))));
  const env = new BattleEnvironment({...config,arena:true});
  const log = {schema:SCHEMA,scope:'PRIVATE_DEVELOPMENT_REPLAY',config:env.configuration(),agents:specs,steps:[]};
  try {
    while (!env.result().terminated && !env.result().truncated) {
      const views = sides.map(p => env.observe(p)), choices = {}, decisions = {};
      for (const i of reverse ? [1,0] : [0,1]) {
        if (!views[i].actions.length) continue;
        const act = agents[i](views[i]);
        choices[sides[i]] = act.id;
        decisions[sides[i]] = act;
      }
      const {accepted} = env.step(choices);
      const step = {observations:views.map(digest),choices,accepted,decisions,turn:views[0].turn};
      for (const side of sides) {
        if (accepted[side] === false) (step.errors ||= {})[side] = env.observe(side).error;
      }
      log.steps.push(step);
      if (log.steps.length >= 6 && log.steps.slice(-6).every(s => s.turn === views[0].turn &&
          Object.values(s.accepted).includes(false))) throw Error('Repeated rejected choice: '+JSON.stringify({choices,
        errors:views.map(v => v.error),history:views[0].history.slice(-6)}));
    }
    log.result = env.result();
    log.finalObservations = sides.map(p => digest(env.observe(p)));
    if (replay) verifyReplay(log);
    return log;
  } finally { env.close(); }
}

function benchmark({suite,blocks,seed,baseline,out,replay=true,maxTurns=1000,bank='library'}) {
  const selected = suite === 'all' ? formats : suite === 'singles' ? formats.slice(0,9) :
    suite === 'doubles' ? formats.slice(9,16) : suite.split(',');
  if (!Number.isSafeInteger(blocks) || blocks < 1 || blocks > 1000 ||
      !Number.isSafeInteger(maxTurns) || maxTurns < 1 || !out) throw Error('Invalid benchmark options');
  if (!['library','remix'].includes(bank) || !['basic','hard','power','expert'].includes(baseline))
    throw Error('Unsupported benchmark bank or baseline');
  if (new Set(selected).size !== selected.length) throw Error('Repeated format');
  selected.forEach(rules);
  if (baseline === 'power' && suite !== 'gen4ou') throw Error('power is Gen 4 OU only');
  const random = randomSource(seed), games = [], byFormat = {};
  const schedule = randomSource((seed^0x4a61c81f)>>>0);
  const manifest = {suite,bank,blocks,seed,baseline,maxTurns,replay,selected,reference:version,node:process.version,
    sha256:Object.fromEntries(['agent.cjs','library.cjs','draft.cjs','roster.cjs','encode.cjs','scout.cjs','menu.cjs','run.cjs',
      'schedule.cjs','archive.cjs','formats.cjs','finalists.cjs','finalists-vgc.cjs','finalists-bo3.cjs',
      'bridge.c','build.py','../../../core/src/ai_damage.c','../../../core/src/ai_team.c',
      '../../../core/src/battle_ai.c','../../../core/src/ai_internal.h','../../../core/src/ai_ids.h',
      '../../../core/include/omni/battle_ai.h','../../../adapters/headless/byte_ops.c',
      '../environment.cjs','../agents.cjs','../evaluate.cjs','../episode.cjs','../reference.cjs',
      '../../legality-reference/validate.cjs','../../legality-reference/pnpm-lock.yaml']
      .map(f => [f,hash(path.join(__dirname,f))])),wasm:hash(binary)};
  fs.mkdirSync(path.dirname(out),{recursive:true});
  fs.mkdirSync(out);
  const write = (name,data) => fs.writeFileSync(path.join(out,name),JSON.stringify(data,null,2)+'\n',{flag:'wx'});
  write('manifest.json',manifest);
  const retryReasons = {};
  let rejected = 0, decisions = 0, maxNodes = 0, block = 0;
  for (const format of selected) {
    const pool = bank === 'library' ? library(format) : remixed(format,Math.floor(schedule()*0x100000000));
    const pairs = pairings(pool.length,schedule);
    if (pool.length < 2) throw Error('Need two teams: '+format);
    const records = [];
    for (let k=0; k<blocks; ++k,++block) {
      const envSeed = Array.from({length:4},() => Math.floor(random()*65536));
      const specs = ['expert',baseline].map(name => ({name,seed:Math.floor(random()*0x100000000)}));
      const pair = pairs[k%pairs.length];
      for (let leg=0; leg<4; ++leg) {
        const candidate = leg%2, candidateSide = sides[candidate];
        const indices = (candidate ^ (leg>>1)) ? [...pair].reverse() : pair;
        const config = {format,teams:indices.map(i => pool[i]),seed:envSeed,maxTurns};
        const log = play(config,candidate ? [...specs].reverse() : specs,{replay});
        for (const step of log.steps) {
          decisions += Object.keys(step.decisions).length;
          for (const error of Object.values(step.errors || {})) {
            ++rejected;
            const reason = /trapped/i.test(error) ? 'trapped' : 'other';
            retryReasons[reason] = (retryReasons[reason] || 0)+1;
          }
          for (const act of Object.values(step.decisions)) maxNodes = Math.max(maxNodes,act.nodes || 0);
        }
        records.push(log);
        games.push({format,block,leg,indices,candidateSide,result:log.result});
      }
    }
    const summary = summarize(games.filter(g => g.format === format));
    byFormat[format] = summary;
    fs.writeFileSync(path.join(out,format+'.json.gz'),zlib.gzipSync(JSON.stringify(records)));
    console.log(format,summary.wins,summary.losses,summary.draws,'truncated',summary.truncated);
  }
  const result = {summary:summarize(games),byFormat,decisions,rejected,retryReasons,maxNodes,games};
  write('report.json',result);
  console.log(JSON.stringify({summary:result.summary,decisions,rejected,retryReasons,maxNodes}));
  return result;
}

function main(argv) {
  const [cmd,...args] = argv;
  const {values:v} = parseArgs({args,options:{
    format:{type:'string',default:'gen9ou'},seed:{type:'string',default:'104729'},
    bank:{type:'string',default:'library'},baseline:{type:'string',default:'basic'},blocks:{type:'string',default:'1'},
    'max-turns':{type:'string',default:'1000'},out:{type:'string'},file:{type:'string'},
  }});
  const seed = +v.seed, format = v.format, maxTurns = +v['max-turns'];
  if (cmd === 'bench') return benchmark({suite:format,bank:v.bank,blocks:+v.blocks,baseline:v.baseline,seed,out:v.out,maxTurns});
  if (cmd === 'verify') {
    const logs = JSON.parse(zlib.gunzipSync(fs.readFileSync(v.file)));
    for (const log of logs) {
      verifyReplay(log);
      const again = play(log.config,log.agents,{replay:false,reverse:true});
      assert.deepEqual(again.steps,log.steps);
      assert.deepEqual(again.result,log.result);
      assert.deepEqual(again.finalObservations,log.finalObservations);
    }
    console.log('Verified',logs.length,'games including reverse policy invocation and all plan weights.');
    return;
  }
  if (cmd === 'team') return console.log(JSON.stringify(chooseOpponent(format,seed).team,null,2));
  if (cmd === 'play') {
    rules(format);
    const random = randomSource(seed), draw = () => Math.floor(random()*0x100000000);
    const teams = [chooseOpponent(format,draw()).team,chooseOpponent(format,draw()).team];
    const log = play({format,teams,seed:Array.from({length:4},() => draw()>>>16),maxTurns},
      [{name:'expert',seed:draw()},{name:v.baseline,seed:draw()}]);
    if (v.out) fs.writeFileSync(v.out,zlib.gzipSync(JSON.stringify([log])),{flag:'wx'});
    console.log(JSON.stringify({format,teams:teams.map(t => t.map(m => [m.species,m.item])),result:log.result,
      steps:log.steps.map(s => [s.turn,s.choices])},null,2));
    return;
  }
  throw Error('Expected team, play, bench or verify');
}
if (require.main === module) main(process.argv.slice(2));
module.exports = {formats, play, benchmark};
