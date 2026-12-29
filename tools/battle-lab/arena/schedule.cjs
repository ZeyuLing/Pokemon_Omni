'use strict';
const {randomSource} = require('../agents.cjs');
const {validate} = require('../../legality-reference/validate.cjs');
const {library} = require('./library.cjs');
const {rules} = require('./menu.cjs');

function shuffle(rng, array) {
  const a = array.slice();
  for (let i=a.length-1;i>0;--i) {
    const j = Math.floor(rng()*(i+1));
    [a[i],a[j]] = [a[j],a[i]];
  }
  return a;
}

// With an even bank the first n/2 blocks exercise every team. All distinct
// pairs are used before any is repeated. Each pair plays all four seat/team
// assignments with the environment seed held fixed within the block.
function pairings(n,rng) {
  const ring = shuffle(rng,Array.from({length:n},(_,i) => i)), pairs = [];
  if (n%2) ring.push(-1);
  for (let round=0;round<ring.length-1;++round) {
    for (let i=0;i<ring.length/2;++i) {
      const a = ring[i], b = ring[ring.length-1-i];
      if (a >= 0 && b >= 0) pairs.push([a,b]);
    }
    ring.splice(1,0,ring.pop());
  }
  return pairs;
}

// Separate evaluation bank. No full roster (even in a different order) may
// overlap the selection library. Individual legal builds can be shared.
function remixed(format,seed) {
  const r = rules(format), source = library(format), rng = randomSource(seed);
  const key = team => team.map(x => r.dex.species.get(x.species).num).sort((a,b)=>a-b).join('-');
  const entries = [...new Map(source.flat().map(x => [JSON.stringify(x),x])).values()];
  const used = new Set(source.map(key)), bank = [];
  for (let attempt=0;attempt<600 && bank.length<8;++attempt) {
    const chosen = [], species = new Set();
    for (const set of shuffle(rng,entries)) {
      const num = r.dex.species.get(set.species).num;
      if (species.has(num)) continue;
      species.add(num);
      chosen.push(set);
      if (chosen.length === source[0].length) break;
    }
    const id = key(chosen);
    if (used.has(id) || !validate(chosen,format).valid) continue;
    used.add(id);
    bank.push(chosen);
  }
  if (bank.length < 2) throw Error('Not enough disjoint compositions for '+format);
  return bank;
}
module.exports = {pairings,remixed};
