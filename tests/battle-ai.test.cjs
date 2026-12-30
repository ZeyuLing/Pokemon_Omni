'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const {Dex} = require('../tools/battle-lab/reference.cjs');
const {BattleEnvironment,digest} = require('../tools/battle-lab/environment.cjs');
const {validate} = require('../tools/legality-reference/validate.cjs');
const {teams} = require('../tools/battle-lab/fixtures.cjs');
const {chooseTeam,createPolicy,runtime,binary,decide} = require('../tools/battle-lab/arena/agent.cjs');
const {formats,play} = require('../tools/battle-lab/arena/run.cjs');
const {library} = require('../tools/battle-lab/arena/library.cjs');
const {rules,menus,advertised} = require('../tools/battle-lab/arena/menu.cjs');
const {scout} = require('../tools/battle-lab/arena/scout.cjs');
const {encode,types,PARTY,MON} = require('../tools/battle-lab/arena/encode.cjs');
const seed = [10,20,30,40];
const mon = (species,ability,moves,item='') => ({species,ability,moves,item,level:100,evs:{hp:4,atk:252,spe:252}});
const config = (teams,format='gen4ou') => ({teams,format,seed,arena:true});
test('masked previews and later formes never infer species from an opponent nickname', () => {
  const {opponent} = require('../tools/battle-lab/arena/scout.cjs');
  for (const name of ['Urshifu','PRIVATE','Whimsicott']) {
    const {foe} = scout({side:'p2',history:[
      '|poke|p1|Whimsicott, L50|','|poke|p1|Urshifu-*, L50|','|poke|p1|Zacian, L50|',
      '|switch|p1a: '+name+'|Urshifu-Rapid-Strike, L50|100/100',
      '|switch|p1b: X|Zacian, L50|100/100','|detailschange|p1b: X|Zacian-Crowned, L50',
    ]});
    assert.deepEqual(opponent(foe,2,false).map(x=>x.details),
      ['Urshifu-Rapid-Strike, L50','Zacian-Crowned, L50','Whimsicott, L50']);
  }
});
test('preflight resolves inherited clauses and respects open team sheet rules', () => {
  const {briefing} = require('../tools/battle-lab/arena/menu.cjs');
  const p = rules('gen9championsvgc2026regmabo3').profile;
  assert(Object.isFrozen(p));
  assert.deepEqual([p.width,p.bring,p.bestOf,p.itemClause,p.sheets,p.fixed],[2,4,3,true,'open',50]);
  assert.equal(rules('gen9championsvgc2026regma').sheets,'optional');
  assert.equal(rules('gen9vgc2025regi').restricted,2);
  assert.match(briefing(p).join(' '),/三局两胜.*公开队表/);
  assert.equal(rules('gen9ou').sleepMovesBanned,true);
  assert.equal(rules('gen8ou').dynamaxBanned,true);
  assert.equal(rules('gen9nationaldex').teraBanned,true);
});

test('only an unambiguous broadcast team sheet can resolve a masked preview form', () => {
  const {opponent}=require('../tools/battle-lab/arena/scout.cjs');
  const preview=['Urshifu-*, L50, M'];
  const rapid={species:'Urshifu-Rapid-Strike',moves:['surgingstrikes'],item:'choicescarf'};
  const other={species:'Urshifu',moves:['wickedblow'],item:'focussash'};
  for (const sheet of [undefined,[rapid,other]]) {
    const [unknown]=opponent({preview,sheet},2,true);
    assert.equal(unknown.details,preview[0]);
    assert(!unknown.sheet && !unknown.item);
  }
  const [known]=opponent({preview,sheet:[rapid]},2,true);
  assert.equal(known.details,'Urshifu-Rapid-Strike, L50, M');
  assert.equal(known.item,rapid.item);
  assert.deepEqual(known.moves,rapid.moves);
  for (const format of require('../tools/battle-lab/arena/formats.cjs').ids.filter(f=>rules(f).sheets==='open')) {
    for (const team of library(format)) {
      const battle=new BattleEnvironment(config([team,team],format));
      try {
        const {foe}=scout(battle.observe('p1'));
        const shown=opponent(foe,2,true);
        assert.equal(shown.length,team.length);
        assert(shown.every(m=>m.sheet && m.moves.length),format);
      } finally { battle.close(); }
    }
  }
});

test('archived regulations change team legality, item choices and disclosed information', () => {
  const {briefing} = require('../tools/battle-lab/arena/menu.cjs');
  const f='gen9vgc2024regf', g='gen9vgc2024regg', h='gen9vgc2025regh',
    i='gen9vgc2025regi', j='gen9vgc2025regj';
  // Control for roster and moves while changing only the regulation.
  const single=library(g)[0], dual=library(i)[0];
  assert(validate(single,g).valid && !validate(single,f).valid);
  assert(validate(dual,i).valid && !validate(dual,g).valid);
  const ordinary=library(f).find(t=>t.some(m=>m.species==='fluttermane'));
  assert(validate(ordinary,f).valid && !validate(ordinary,h).valid);
  assert(rules(h).paradoxBanned && rules(h).subLegendaryBanned && rules(h).restrictedBanned);
  const mythical=structuredClone(dual);
  mythical[0]=mon('Mew','Synchronize',['Psychic']);
  assert(validate(mythical,j).valid && !validate(mythical,i).valid);
  mythical[2]=dual[0];
  assert(!validate(mythical,j).valid);
  assert.match(briefing(rules(j)).join(' '),/最多 2 只（含幻之宝可梦）/);
  assert.equal(rules(j).sheets,'closed');
  for (const fmt of [f,g,h,i,j,'gen9vgc2026regf','gen9vgc2026regi']) {
    assert.equal(rules(fmt).bestOf,1);
    const p=rules(fmt+'bo3');
    assert.deepEqual([p.width,p.bring,p.fixed,p.sheets,p.bestOf],[2,4,50,'open',3]);
    const t=structuredClone(library(fmt)[0]);
    t[1].item=t[0].item;
    assert(!validate(t,fmt).valid);
  }
  const withSand=library('gen3ou').find(t=>t.some(m=>m.species==='tyranitar'));
  assert(validate(withSand,'gen3ou').valid && !validate(withSand,'gen3ounotyranitar').valid);
  assert(!library('gen3ounotyranitar').flat().some(m=>m.species==='tyranitar'));
});

test('series adaptation uses just the losing side’s own deployment and the public outcome', () => {
  const {createSeriesPolicy}=require('../tools/battle-lab/arena/agent.cjs');
  const format='gen9vgc2024regfbo3';
  const e=new BattleEnvironment(config(library(format).slice(0,2),format));
  try {
    const view=e.observe('p2');
    const preview=(coach)=>{
      let mask;
      const id=coach.start(43,d=>{mask=d.packed.at(-1);})(view).id;
      return {id,mask};
    };
    const coach=createSeriesPolicy(format), first=preview(coach);
    assert.equal(first.mask,0);
    coach.finish('p2');
    assert.deepEqual(preview(coach),first);
    coach.finish('p1');
    const after=preview(coach);
    const roleBits=[...first.id.slice(5)].reduce((m,s,i)=>m | 1<<(Number(s)-1+(i<2?0:6)),0);
    assert.equal(after.mask,roleBits);
    assert.notEqual(after.id,first.id);
    assert(advertised(view,after.id));
    assert.deepEqual(preview(createSeriesPolicy(format)),first);
    const basic=createSeriesPolicy(format,0);
    preview(basic);basic.finish('p1');
    assert.equal(preview(basic).mask,0);
    assert.throws(()=>coach.start(2)(e.observe('p1')),/Series side/);
    e.step({p1:'team 1234',p2:first.id});
    assert.equal(encode(e.observe('p2'),2,roleBits).at(-1),0);
  } finally {e.close();}
});

test('Nintendo Cup preview reserves a legal level budget, including for imported teams', () => {
  for (const format of ['gen1nc1997','gen2nc2000']) {
    const teams = structuredClone(library(format).slice(0,2));
    teams[0].forEach((m,i) => { m.level = i < 4 ? 55 : 50; });
    const env = new BattleEnvironment(config(teams,format));
    try {
      const p = env.observe('p1');
      assert.equal(rules(format).sleepClause,true);
      assert(!advertised(p,'team 123'));
      assert(advertised(p,'team 156'));
      const a = createPolicy(88)(p);
      assert.match(a.id,/5/);
      assert.match(a.id,/6/);
      assert(advertised(p,a.id));
      assert.deepEqual(env.step({p1:a.id,p2:createPolicy(89)(env.observe('p2')).id}).accepted,{p1:true,p2:true});
    } finally { env.close(); }
  }
});
function paired(a,b,run) {
  const x = new BattleEnvironment(a), y = new BattleEnvironment(b);
  try { run(x,y); } finally { x.close(); y.close(); }
}

test('freestanding Wasm has no imports and the chart agrees on every historical type pair', () => {
  assert.deepEqual(WebAssembly.Module.imports(new WebAssembly.Module(fs.readFileSync(binary))),[]);
  const api = runtime();
  for (let gen=1; gen<=9; ++gen) {
    const dex = Dex.mod('gen'+gen), n = gen === 1 ? 15 : gen<6 ? 17 : 18;
    for (let i=1;i<=n;++i) for (let j=1;j<=n;++j) {
      const expected = dex.getImmunity(types[i],types[j]) ? 4*(2**dex.getEffectiveness(types[i],types[j])) : 0;
      assert.equal(api.omni_ai_effectiveness(gen,i,j),expected,[gen,types[i],types[j]].join(' '));
    }
  }
});

test('every complete candidate passes its format validator, including items and era restrictions', () => {
  for (const format of formats) {
    const {gen} = rules(format), pool = library(format);
    assert(pool.length >= 2);
    for (const team of pool) {
      assert.equal(team.length,6);
      assert(validate(team,format).valid);
      for (const m of team) {
        assert.equal(m.moves.length,4);
        assert.equal(!!m.item,gen>=2);
        assert.equal(!!m.ability,gen>=3);
      }
    }
    const result = chooseTeam(format,91);
    assert.deepEqual(result,chooseTeam(format,91));
    assert.deepEqual(result.team,pool[result.index]);
  }
  assert.throws(() => chooseTeam('gen4ou',0,[[mon('Scizor','Levitate',['Earthquake'])]]), /Illegal candidate/);
  assert.throws(() => rules('gen9randombattle'),/Unsupported/);
  assert.throws(() => rules('gen10ou'));
});

test('private moves, item, IVs, EVs, reserve and future RNG cannot change probabilities', () => {
  const a = config([teams[0].team,teams[1].team]), b = structuredClone(a);
  Object.assign(b.teams[1][0],{item:'Choice Scarf',moves:['Crunch','Stone Edge','Fire Punch','Earthquake'],
    ivs:{hp:0,spe:0},evs:{hp:252,atk:252,spd:4}});
  b.teams[1][5] = mon('Jolteon','Volt Absorb',['Thunderbolt']);
  paired(a,b,(x,y) => {
    const v = x.observe('p1'), w = y.observe('p1');
    assert.deepEqual(v,w);
    assert.deepEqual(encode(v),encode(w));
    const ai = runtime(), expected = decide(ai,v,3);
    assert.deepEqual(expected,decide(ai,w,3));
    const before = digest(x.snapshot());
    for (let k=0;k<8;++k) decide(ai,v,k);
    assert.equal(digest(x.snapshot()),before);
    const snap = x.snapshot();
    const original = snap.battle.prng;
    snap.battle.prng = '2,3,4,5';
    const clone = BattleEnvironment.restore(snap);
    try {
      assert.notEqual(clone.snapshot().battle.prng,original);
      assert.deepEqual(expected,decide(ai,clone.observe('p1'),3));
    }
    finally { clone.close(); }
  });
});

test('different unrevealed abilities do not affect the opponent model or the full mixed policy', () => {
  const a = config([[mon('Starmie','Natural Cure',['Psychic','Surf'])],
    [mon('Scizor','Technician',['Bullet Punch'])]]);
  const b = structuredClone(a);
  b.teams[1][0].ability = 'Swarm';
  paired(a,b,(x,y) => {
    const v = x.observe('p1'), w = y.observe('p1');
    assert.deepEqual(v,w);
    assert.deepEqual(encode(v),encode(w));
    assert.deepEqual(createPolicy(22)(v),createPolicy(22)(w));
    assert.notDeepEqual(x.observe('p2').request,y.observe('p2').request);
  });
});

test('only resolved equal-priority attacks provide Speed evidence, a hidden Scarf stays hidden', () => {
  const a = config([[mon('Starmie','Natural Cure',['Rapid Spin'])],
    [mon('Flygon','Levitate',['Dragon Claw','Quick Attack'],'Choice Scarf')]]);
  const foe = 12+PARTY+10;
  paired(a,a,(x,y) => {
    const initial = x.observe('p1'), speed = initial.request.side.pokemon[0].stats.spe;
    assert(encode(initial)[foe+8] < speed);
    x.step({p1:'move 1',p2:'move 1'});
    y.step({p1:'move 1',p2:'move 2'});
    const updated = encode(x.observe('p1'));
    assert(updated[foe+8] > speed);
    assert.equal(updated[foe+12],0);
    assert.equal(encode(y.observe('p1'))[foe+8],encode(initial)[foe+8]);
  });
});

test('different real locked enemy commands after a hidden trap rejection are indistinguishable', () => {
  const a = config([[mon('Scizor','Technician',['Bullet Punch','Superpower']),mon('Blissey','Natural Cure',['Soft-Boiled'])],
    [mon('Magnezone','Magnet Pull',['Thunderbolt','Flash Cannon'])]]);
  paired(a,a,(x,y) => {
    assert.equal(x.step({p1:'switch 2',p2:'move 1'}).accepted.p1,false);
    assert.equal(y.step({p1:'switch 2',p2:'move 2'}).accepted.p1,false);
    assert.deepEqual(x.observe('p2').actions,[]);
    const v = x.observe('p1'), w = y.observe('p1');
    assert.deepEqual(v,w);
    assert.deepEqual(createPolicy(19)(v),createPolicy(19)(w));
    assert(!advertised(v,'switch 2'));
    const p = createPolicy(10)(v);
    assert(x.step({p1:p.id}).accepted.p1);
  });
});

test('only revealed abilities and held items enter the public record', () => {
  const a = config([[mon('Starmie','Natural Cure',['Surf','Ice Beam'])],
    [mon('Vaporeon','Water Absorb',['Ice Beam'],'Leftovers')]]);
  const b = structuredClone(a);
  b.teams[1][0].item = 'Choice Specs';
  paired(a,b,(x,y) => {
    const ai = runtime();
    assert.deepEqual(encode(x.observe('p1')),encode(y.observe('p1')));
    x.step({p1:'move 1',p2:'move 1'});
    const v = x.observe('p1');
    assert.equal(scout(v).foe.active[0].ability,'waterabsorb');
    assert.equal(decide(ai,v,57).id,'move 2');
    assert.equal(ai.ai_damage(0),0);
    assert(ai.ai_damage(1)>0);
  });
});

test('the trainer retains actual bench PP after switching, independently of the opponent', () => {
  const e = new BattleEnvironment(config([[mon('Starmie','Natural Cure',['Surf','Ice Beam']),
      mon('Scizor','Technician',['Bullet Punch'])],[mon('Blissey','Natural Cure',['Soft-Boiled'])]]));
  try {
    const start = e.observe('p1'), initial = start.request.active[0].moves[0].pp;
    e.step({p1:'move 1',p2:'move 1'});
    e.step({p1:'switch 2',p2:'move 1'});
    const v = e.observe('p1');
    assert.equal(v.request.side.pokemon[1].movePP[0],initial-1);
    assert.equal(encode(v)[12+10+MON+35+6],initial-1);
    assert.equal(scout(e.observe('p2')).foe.seen[0].uses.surf,1);
    assert.equal(scout(e.observe('p2')).foe.seen[0].movePP,undefined);
  } finally { e.close(); }
});

test('the pairing schedule exhausts unordered pairs and recombines distinct teams', () => {
  const {pairings,remixed} = require('../tools/battle-lab/arena/schedule.cjs');
  const {randomSource} = require('../tools/battle-lab/agents.cjs');
  for (let n=2;n<=16;++n) {
    const pairs = pairings(n,randomSource(77));
    const keys = new Set(pairs.map(p=>p.slice().sort((a,b)=>a-b).join('-')));
    assert.equal(keys.size,n*(n-1)/2);
    assert.equal(keys.size,pairs.length);
    assert(pairs.every(([a,b])=>a!==b && a>=0 && b>=0 && a<n && b<n));
  }
  const key = team => team.map(m => m.species).sort().join('-');
  const original = new Set(library('gen9ou').map(key));
  for (const t of remixed('gen9ou',35)) assert(!original.has(key(t)));
});

test('menus handle double KO, explicit passes, team subset and incompatible mechanics', () => {
  const m = (active,dead=false) => ({active,condition:dead?'0 fnt':'200/200'});
  const request = {forceSwitch:[true,true],side:{pokemon:[m(true,true),m(true,true),m(false)]}};
  const v = {request,actions:menus(request,'gen9doublesou')};
  assert(advertised(v,'pass, switch 3'));
  assert(advertised(v,'switch 3, pass'));
  assert(!advertised(v,'switch 3, switch 3'));
  assert(!advertised(v,'pass, pass'));
  const e = new BattleEnvironment(config(library('gen9vgc2025regi').slice(0,2),'gen9vgc2025regi'));
  try {
    const view = e.observe('p1'), plan = createPolicy(21)(view);
    assert.match(plan.id,/^team [1-6]{4}$/);
    assert(!advertised(view,'team 123456'));
    assert(!advertised(view,'team 1123'));
    e.step({p1:plan.id,p2:'team 1234'});
    const v = e.observe('p1');
    assert(!advertised(v,'move 1 1 terastallize, move 1 2 terastallize'));
    assert(!advertised(v,'move 1 1, move 1 2, pass'));
    assert(!advertised(v,'default'));
  } finally { e.close(); }
});

test('public history tracks hazards, field, boosts, temporary states and bench memory', () => {
  const v = {side:'p1',history:[
    '|switch|p2a: A|Scizor|100/100','|turn|1','|move|p2a: A|Swords Dance|p2a: A','|-boost|p2a: A|atk|2',
    '|-start|p2a: A|Substitute','|-item|p2a: A|Leftovers','|-sidestart|p1: p1|move: Stealth Rock',
    '|-fieldstart|move: Trick Room','|-weather|RainDance','|-terastallize|p2a: A|Fire',
  ]};
  let s = scout(v);
  assert.equal(s.foe.active[0].boosts.atk,2);
  assert.equal(s.foe.active[0].effects.substitute,true);
  assert(s.me.conditions.stealthrock && s.field.trickroom && s.field.weather === 'raindance');
  v.history.push('|turn|2','|switch|p2a: B|Gengar|80/100','|turn|3','|switch|p2a: A|Scizor|60/100');
  s = scout(v);
  assert.deepEqual(s.foe.active[0].boosts,{});
  assert.deepEqual(s.foe.active[0].effects,{});
  assert.equal(s.foe.active[0].item,'leftovers');
  assert.equal(s.foe.active[0].tera,'Fire');
  assert.deepEqual(s.foe.active[0].moves,['swordsdance']);
});

test('all era schedules terminate and replay from independently frozen player views', () => {
  for (const format of formats) {
    const pool = library(format);
    const log = play({...config([pool[0],pool[4]],format),maxTurns:400},
      [{name:'expert',seed:219},{name:'hard',seed:39}]);
    assert(log.result.terminated,format);
    for (const s of log.steps) for (const p of Object.values(s.decisions)) {
      assert(p.plans.length > 0 && p.plans.length <= 14 && p.nodes <= 224);
      assert(p.plans[p.pick].weight > 0);
    }
  }
});

test('damage projection stays inside real damage-roll envelopes on controlled mirror attacks', () => {
  // Both builds are identical by construction. No peer request or hidden
  // snapshot is used to calculate the expected damage.
  const api = runtime();
  for (let gen=1;gen<=9;++gen) {
    const set = {species:'Snorlax',moves:['Body Slam','Rest']};
    if (gen >= 3) Object.assign(set,{ability:'Thick Fat',nature:'Hardy',evs:{hp:252,def:252,atk:4}});
    // Set only the enemy model's stats to our own public test-fixture values.
    // This harness exercises the damage function alone, never policy search.
    const e = new BattleEnvironment(config([[set],[set]],'gen'+gen+'ou'));
    try {
      if (e.observe('p1').request.teamPreview) e.step({p1:'team 1',p2:'team 1'});
      const view = e.observe('p1'), packed = encode(view);
      const offset = 12+10;
      packed.copyWithin(offset+PARTY,offset,offset+MON);
      new Int16Array(api.memory.buffer,api.ai_view(),packed.length).set(packed);
      const estimate = api.ai_damage(0), hp = parseInt(view.request.side.pokemon[0].condition);
      e.step({p1:'move 1',p2:'move 1'});
      const result = e.observe('p1');
      const damage = hp-parseInt(result.request.side.pokemon[0].condition);
      if (result.history.some(s => s.startsWith('|-crit|p1'))) {
        assert(damage > estimate);
      } else {
        assert(damage >= Math.floor(estimate*.90)-2 && damage <= Math.ceil(estimate*1.10)+2,
          JSON.stringify({gen,estimate,damage}));
      }
    } finally { e.close(); }
  }
});

test('Mega, Z, Max and Tera are advertised only on eligible moves and consumed by the referee', () => {
  const cases = [
    ['gen6ou','mega',mon('Scizor','Technician',['Bullet Punch','U-turn'],'Scizorite')],
    ['gen7ou','zmove',mon('Garchomp','Rough Skin',['Earthquake','Stone Edge'],'Groundium Z')],
    ['gen8doublescustomgame','dynamax',mon('Garchomp','Rough Skin',['Earthquake','Protect'])],
    ['gen9ou','terastallize',{...mon('Dragonite','Multiscale',['Extreme Speed','Earthquake']),teraType:'Normal'}],
  ];
  for (const [format,mechanic,set] of cases) {
    const wide = rules(format).width === 2;
    const team = wide ? [set,mon('Snorlax','Thick Fat',['Protect'])] : [set];
    const e = new BattleEnvironment(config([team,team],format));
    try {
      if (e.observe('p1').request.teamPreview) {
        const command = wide ? 'team 12' : 'team 1';
        e.step({p1:command,p2:command});
      }
      const v = e.observe('p1'), enhanced = v.actions[0].options.find(p => p.mechanic === mechanic);
      assert(enhanced,format);
      const decision = createPolicy(33)(v);
      assert(advertised(v,decision.id));
      assert(decision.plans.some(p => p.id.includes(mechanic)),format);
      const c = enhanced.id+(wide ? ', move 1' : '');
      assert.deepEqual(e.step({p1:c,p2:c}).accepted,{p1:true,p2:true});
      const next = e.observe('p1');
      if (next.request?.active) assert(!next.actions.some(a => a.options.some(o => o.mechanic === mechanic)));
    } finally { e.close(); }
  }
});

test('human challenge retries invalid input against the same read-only observation', async () => {
  const {challenge,menu} = require('../tools/battle-lab/arena/challenge.cjs');
  let before, calls = 0;
  const result = await challenge({format:'gen9ou',show:() => {},ask:async view => {
    assert.equal(view.side,'p1');
    assert(Object.isFrozen(view));
    assert(!('teams' in view) && !('seed' in view));
    ++calls;
    if (calls === 1) { before = view; return 'team 111111'; }
    if (calls === 2) {
      assert.equal(view,before);
      assert.match(menu(view),/team 123456/);
      return 'team 123456';
    }
    assert(view.request.active || view.request.forceSwitch);
    if (calls === 3) return view.actions[0].options[0].id;
    return 'quit';
  }});
  assert.equal(result.reason,'quit');
  assert.equal(calls,4);
});

test('only broadcast sheets disclose moves, items and abilities. They never contain trained stats', () => {
  const base = 'gen9championsvgc2026regma', format = base+'bo3';
  const pool = library(format), teams = pool.slice(0,2), r = rules(format);
  // Candidate rosters can share a template. Mutate only the opponent.
  const changed = teams.map(t=>structuredClone(t));
  changed[1][0].evs = {hp:32,def:32,spd:2};
  paired(config(teams,format),config(changed,format),(a,b)=>{
    const view = a.observe('p1'), other = b.observe('p1');
    const {foe} = scout(view);
    assert.equal(foe.sheet.length,6);
    assert(view.history.some(s=>s.startsWith('|showteam|p2|')));
    assert.deepEqual(view,other);
    assert.deepEqual(encode(view),encode(other));
    assert.deepEqual(createPolicy(90)(view),createPolicy(90)(other));
    const data = encode(view);
    for (const [i,s] of foe.sheet.entries()) {
      const k = 12+PARTY+10+i*MON;
      assert(!Object.hasOwn(s,'evs') && !Object.hasOwn(s,'ivs') && !Object.hasOwn(s,'stats'));
      assert.equal(data[k],r.dex.species.get(s.species).num);
      assert.equal(data[k+11],r.dex.abilities.get(s.ability).num);
      assert.equal(data[k+12],r.dex.items.get(s.item).num);
      assert.equal(data[k+26],15); // All four move slots were broadcast.
      for (const [j,move] of s.moves.entries()) assert.equal(data[k+35+j*24],r.dex.moves.get(move).num);
    }
    a.step({p1:'team 1234',p2:'team 3456'});
    const revealed = scout(a.observe('p1')).foe;
    for (const [j,m] of revealed.active.entries()) {
      assert.equal(m.sheet,true);
      assert.deepEqual(m.moves,foe.sheet[j+2].moves);
    }
  });
  const closed = new BattleEnvironment(config(teams,base));
  try {
    const view = closed.observe('p1');
    assert(!view.history.some(s=>s.startsWith('|showteam|')));
    assert(!scout(view).foe.sheet);
    assert.equal(encode(view)[12+PARTY+10+12],0);
  } finally { closed.close(); }
});

test('a series retains both rosters, repeats preview and settles ties and early wins', async()=>{
  const {challenge,standing} = require('../tools/battle-lab/arena/challenge.cjs');
  const a = {winner:'p1'}, b = {winner:'p2'}, draw = {winner:null};
  assert(!standing(3,[a,draw]).ended);
  assert.equal(standing(3,[a,a]).winner,'p1');
  assert.equal(standing(3,[a,b,draw]).winner,null);
  assert.equal(standing(3,[draw,b,draw]).winner,'p2');
  for (const suffix of ['ma','mb']) {
    const format = 'gen9championsvgc2026reg'+suffix+'bo3';
    const player = createPolicy(514);
    const previews = [], scores = [];
    const result = await challenge({format,show:()=>{},ask(view,series) {
      if (view.request.teamPreview) {
        const {me,foe} = scout(view);
        previews.push([me.sheet,foe.sheet]);
        scores.push(series.games);
      }
      return player(view).id;
    }});
    assert(result.terminated && result.series.ended);
    assert.equal(result.series.games,previews.length);
    assert(previews.length>=2 && previews.length<=3);
    for (const [i,pair] of previews.entries()) {
      assert.deepEqual(pair,previews[0]);
      assert.equal(scores[i],i);
    }
  }
});

test('the deployed expert shortlist matches the verified roster composition and paired scorecard', ()=>{
  const {createHash} = require('node:crypto');
  const {chooseOpponent,expertPool} = require('../tools/battle-lab/arena/agent.cjs');
  const results = require('../research/battle-agent/2026-12-30/rosters.json');
  const finalists = require('../tools/battle-lab/arena/finalists.cjs');
  const hash = data=>createHash('sha256').update(data).digest('hex');
  assert.equal(hash(fs.readFileSync(require.resolve('../tools/battle-lab/arena/league.cjs'))),results.source);
  assert.equal(hash(fs.readFileSync(binary)),results.wasm);
  assert.deepEqual(results.selected,finalists);
  assert.deepEqual(Object.keys(finalists),formats);
  for (const f of formats) {
    const pool = library(f);
    assert.equal(hash(JSON.stringify(pool)),results.evidence[f].pool);
    const options = expertPool(f);
    assert.equal(new Set(options).size,3);
    assert.deepEqual(options,results.selected[f].map(i=>pool[i]));
    assert.deepEqual(chooseOpponent(f,55,2),chooseTeam(f,55,options));
    assert.deepEqual(chooseOpponent(f,55,1),chooseTeam(f,55));
  }
  assert.deepEqual(expertPool('gen9lc'),library('gen9lc'));
});

test('new VGC shortlists clear two separate opponent panels before deployment', ()=>{
  const {createHash} = require('node:crypto');
  const {chooseOpponent,expertPool} = require('../tools/battle-lab/arena/agent.cjs');
  const report = require('../research/battle-agent/2026-12-30/rosters-vgc.json');
  const deployed = require('../tools/battle-lab/arena/finalists-vgc.cjs');
  const hash = data=>createHash('sha256').update(data).digest('hex');
  assert.equal(hash(fs.readFileSync(require.resolve('../tools/battle-lab/arena/league.cjs'))),report.source);
  assert.equal(hash(fs.readFileSync(binary)),report.wasm);
  assert.deepEqual(report.deployed,deployed);
  const expected = require('../tools/battle-lab/arena/formats.cjs').ids.filter(
    f=>/^gen9(?:champions)?vgc/.test(f) && !formats.includes(f));
  assert.deepEqual(Object.keys(report.byFormat),expected);
  const selected = {};
  for (const f of expected) {
    const {all,random,finalists} = report.byFormat[f], review=report.confirmation[f];
    const pool = library(f);
    assert.equal(hash(JSON.stringify(pool)),report.evidence[f].pool);
    assert.equal(finalists.games,32);
    const passed = finalists.score>=random.score && finalists.score-all.score>=2/32;
    assert.equal(!!review,passed);
    if (review) {
      assert.equal(review.check,report.evidence[f].check);
      assert.equal(review.stats.games,256);
      if (review.shortlist>review.full) selected[f]=report.selected[f];
    }
    if (rules(f).bestOf===3) continue;
    const options=selected[f] ? selected[f].map(i=>pool[i]) : pool;
    assert.deepEqual(expertPool(f),options);
    assert.deepEqual(chooseOpponent(f,456,2),chooseTeam(f,456,options));
    assert.deepEqual(chooseOpponent(f,456,1),chooseTeam(f,456));
  }
  assert.deepEqual(deployed,selected);
});

test('a BO3 roster is narrowed only by a separate series win-rate comparison', ()=>{
  const {chooseOpponent,expertPool}=require('../tools/battle-lab/arena/agent.cjs');
  const report=require('../research/battle-agent/2026-12-30/rosters-bo3.json');
  const deployed=require('../tools/battle-lab/arena/finalists-bo3.cjs');
  const {createHash}=require('node:crypto');
  const hash=data=>createHash('sha256').update(data).digest('hex');
  assert.equal(hash(fs.readFileSync(require.resolve('../tools/battle-lab/arena/series-rosters.cjs'))),report.source);
  assert.equal(hash(fs.readFileSync(binary)),report.wasm);
  const expected=require('../tools/battle-lab/arena/formats.cjs').ids.filter(f=>rules(f).bestOf===3);
  assert.deepEqual(Object.keys(report.byFormat),expected);
  const selected={};
  for (const f of expected) {
    const {check,shortlist,validation}=report.byFormat[f];
    const pool=library(f);
    assert.equal(shortlist.frequencies.reduce((s,n)=>s+n,0),1024);
    assert.equal(check.pairs,256);
    assert.equal(validation.pairs,320);
    const advantage=(check.scores.candidate-check.scores.bank)/check.pairs;
    if (advantage>=0.05 && check.comparisons.bank.interval[0]>0) selected[f]=shortlist.indices;
    const active=selected[f]?selected[f].map(i=>pool[i]):pool;
    assert.deepEqual(expertPool(f),active);
    assert.deepEqual(chooseOpponent(f,4378,2),chooseTeam(f,4378,active));
    assert.deepEqual(chooseOpponent(f,4378,1),chooseTeam(f,4378));
    if (!selected[f]) assert.equal(validation.scores.bank,validation.scores.deployed);
  }
  assert.deepEqual(deployed,selected);
  assert.deepEqual(report.selected,selected);
  assert(report.validation.comparisons.baseline.interval[0]>0);
});

test('BO3 measurements match this binary and cover every best-of-three format', ()=>{
  const report = require('../research/battle-agent/2026-12-30/series.json');
  const {createHash} = require('node:crypto');
  const hash = data=>createHash('sha256').update(data).digest('hex');
  assert.equal(hash(fs.readFileSync(require.resolve('../tools/battle-lab/arena/series-eval.cjs'))),report.source);
  assert.equal(hash(fs.readFileSync(binary)),report.wasm);
  const expected = require('../tools/battle-lab/arena/formats.cjs').ids.filter(f=>rules(f).bestOf===3);
  assert.deepEqual(Object.keys(report.byFormat),expected);
  for (const f of expected) assert.equal(report.byFormat[f].pairs,384);
  for (const field of ['before','after','games','pairs','steps','adjusted','improved','regressed']) {
    assert.equal(report.combined[field],expected.reduce((s,f)=>s+report.byFormat[f][field],0));
    assert.equal(report.combined[field],report.staticRival[field]+report.adaptingRival[field]);
  }
  assert(report.interval[0]>0);
});
