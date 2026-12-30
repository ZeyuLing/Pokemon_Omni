'use strict';
const {rules,switchCount} = require('./menu.cjs');
const {scout,opponent,species,id} = require('./scout.cjs');

const types = '- Normal Fire Water Electric Grass Ice Fighting Poison Ground Flying Psychic Bug Rock Ghost Dragon Dark Steel Fairy Stellar'.split(' ');
const stats = ['atk','def','spa','spd','spe'];
const weathers = ['','sunnyday','raindance','sandstorm','hail','snow','desolateland','primordialsea'];
const terrains = ['','grassyterrain','electricterrain','psychicterrain','mistyterrain'];
const statuses = ['','brn','par','psn','tox','slp','frz'];
const kinds = ['pass','move','switch','revive','shift'];
const mechanics = {'':0,mega:1,megax:1,megay:1,zmove:2,dynamax:3,terastallize:4,ultra:5};
const number = (a,b) => Math.max(0,a.indexOf(b));
const type = t => number(types,t);
const percent = p => p ? Math.round(p[0]*100/p[1]) : 0;
const boosts = obj => stats.map(k => obj?.[k] || 0);
const pad = (x,n) => {
  if (x.length > n) throw Error('AI record overflow: '+x.length+' > '+n);
  while (x.length < n) x.push(0);
  return x;
};
const MOVE = 24, MON = 35+MOVE*4, PARTY = 10+6*MON, MENU = 1+72*4+4*MOVE, VIEW = 14+2*PARTY+3*MENU;

function moveData(r, name, pp = 1, variant = null, owner = {}) {
  if (!name) return pad([],MOVE);
  const dex = r.dex, base = dex.moves.get(name), special = variant && dex.moves.get(variant.move);
  const move = special?.exists && !(base.category === 'Status' && special.isZ) ? special : base;
  const flags = move.flags || {}, sec = move.secondary || move.secondaries?.[0];
  const bits = [flags.contact,flags.sound,flags.punch,flags.bite,flags.slicing,flags.bullet,flags.powder,flags.reflectable,
    ['allAdjacent','allAdjacentFoes'].includes(move.target),move.target === 'allAdjacent',move.selfSwitch,move.forceSwitch,
    move.breaksProtect,flags.charge,flags.recharge].reduce((a,x,i) => x ? a|(1<<i) : a,0);
  let power = move.basePower || 0;
  if (special && base.category !== 'Status') power = special.basePower > 1 ? special.basePower :
    (special.isZ ? base.zMove?.basePower : base.maxMove?.basePower) || base.basePower;
  if (base.id === 'return' || base.id === 'frustration') power = +(name.match(/\d+$/)?.[0] || 102);
  if (base.id === 'hiddenpower' && !special) power = +(name.match(/\d+$/)?.[0] || (r.gen < 6 ? 70 : 60));
  const hits = Array.isArray(move.multihit) ? owner.ability === 'skilllink' ? move.multihit[1] :
    owner.item === 'loadeddice' ? 4 : Math.round((move.multihit[0]+move.multihit[1]-1)/2) : move.multihit || 1;
  const self = move.target === 'self';
  const curse = move.id === 'curse' && !owner.types?.includes('Ghost');
  const ownBoost = curse ? {atk:1,def:1,spe:-1} : self ? move.boosts : move.self?.boosts || sec?.self?.boosts;
  const foeBoost = self ? undefined : move.boosts || sec?.boosts;
  return [move.num || 0,type(move.type),number(['Status','Physical','Special'],base.category),power,
    move.accuracy === true ? 0 : move.accuracy || 100,move.priority || 0,pp,bits,
    percent(move.heal),percent(move.drain),percent(move.recoil),number(statuses,move.status || sec?.status),
    sec ? sec.chance ?? 100 : 0,hits,...boosts(ownBoost || (move.id === 'maxairstream' ? {spe:1} : move.id === 'maxknuckle' ? {atk:1} : move.id === 'maxooze' ? {spa:1} : undefined)),...boosts(foeBoost)];
}

const guessed = new Map();
// Public, generation-filtered learnset prior. Do not import an opposing build
// even when the simulator happened to use the same authored library as us.
function prior(r, sp) {
  const key = r.id+':'+sp.id;
  if (guessed.has(key)) return guessed.get(key);
  const byType = new Map(), result = [];
  const pool = r.dex.species.getMovePool(sp.id,r.id.includes('nationaldex'));
  const common = new Set(('earthquake icebeam icepunch iciclecrash iceshard knockoff closecombat shadowball '+
    'bulletpunch extremespeed suckerpunch machpunch thunderbolt surf scald uturn voltswitch flamethrower '+
    'fakeout rockslide stoneedge hydropump dracometeor psyshock psychic gigadrain ironhead playrough').split(' '));
  for (const name of pool) {
    const m = r.dex.moves.get(name);
    if (!m.exists || m.gen > r.gen || ['snore','dreameater','belch','focuspunch','gigaimpact','lastresort','synchronoise','burnup','steelbeam','mistyexplosion','outrage','thrash','petaldance','recharge','razorwind','hyperbeam','fling','naturalgift','futuresight'].includes(name) || m.category === 'Status' || m.isZ || m.isMax || !m.basePower ||
        m.selfdestruct || m.flags.charge || m.flags.recharge || m.id === 'hiddenpower' || m.basePower > 150) continue;
    const atk = sp.baseStats[m.category === 'Physical' ? 'atk' : 'spa'];
    const power = m.multihit ? Math.min(125,m.basePower*3) : m.basePower;
    const rating = (power*(m.accuracy === true ? 1 : m.accuracy/100)+(common.has(name) ? 25 : 0)+
      (m.priority > 0 ? 32 : 0)-(m.recoil ? 12 : 0)) * (atk+50) * (sp.types.includes(m.type) ? 1.75 : 1);
    if (!byType.has(m.type) || byType.get(m.type).rating < rating) byType.set(m.type,{name,rating});
  }
  for (const x of [...byType.values()].sort((a,b) => b.rating-a.rating)) result.push(x.name);
  // Account for public signature roles before generic coverage. Do not
  // condition the predicted moves on unrevealed opposing team choices.
  const role = {
    scizor:['bulletpunch','uturn','superpower'], metagross:['meteormash','icepunch','earthquake'],
    breloom:['machpunch','bulletseed'], blissey:['seismictoss','softboiled','icebeam'],
    chansey:['seismictoss','softboiled','thunderwave'], machamp:['dynamicpunch','icepunch'],
    snorlax:['bodyslam','earthquake','rest'], starmie:['surf','icebeam','thunderbolt','recover'],
    tyranitar:['crunch','stoneedge','earthquake'], infernape:['closecombat','flareblitz','uturn'],
    landorustherian:['earthquake','uturn','stoneedge'], garchomp:['earthquake','dragonclaw'],
    dragonite:['extremespeed','earthquake','icespinner'], gyarados:['waterfall','earthquake'],
    kingambit:['kowtowcleave','suckerpunch','ironhead'], dragapult:['shadowball','dracometeor','uturn'],
    rillaboom:['grassyglide','woodhammer','uturn'], incineroar:['fakeout','flareblitz','knockoff'],
    urshifurapidstrike:['surgingstrikes','closecombat','aquajet'], whimsicott:['moonblast','tailwind'],
    gholdengo:['makeitrain','shadowball'], greattusk:['headlongrush','closecombat','knockoff','rapidspin'],
    heatran:['magmastorm','earthpower'], gengar:['shadowball','sludgebomb','focusblast'],
    ironvaliant:['moonblast','closecombat','thunderbolt'], gliscor:['earthquake','knockoff','protect'],
    azumarill:['aquajet','playrough','waterfall'], zapdos:['thunderbolt','heatwave','hurricane'],
  }[sp.id] || [];
  if (r.width > 1) role.splice(3,0,'protect');
  for (const name of role.reverse()) {
    if (!pool.has(name) || r.dex.moves.get(name).gen > r.gen) continue;
    if (result.includes(name)) result.splice(result.indexOf(name),1);
    result.unshift(name);
  }
  guessed.set(key,result);
  return result;
}
// Some reference mods assign the same numeric ID to several Ruin
// abilities. Separate them here so the C core never confuses their effects.
function abilityCode(dex,name) {
  const canonical = {tabletsofruin:284,swordofruin:285,vesselofruin:286,beadsofruin:287};
  return canonical[id(name)] || (name ? dex.abilities.get(name).num : 0);
}
function likelyAbility(sp) {
  const list = Object.values(sp.abilities).map(id);
  for (const a of ['hugepower','purepower','levitate','waterabsorb','flashfire','voltabsorb','sapsipper',
    'technician','multiscale','regenerator','poisonheal','sturdy','unaware','magicguard','roughskin',
    'intimidate','prankster','swiftswim','chlorophyll','sandrush','infiltrator','guts','sheerforce'])
    if (list.includes(a)) return a;
  return list[0] || '';
}

function estimate(sp,level,gen,nature) {
  const b = sp.baseStats, bulky = b.spe < 75;
  const value = (k,invest) => Math.floor((2*b[k]+(gen < 3 ? 93 : invest ? 94 : 32))*level/100) +
    (k === 'hp' ? level+10 : 5);
  const result = stats.map(k => value(k,k === 'spe' ? !bulky : k === (b.atk >= b.spa ? 'atk' : 'spa')));
  if (gen >= 3 && nature?.exists) {
    for (const [i,k] of stats.entries()) {
      if (k===nature.plus) result[i] = Math.floor(result[i]*1.1);
      if (k===nature.minus) result[i] = Math.floor(result[i]*0.9);
    }
  } else if (gen >= 3) {
    const i = bulky ? b.atk >= b.spa ? 0 : 2 : 4;
    result[i] = Math.floor(result[i]*1.1);
  }
  return {max:sp.id === 'shedinja' ? 1 : value('hp',bulky),stats:result};
}

// A faster or slower ordinary hit is evidence about effective Speed, not
// proof of a particular item. Keep ties possible and never fabricate a lock.
function refineSpeed(r,field,own,seen,guess) {
  if (r.width !== 1 || field.order?.length !== 2 || !seen || !own.stats || own.item === 'choicescarf' ||
      seen.item === 'choicescarf' || own.condition.includes(' par') || seen.condition.includes(' par')) return;
  const [a,b] = field.order, first = a.ident === seen.ident && b.ident === own.ident;
  if (!first && !(b.ident === seen.ident && a.ident === own.ident)) return;
  for (const {move} of field.order) {
    const x = r.dex.moves.get(move);
    if (!x.exists || x.category === 'Status' || x.priority || x.type === 'Flying' || x.drain ||
        x.flags.charge || x.isZ || x.isMax || move === 'grassyglide') return;
  }
  const speed = own.stats.spe;
  if (guess.stats[4] < speed && first) guess.stats[4] = speed+1;
  if (guess.stats[4] > speed && !first) guess.stats[4] = Math.max(1,speed-1);
}
function transform(dex,sp,item,level,actual,active) {
  if (!active?.canMegaEvo && !active?.canUltraBurst) return Array(8).fill(0);
  const stone = dex.items.get(item).megaStone;
  const name = active.canUltraBurst ? 'Necrozma-Ultra' : typeof stone === 'string' ? stone :
    stone?.[sp.name] || (sp.id === 'rayquaza' ? 'Rayquaza-Mega' : '');
  const alt = dex.species.get(name);
  if (!alt.exists) return Array(8).fill(0);
  return [...stats.map((k,i) => actual[i]+Math.floor((alt.baseStats[k]-sp.baseStats[k])*2*level/100)),
    type(alt.types[0]),type(alt.types[1]),abilityCode(dex,alt.abilities[0])];
}

function encodeMon(r, seen, own, active, turn, onField, evidence) {
  if (!own && !seen) return pad([],MON);
  const {dex,gen} = r, details = own?.details || seen.details, sp = dex.species.get(species(details));
  if (!sp.exists) throw Error('Unknown species in observation: '+details);
  const level = +(details.match(/, L(\d+)/)?.[1] || 100);
  const guess = estimate(sp,level,gen,seen?.nature && dex.natures.get(seen.nature));
  if (evidence && onField) refineSpeed(r,evidence.field,evidence.own,seen,guess);
  const condition = own?.condition || seen.condition;
  const [hpText,status] = condition.split(' '), [n,d] = hpText.split('/').map(Number);
  const effects = onField ? seen?.effects || {} : {};
  const max = own ? d || guess.max : guess.max*(effects.dynamax ? 2 : 1);
  const hp = own ? n : n ? Math.max(1,Math.round(max*n/(d || 100))) : 0;
  const ability = gen < 3 || dex.currentMod === 'gen7letsgo' ? '' :
    (own?.ability ?? seen?.ability ?? own?.baseAbility ?? likelyAbility(sp));
  const item = gen < 2 ? '' : (own?.item ?? seen?.item ?? '');
  const stat = own?.stats ? stats.map(k => own.stats[k]) : guess.stats;
  for (const [i,k] of stats.entries()) {
    if (effects['protosynthesis'+k] || effects['quarkdrive'+k])
      stat[i] = Math.floor(stat[i]*(k === 'spe' ? 1.5 : 1.3));
  }
  const typing = (onField && seen?.types) || sp.types;
  const last = onField ? seen?.last : '';
  const lastId = dex.moves.get(last || '').num || 0;
  const recent = seen?.recent || [];
  const stalled = onField && recent.length >= 3 &&
    (recent.slice(-3).every(x => x === last) ||
      (recent.length >= 4 && recent.slice(-4).every(x => dex.moves.get(x).category === 'Status')));
  const vol = [effects.substitute,effects.leechseed,effects.taunt,effects.confusion,effects.dynamax,
    onField && !last && turn <= (seen?.entered ?? -5)+1,
    last && seen.lastTurn === turn-1 && ['protect','detect','spikyshield','kingsshield','banefulbunker','maxguard'].includes(last),
    last && ['choiceband','choicespecs','choicescarf'].includes(item) && !effects.dynamax,
    effects.smackdown || effects.ingrain,sp.id.endsWith('busted'),effects.transform,
    own || seen?.ability !== undefined,seen?.ability === '',own ? !item : seen?.item === '',stalled];
  const flags = vol.reduce((a,x,i) => x ? a|(1<<i) : a,0);
  let moves, known = 0;
  if (own) {
    const user = {item,ability,types:typing};
    moves = active ? active.moves.map((x,i) => {
      const name = x.id === 'hiddenpower' ? id(x.move) : x.id;
      const maxMove = !active.canDynamax && active.maxMoves?.maxMoves[i];
      const canUse = !x.disabled || active.canZMove?.[i] ||
        (active.maxMoves?.maxMoves[i] && !active.maxMoves.maxMoves[i].disabled);
      return moveData(r,name,canUse ? x.pp ?? 1 : 0,maxMove,user);
    }) : own.moves.map((name,i) => moveData(r,name,own.movePP?.[i] ?? 1,null,user));
  } else {
    const shown = seen.moves.filter(name => dex.moves.get(name).exists && !dex.moves.get(name).isZ &&
      !dex.moves.get(name).isMax).slice(-4);
    const struggle = last === 'struggle' && recent.at(-2) === last;
    const possible = struggle ? ['struggle'] : shown.filter(n => n !== 'struggle');
    known = (1 << possible.length)-1;
    if (!struggle && !seen.sheet) {
      for (const name of prior(r,sp)) if (possible.length < 4 && !possible.includes(name)) possible.push(name);
    }
    moves = possible.map(name => {
      // An upper bound from public uses. Sleep Talk and other called moves
      // never consume the called move's PP. Do not query actual enemy PP.
      const x = dex.moves.get(name), used = seen.uses[name] || 0;
      const bound = x.noPPBoosts ? x.pp : Math.floor(x.pp*8/5);
      return moveData(r,name,name === 'struggle' || used < bound ? 1 : 0,null,{ability,item,types:typing});
    });
  }
  const b = onField ? seen?.boosts : {};
  const out = [sp.num,level,hp,max,...stat,type(typing[0]),type(typing[1]),
    abilityCode(dex,ability),item ? dex.items.get(item).num : 0,
    ...boosts(b),b?.accuracy || 0,b?.evasion || 0,number(statuses,status),flags,
    type(own?.terastallized || seen?.tera),type(own?.teraType || seen?.teraType),sp.weighthg || 0,lastId,known,
    ...transform(dex,sp,item,level,stat,active),...moves.flat()];
  return pad(out,MON);
}
function partyData(p,mons,remaining) {
  const c = p.conditions;
  return pad([c.stealthrock || 0,c.spikes || 0,c.toxicspikes || 0,c.stickyweb || 0,c.reflect || 0,
    c.lightscreen || 0,c.auroraveil || 0,c.tailwind || 0,remaining,p.switches,...mons.flat()],PARTY);
}
function menuData(r,request,action,i) {
  if (!action?.options) return pad([],MENU);
  const opts = action.options.flatMap(o => [kinds.indexOf(o.kind),o.slot || 0,o.target || 0,mechanics[o.mechanic || '']]);
  const data = pad([action.options.length,...opts],1+4*72), a = request.active?.[i];
  if (a) for (const [j,x] of a.moves.entries()) {
    const alt = a.canZMove?.[j] || a.maxMoves?.maxMoves[j];
    data.push(...moveData(r,alt && x.id,x.pp ?? 1,alt,request.side.pokemon[i]));
  }
  return pad(data,MENU);
}
function record(values, length) {
  if (values.length !== length || values.some(v => !Number.isInteger(v) || v < -32768 || v > 32767))
    throw Error('Invalid public AI observation ('+values.length+'/'+length+'), invalid values: '+
      values.map((v,i) => !Number.isInteger(v) || v < -32768 || v > 32767 ? i+'='+v : '').filter(Boolean).join(','));
  return Int16Array.from(values);
}
function encode(view, level = 2, lostRoles = 0) {
  const {request,actions,turn} = view, r = rules(view.format), {me,foe,field} = scout(view);
  const preview = !!request.teamPreview, team = request.side.pokemon;
  const us = team.map((mon,i) => encodeMon(r,me.seen.find(m => m.ident === mon.ident),mon,
    request.active?.[i],turn,!preview && i < r.width));
  const them = opponent(foe,r.width,preview).map((mon,i) => encodeMon(r,mon,null,null,turn,!preview && i < r.width,
    {field,own:team[0]}));
  const data = [r.gen,r.width,number(weathers,field.weather),number(terrains,field.terrain),
    +field.trickroom,+field.gravity,turn,+!!request.forceSwitch,switchCount(request),+r.sleepClause,level,
    request.maxChosenTeamSize || team.length,...partyData(me,us,us.filter(m => m[2]).length),
    ...partyData(foe,them,Math.max(0,foe.size-foe.seen.filter(m => m.fainted).length))];
  for (let i=0; i<3; ++i) data.push(...menuData(r,request,actions[i],i));
  data.push(preview ? r.maxTotalLevel : 0,preview && r.bestOf>1 && level===2 ? lostRoles : 0);
  return record(data,VIEW);
}

module.exports = {encode,types,VIEW,PARTY,MON,MOVE,record,partyData,encodeMon};
