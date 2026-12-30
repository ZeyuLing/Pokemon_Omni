'use strict';
// This codec lives inside the referee. Only a completed match may leave the
// Worker. No chat, nicknames, paste, referee snapshot or free text in a tape.
const {rules} = require('./menu.cjs');
const {library} = require('./library.cjs');

const stats = ['hp','atk','def','spa','spd','spe'];
const genders = ['','M','F','N'];
const books = new WeakMap();
function lexicon(format) {
  const {dex} = rules(format);
  if (books.has(dex)) return books.get(dex);
  const result = {};
  for (const [kind,table] of Object.entries({species:'Pokedex',items:'Items',abilities:'Abilities',
    moves:'Moves',natures:'Natures',types:'TypeChart'})) {
    const ids = ['',...Object.keys(dex.data[table]).sort()];
    result[kind] = {
      encode(label) {
        if (!label) return 0;
        const data = dex[kind].get(label);
        const key = data.id || data.name.toLowerCase().replace(/[^a-z0-9]/g,'');
        const index = ids.indexOf(key);
        if (!data.exists || index<1) throw Error('Unknown roster entry');
        return index;
      },
      decode(i) {
        if (!i) return '';
        if (!ids[i]) throw Error('Bad roster index');
        return dex[kind].get(ids[i]).name;
      },
    };
  }
  books.set(dex,result);
  return result;
}

// A built-in party needs just its stable pool index. For imports use the
// validated battle sets, never the paste. Indices are versioned by build.
function encodeTeam(format, initial, normalized) {
  const index = library(format).findIndex(t => JSON.stringify(t) === JSON.stringify(initial));
  if (index !== -1) return index;
  const d = lexicon(format);
  return normalized.map(s=>[
    d.species.encode(s.species),d.items.encode(s.item),d.abilities.encode(s.ability),
    d.natures.encode(s.nature),genders.indexOf(s.gender || ''),s.level,s.happiness ?? 255,
    +!!s.shiny,+!!s.gigantamax,s.dynamaxLevel ?? 10,d.types.encode(s.teraType),d.types.encode(s.hpType),
    ...stats.map(k=>s.evs?.[k] ?? 0),...stats.map(k=>s.ivs?.[k] ?? 31),
    ...s.moves.map(m=>d.moves.encode(m)),
  ]);
}

function decodeTeam(format, team) {
  if (Number.isInteger(team)) {
    const party = library(format)[team];
    if (!party) throw Error('Unknown library party');
    return structuredClone(party);
  }
  const d = lexicon(format);
  return team.map(a=>{
    const spread = pos => Object.fromEntries(stats.map((s,i)=>[s,a[pos+i]]));
    return {
      species:d.species.decode(a[0]),item:d.items.decode(a[1]),ability:d.abilities.decode(a[2]),
      nature:d.natures.decode(a[3]),gender:genders[a[4]],level:a[5],happiness:a[6],
      shiny:!!a[7],gigantamax:!!a[8],dynamaxLevel:a[9],teraType:d.types.decode(a[10]),
      hpType:d.types.decode(a[11]),evs:spread(12),ivs:spread(18),moves:a.slice(24).map(i=>d.moves.decode(i)),
    };
  });
}

function encodeAction(view, id) {
  if (!view.actions.length) return [];
  if (view.request.teamPreview) return [...id.slice(5)].map(Number);
  return id.split(', ').map((part,i)=>view.actions[i].options.findIndex(a=>a.id===part)+1);
}

function decodeAction(view, codes) {
  if (!view.actions.length) {
    if (codes.length) throw Error('Unexpected action while waiting');
    return;
  }
  if (view.request.teamPreview) {
    if (codes.some(n=>n<1 || n>6)) throw Error('Unknown preview slot');
    return 'team '+codes.join('');
  }
  if (codes.length!==view.actions.length) throw Error('Missing joint action');
  return codes.map((n,i)=>view.actions[i].options[n-1].id).join(', ');
}

module.exports = {encodeTeam,decodeTeam,encodeAction,decodeAction};
