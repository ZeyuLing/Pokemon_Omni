'use strict';
// Exercise exactly the worker embedded in the single offline HTML file.
// No Node module loader or network API in its context. Feed only committed
// p1 commands and check the data sent back across the UI boundary.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const {gunzipSync} = require('node:zlib');
const {randomSource} = require('../tools/battle-lab/agents.cjs');
const {ids} = require('../tools/battle-lab/arena/formats.cjs');
const {formats} = require('../tools/battle-lab/arena/run.cjs');
const page = fs.readFileSync('build/battle-ai/challenge.html','utf8');
const data = page.split('id="payload">')[1].split('</script>')[0];
const code = gunzipSync(Buffer.from(data,'base64')).toString();
const random = randomSource(19961207);
let pending, message, positions = 0;
const ctx = {
  console,atob,structuredClone,TextEncoder,TextDecoder,
  crypto:{getRandomValues(a) {
    for (let i=0;i<a.length;++i) a[i] = Math.floor(random()*2**32);
    return a;
  }},
  postMessage(value) {
    message = structuredClone(value);
    if (pending) pending(message);
    pending = null;
  },
};
ctx.self = ctx;
vm.runInNewContext(code,ctx,{filename:'offline-worker.js'});
assert.equal(message.kind,'ready');
assert.deepEqual(message.formats.map(f => f[0]),ids);

function send(data) {
  return new Promise((resolve,reject) => {
    const timer = setTimeout(()=>reject(Error('Worker did not answer')),20000);
    pending = result => { clearTimeout(timer);resolve(result); };
    ctx.onmessage({data}).catch(reject);
  });
}
async function main() {
  for (const [token,format] of ids.entries()) {
    const draft = await send({kind:'draft',format,token});
    assert.equal(draft.kind,'draft',format+' '+draft.message);
    assert.equal(draft.token,token);
    assert(draft.roster.length>0 && JSON.parse(draft.raw).length===draft.roster.length);
  }
  const bad = await send({kind:'start',format:'gen9ou',level:2,raw:'[]'});
  assert.equal(bad.kind,'problem');
  for (const format of formats) {
    let state = await send({kind:'start',format,level:2,raw:''});
    assert.equal(state.kind,'position',format+' '+state.message);
    const invalid = await send({kind:'choose',id:'default'});
    assert.equal(invalid.kind,'invalid');
    while (state.kind === 'position') {
      assert.deepEqual(Object.keys(state).sort(),['info','kind','log','notes']);
      assert(!('seed' in state.info || 'opponentPlan' in state.info || 'choices' in state.info));
      assert(!state.log.some(line => /^\|(split|request|inputlog)\|/.test(line)));
      assert(state.info.team.length);
      ++positions;
      state = await send({kind:'choose',id:'assist'});
    }
    assert.equal(state.kind,'end',format+' '+state.message);
    assert.equal(state.result.terminated,true,format);
  }
  console.log('Offline worker verified',ids.length,'drafts,',formats.length,'full matches and',positions,'p1 positions.');
}
main().catch(e => { console.error(e); process.exitCode=1; });
