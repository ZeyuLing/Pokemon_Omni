'use strict';
// Development-host fallback for a named ruleset outside the authored pools.
// All outputs go through the same reference team validator. The device only
// needs a small frozen library, not the learnset database or this generator.
const utility = new Set(('recover roost softboiled synthesis slackoff swordsdance dragondance quiverdance '+
  'nastyplot shellsmash calmmind thunderwave willowisp spore stealthrock spikes').split(' '));
const unsafe = new Set(('lastresort belch dreameater snore focuspunch futuresight doomdesire explosion selfdestruct '+
  'fling naturalgift synchronoise terablast burnup poltergeist fakeout firstimpression facade').split(' '));
const abilityValues = ('hugepower purepower protean libero multiscale intimidate goodasgold poisonheal magicguard '+
  'technician levitate adaptability regenerator speedboost unaware sheerforce toughclaws flashfire waterabsorb '+
  'voltabsorb sturdy roughskin ironbarbs guts').split(' ');

function loadout(r,sp,validator,index) {
  const {dex,gen,width} = r, b = sp.baseStats;
  const family = dex.currentMod, letsgo = family === 'gen7letsgo', champions = family.startsWith('champions');
  const set = {species:sp.name,moves:[]};
  const pool = dex.species.getMovePool(sp.id,r.id.includes('nationaldex'));
  const coverage = new Map(), setup = [];
  const physical = b.atk >= b.spa;
  for (const name of pool) {
    const m = dex.moves.get(name);
    if (!m.exists || m.gen > gen || m.isMax || m.isZ || unsafe.has(name) || m.selfdestruct ||
        (m.isNonstandard && !r.id.includes('nationaldex')) || validator.ruleTable.has('-move:'+m.id)) continue;
    if (m.category === 'Status') {
      if (utility.has(name) && !(physical && ['nastyplot','calmmind','quiverdance'].includes(name)) &&
          !(!physical && ['swordsdance','dragondance'].includes(name))) setup.push(name);
      continue;
    }
    if (!m.basePower || m.flags.recharge || m.flags.charge || m.basePower > 150) continue;
    const power = m.multihit ? Math.min(125,3*m.basePower) : m.basePower;
    const stat = m.category === 'Physical' ? b.atk : b.spa;
    const score = (power*(m.accuracy === true ? 1 : m.accuracy/100) +
      (m.priority > 0 ? 30 : 0) + (m.selfSwitch ? 18 : 0) - (m.recoil ? 10 : 0)) *
      stat * (sp.types.includes(m.type) ? 1.55 : 1);
    if (score > (coverage.get(m.type)?.score || 0)) coverage.set(m.type,{name,score});
  }
  const attacks = [...coverage.values()].sort((a,b) => b.score-a.score);
  if (attacks.length < 3) return;
  set.moves = attacks.slice(0,3).map(m => m.name);
  const fourth = width > 1 && pool.has('protect') ? 'protect' : setup.length ? setup[index%setup.length] : attacks[3]?.name;
  if (!fourth) return;
  set.moves.push(fourth);
  if (gen >= 3 && !letsgo) {
    const abilities = Object.values(sp.abilities).filter(a => dex.abilities.get(a).gen <= gen);
    set.ability = abilityValues.find(a => abilities.some(x => dex.abilities.get(x).id === a)) || abilities[0];
  }
  if (gen >= 3) {
    const fast = b.spe >= 80;
    set.nature = physical ? fast ? 'Jolly' : 'Adamant' : fast ? 'Timid' : 'Modest';
    if (!letsgo) set.evs = {[physical?'atk':'spa']:champions?32:252,
      [fast?'spe':'hp']:champions?32:252, [fast?'hp':'spe']:champions?2:4};
  }
  if (gen >= 2 && !letsgo) {
    const allowed = name => {
      const item = dex.items.get(name);
      return item.exists && item.gen <= gen && !item.isNonstandard && !validator.ruleTable.has('-item:'+item.id);
    };
    const items = ['leftovers','lifeorb','focussash','sitrusberry','lumberry','expertbelt','rockyhelmet','airballoon',
      'whiteherb','shucaberry','mentalherb','yacheberry','miracleberry','mintberry','goldberry',
      'quickclaw','brightpowder','mysticwater','magnet'].filter(allowed);
    if (items.length) set.item = items[index%items.length];
    if (set.ability === 'poisonheal' && allowed('toxicorb')) set.item = 'toxicorb';
    if (validator.ruleTable.maxLevel === 5 && gen >= 5) {
      if (!validator.ruleTable.has('itemclause')) set.item = index%3 ? 'eviolite' : 'oranberry';
      else if (index<2) set.item = index ? 'oranberry' : 'eviolite';
    }
  }
  const {maxLevel,maxTotalLevel,pickedTeamSize,maxTeamSize} = validator.ruleTable;
  // A legal preview can have illegal bring-N subsets (e.g. Nintendo Cup).
  // Keep every possible selection within the combined level budget.
  if (maxTotalLevel) set.level = Math.min(maxLevel,Math.floor(maxTotalLevel/(pickedTeamSize || maxTeamSize)));
  else if (maxLevel < 100) set.level = maxLevel;
  if (gen === 9 && !champions) set.teraType = sp.types[0];
  if (!validator.validateSet(structuredClone(set),{})) return set;
}

function supplement(r,validator,existing,eligible = () => true) {
  const names = new Set(existing.map(s => r.dex.species.get(s.species).num)), extra = [];
  const pool = r.dex.species.all().filter(sp => sp.exists && sp.num > 0 && sp.gen <= r.gen &&
    !sp.battleOnly && !sp.isMega && !sp.requiredItem && !sp.requiredItems &&
    (!sp.isNonstandard || (sp.isNonstandard === 'Past' && r.id.includes('nationaldex'))) &&
    !validator.ruleTable.has('-pokemon:'+sp.id) && eligible(sp));
  pool.sort((a,b) => b.bst-a.bst);
  for (const sp of pool) {
    if (names.has(sp.num)) continue;
    if (validator.ruleTable.has('littlecup') && (sp.prevo || !sp.evos.length)) continue;
    const candidate = loadout(r,sp,validator,extra.length);
    if (!candidate) continue;
    names.add(sp.num);
    extra.push(candidate);
    if (extra.length >= 16) break;
  }
  return extra;
}
module.exports = {supplement};
