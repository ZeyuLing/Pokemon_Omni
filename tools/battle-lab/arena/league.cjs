#!/usr/bin/env node
'use strict';
// Offline roster tournament. Each candidate plays the same expert pilot on
// both sides. The game consumes only the shortlisted, prevalidated builds.
// No player history, learned parameters or opponent input at selection time.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {createHash} = require('node:crypto');
const {parseArgs} = require('node:util');
const {play,formats:standard} = require('./run.cjs');
const {ids} = require('./formats.cjs');
const {rules} = require('./menu.cjs');
const {chooseTeam,binary} = require('./agent.cjs');
const {library} = require('./library.cjs');
const {remixed} = require('./schedule.cjs');
const {randomSource} = require('../agents.cjs');
const {version} = require('../reference.cjs');
const hash = data => createHash('sha256').update(data).digest('hex');
const sha = data => hash(JSON.stringify(data));
let out = 'build/battle-ai/league', formats=standard, vgc=false;
const file = (stage,format) => path.join(out,stage,format+'.json');
const read = (stage,format) => JSON.parse(fs.readFileSync(file(stage,format),'utf8'));
const draw = rng => Math.floor(rng()*0x100000000);
const seed = (phase,format) => parseInt(hash('omni-roster-1/'+phase+'/'+format).slice(0,8),16);

function panel(format,stage,count,excluded=[]) {
  const {dex} = rules(format), rng = randomSource(seed(stage+'-opponents',format));
  const key = team => team.map(m => dex.species.get(m.species).num).sort((a,b)=>a-b).join('-');
  const used = new Set([...library(format),...excluded].map(key)), teams = [];
  for (let t=0;t<64 && teams.length<count;++t) {
    for (const team of remixed(format,draw(rng))) {
      if (used.has(key(team))) continue;
      teams.push(team);used.add(key(team));
      if (teams.length===count) break;
    }
  }
  assert.equal(teams.length,count,format+' needs more distinct opponent compositions');
  return teams;
}

function fixture(rng) {
  return {seed:Array.from({length:4},()=>draw(rng)>>>16),
    agents:[{name:'expert',seed:draw(rng)},{name:'expert',seed:draw(rng)}]};
}

function duel(format,first,second,fixture,stats,reverseCheck=false) {
  const scores = [];
  for (let seat=0;seat<2;++seat) {
    const config = {format,teams:seat ? [second,first] : [first,second],seed:fixture.seed,maxTurns:1000};
    const agents = seat ? [...fixture.agents].reverse() : fixture.agents;
    const log = play(config,agents);
    assert(log.result.terminated && !log.result.truncated,'Incomplete league match in '+format);
    if (reverseCheck) {
      const replay = play(config,agents,{reverse:true,replay:false});
      assert.deepEqual(replay.steps,log.steps);
      assert.deepEqual(replay.result,log.result);
      assert.deepEqual(replay.finalObservations,log.finalObservations);
    }
    ++stats.games;
    for (const [i,step] of log.steps.entries()) {
      stats.decisions += Object.keys(step.choices).length;
      for (const [side,reason] of Object.entries(step.errors || {})) {
        assert.match(reason,/trapped/i);
        assert.match(step.choices[side],/switch /);
        const next = log.steps[i+1], other = side==='p1' ? 'p2' : 'p1';
        assert.equal(next.turn,step.turn);
        assert(next.choices[side]);
        if (step.accepted[other]) assert(!next.choices[other]);
        ++stats.rejected;
      }
    }
    const winner = log.result.winner;
    scores.push(winner ? (winner === 'p'+(seat+1) ? 2 : 0) : 1);
  }
  return scores;
}

const sum = values => values.reduce((a,b)=>a+b,0);
function shortlist(matrix) {
  // Exact search over all triples. Reward the average and the weakest
  // quarter of matchups. This favors teams that cover each other's counters.
  const n = matrix.length, tail = Math.ceil(matrix[0].length/4);
  let best = -1, selected;
  for (let i=0;i<n;++i) for (let j=i+1;j<n;++j) for (let k=j+1;k<n;++k) {
    const results = matrix[i].map((v,c)=>v+matrix[j][c]+matrix[k][c]).sort((a,b)=>a-b);
    const score = 2*tail*sum(results) + results.length*sum(results.slice(0,tail));
    if (score>best) { best=score;selected=[i,j,k]; }
  }
  assert(selected);
  return selected;
}

function screen(format) {
  const pool = library(format), n = pool.length, opponents = panel(format,'screen',8);
  const rng = randomSource(seed('screen',format));
  const stats = {games:0,decisions:0,rejected:0};
  // Each cell has 0..8 points. Diagonal is neutral. Play every pair twice
  // with swapped seats, plus one swapped pair per independently remixed foe.
  const matrix = pool.map(()=>Array(n+opponents.length).fill(4));
  for (let i=0;i<n;++i) {
    for (let j=i+1;j<n;++j) {
      const run = () => sum(duel(format,pool[i],pool[j],fixture(rng),stats));
      matrix[i][j] = run()+run();
      matrix[j][i] = 8-matrix[i][j];
    }
    for (const [j,foe] of opponents.entries())
      matrix[i][n+j] = 2*sum(duel(format,pool[i],foe,fixture(rng),stats));
  }
  return {pool:sha(pool),opponents:sha(opponents),selected:shortlist(matrix),matrix,stats};
}

function main() {
  const {values:v,positionals:[stage]} = parseArgs({allowPositionals:true,options:{
    part:{type:'string',default:'0'},parts:{type:'string',default:'1'},
    suite:{type:'string',default:'standard'},out:{type:'string'},
  }});
  assert(['standard','vgc'].includes(v.suite));
  if (v.suite==='vgc') {
    vgc=true;
    // Retain the original 19 shortlists. Evaluate each additional regulation
    // independently, including closed and mandatory open-sheet previews.
    formats=ids.filter(f=>/^gen9(?:champions)?vgc/.test(f) && !standard.includes(f));
    out+='-vgc';
  }
  if (v.out) out=v.out;
  const part = Number(v.part), parts = Number(v.parts);
  assert(Number.isInteger(part) && Number.isInteger(parts) && part>=0 && part<parts && parts<=formats.length);
  if (stage==='report') return report();
  assert(['screen','check','retries'].includes(stage) || (vgc && stage==='confirm'));
  fs.mkdirSync(path.join(out,stage),{recursive:true});
  const wasm = hash(fs.readFileSync(binary));
  for (const [i,format] of formats.entries()) {
    if (i%parts !== part) continue;
    if (stage==='retries') {
      const previous = verifiedScreen(format,wasm);
      if (previous.stats.rejected) {
        assert.deepEqual({format,reference:version,wasm,...screen(format)},previous);
        console.log('Verified',format,previous.stats.rejected,'trapped retries');
      }
      continue;
    }
    if (stage==='confirm') {
      const candidate=read('check',format);
      if (!qualifies(candidate)) continue;
      const result=confirm(format,wasm,candidate);
      fs.writeFileSync(file(stage,format),JSON.stringify(result)+'\n',{flag:'wx'});
      console.log(stage,format,result.full,result.shortlist);
      continue;
    }
    const result = {format,reference:version,wasm,...(stage==='screen' ? screen(format) : check(format,wasm))};
    fs.writeFileSync(file(stage,format),JSON.stringify(result)+'\n',{flag:'wx'});
    console.log(stage,format,result.selected,result.stats);
  }
}

function verifiedScreen(format,wasm) {
  const s = read('screen',format);
  assert.equal(s.format,format);
  assert.equal(s.reference,version);
  assert.equal(s.wasm,wasm);
  const pool = library(format);
  assert.equal(sha(pool),s.pool);
  assert.deepEqual(s.selected,shortlist(s.matrix));
  assert.equal(s.stats.games,2*pool.length*(pool.length-1)+16*pool.length);
  return s;
}

// Paired counterfactuals. The only difference is the roster algorithm.
// All three see the same candidate pool, never the opponent or battle RNG.
// Swap seats for each condition, retain repeated picks (including ties).
function check(format,wasm) {
  const pool = library(format), s = verifiedScreen(format,wasm);
  const previous = panel(format,'screen',8);
  assert.equal(sha(previous),s.opponents);
  const stats = {games:0,decisions:0,rejected:0};
  const rng = randomSource(seed('check',format)), selector = randomSource(seed('selection',format));
  const finalists = s.selected.map(i=>pool[i]);
  const opponents = panel(format,'check',16,previous);
  const rounds = opponents.map(foe=>{
    const teamSeed = draw(selector);
    const pick = {
      random:Math.floor(selector()*pool.length),
      all:chooseTeam(format,teamSeed).index,
      finalists:s.selected[chooseTeam(format,teamSeed,finalists).index],
    };
    const match = fixture(rng);
    const results = {};
    for (const [method,index] of Object.entries(pick)) {
      results[method] = duel(format,pool[index],foe,match,stats,true);
      for (const other of Object.keys(results)) {
        if (index===pick[other]) assert.deepEqual(results[method],results[other]);
      }
    }
    return {teamSeed,pick,results};
  });
  return {pool:s.pool,selected:s.selected,opponents:sha(opponents),stats,rounds};
}

function tally(rounds) {
  const result = {};
  for (const method of ['random','all','finalists']) {
    const scores = rounds.flatMap(r=>r.results[method]);
    assert(scores.every(s=>s===0||s===1||s===2));
    result[method] = {games:scores.length,wins:scores.filter(s=>s===2).length,
      losses:scores.filter(s=>s===0).length,draws:scores.filter(s=>s===1).length,
      score:sum(scores)/(2*scores.length)};
  }
  return result;
}

// A shortlist from the additional regulations must beat full-bank selection
// by at least two points in the first 32 paired games and not trail uniform
// selection. Challenge it on a separate panel before enabling it on device.
function qualifies(c) {
  const {all,random,finalists}=tally(c.rounds);
  return finalists.score>=random.score && finalists.score-all.score>=2/32;
}

function confirm(format,wasm,candidate) {
  const screen=verifiedScreen(format,wasm), pool=library(format);
  assert.equal(candidate.wasm,wasm);
  assert.deepEqual(candidate.selected,screen.selected);
  const finalist=screen.selected.map(i=>pool[i]);
  const seen=panel(format,'screen',8);
  const checked=panel(format,'check',16,seen);
  assert.equal(sha(checked),candidate.opponents);
  seen.push(...checked);
  if (rules(format).bestOf===3) seen.push(...panel(format,'series-1',96,seen));
  const opponents=panel(format,'confirm',64,seen);
  const rng=randomSource(seed('confirm',format)), selector=randomSource(seed('confirm-bank',format));
  const stats={games:0,decisions:0,rejected:0};
  let full=0,shortlist=0;
  for (const foe of opponents) {
    const pick=draw(selector), match=fixture(rng);
    full+=sum(duel(format,chooseTeam(format,pick).team,foe,match,stats,true))/2;
    shortlist+=sum(duel(format,chooseTeam(format,pick,finalist).team,foe,match,stats,true))/2;
  }
  return {format,wasm,check:sha(candidate),opponents:sha(opponents),full,shortlist,stats};
}

// Resample entire formats including all paired conditions and both seats.
function compare(byFormat,first,second) {
  const diffs = Object.values(byFormat).map(f=>f[first].score-f[second].score);
  const rng = randomSource(120819);
  const samples = Array.from({length:5000},()=>
    sum(diffs.map(()=>diffs[Math.floor(rng()*diffs.length)]))/diffs.length).sort((a,b)=>a-b);
  return {difference:sum(diffs)/diffs.length,ci95:[samples[124],samples[4874]],
    better:diffs.filter(x=>x>0).length,same:diffs.filter(x=>x===0).length,worse:diffs.filter(x=>x<0).length};
}

function report() {
  const wasm = hash(fs.readFileSync(binary));
  const byFormat = {}, selected = {}, rounds = [], evidence = {};
  const confirmation={}, deployed={};
  const stats = {screen:{games:0,decisions:0,rejected:0},check:{games:0,decisions:0,rejected:0}};
  for (const format of formats) {
    const s = verifiedScreen(format,wasm), c = read('check',format);
    assert.equal(c.wasm,wasm);
    assert.equal(c.reference,version);
    assert.equal(c.format,format);
    assert.equal(c.pool,s.pool);
    assert.deepEqual(c.selected,s.selected);
    assert.equal(c.rounds.length,16);
    assert.equal(c.stats.games,6*c.rounds.length);
    for (const name of ['screen','check']) {
      const data = name==='screen' ? s : c;
      for (const k of Object.keys(stats[name])) stats[name][k] += data.stats[k];
    }
    byFormat[format] = tally(c.rounds);
    rounds.push(...c.rounds);
    selected[format] = s.selected;
    evidence[format] = {pool:s.pool,screen:sha(s),check:sha(c)};
    if (vgc && qualifies(c)) {
      const check=read('confirm',format);
      assert(check.format===format && check.wasm===wasm && check.check===sha(c));
      assert.equal(check.stats.games,256);
      confirmation[format]=check;
      if (check.shortlist>check.full) deployed[format]=s.selected;
    }
  }
  const result = {scope:'Same expert on both sides. Paired seat swaps vs 16 disjoint opponent compositions per format.',
    method:'95% percentile bootstrap of paired score differences with 5000 resamples of whole formats.',
    reference:version,wasm,source:hash(fs.readFileSync(__filename)),stats,overall:tally(rounds),
    gains:{allVsRandom:compare(byFormat,'all','random'),finalistsVsAll:compare(byFormat,'finalists','all'),
      finalistsVsRandom:compare(byFormat,'finalists','random')},selected,byFormat,evidence};
  if (vgc) Object.assign(result,{confirmation,deployed});
  const lines = Object.entries(vgc ? deployed : selected).map(([id,row])=>'  '+id+':['+row.join(',')+'],');
  const module = ["'use strict';","// Generated by league.cjs report. Zero-based indices in library(format).",
    'module.exports = {',...lines,'};',''].join('\n');
  fs.writeFileSync(path.join(out,'finalists.cjs'),module);
  fs.writeFileSync(path.join(out,'summary.json'),JSON.stringify(result,null,2)+'\n');
  console.log({stats,overall:result.overall,gains:result.gains});
}

module.exports={panel};
if (require.main === module) main();
