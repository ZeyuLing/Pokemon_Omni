'use strict';
// Node 22.13+ after offline.cjs --community and community/build.mjs.
const test=require('node:test');
const assert=require('node:assert/strict');
const {randomBytes,createHash}=require('node:crypto');
const fs=require('node:fs');
const path=require('node:path');
const {preview}=require('./community-server.cjs');
const {challenge}=require('../tools/battle-lab/arena/challenge.cjs');
const {library}=require('../tools/battle-lab/arena/library.cjs');
const {createPolicy}=require('../tools/battle-lab/arena/agent.cjs');
const {ids}=require('../tools/battle-lab/arena/formats.cjs');
const {rules}=require('../tools/battle-lab/arena/menu.cjs');
const {replay,verifyRow,rowsFromPages,syncPages}=require('../tools/battle-lab/arena/community.cjs');
const {inspect,review,study}=require('../tools/battle-lab/arena/study.cjs');
const revision=JSON.parse(fs.readFileSync('build/battle-ai/community/revision.json'));

// Synthetic fixtures only. These never contact the public collector.
async function fixture(record) {
  const {CONSENT,inspectTape}=await import('../adapters/battle-lab/site/contract.mjs');
  const {build,formats}=revision, tape=JSON.stringify(record);
  return {id:createHash('sha256').update(build+'\n'+tape).digest('hex'),
    created_at:10,receipt_hash:'a'.repeat(64),consent:CONSENT,format:record.format,build,tape,
    ...inspectTape(record,formats)};
}

async function capture(format,custom=false,mode=-1) {
  const ai=createPolicy(2026,1);
  const team=structuredClone(library(format)[0]);
  if (custom) team.forEach((s,i)=>{s.name='PRIVATE'+i; s.comment='PRIVATE';});
  let tape, n=0;
  const result=await challenge({format,level:2,team,show(){},ask(view){
    assert(!tape,'transcript disclosed before end');
    return {id:ai(view).id,aided:mode<0 ? n++%3 : mode};
  },onComplete(t){assert(!tape);tape=t;}});
  assert(result.terminated,format);
  assert(tape,'No tape for '+format);
  assert(!JSON.stringify(tape).includes('PRIVATE'));
  return tape;
}
test('no record for cancellation or a partial series',async()=>{
  const format='gen9championsvgc2026regmabo3', ai=createPolicy(77);
  const result=await challenge({format,level:2,ask:(v,score)=>score.games?'quit':ai(v).id,
    show(){},onComplete(){assert.fail('released partial series');}});
  assert.equal(result.reason,'quit');
});
test('structural limits, same-origin requests, consent, replay, retries and withdrawal',async()=>{
  const s=await preview();
  try {
    const {CONSENT}=await import('../adapters/battle-lab/site/contract.mjs');
    const tape=await capture('gen9ou',true);
    const receipt=randomBytes(24).toString('hex');
    const record={build:s.revision.build,receipt,consent:CONSENT,tape};
    const count=()=>s.db.prepare('SELECT count(*) AS n FROM matches').get().n;
    async function post(data,status,method='POST',origin=s.url) {
      const response=await s.request(new Request(s.url+'/api/matches',{method,
        headers:{Origin:origin,'Content-Type':'application/json'},body:data===null?undefined:JSON.stringify(data)}));
      assert.equal(response.status,status);
      assert(!JSON.stringify(await response.json()).includes(receipt));
    }
    await post(record,403,'POST','https://example.org');
    await post(null,405,'GET');
    await post({...record,consent:false},400);
    await post({...record,build:'old'},409);
    await post({...record,trainerName:'PRIVATE'},400);
    await post({...record,tape:{...tape,team:'PRIVATE'}},400);
    await post({...record,tape:{...tape,format:'__proto__'}},400);
    await post({...record,tape:{...tape,chat:'a'.repeat(100000)}},400);
    await post({...record,tape:await capture('gen4ou',false,2)},422);
    assert.equal(count(),0);
    await post(record,200);
    await post(record,200);
    await post({...record,receipt:randomBytes(24).toString('hex')},429);
    assert.equal(count(),1);
    const row=s.db.prepare('SELECT * FROM matches').get();
    assert(!JSON.stringify(row).includes(receipt));
    const report=await verifyRow(row,s.revision,true);
    const withVersion=build=>({...row,build,id:createHash('sha256').update(build+'\n'+row.tape).digest('hex')});
    await assert.rejects(()=>verifyRow(withVersion('0'.repeat(64)),s.revision),/build mismatch/);
    // Gen 9 OU pilots and the replay ABI are identical to the second release.
    const earlier=withVersion('b6100a77571dd3fbdea5654b566098af72a2a106317f889215a2dd4e8bcc2279');
    const sameRuntime=createHash('sha256').update(fs.readFileSync('build/battle-ai/agent.wasm')).digest('hex')===
      'c4261f8ac1ac75d6be13e6900e47876c4c3ad31f4f87a3847d0fefb4597de7bb';
    if (sameRuntime) assert.deepEqual((await verifyRow(earlier,s.revision,true)).examples,report.examples);
    else await assert.rejects(()=>verifyRow(earlier,s.revision),/build mismatch/);
    await assert.rejects(()=>verifyRow(earlier,{...s.revision,version:'unknown'}),/build mismatch/);
    assert(report.acceptedManual>0 && report.acceptedManual===report.examples.length);
    assert(report.examples.every(x=>!x.policy && !x.seed && !x.opponent && !x.team));
    assert.equal(report.status,'pending-review');
    await assert.rejects(()=>verifyRow({...row,tape:row.tape+' '},s.revision),/Corrupt/);
    const bad=structuredClone(tape);
    const step=bad.games[0].steps.find(x=>x[2].length);
    step[2][0]=72;
    assert.throws(()=>replay(bad),/NPC action/);
    const owner={project_id:'test',binding_name:'DB',table_name:'matches',offset:0,has_more:false,
      rows:[row],model_projection:{truncated:false,next_offset:null}};
    assert.equal(rowsFromPages([owner]).length,1);
    assert.throws(()=>rowsFromPages([{...owner,project_id:null}]),/Missing/);
    assert.throws(()=>rowsFromPages([{...owner,has_more:true}]),/Incomplete/);
    assert.throws(()=>rowsFromPages([{...owner,model_projection:{truncated:true}}]),/Incomplete/);
    const root=fs.mkdtempSync(path.resolve('build/battle-ai/test-export-'));
    try {
      const file=path.join(root,row.format,'community','pending',row.id+'.json');
      assert.deepEqual(await syncPages(root,[owner],s.revision),
        {rows:1,verified:1,quarantined:0,approvedForTraining:0});
      const pending=fs.readFileSync(file,'utf8');
      assert(!pending.includes(row.receipt_hash));
      assert.equal((await verifyRow(JSON.parse(pending),s.revision)).id,row.id);
      await assert.rejects(()=>syncPages(root,[{...owner,project_id:'another',rows:[]}],s.revision),/Different/);
      await assert.rejects(()=>syncPages(root,[{...owner,rows:[],model_projection:
        {...owner.model_projection,truncated_values:1}}],s.revision),/Incomplete/);
      assert.equal(fs.readFileSync(file,'utf8'),pending);
      assert.equal((await syncPages(root,[{...owner,rows:[{...row,consent:'changed'}]}],s.revision)).quarantined,1);
      assert(!fs.existsSync(file));
      await syncPages(root,[owner],s.revision);
      assert(fs.existsSync(file));
      await syncPages(root,[{...owner,rows:[]}],s.revision);
      assert(!fs.existsSync(file));
    } finally { fs.rmSync(root,{recursive:true,force:true}); }
    await post({receipt:randomBytes(24).toString('hex')},200,'DELETE');
    assert.equal(count(),1);
    await post({receipt},200,'DELETE');
    await post({receipt},200,'DELETE');
    assert.equal(count(),0);
  } finally { s.close(); }
});
test('recorded library and imported teams reproduce results and all NPC choices',async()=>{
  const {inspectTape}=await import('../adapters/battle-lab/site/contract.mjs');
  const all=process.env.OMNI_FULL_REPLAY==='1';
  const suite=all?ids:['gen1nc1997','gen2ou','gen3ou','gen4ou','gen5ou','gen6triples','gen7ou',
    'gen8vgc2022','gen9championsvgc2026regmabo3','gen9vgc2025regi','gen9ou'];
  const formats=Object.fromEntries(ids.map(f=>[f,rules(f).bestOf]));
  const failed=[];
  for (const fmt of suite) {
    try {
      const tape=await capture(fmt,true);
      assert(Array.isArray(tape.team));
      const counts=inspectTape(tape,formats);
      const report=await inspect(await fixture(tape),revision,true);
      assert(report.score.ended && counts.manual>0);
      assert.equal(report.timeline.length,counts.manual+counts.aided+counts.automatic);
      assert(report.timeline.every(step=>Array.isArray(step.visible) && Array.isArray(step.active) &&
        step.choice.length && !step.policy && !step.seed && !step.npcInput));
      const normal=report.timeline.filter(s=>s.category==='manualTurns');
      assert.deepEqual(report.samples.map(([,y])=>y),
        normal.map(s=>+s.command.split(', ').some(token=>token.startsWith('switch '))));
      assert(report.samples.every(([cell,answer])=>cell>=0 && cell<64 && [0,1].includes(answer)));
      assert.equal(report.samples.length,report.counts.manualTurns);
      assert(!report.eligible || (!counts.aided && !counts.automatic && report.samples.length>0));
      if (!all || fmt==='gen9ou') {
        const built=await capture(fmt);
        assert(Number.isInteger(built.team));
        assert(replay(built).score.ended);
      }
    } catch(e) { failed.push(fmt+': '+e.message); }
  }
  assert.deepEqual(failed,[]);
  console.log(suite.length,'formats verified');
});

test('an individual review cannot outlive withdrawal or authorize a new submission',async()=>{
  const root=fs.mkdtempSync(path.resolve('build/battle-ai/test-review-'));
  try {
    const format='gen9ou',tape=await capture(format,false,0), row=await fixture(tape);
    const page={project_id:'test',binding_name:'DB',table_name:'matches',offset:0,has_more:false,
      rows:[row],model_projection:{truncated:false,next_offset:null}};
    const use=(reviews,owner=page)=>study({root,revision,reviews,pages:[owner],format});
    await syncPages(root,[page],revision);
    const record=await review(root,revision,row.id);
    assert(record.counts.manualTurns>0 && record.counts.preview===1);
    assert(!record.review.approved && !JSON.stringify(record).includes(row.receipt_hash));
    assert.equal((await use([record.review])).approved,0);
    const mock={...record.review,approved:true,reason:'Synthetic test fixture'};
    await assert.rejects(()=>use([{...mock,reason:''}]),/reason/);
    await assert.rejects(()=>use([mock,mock]),/duplicate/);
    assert.equal((await use([mock])).approved,1);
    assert.equal((await use([mock])).status,'insufficient-disjoint-teams');
    const withdrawn={...page,rows:[]};
    assert.equal((await use([mock],withdrawn)).approved,0);
    await syncPages(root,[withdrawn],revision);
    assert.equal((await use([mock])).approved,0);
    await assert.rejects(()=>review(root,revision,row.id),/Missing/);
    const resubmitted={...page,rows:[{...row,receipt_hash:'b'.repeat(64)}]};
    await syncPages(root,[resubmitted],revision);
    assert.equal((await use([mock],resubmitted)).withdrawnOrStale,1);
    const again=await review(root,revision,row.id);
    assert.notEqual(again.review.reviewKey,mock.reviewKey);
    const mixed=structuredClone(tape);
    for (const game of mixed.games) for (const step of game.steps.slice(1)) if (step[1].length) step[0]=2;
    const assisted=await fixture(mixed);
    await syncPages(root,[{...page,rows:[assisted]}],revision);
    const auto=await review(root,revision,assisted.id);
    assert.equal(auto.counts.manualTurns,0);
    assert.equal(auto.counts.preview,1);
    assert.equal(auto.review,null);
  } finally { fs.rmSync(root,{recursive:true,force:true}); }
});
