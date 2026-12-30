'use strict';
// Capture real player observations at different phases. The cartridge gets
// the packed public view and a policy seed, never a battle snapshot.
const fs = require('node:fs');
const {play} = require('./run.cjs');
const {ids} = require('./formats.cjs');
const {library} = require('./library.cjs');
const {chooseOpponent,expertPool,runtime} = require('./agent.cjs');
const {rosterData} = require('./roster.cjs');
const {VIEW} = require('./encode.cjs');
const {rules} = require('./menu.cjs');
const samples = [], report = [];
const output = 'build/battle-ai/';
function add(label,kind,input,seed,expected,nodes=0,signature=0) {
  const record = Buffer.alloc(20+input.byteLength);
  record.writeUInt32LE(seed);
  record.writeUInt32LE(kind,4);
  record.writeUInt32LE(expected,8);
  record.writeUInt32LE(nodes,12);
  record.writeUInt32LE(signature,16);
  Buffer.from(input.buffer,input.byteOffset,input.byteLength).copy(record,20);
  samples.push(record,Buffer.alloc((4-record.length%4)%4));
  report.push({label,kind,expected,nodes,signature,bytes:record.length,
    width:input[kind===3 ? 2 : 1],poolSize:kind===3 ? input[0] : undefined});
}
const pack = values => values.reduce((a,x,i) => a+x*2**(i*8),0);
for (const [index,format] of ids.entries()) {
  const pool = library(format), r = rules(format), live = [], forced = [], preview = [];
  {
    const teams = expertPool(format);
    const records = teams.map(team => rosterData(format,team));
    const data = Int16Array.from([records.length,r.gen,r.width,0,...records.flatMap(m => [...m])]);
    add(format+' roster',3,data,55,chooseOpponent(format,55).index);
  }
  play({format,teams:[pool[0],pool[Math.floor(pool.length/2)]],seed:[11,23,43,index+1],maxTurns:1000},
    [{name:'expert',seed:77},{name:'expert',seed:131}],{replay:false,inspect(d) {
      if (d.packed.length !== VIEW) throw Error('bad record');
      if (!d.nodes) preview.push(d);
      else if (d.packed[7]) forced.push(d);
      else live.push(d);
    }});
  if (preview.length) {
    const d = preview[0];
    const digits = d.plans[0].id.slice(5);
    add(format+' preview',2,d.packed,d.seed,+digits);
    if (r.bestOf>1) {
      const api=runtime(), next=d.packed.slice();
      for (const [i,n] of [...digits].entries()) next[VIEW-1] |= 1 << (Number(n)-1+(i<r.width?0:6));
      new Int16Array(api.memory.buffer,api.ai_view(),VIEW).set(next);
      const ptr=api.ai_preview();
      if (!ptr) throw Error('Invalid second preview');
      const order=[...new Uint8Array(api.memory.buffer,ptr,digits.length)].map(k=>k+1).join('');
      add(format+' after loss',2,next,d.seed,+order);
    }
  }
  const phases = [['first',live[0]],['middle',live[Math.floor(live.length/2)]],['last',live.at(-1)]];
  const remaining = live.filter(d => !phases.some(([,p]) => p === d));
  const largest = remaining.sort((a,b) => b.nodes-a.nodes)[0];
  const sampled = new Set();
  for (const [phase,d] of [...phases,['largest',largest],['forced',forced[0]]]) {
    if (!d || sampled.has(d)) continue;
    sampled.add(d);
    const choice = d.plans[d.pick];
    // Compare by indices, not presentation text. Recover indices from the
    // public plan using the Wasm bridge that sampled it.
    const values = [d.pick,d.plans.length,...d.plans.flatMap(p => [p.score,p.weight,...p.indices])];
    const signature = values.reduce((h,x) => (Math.imul(h,31)+x)>>>0,0);
    add(format+' '+phase,1,d.packed,d.seed,pack(choice.indices),d.nodes,signature);
  }
}
const count = Buffer.alloc(4);
count.writeUInt32LE(report.length);
fs.writeFileSync(output+'cases.bin',Buffer.concat([count,...samples]));
fs.writeFileSync(output+'cases.json',JSON.stringify(report,null,2));
console.log('Captured',report.length,'decision records.');
