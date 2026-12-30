#!/usr/bin/env node
'use strict';
// Paired BO3 evaluation. Each comparison fixes both teams, both policy RNGs
// and the simulator seed for each game. Only the tested side's memory changes.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {createHash}=require('node:crypto');
const {parseArgs}=require('node:util');
const {version}=require('../reference.cjs');
const {BattleEnvironment}=require('../environment.cjs');
const {randomSource}=require('../agents.cjs');
const {createPolicy,createSeriesPolicy,binary}=require('./agent.cjs');
const {ids}=require('./formats.cjs');
const {library}=require('./library.cjs');
const {rules}=require('./menu.cjs');
const {standing}=require('./challenge.cjs');
const {panel}=require('./league.cjs');

const hash=x=>createHash('sha256').update(x).digest('hex');
const sha=x=>hash(JSON.stringify(x));
const out=path.resolve('build/battle-ai/series-96');
const suite=ids.filter(f=>rules(f).bestOf===3);
const sides=['p1','p2'], panels=96;
const wasm=hash(fs.readFileSync(binary)), source=hash(fs.readFileSync(__filename));
const draw=rng=>Math.floor(rng()*0x100000000);
const file=format=>path.join(out,format+'.json');

function run(format,teams,seeds,adaptive,reverse) {
  const coaches=adaptive.map(active=>active ? createSeriesPolicy(format) :
    {start:seed=>createPolicy(seed),finish() {}});
  const results=[], previews=[];
  let steps=0;
  for (const {seed,pilots} of seeds) {
    const battle=new BattleEnvironment({arena:true,format,teams,seed,maxTurns:1000});
    try {
      const policies=coaches.map((c,i)=>c.start(pilots[i])), picks=[];
      while (!battle.result().terminated) {
        assert(!battle.result().truncated && ++steps<6000,'Unfinished series');
        const views=sides.map(s=>battle.observe(s)), commands={};
        for (const i of reverse ? [1,0] : [0,1]) {
          const decision=policies[i](views[i]);
          if (!decision) continue;
          if (views[i].request.teamPreview) picks[i]=decision.id;
          commands[sides[i]]=decision.id;
        }
        battle.step(commands);
      }
      assert.equal(picks.filter(Boolean).length,2);
      previews.push(picks);
      const result=battle.result();
      results.push(result);
      for (const c of coaches) c.finish(result.winner);
      const score=standing(3,results);
      if (score.ended) return {winner:score.winner,games:score.games,previews,steps};
    } finally { battle.close(); }
  }
  throw Error('No winner or draw after BO3');
}

function evaluate(format) {
  const training=panel(format,'screen',8);
  training.push(...panel(format,'check',16,training));
  const opponents=panel(format,'series-1',panels,training);
  const rng=randomSource(parseInt(hash('omni-bo3/paired/'+format).slice(0,8),16));
  const pool=library(format), rounds=[];
  // Cover the entire original pool, independent of which teams later win
  // a shortlist. Every opponent's composition differs from the original
  // bank and both panels used by the single-game roster tournament.
  for (const [index,opponent] of opponents.entries()) {
    const team=pool[index%pool.length];
    const seeds=Array.from({length:3},()=>({
      seed:Array.from({length:4},()=>draw(rng)>>>16),pilots:[draw(rng),draw(rng)],
    }));
    for (const seat of [0,1]) for (const rival of [false,true]) {
      const teams=seat ? [opponent,team] : [team,opponent];
      const test=enabled=>run(format,teams,seeds,seat ? [rival,enabled] : [enabled,rival],enabled);
      const baseline=test(false), changed=test(true);
      assert.deepEqual(baseline.previews[0],changed.previews[0]);
      const points=r=>!r.winner?1:r.winner===sides[seat]?2:0;
      const adjusted=changed.previews.some(p=>p[seat]!==changed.previews[0][seat]);
      if (!adjusted) assert.deepEqual(baseline,changed);
      rounds.push({index,seat,rival,adjusted,points:[points(baseline),points(changed)],
        games:baseline.games+changed.games,steps:baseline.steps+changed.steps});
    }
  }
  return {format,source,wasm,reference:version,pool:sha(pool),opponents:sha(opponents),rounds};
}

function summarize(rows) {
  const sum=fn=>rows.reduce((s,r)=>s+fn(r),0);
  const score=i=>sum(r=>r.points[i])/2;
  const before=score(0),after=score(1);
  return {pairs:rows.length,games:sum(r=>r.games),steps:sum(r=>r.steps),
    adjusted:sum(r=>+r.adjusted),before,after,delta:(after-before)/rows.length,
    improved:sum(r=>+(r.points[1]>r.points[0])),regressed:sum(r=>+(r.points[1]<r.points[0]))};
}
// Keep seat swaps and the two opposing controllers together. These intervals
// describe this synthetic roster distribution, not future human challengers.
function interval(rows) {
  const groups=[];
  for (let i=0;i<rows.length;i+=4) {
    const block=rows.slice(i,i+4);
    assert.equal(block.length,4);
    assert(block.every(r=>r.index===block[0].index));
    groups.push(summarize(block).delta);
  }
  const rng=randomSource(2190477571), values=[];
  for (let i=0;i<5000;i++) {
    let total=0;
    for (let j=0;j<groups.length;j++) total+=groups[Math.floor(rng()*groups.length)];
    values.push(total/groups.length);
  }
  values.sort((a,b)=>a-b);
  return [values[125],values[4874]];
}
function report() {
  const rows=[],byFormat={};
  for (const format of suite) {
    const data=JSON.parse(fs.readFileSync(file(format)));
    assert(data.wasm===wasm && data.format===format && data.source===source && data.reference===version);
    assert.equal(data.pool,sha(library(format)));
    assert.equal(data.rounds.length,panels*4);
    assert.equal(new Set(data.rounds.map(r=>[r.index,r.seat,r.rival].join('/'))).size,panels*4);
    byFormat[format]={...summarize(data.rounds),interval:interval(data.rounds),opponents:data.opponents,hash:sha(data)};
    rows.push(...data.rounds);
  }
  const summary={reference:version,wasm,source,
    design:'BO3 vs synthetic expert pilots. 96 new opponent compositions per format, two seats and both static and adapting rivals. One point for a series win, 0.5 for a draw. No human data. Intervals resample whole opponent blocks 5000 times.',
    combined:summarize(rows),interval:interval(rows),staticRival:summarize(rows.filter(r=>!r.rival)),
    adaptingRival:summarize(rows.filter(r=>r.rival)),byFormat};
  fs.writeFileSync(path.join(out,'summary.json'),JSON.stringify(summary,null,2)+'\n');
  console.log(summary.combined);
}

const {values,positionals:[stage]}=parseArgs({allowPositionals:true,options:{
  part:{type:'string',default:'0'},parts:{type:'string',default:'1'},
}});
if (stage==='report') report();
else {
  assert.equal(stage,'check');
  const n=Number(values.parts),i=Number(values.part);
  assert(Number.isInteger(n)&&Number.isInteger(i)&&n<=suite.length&&i>=0&&i<n);
  fs.mkdirSync(out,{recursive:true});
  for (const [j,format] of suite.entries()) if (j%n===i) {
    const result=evaluate(format);
    fs.writeFileSync(file(format),JSON.stringify(result)+'\n',{flag:'wx'});
    console.log(format,JSON.stringify(summarize(result.rounds)));
  }
}
