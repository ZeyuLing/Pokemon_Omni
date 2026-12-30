'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {execFileSync} = require('node:child_process');
const {formats:base} = require('../tools/battle-lab/arena/run.cjs');
const {rules} = require('../tools/battle-lab/arena/menu.cjs');
const singles = Object.keys(require('../tools/battle-lab/arena/finalists-vgc.cjs')).filter(f=>rules(f).bestOf===1);
const formats = [...base,...singles,...Object.keys(require('../tools/battle-lab/arena/finalists-bo3.cjs'))];
const {pack} = require('../tools/battle-lab/arena/pack.cjs');
const {chooseTeam,chooseOpponent,expertPool} = require('../tools/battle-lab/arena/agent.cjs');
const {rosterData} = require('../tools/battle-lab/arena/roster.cjs');

for (const expert of [false,true]) {
  const out = 'build/battle-ai/'+(expert ? 'experts' : 'rosters');
  const source = ['#include <stdio.h>'], code = ['int main(void) {'];
  const expected = [];
  let count = 0;
  fs.mkdirSync(out,{recursive:true});
  for (const format of formats) {
    const chosen = expert ? expertPool(format) : undefined;
    const {manifest,header} = pack(format,chosen), {name,teams} = manifest;
    if (expert) assert.equal(teams.length,3);
    fs.writeFileSync(path.join(out,format+'.h'),header);
    fs.writeFileSync(path.join(out,format+'.json'),JSON.stringify(manifest,null,2)+'\n');
    source.push(header);
    code.push('if (fwrite('+name+',1,sizeof('+name+'),stdout) != '+manifest.bytes+') return 1;');
    for (const team of teams) {
      const data = rosterData(format,team);
      expected.push(Buffer.from(data.buffer));
    }
    for (const seed of [0,42,0xffffffff]) {
      const result = (expert ? chooseOpponent : chooseTeam)(format,seed);
      const selected = result.index;
      assert.deepEqual(teams[selected],result.team);
      code.push('if (omni_ai_roster('+name+', '+name+'_count, '+name+'_gen, '+name+'_width, '+
        seed+'u) != '+selected+') return 2;');
    }
    count += teams.length;
  }
  source.push(...code,'return 0;','}');
  const exe = path.join(out,'verify-rosters');
  fs.writeFileSync(exe+'.c',source.join('\n')+'\n');
  execFileSync(process.env.CLANG || 'clang',['-std=c99','-Wall','-Wextra','-Werror','-pedantic','-Icore/include',
    exe+'.c','core/src/ai_team.c','core/src/ai_damage.c','-o',exe]);
  const bytes = execFileSync(exe);
  assert.deepEqual(bytes,Buffer.concat(expected));
  console.log('Verified',count,'complete trainer builds,',bytes.length,'ROM bytes and',3*formats.length,'native/Wasm picks.');
}
