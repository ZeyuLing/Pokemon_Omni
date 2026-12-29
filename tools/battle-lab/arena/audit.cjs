#!/usr/bin/env node
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {gunzipSync} = require('node:zlib');
const {createHash} = require('node:crypto');
const {play} = require('./run.cjs');
const {library} = require('./library.cjs');
const {rules} = require('./menu.cjs');
const {binary} = require('./agent.cjs');
const {summarize} = require('../evaluate.cjs');
const hash = file => createHash('sha256').update(fs.readFileSync(file)).digest('hex');

// Recompute each policy from scratch in the opposite order. Reconstruct
// scores from the resulting games, without trusting recorded winner counts.
function audit(dir) {
  const file = name => path.join(dir,name);
  const read = name => JSON.parse(fs.readFileSync(file(name),'utf8'));
  const manifest = read('manifest.json'), report = read('report.json');
  assert.equal(hash(binary),manifest.wasm,'Rebuild the benchmark version of the policy first');
  for (const [name,sha] of Object.entries(manifest.sha256)) {
    const src = path.resolve(__dirname,name);
    assert(src.startsWith(path.resolve(__dirname,'../../..')+path.sep));
    assert.equal(hash(src),sha,'Changed benchmark dependency '+name);
  }
  const games = [], byFormat = {}, replayHashes = {}, retryReasons = {};
  let decisions = 0, rejected = 0, maxNodes = 0, longest = 0, over300 = 0;
  for (const format of manifest.selected) {
    const {dex} = rules(format);
    const key = team => team.map(m => dex.species.get(m.species).num).sort((a,b) => a-b).join('-');
    const original = new Set(library(format).map(key)), compositions = new Set();
    const zip = file(format+'.json.gz');
    const logs = JSON.parse(gunzipSync(fs.readFileSync(zip)));
    assert.equal(logs.length,manifest.blocks*4);
    replayHashes[format] = hash(zip);
    for (const [i,log] of logs.entries()) {
      const game = report.games[games.length], leg = i%4, seat = leg%2;
      assert.equal(game.format,format);
      assert.equal(game.block,Math.floor(games.length/4));
      assert.equal(game.leg,leg);
      assert.equal(game.candidateSide,'p'+(seat+1));
      const first = logs[i-leg];
      assert.equal(log.config.format,format);
      assert.deepEqual(log.config.seed,first.config.seed);
      assert.equal(log.agents[seat].name,'expert');
      assert.equal(log.agents[1-seat].name,manifest.baseline);
      for (const side of [0,1]) {
        const team = log.config.teams[side];
        const expected = first.config.teams[side^seat^(leg>>1)];
        assert.deepEqual(team,expected);
        assert.deepEqual(log.agents[side],first.agents[side^seat]);
        if (manifest.bank === 'remix') assert(!original.has(key(team)),'Overlapping test composition');
        compositions.add(key(team));
      }
      const again = play(log.config,log.agents,{reverse:true,replay:false});
      assert.deepEqual(again.steps,log.steps);
      assert.deepEqual(again.result,log.result);
      assert.deepEqual(again.finalObservations,log.finalObservations);
      assert.deepEqual(again.result,game.result);
      longest = Math.max(longest,again.result.turn);
      if (again.result.turn > 300) ++over300;
      for (const step of again.steps) {
        for (const action of Object.values(step.decisions)) {
          ++decisions;
          maxNodes = Math.max(maxNodes,action.nodes || 0);
        }
        for (const [who,ok] of Object.entries(step.accepted)) {
          if (ok) continue;
          ++rejected;
          const reason = /trapped/i.test(step.errors[who]) ? 'trapped' : 'other';
          retryReasons[reason] = (retryReasons[reason] || 0)+1;
        }
      }
      games.push({...game,result:again.result});
    }
    const summary = summarize(games.filter(g => g.format === format));
    assert.deepEqual(summary,report.byFormat[format]);
    byFormat[format] = {...summary,compositions:compositions.size};
    console.log(format,logs.length,'verified');
  }
  assert.deepEqual(summarize(games),report.summary);
  assert.equal(report.rejected,rejected);
  assert.deepEqual(report.retryReasons,retryReasons);
  assert.equal(report.decisions,decisions);
  assert.equal(report.maxNodes,maxNodes);
  const result = {manifest,summary:report.summary,byFormat,decisions,maxNodes,rejected,retryReasons,
    longest,over300,replayHashes,reportSha256:hash(file('report.json')),reverseOrderVerified:games.length};
  fs.writeFileSync(file('audit.json'),JSON.stringify(result,null,2)+'\n');
  console.log(JSON.stringify({dir,verified:games.length,decisions,rejected,longest,over300}));
}
if (require.main === module) audit(process.argv[2]);
