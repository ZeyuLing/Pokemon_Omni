'use strict';
// A closed synthetic experiment. No owner export, consent or real approval.
const test=require('node:test');
const assert=require('node:assert/strict');
const {createHash}=require('node:crypto');
const fs=require('node:fs');
const path=require('node:path');
const {BattleEnvironment}=require('../tools/battle-lab/environment.cjs');
const {createPolicy,chooseOpponent}=require('../tools/battle-lab/arena/agent.cjs');
const {encodeAction}=require('../tools/battle-lab/arena/recording.cjs');
const {library}=require('../tools/battle-lab/arena/library.cjs');
const {VIEW,PARTY,MON}=require('../tools/battle-lab/arena/encode.cjs');
const {syncPages}=require('../tools/battle-lab/arena/community.cjs');
const {context,composition,review,split,experiment,study}=require('../tools/battle-lab/arena/study.cjs');
const revision=JSON.parse(fs.readFileSync('build/battle-ai/community/revision.json'));
const format='gen9ou';

test('all six input bits depend only on the NPC decision buffer',()=>{
  const view=new Int16Array(VIEW), foe=12+PARTY;
  view[1]=2;
  assert.equal(context(view),0);
  view[foe+10+MON+2]=50; view[foe+10+MON+3]=100;
  assert.equal(context(view),1);
  view[12+10+2]=1; view[12+10+3]=2;
  assert.equal(context(view),3);
  view[foe+10+MON+13]=-1;
  assert.equal(context(view),7);
  view[foe+1]=1;
  assert.equal(context(view),15);
  view[foe+9]=1;
  assert.equal(context(view),31);
  view[foe+8]=3;
  assert.equal(context(view),63);
  view.fill(123,12+2*PARTY);
  assert.equal(context(view),63);
  assert.throws(()=>context(new Int16Array(63)));
});

test('roster overlap is excluded, and flipping all holdout labels cannot affect fitted bytes',()=>{
  const records=Array.from({length:20},(_,i)=>({
    parties:['npc'+Math.floor(i/2),'visitor'+i],
    samples:Array.from({length:12},(_,j)=>[j%2,j%2]),
  }));
  const first=split(records);
  records.push(structuredClone(first.test[0]));
  const {train,test}=split(records);
  const held=new Set(test.flatMap(r=>r.parties));
  assert(train.length>0 && test.length>0);
  assert(!train.some(r=>r.parties.some(f=>held.has(f))));
  const original=experiment(records);
  assert.equal(original.status,'research-only');
  assert(original.brier.conditioned<original.brier.constant);
  assert.equal(original.switchProbabilityBytes.length,64);
  for (const r of test) for (const sample of r.samples) sample[1]^=1;
  const changed=experiment(records.toReversed());
  assert.deepEqual(changed.switchProbabilityBytes,original.switchProbabilityBytes);
  assert(changed.brier.conditioned>changed.brier.constant);
  assert.equal(experiment([]).status,'insufficient-disjoint-teams');
  assert.equal(experiment([records[0],records[1]]).status,'insufficient-disjoint-teams');
});

function play(roster,opponent,team) {
  const seed=[1337,12,65,322], policy=42, level=2;
  const env=new BattleEnvironment({format,teams:[library(format)[team],opponent],seed,arena:true,maxTurns:1000});
  const p1=createPolicy(127,1), p2=createPolicy(policy,level), steps=[];
  try {
    while (!env.result().terminated) {
      assert(!env.result().truncated && steps.length<2000);
      const a=env.observe('p1'), b=env.observe('p2');
      const y=p2(b)?.id, x=p1(a)?.id;
      steps.push([0,encodeAction(a,x),encodeAction(b,y)]);
      env.step({p1:x,p2:y});
    }
    const {turn,winner}=env.result();
    return {format,level,roster,team,games:[{seed,policy,steps,turn,winner}]};
  } finally { env.close(); }
}

test('two disjoint synthetic lineups exercise a complete reviewed study and removal',async()=>{
  const {inspectTape,CONSENT}=await import('../adapters/battle-lab/site/contract.mjs');
  const {build,formats}=revision, pool=library(format);
  const opponents=new Map();
  for (let i=0;i<128 && opponents.size<2;i++) {
    const seed=Math.imul(i+1,2654435761)>>>0;
    const {team}=chooseOpponent(format,seed);
    opponents.set(composition(format,team),{seed,team});
  }
  assert.equal(opponents.size,2);
  const visitors=new Map(pool.map((t,i)=>[composition(format,t),i]));
  for (const k of opponents.keys()) visitors.delete(k);
  const home=[...visitors.values()];
  assert(home.length>=2);
  const rows=[...opponents.values()].map(({seed,team},i)=>{
    assert.equal(composition(format,team),composition(format,team.toReversed()));
    const record=play(seed,team,home[i]), tape=JSON.stringify(record);
    return {id:createHash('sha256').update(build+'\n'+tape).digest('hex'),
      created_at:11,receipt_hash:String(i).repeat(64),consent:CONSENT,format,build,tape,
      ...inspectTape(record,formats)};
  });
  const page={project_id:'test',binding_name:'DB',table_name:'matches',offset:0,has_more:false,
    rows,model_projection:{truncated:false,next_offset:null}};
  const root=fs.mkdtempSync(path.resolve('build/battle-ai/test-study-'));
  try {
    const stats=await syncPages(root,[page],revision);
    assert.equal(stats.verified,2);
    assert.equal(stats.approvedForTraining,0);
    const reviews=[];
    for (const row of rows) {
      const record=await review(root,revision,row.id);
      assert(record.eligible && record.timeline.some(s=>s.category==='manualTurns' && s.visible.length));
      assert(!record.review.approved);
      reviews.push({...record.review,approved:true,reason:'Synthetic test, memory only'});
    }
    const fit=owner=>study({root,format,revision,reviews,pages:[owner]});
    const result=await fit(page);
    assert.equal(result.approved,2);
    assert.equal(result.status,'research-only');
    assert.equal(result.counts.train,1);
    assert.equal(result.counts.heldOut,1);
    assert(result.counts.trainTurns>0 && result.counts.heldOutTurns>0);
    assert(result.switchProbabilityBytes.every(v=>Number.isInteger(v) && v>=0 && v<=255));
    assert(!JSON.stringify(result).includes(rows[0].id));
    assert.equal((await fit({...page,rows:rows.slice(1)})).status,'insufficient-disjoint-teams');
    await assert.rejects(()=>fit({...page,has_more:true}),/Incomplete/);
    await assert.rejects(()=>fit({...page,project_id:'wrong'}),/Different/);
  } finally { fs.rmSync(root,{recursive:true,force:true}); }
});
