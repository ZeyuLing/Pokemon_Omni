'use strict';

// Reconstruct only what this player has seen. No engine object, team-building
// library, end payload, enemy request, or replay snapshot is in this module.
const id = value => (value || '').toLowerCase().replace(/[^a-z0-9]/g,'');
const effect = s => id((s || '').replace(/^(move|ability|item): /,''));
const ident = ref => ref?.replace(/^(p[12])[a-c]:/,'$1:');
const position = ref => (ref?.charCodeAt(2) || 97)-97;
const species = details => details.split(',')[0].replace(/-\*$/,'');
const party = () => ({active:[], seen:[], preview:[], conditions:{}, switches:0, size:6});
const empty = () => ({boosts:{}, moves:[], uses:{}, recent:[], effects:{}, condition:'100/100', last:'', lastTurn:-1});

// A team sheet is public only if the referee actually broadcast |showteam|.
// Do not use defaults from unpack() for stats, EVs, IVs, HP or PP.
function publicSet(p,details) {
  if (!p.sheet) return {};
  const name=species(details), masked=details.split(',')[0].endsWith('-*');
  // A broadcast sheet can identify a form hidden by |poke|, or a crowned
  // form that initially switches in as its base. Never use a nickname,
  // the other side's request or the order of an ambiguous sheet to resolve it.
  const matches=p.sheet.filter(m => id(m.species)===id(name) || m.species.startsWith(name+'-'));
  if (matches.length!==1) return {};
  const {ability,item,moves,nature,teraType,species:shown} = matches[0];
  return {sheet:true,ability,item,moves:moves.slice(),nature,teraType,
    ...(masked ? {details:shown+details.slice(details.split(',')[0].length)} : {})};
}

function scout(view) {
  const sides = {p1:party(),p2:party()}, field = {turn:0,weather:'',terrain:'',trickroom:false,gravity:false};
  const side = ref => sides[ref?.slice(0,2)];
  const find = ref => side(ref)?.active[position(ref)] || side(ref)?.seen.find(m => m.ident === ident(ref));
  let movesThisTurn = false, order = [], disrupted = false;
  for (const line of view.history) {
    const [,event,ref,arg,value,...rest] = line.split('|');
    const p = side(ref), m = find(ref);
    if (event === 'turn') {
      // Only use a fully resolved, unambiguous turn. The next pending request
      // (or an opponent who already clicked) can never supply this evidence.
      field.order = !disrupted && order.length === 2 ? order : [];
      field.turn = +ref;
      movesThisTurn = false;
      order = [];
      disrupted = !!(field.trickroom || field.terrain || (field.weather && field.weather !== 'none') ||
        sides.p1.conditions.tailwind || sides.p2.conditions.tailwind);
      continue;
    }
    if (['switch','drag','replace','detailschange','-formechange','-activate','-item','-enditem',
        '-ability','-endability','-fieldstart','-fieldend','-weather','-transform','-clearallboost',
        '-clearboost','-copyboost','-swapboost','-invertboost','-status','-curestatus'].includes(event) ||
        arg === 'spe' || arg === 'move: Tailwind') disrupted = true;
    if (event === 'teamsize' && p) { p.size = +arg; continue; }
    if (event === 'poke' && p) { p.preview.push(arg); continue; }
    if (event === 'showteam' && p) {
      const {Teams} = require('../reference.cjs');
      const sets = Teams.unpack(line.slice(('|showteam|'+ref+'|').length));
      if (sets) p.sheet = sets.map(s=>({species:s.species,ability:id(s.ability),item:id(s.item),
        moves:s.moves.map(id),nature:s.nature || '',teraType:s.teraType || ''}));
      continue;
    }
    if (event === '-weather' && arg !== '[upkeep]') field.weather = id(ref);
    if (event === '-fieldstart' || event === '-fieldend') {
      const name = effect(ref), started = event === '-fieldstart';
      if (name.endsWith('terrain')) field.terrain = started ? name : '';
      if (name === 'trickroom' || name === 'gravity') field[name] = started;
    }
    const from = [arg,value,...rest].find(x => x?.startsWith('[from] '));
    const of = [arg,value,...rest].find(x => x?.startsWith('[of] '));
    const source = of ? find(of.slice(5)) : m;
    if (source && from?.startsWith('[from] ability: ')) source.ability = effect(from.slice(7));
    if (source && from?.startsWith('[from] item: ') && event !== '-enditem') source.item = effect(from.slice(7));
    if (event === '-clearallboost') {
      for (const s of Object.values(sides)) for (const a of s.active) if (a) a.boosts = {};
    }
    if (event === '-swapsideconditions') {
      [sides.p1.conditions,sides.p2.conditions] = [sides.p2.conditions,sides.p1.conditions];
    }
    if (!p) continue;
    if (event === '-sidestart' || event === '-sideend') {
      const key = effect(arg);
      p.conditions[key] = event === '-sideend' ? 0 : (p.conditions[key] || 0)+1;
      continue;
    }
    if (event === 'switch' || event === 'drag' || event === 'replace') {
      const who = ident(ref), pos = position(ref);
      let mon = p.seen.find(o => o.ident === who &&
        (species(o.details) === species(arg) || o.entry === species(arg)));
      if (!mon) { mon = {...empty(),entry:species(arg),...publicSet(p,arg)}; p.seen.push(mon); }
      if (event === 'replace' && m && m !== mon) {
        // Illusion: the outgoing disguise was not necessarily on this team.
        mon.moves = [...new Set([...mon.moves,...m.moves])];
        p.seen.splice(p.seen.indexOf(m),1);
      }
      const voluntary = event === 'switch' && !movesThisTurn && m && !m.fainted && field.turn > 0;
      if (voluntary) ++p.switches;
      Object.assign(mon,{ident:who,details:arg,condition:value || '100/100',fainted:false,entered:field.turn,
        effects:{},boosts:{},last:'',lastTurn:-1,types:null,recent:[]});
      p.active[pos] = mon;
      continue;
    }
    if (event === '-cureteam') {
      for (const ally of p.seen) if (!ally.fainted) ally.condition = ally.condition.split(' ')[0];
    }
    if (!m) continue;
    switch (event) {
    case 'move':
      movesThisTurn = true; p.switches = 0;
      if (from || m.boosts.spe || m.condition.includes(' par')) disrupted = true;
      if (!disrupted) order.push({ident:m.ident,move:id(arg)});
      m.last = id(arg); m.lastTurn = field.turn;
      m.recent.push(m.last);
      if (m.recent.length > 6) m.recent.shift();
      if (!from) {
        if (!m.moves.includes(m.last)) m.moves.push(m.last);
        m.uses[m.last] = (m.uses[m.last] || 0)+1;
      }
      break;
    case 'swap': {
      const a = position(ref), b = /^\d+$/.test(arg) ? +arg : position(arg);
      [p.active[a],p.active[b]] = [p.active[b],p.active[a]]; break;
    }
    case 'detailschange': m.details = arg; m.types = null; break;
    case '-formechange': m.details = arg + m.details.slice(species(m.details).length); m.types = null; break;
    case '-damage': case '-heal': case '-sethp':
      m.condition = arg;
      if (event === '-sethp' && value && find(value)) find(value).condition = rest[0];
      break;
    case 'faint': m.fainted = true; m.condition = '0 fnt'; break;
    case '-status': m.condition = m.condition.split(' ')[0]+' '+arg; break;
    case '-curestatus': m.condition = m.condition.split(' ')[0]; break;
    case '-item': m.item = id(arg); break;
    case '-enditem':
      if (['leppaberry','mysteryberry'].includes(id(arg))) m.uses = {};
      m.item = '';
      break;
    case '-activate':
      if (arg?.startsWith('ability: ')) m.ability = effect(arg);
      break;
    case '-ability': m.ability = id(arg); break;
    case '-endability': m.ability = ''; break;
    case '-terastallize': m.tera = arg; break;
    case '-boost': case '-unboost': case '-setboost':
      m.boosts[arg] = event === '-setboost' ? +value :
        Math.max(-6,Math.min(6,(m.boosts[arg] || 0)+(event === '-boost' ? 1 : -1)*value));
      break;
    case '-clearboost': m.boosts = {}; break;
    case '-clearnegativeboost': case '-clearpositiveboost':
      for (const k of Object.keys(m.boosts)) if ((m.boosts[k] > 0) === (event === '-clearpositiveboost')) m.boosts[k] = 0;
      break;
    case '-copyboost': if (find(arg)) m.boosts = {...find(arg).boosts}; break;
    case '-invertboost': for (const k of Object.keys(m.boosts)) m.boosts[k] *= -1; break;
    case '-start': case '-end': {
      const start = event === '-start', key = effect(arg);
      if (!start && (key === 'protosynthesis' || key === 'quarkdrive')) {
        for (const k of Object.keys(m.effects)) if (k.startsWith(key)) delete m.effects[k];
      }
      m.effects[key] = start;
      if (key === 'typechange') m.types = start ? value?.split('/') : null;
      break;
    }
    }
  }
  const me = sides[view.side], foe = sides[view.side === 'p1' ? 'p2' : 'p1'];
  return {me,foe,field};
}

// In bring-N formats a preview is a list of possibilities, not confirmation
// that an unseen member was chosen. Stop filling slots once N have appeared.
function opponent(p, width, preview) {
  const candidate = details => ({...empty(),details,...publicSet(p,details),preview:true});
  if (preview) return p.preview.map(candidate);
  const result = Array.from({length:width}, (_,i) => p.active[i] || null);
  for (const mon of p.seen) if (!result.includes(mon)) result.push(mon);
  const missing = p.preview.slice();
  for (const mon of p.seen) {
    // Nicknames are arbitrary and can even be another species' name. Match
    // the public switch-in identity, including forms masked at team preview.
    const entry = id(mon.entry || species(mon.details));
    let at = missing.findIndex(d => id(species(d)) === entry);
    if (at < 0) at = missing.findIndex(d => entry.startsWith(id(species(d))) &&
      (d.split(',')[0].endsWith('-*') || (mon.entry || species(mon.details)).startsWith(species(d)+'-')));
    if (at >= 0) missing.splice(at,1);
  }
  if (p.seen.length < p.size)
    for (const details of missing) result.push(candidate(details));
  return result.slice(0,6);
}
module.exports = {scout, opponent, species, id};
