'use strict';
// The pinned simulator also lists community mods that replace the type chart,
// move slots or even the win condition. This suite covers named era formats
// and their regular bring-your-own-team variants, not those game rewrites.
const assert = require('node:assert/strict');
const {validate} = require('../tools/legality-reference/validate.cjs');
const {chooseTeam} = require('../tools/battle-lab/arena/agent.cjs');
const {library} = require('../tools/battle-lab/arena/library.cjs');
const {play,formats} = require('../tools/battle-lab/arena/run.cjs');

const {ids} = require('../tools/battle-lab/arena/formats.cjs');
for (const f of formats) assert(ids.includes(f),f);
let candidates = 0, decisions = 0;
const errors = [];
for (const format of ids) {
  try {
    const pool = library(format);
    assert(pool.length >= 2,format);
    for (const team of pool) {
      const result = validate(team,format);
      assert(result.valid,result.errors.join(', '));
      ++candidates;
    }
    const a = chooseTeam(format,113);
    const b = pool[(a.index+Math.floor(pool.length/2))%pool.length];
    const log = play({format,teams:[a.team,b],seed:[11,31,2,45],maxTurns:400},
      [{name:'expert',seed:39},{name:'hard',seed:27}]);
    assert(log.result.terminated,JSON.stringify(log.result));
    for (const s of log.steps) decisions += Object.keys(s.decisions).length;
    console.log('ok',format,log.result.turn,pool.length);
  } catch (e) {
    console.error('FAIL',format,e.message);
    errors.push(e);
  }
}
if (errors.length) throw new AggregateError(errors,'Format regressions');
console.log(JSON.stringify({formats:ids.length,candidates,decisions,verifiedReplays:ids.length}));
