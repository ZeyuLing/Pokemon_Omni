'use strict';
const fs = require('node:fs');
const path = require('node:path');
const {rules,advertised} = require('./menu.cjs');
const {rosterData} = require('./roster.cjs');
const {encode,VIEW,PARTY} = require('./encode.cjs');
const {library} = require('./library.cjs');
const finalists = {...require('./finalists.cjs'),...require('./finalists-vgc.cjs')};
const seriesFinalists = require('./finalists-bo3.cjs');
const {validate} = require('../../legality-reference/validate.cjs');
const {randomSource} = require('../agents.cjs');

const binary = path.resolve(__dirname,'../../../build/battle-ai/agent.wasm');
let moduleCache;
function runtime() {
  if (!moduleCache) moduleCache = new WebAssembly.Module(fs.readFileSync(binary));
  const api = new WebAssembly.Instance(moduleCache,{}).exports;
  if (api.ai_bytes() !== 2*VIEW || api.ai_party_bytes() !== 2*PARTY) throw Error('AI ABI mismatch. Rebuild agent.wasm');
  return api;
}
function put(api,ptr,array) {
  new Int16Array(api.memory.buffer,ptr,array.length).set(array);
}

function chooseTeam(format,seed,candidates) {
  const {gen,width} = rules(format), api = runtime();
  const teams = candidates || library(format);
  if (!Number.isInteger(seed) || seed<0 || seed>0xffffffff) throw Error('Invalid team seed');
  if (!Array.isArray(teams) || !teams.length || teams.length>16) throw Error('Expected 1–16 legal builds');
  teams.forEach((team,i) => {
    if (candidates && !validate(team,format).valid) throw Error('Illegal candidate '+i+' for '+format);
    put(api,api.ai_pool()+i*api.ai_party_bytes(),rosterData(format,team));
  });
  const index = api.ai_team(teams.length,gen,width,seed);
  if (index < 0) throw Error('No eligible team');
  return {team:structuredClone(teams[index]),index};
}

// Choose from the same static records on a cartridge and the host. Unknown
// tournaments retain the full legal pool. Never narrow a caller's own pool.
function expertPool(format) {
  const pool = library(format);
  // Single-game results are a poor proxy when both sides adjust between
  // games. Only an actual BO3 evaluation may narrow the registration pool.
  const selected = (rules(format).bestOf===3 ? seriesFinalists : finalists)[format];
  return selected ? selected.map(i=>pool[i]) : pool;
}

function chooseOpponent(format,seed,level=2) {
  return chooseTeam(format,seed,level===2 ? expertPool(format) : undefined);
}

// The Wasm instance has no imports. It cannot reach the referee or consult
// the real RNG even indirectly. Its only input is this side's packed record.
function decide(api,view,seed,level=2,inspect,lostRoles=0) {
  if (!view.actions.length) return null;
  const packed = encode(view,level,lostRoles);
  put(api,api.ai_view(),packed);
  let plans, pick = 0, nodes = 0;
  if (view.request.teamPreview) {
    const ptr = api.ai_preview();
    if (!ptr) throw Error('Invalid preview');
    const slots = Array.from(new Uint8Array(api.memory.buffer,ptr,view.actions[0].bring),x => x+1);
    plans = [{id:'team '+slots.join(''),weight:1,score:0}];
  } else {
    if (!api.ai_decide(seed)) throw Error('No joint action: '+JSON.stringify(view.actions));
    nodes = api.ai_nodes();
    pick = api.ai_pick();
    plans = Array.from({length:api.ai_size()},(_,i) => ({
      id:view.actions.map((a,j) => a.options[api.ai_index(i,j)].id).join(', '),
      weight:api.ai_weight(i),score:api.ai_score(i),indices:view.actions.map((_,j) => api.ai_index(i,j)),
    }));
  }
  if (plans.some(p => !advertised(view,p.id))) throw Error('Policy returned an unadvertised action');
  if (inspect) inspect({packed,plans,pick,seed,nodes});
  return {id:plans[pick].id,plans,pick,seed,nodes};
}

function createPolicy(seed,level=2,inspect,lostRoles=0) {
  const api = runtime(), random = randomSource(seed);
  if (![0,1,2].includes(level)) throw Error('Expected difficulty 0, 1 or 2');
  return view => view.actions.length ? decide(api,view,Math.floor(random()*0x100000000),level,inspect,lostRoles) : null;
}

// Per-series memory has no access to the referee or to the opposing team's
// actions. The roster remains fixed, so own preview slots are stable.
function createSeriesPolicy(format,level=2) {
  const {bestOf,width}=rules(format);
  let lostRoles=0, selected=0, side;
  return {
    start(seed,inspect) {
      selected=0;
      const choose=createPolicy(seed,level,inspect,lostRoles);
      return view=>{
        if (format!==view.format || (side && side!==view.side)) throw Error('Series side or format changed');
        side=view.side;
        const decision=choose(view);
        if (decision && view.request?.teamPreview && bestOf>1 && level===2) {
          selected=0;
          for (const [i,n] of [...decision.id.slice(5)].entries())
            selected |= 1 << (Number(n)-1+(i<width?0:6));
        }
        return decision;
      };
    },
    finish(winner) {
      if (winner && winner!==side) lostRoles=selected;
      selected=0;
    },
  };
}
module.exports = {chooseTeam,chooseOpponent,expertPool,createPolicy,createSeriesPolicy,decide,runtime,binary};
