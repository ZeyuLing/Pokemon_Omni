#!/usr/bin/env node
'use strict';
// Series-level roster selection for open-sheet BO3. All comparisons use new,
// disjoint enemy lineups and actual best-of-three rules. This code is offline.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {createHash}=require('node:crypto');
const {parseArgs}=require('node:util');
const {version}=require('../reference.cjs');
const {BattleEnvironment}=require('../environment.cjs');
const {randomSource}=require('../agents.cjs');
const {chooseTeam,createPolicy,createSeriesPolicy,binary}=require('./agent.cjs');
const {library}=require('./library.cjs');
const {rules}=require('./menu.cjs');
const {standing}=require('./challenge.cjs');
const {panel}=require('./league.cjs');
const vgc=require('../../../research/battle-agent/2026-12-30/rosters-vgc.json');
const prior=require('../../../research/battle-agent/2026-12-30/holdout.json');
const series=require('../../../research/battle-agent/2026-12-30/series.json');
const {values:args,positionals:[stage]}=parseArgs({allowPositionals:true,options:{
  part:{type:'string',default:'0'},parts:{type:'string',default:'1'},
  out:{type:'string',default:'build/battle-ai/bo3-league'},
}});
const suite=Object.keys(series.byFormat);
const schedules={screen:48,check:128,validate:160};
const hash=x=>createHash('sha256').update(x).digest('hex');
const digest=x=>hash(JSON.stringify(x));
const source=hash(fs.readFileSync(__filename)), wasm=hash(fs.readFileSync(binary));
assert(vgc.wasm===wasm && series.wasm===wasm && prior.wasm===wasm);
const draw=rng=>Math.floor(rng()*0x100000000);
const file=(stage,id)=>path.join(args.out,stage,id+'.json');
const sides=['p1','p2'];
const sum=xs=>xs.reduce((n,x)=>n+x,0);

function read(stage,format) {
  const r=JSON.parse(fs.readFileSync(file(stage,format)));
  assert(r.stage===stage && r.format===format && r.wasm===wasm && r.source===source && r.reference===version);
  assert.equal(r.pool,vgc.evidence[format].pool);
  return r;
}
function panels(format,stage) {
  const seen=[];
  const add=(name,n,expected)=>{
    const next=panel(format,name,n,seen);
    if (expected) assert.equal(digest(next),expected);
    seen.push(...next);
    return next;
  };
  add('screen',8);
  add('check',16);
  add('series-1',96,series.byFormat[format].opponents);
  if (vgc.confirmation[format]) add('confirm',64,vgc.confirmation[format].opponents);
  const held=add('held-out-adaptive',128,prior.byFormat[format].opponents);
  if (stage==='diagnose') return held;
  for (const [name,n] of Object.entries(schedules)) {
    if (stage===name) return add('series-league-'+name,n);
    add('series-league-'+name,n,read(name,format).opponents);
  }
  throw Error('Unknown schedule');
}

// Test the same rival with both seats, keeping both pilot seeds attached to
// their team. Reset the controllers between series, never between their games.
function fixture(rng) {
  return Array.from({length:3},()=>({
    seed:Array.from({length:4},()=>draw(rng)>>>16),pilots:[draw(rng),draw(rng)],
  }));
}
function seriesPoints(format,team,foe,seeds,adaptive,stats) {
  let points=0;
  for (const seat of [0,1]) {
    const config={format,teams:seat?[foe,team]:[team,foe],arena:true,maxTurns:1000};
    const coaches=sides.map((_,i)=>i===seat&&!adaptive ?
      {start:s=>createPolicy(s),finish(){}} : createSeriesPolicy(format));
    const results=[];
    for (const {seed,pilots} of seeds) {
      const env=new BattleEnvironment({...config,seed});
      try {
        const policies=coaches.map((c,i)=>c.start(pilots[seat^i]));
        let n=0;
        while (!env.result().terminated) {
          assert(!env.result().truncated && ++n<3000);
          const views=sides.map(s=>env.observe(s)), commands={};
          for (const i of seat?[0,1]:[1,0]) {
            const action=policies[i](views[i]);
            if (action) commands[sides[i]]=action.id;
          }
          env.step(commands);
          stats.decisions+=Object.keys(commands).length;
        }
        const result=env.result();
        results.push(result);
        coaches.forEach(c=>c.finish(result.winner));
        ++stats.games;
        const standingNow=standing(3,results);
        if (standingNow.ended) {
          ++stats.series;
          points+=!standingNow.winner ? 0.5 : +(standingNow.winner===sides[seat]);
          break;
        }
      } finally {env.close();}
    }
    assert(standing(3,results).ended);
  }
  return points;
}

// Enumerate the same legal three-team choices as the device. Evaluate their
// actual C selection probabilities on many independent roster seeds. A trio
// whose strongest member is almost never picked should not inherit its score.
function shortlist(format,pool,rows) {
  const n=pool.length, api=require('./agent.cjs').runtime();
  const {rosterData}=require('./roster.cjs');
  const packed=pool.map(team=>rosterData(format,team));
  const width=api.ai_party_bytes(), size=1024;
  let best;
  for (let a=0;a<n;a++) for (let b=a+1;b<n;b++) for (let c=b+1;c<n;c++) {
    const indices=[a,b,c], frequencies=[0,0,0];
    for (const [j,i] of indices.entries())
      new Int16Array(api.memory.buffer,api.ai_pool()+j*width,width/2).set(packed[i]);
    for (let s=0;s<size;s++) {
      const i=api.ai_team(3,9,2,Math.imul(s+1,2654435761)>>>0);
      assert(i>=0&&i<3);
      ++frequencies[i];
    }
    const scores=rows.map(row=>sum(indices.map((i,j)=>row[i]*frequencies[j]))).sort((x,y)=>x-y);
    // Include worst-quarter matchups and a uniform component to preserve
    // robustness when the device samples a less common candidate.
    const score=2*sum(scores)+4*sum(scores.slice(0,scores.length/4))+
      size*sum(indices.map(i=>sum(rows.map(r=>r[i]))))/3;
    if (!best || score>best.score) best={indices,frequencies,score};
  }
  assert(best);
  return best;
}
function summary(rows) {
  const columns=Object.keys(rows[0]);
  const scores=Object.fromEntries(columns.map(k=>[k,sum(rows.map(r=>r[k]))]));
  const n=rows.length;
  const comparisons={};
  for (const k of columns.slice(0,-1)) {
    const differences=rows.map(r=>(r[columns.at(-1)]-r[k])/2);
    const rng=randomSource(720963);
    const deltas=Array.from({length:5000},()=>{
      let s=0;
      for (let i=0;i<n;++i) s+=differences[Math.floor(rng()*n)];
      return s/n;
    }).sort((a,b)=>a-b);
    comparisons[k]={delta:sum(differences)/n,interval:[deltas[125],deltas[4874]]};
  }
  return {pairs:n*2,scores,comparisons};
}
function promote(data) {
  // Retain the previous full-bank policy unless a shortlist beats it by
  // at least five percentage points and the paired 95% interval excludes zero.
  const result=data.summary.comparisons.bank;
  return result.delta>=0.05 && result.interval[0]>0;
}
function run(format,stage) {
  const pool=library(format), roster=vgc.deployed[format];
  assert.equal(digest(pool),vgc.evidence[format].pool);
  assert.equal(rules(format).bestOf,3);
  const opponents=panels(format,stage);
  const seedName=stage==='diagnose'?'omni-deployment-1/':'omni-series-league/'+stage+'/';
  const rng=randomSource(parseInt(hash(seedName+format).slice(0,8),16));
  const stats={games:0,series:0,decisions:0};
  const screen=stage==='check'||stage==='validate'?read('screen',format):null;
  const selected=screen?.shortlist.indices;
  const check=stage==='validate'?read('check',format):null;
  const record={stage,format,source,wasm,reference:version,pool:digest(pool),opponents:digest(opponents),stats};
  let old;
  if (stage==='diagnose') {
    const data=JSON.parse(fs.readFileSync(path.join('build/battle-ai/holdout',format+'.json')));
    assert.equal(digest(data),prior.byFormat[format].hash);
    old=data.rounds;
    record.selections=[];
  }
  const rows=opponents.map((foe,i)=>{
    const pick=draw(rng), seeds=fixture(rng), cache=new Map();
    const score=(index,adaptive=true)=>{
      const key=index+'/'+adaptive;
      if (!cache.has(key)) cache.set(key,seriesPoints(format,pool[index],foe,seeds,adaptive,stats));
      return cache.get(key);
    };
    if (stage==='screen') return pool.map((_,j)=>score(j));
    const choose=indices=>indices ? indices[chooseTeam(format,pick,indices.map(j=>pool[j])).index] :
      chooseTeam(format,pick).index;
    const full=choose(), incumbent=choose(roster);
    if (stage==='diagnose') {
      const baseline=sum(old[i].map(leg=>leg[0].score)), combined=sum(old[i].map(leg=>leg[1].score));
      record.selections.push([full,incumbent]);
      const same=full===incumbent;
      return {baseline,shortlistOnly:same?baseline:score(incumbent,false),
        memoryOnly:same?combined:score(full),combined};
    }
    const candidate=choose(selected);
    if (stage==='check') return {bank:score(full),candidate:score(candidate)};
    const deployed=promote(check)?candidate:full;
    return {baseline:score(full,false),previous:score(incumbent),bank:score(full),deployed:score(deployed)};
  });
  assert.equal(stats.series%2,0);
  if (stage==='screen') {
    record.shortlist=shortlist(format,pool,rows);
    record.points=pool.map((_,i)=>sum(rows.map(r=>r[i])));
    assert.equal(stats.series,rows.length*2*pool.length);
  } else {
    record.summary=summary(rows);
    if (stage==='validate') record.chosen=promote(check)?selected:null;
  }
  return {...record,rows};
}

function report() {
  const byFormat={},selected={},diagnostics={},all=[];
  const stats={};
  for (const format of suite) {
    if (vgc.deployed[format]) {
      const data=read('diagnose',format);
      const previous=prior.byFormat[format];
      assert.equal(data.summary.scores.baseline,previous.before);
      assert.equal(data.summary.scores.combined,previous.after);
      diagnostics[format]={...data.summary,stats:data.stats,hash:digest(data)};
    }
    const screen=read('screen',format), check=read('check',format), valid=read('validate',format);
    assert.deepEqual(screen.shortlist,shortlist(format,library(format),screen.rows));
    assert.deepEqual(check.summary,summary(check.rows));
    assert.deepEqual(valid.summary,summary(valid.rows));
    assert.deepEqual(valid.chosen,promote(check)?screen.shortlist.indices:null);
    if (valid.chosen) selected[format]=valid.chosen;
    byFormat[format]={shortlist:screen.shortlist,points:screen.points,check:check.summary,validation:valid.summary,evidence:{}};
    for (const data of [screen,check,valid]) {
      assert.equal(data.rows.length,schedules[data.stage]);
      byFormat[format].evidence[data.stage]=digest(data);
      const total=stats[data.stage]||={series:0,decisions:0,games:0};
      for (const k of Object.keys(total)) total[k]+=data.stats[k];
    }
    all.push(...valid.rows);
  }
  const report={source,wasm,reference:version,prior:prior.source,schedules,stats,diagnostics,selected,byFormat,
    design:'Paired synthetic BO3, both seats. Screen legal team trios with the device selector. Require a five-point gain with positive 95% paired lower bound on separate check opponents. Validate on 160 additional lineups per ruleset. Intervals use 5000 opponent-block draws.',
    validation:summary(all)};
  fs.writeFileSync(path.join(args.out,'summary.json'),JSON.stringify(report,null,2)+'\n');
  const lines=Object.entries(selected).map(([id,row])=>'  '+id+':['+row.join(',')+'],');
  fs.writeFileSync(path.join(args.out,'finalists-bo3.cjs'),["'use strict';",
    '// Generated by series-rosters.cjs report. Zero-based indices in library(format).',
    'module.exports = {',...lines,'};',''].join('\n'));
  console.log(report.validation,selected);
}
if (stage==='report') report();
else {
  const n=Number(args.parts),i=Number(args.part);
  assert(Number.isInteger(n)&&Number.isInteger(i)&&n<=suite.length&&i>=0&&i<n);
  assert([...Object.keys(schedules),'diagnose'].includes(stage));
  fs.mkdirSync(path.join(args.out,stage),{recursive:true});
  const eligible=stage==='diagnose'?suite.filter(f=>vgc.deployed[f]):suite;
  for (const [j,format] of eligible.entries()) if (j%n===i) {
    const data=run(format,stage);
    fs.writeFileSync(file(stage,format),JSON.stringify(data)+'\n',{flag:'wx'});
    console.log(stage,format,JSON.stringify(data.summary||data.shortlist),data.stats);
  }
}
