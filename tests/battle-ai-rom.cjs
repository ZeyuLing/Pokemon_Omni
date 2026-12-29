'use strict';
const fs = require('node:fs'), path = require('node:path'), assert = require('node:assert/strict');
const {createHash} = require('node:crypto');
const out = 'build/battle-ai/';
const dir = path.resolve('.cache/toolchains/mgba-wasm/dist/mgba');
if (!fs.existsSync(path.join(dir,'mgba.cjs'))) fs.copyFileSync(path.join(dir,'mgba.js'),path.join(dir,'mgba.cjs'));
const create = require(path.join(dir,'mgba.cjs'));

async function main() {
  const m = await create({wasmBinary:fs.readFileSync(path.join(dir,'mgba.wasm'))});
  m._mgbawasm_init();
  m._mgbawasm_set_log_level(0);
  const rom = fs.readFileSync(out+'ai-test.gba'), ptr = m._malloc(rom.length);
  m.HEAPU8.set(rom,ptr);
  assert(m._mgbawasm_load(ptr,rom.length,0,0,0,0,1));
  m._free(ptr);
  const records = JSON.parse(fs.readFileSync(out+'cases.json'));
  assert(24+8*records.length<=32768,'Results must fit the SRAM window');
  const formats = new Set(records.filter(r=>r.kind===3).map(r=>r.label.split(' ')[0]));
  assert.deepEqual(new Set(records.filter(r=>r.kind===1).map(r=>r.label.split(' ')[0])),formats);
  let saved;
  try {
    for (let frame=0;frame<Math.max(16000,records.length*65);++frame) {
      m._mgbawasm_run_frame();
      if (frame%30) continue;
      const size = m._mgbawasm_sram_save(), address = m._mgbawasm_sram_ptr();
      saved = Buffer.from(m.HEAPU8.slice(address,address+size));
      if (size && saved.readUInt32LE(0) === 0x41494f4b) break;
    }
    assert.equal(saved.readUInt32LE(0),0x41494f4b,'Cartridge did not finish');
    assert.equal(saved.readUInt32LE(4),records.length);
    const groups = {};
    for (const [i,item] of records.entries()) {
      const cycles = saved.readUInt32LE(16+8*i);
      assert.equal(saved.readUInt32LE(20+8*i),item.expected,item.label);
      assert(cycles > 0);
      const category = item.kind === 3 ? 'roster' : item.kind === 2 ? 'preview' :
        item.label.includes('forced') ? 'replacement' : ['','singles','doubles','triples'][item.width];
      item.ms = cycles*1000/16777216;
      (groups[category] ||= []).push(item.ms);
    }
    assert.equal(saved.readUInt32LE(8),0,'ARM policy or node count differs from Wasm');
    assert.equal(saved.readUInt32LE(16+8*records.length),1,'Opening commitment/turn integration failed');
    const openingStackBytes = saved.readUInt32LE(20+8*records.length);
    const summary = {};
    for (const [key,ms] of Object.entries(groups)) {
      ms.sort((a,b) => a-b);
      summary[key] = {n:ms.length,median:ms[Math.floor(ms.length/2)],p95:ms[Math.ceil(ms.length*.95)-1],max:ms.at(-1)};
    }
    const report = {openingStackBytes,emulator:'@wasm-gaming/mgba-wasm@0.1.1',count:records.length,formats:formats.size,
      romSha256:createHash('sha256').update(rom).digest('hex'),stackBytes:saved.readUInt32LE(12),summary};
    console.log(report);
    fs.writeFileSync(out+'timing.json',JSON.stringify({...report,records},null,2));
    assert(report.stackBytes < 16384 && openingStackBytes < 16384);
    assert(summary.singles.n >= 24 && summary.singles.p95 <= 300);
    assert(summary.doubles.n >= 24 && summary.doubles.p95 <= 800);
  } finally { m._mgbawasm_unload(); }
}
main().catch(e => { console.error(e); process.exitCode=1; });
