#!/usr/bin/env node
'use strict';
// Repeat the original VGC schedule after fixing the BO3 selection failure.
// This is a regression check. Use the fresh validate panel in series-rosters
// to estimate generalization independently of the diagnosis.
const fs=require('node:fs');
const path=require('node:path');
const assert=require('node:assert/strict');
const {createHash}=require('node:crypto');
const {parseArgs}=require('node:util');
const {version}=require('../reference.cjs');
const {BattleEnvironment}=require('../environment.cjs');
const {randomSource}=require('../agents.cjs');
const {binary,chooseTeam,chooseOpponent,createPolicy,createSeriesPolicy}=require('./agent.cjs');
const {standing}=require('./challenge.cjs');
const {panel}=require('./league.cjs');
const {rules}=require('./menu.cjs');
const {library}=require('./library.cjs');
const vgc=require('../../../research/battle-agent/2026-12-30/rosters-vgc.json');
const series=require('../../../research/battle-agent/2026-12-30/series.json');
const previous=require('../../../research/battle-agent/2026-12-30/holdout.json');
const bestOfThree=require('./finalists-bo3.cjs');

const sha=x=>createHash('sha256').update(x).digest('hex');
const digest=x=>sha(JSON.stringify(x));
const wasm=sha(fs.readFileSync(binary)), source=sha(fs.readFileSync(__filename));
assert.equal(vgc.wasm,wasm);
assert.equal(series.wasm,wasm);
assert.deepEqual(vgc.deployed,require('./finalists-vgc.cjs'));
const schedule=Object.keys(vgc.byFormat).filter(f=>vgc.deployed[f]||rules(f).bestOf>1);
const sides=['p1','p2'], count=128;
const draw=rng=>Math.floor(rng()*0x100000000);
const {values:v,positionals:[stage]}=parseArgs({allowPositionals:true,options:{
  part:{type:'string',default:'0'},parts:{type:'string',default:'1'},
  out:{type:'string',default:'build/battle-ai/holdout-final'},reuse:{type:'string'},
}});
const file=f=>path.join(v.out,f+'.json');

function opponents(format) {
  const used=panel(format,'screen',8);
  used.push(...panel(format,'check',16,used));
  if (rules(format).bestOf>1) {
    const familiar=panel(format,'series-1',96,used);
    assert.equal(digest(familiar),series.byFormat[format].opponents);
    used.push(...familiar);
  }
  if (vgc.confirmation[format]) {
    const familiar=panel(format,'confirm',64,used);
    assert.equal(digest(familiar),vgc.confirmation[format].opponents);
    used.push(...familiar);
  }
  return panel(format,'held-out-adaptive',count,used);
}

function play(format,teams,seeds,seat,adaptive) {
  const coaches=sides.map((_,i)=>i===seat&&!adaptive ?
    {start:seed=>createPolicy(seed),finish() {}} : createSeriesPolicy(format));
  const results=[];
  let steps=0;
  for (const {seed,policies} of seeds) {
    const env=new BattleEnvironment({format,teams,seed,arena:true,maxTurns:1000});
    try {
      const pilots=coaches.map((c,i)=>c.start(policies[i]));
      while (!env.result().terminated) {
        assert(!env.result().truncated && ++steps<6000);
        const views=sides.map(s=>env.observe(s));
        const commands={};
        // Reverse invocation order for the second leg of the comparison.
        for (const i of adaptive?[1,0]:[0,1]) {
          const action=pilots[i](views[i]);
          if (action) commands[sides[i]]=action.id;
        }
        env.step(commands);
      }
      const result=env.result();
      results.push(result);
      coaches.forEach(c=>c.finish(result.winner));
      const s=standing(seeds.length,results);
      if (s.ended) return {score:s.winner?+(s.winner===sides[seat]):0.5,games:s.games,steps};
    } finally {env.close();}
  }
  throw Error('No completed match');
}

function evaluate(format) {
  const rivals=opponents(format), rounds=[];
  const rng=randomSource(parseInt(sha('omni-deployment-1/'+format).slice(0,8),16));
  const bestOf=rules(format).bestOf;
  const pool=digest(library(format));
  assert.equal(pool,vgc.evidence[format].pool);
  const entries=(bestOf===3?bestOfThree:vgc.deployed)[format];
  const cached=v.reuse?JSON.parse(fs.readFileSync(path.join(v.reuse,format+'.json'))):null;
  if (cached) {
    assert.equal(digest(cached),previous.byFormat[format].hash);
    assert.equal(cached.pool,pool);
    assert.equal(cached.opponents,digest(rivals));
    assert.equal(cached.wasm,wasm);
    assert.equal(cached.reference,version);
  }
  for (const rival of rivals) {
    const pick=draw(rng);
    const before=chooseTeam(format,pick).team, after=chooseOpponent(format,pick,2).team;
    if (!entries) assert.deepEqual(before,after);
    // Only the registration shortlist changed. Preserve the original
    // decision tree whenever the exact chosen roster stayed the same.
    const earlier=vgc.deployed[format];
    const was=cached && earlier ? chooseTeam(format,pick,earlier.map(j=>library(format)[j])).team : before;
    const reusable=cached && digest(was)===digest(after);
    const both=[];
    const draws=Array.from({length:bestOf},()=>({
      seed:Array.from({length:4},()=>draw(rng)>>>16),policies:[draw(rng),draw(rng)],
    }));
    for (const seat of [0,1]) {
      const seeds=draws.map(({seed,policies})=>({seed,policies:seat?[...policies].reverse():policies}));
      const run=(team,adapt)=>play(format,seat?[rival,team]:[team,rival],seeds,seat,adapt);
      const saved=cached?.rounds[rounds.length][seat];
      const old=saved?saved[0]:run(before,false), current=reusable?saved[1]:run(after,true);
      if (bestOf===1 && digest(before)===digest(after)) assert.deepEqual(current,old);
      both.push([old,current]);
    }
    rounds.push(both);
  }
  return {format,wasm,source,reference:version,pool,opponents:digest(rivals),rounds};
}

function summarize(blocks) {
  const rows=blocks.flat(), pairs=rows.length;
  const sum=fn=>rows.reduce((n,r)=>n+fn(r),0);
  const before=sum(r=>r[0].score),after=sum(r=>r[1].score);
  const deltas=blocks.map(block=>block.reduce((v,[a,b])=>v+b.score-a.score,0)/block.length);
  const rng=randomSource(123150), ci=Array.from({length:5000},()=>{
    let total=0;
    for (let i=0;i<deltas.length;i++) total+=deltas[Math.floor(rng()*deltas.length)];
    return total/deltas.length;
  }).sort((a,b)=>a-b);
  return {pairs,games:sum(([a,b])=>a.games+b.games),before,after,delta:(after-before)/pairs,
    improved:sum(([a,b])=>+(b.score>a.score)),regressed:sum(([a,b])=>+(b.score<a.score)),
    interval:[ci[125],ci[4874]]};
}
function report() {
  const all=[], single=[], bo3=[], byFormat={};
  for (const format of schedule) {
    const data=JSON.parse(fs.readFileSync(file(format)));
    assert(data.wasm===wasm && data.source===source && data.format===format && data.reference===version);
    assert.equal(data.opponents,previous.byFormat[format].opponents);
    assert.equal(data.rounds.length,count);
    assert.equal(data.pool,vgc.evidence[format].pool);
    assert(data.rounds.every(b=>b.length===2&&b.every(pair=>pair.length===2)));
    all.push(...data.rounds);
    (rules(format).bestOf>1?bo3:single).push(...data.rounds);
    byFormat[format]={...summarize(data.rounds),opponents:data.opponents,hash:digest(data)};
    assert.equal(byFormat[format].before,previous.byFormat[format].before);
  }
  const result={reference:version,wasm,source,
    design:'Regression on the original 128 opponent compositions per affected format with both seats. The BO3 failure was diagnosed on this schedule. Independent results are in rosters-bo3.json. No human data.',
    combined:summarize(all),single:summarize(single),bo3:summarize(bo3),byFormat};
  fs.writeFileSync(file('summary'),JSON.stringify(result,null,2)+'\n');
  console.log(result.combined);
}

if (stage==='report') report();
else {
  const part=+v.part, parts=+v.parts;
  assert(stage==='check' && Number.isInteger(part) && Number.isInteger(parts) && part>=0 &&
    part<parts && parts<=schedule.length);
  fs.mkdirSync(v.out,{recursive:true});
  for (const [i,format] of schedule.entries()) if (i%parts===part) {
    const data=evaluate(format);
    fs.writeFileSync(file(format),JSON.stringify(data)+'\n',{flag:'wx'});
    console.log(format,JSON.stringify(summarize(data.rounds)));
  }
}
