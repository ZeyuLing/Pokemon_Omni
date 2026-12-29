'use strict';
const {TeamValidator} = require('../reference.cjs');
const {rules} = require('./menu.cjs');

// Authored NPC loadouts. Each line specifies species, ability, item, spread,
// four moves, and optionally a Tera type. Never mine the human replay archive.
const early = {
  1: `
tauros - - fast bodyslam hyperbeam blizzard earthquake
snorlax - - atk bodyslam earthquake selfdestruct reflect
chansey - - wall softboiled thunderwave icebeam thunderbolt
exeggutor - - spa psychic sleeppowder explosion stunspore
starmie - - swift surf thunderwave blizzard recover
alakazam - - swift psychic seismicToss thunderwave recover
rhydon - - atk earthquake rockslide bodyslam substitute
zapdos - - swift thunderbolt drillpeck thunderwave agility
cloyster - - wall blizzard clamp explosion rest
gengar - - swift hypnosis thunderbolt nightshade explosion
jynx - - swift lovelykiss blizzard psychic rest
slowbro - - wall amnesia surf rest thunderwave`,
  2: `
snorlax - leftovers atk bodyslam curse rest sleeptalk
zapdos - leftovers spa thunderbolt hiddenpowerice rest sleeptalk
cloyster - leftovers wall spikes surf explosion toxic
exeggutor - leftovers spa psychic gigadrain sleeppowder explosion
machamp - leftovers atk crosschop rockslide earthquake curse
tyranitar - leftovers atk rockslide crunch pursuit roar
raikou - leftovers swift thunderbolt hiddenpowerice roar rest
skarmory - leftovers wall drillpeck toxic rest whirlwind
suicune - leftovers wall surf icebeam rest sleeptalk
gengar - leftovers swift thunderbolt icepunch hypnosis explosion
steelix - leftovers atk earthquake rockslide roar explosion
heracross - leftovers atk megahorn earthquake rest sleeptalk
nidoking - leftovers atk earthquake icebeam thunder lovelykiss
vaporeon - leftovers spa growth surf rest sleeptalk
marowak - thickclub atk swordsdance earthquake rockslide hiddenpowerbug
jynx - leftovers swift lovelykiss icebeam psychic nightmare
dragonite - leftovers spa thunder icebeam dynamicpunch doubleedge
jolteon - leftovers swift thunderbolt hiddenpowerwater agility batonpass`
};
const classic = `
tyranitar sandstream leftovers fast rockslide earthquake dragondance brickbreak
swampert torrent leftovers wall earthquake surf icebeam protect
metagross clearbody choiceband atk meteormash earthquake rockslide explosion
salamence intimidate leftovers fast dragondance hiddenpowerflying earthquake rockslide
gengar levitate leftovers swift thunderbolt icepunch firepunch explosion
starmie naturalcure leftovers swift surf thunderbolt icebeam recover
skarmory keeneye leftovers wall spikes roar drillpeck protect
blissey naturalcure leftovers wall seismicToss softboiled thunderwave icebeam
zapdos pressure leftovers swift thunderbolt hiddenpowergrass batonpass agility
suicune pressure leftovers wall surf calmmind rest sleeptalk
heracross guts choiceband fast megahorn brickbreak rockslide facade
flygon levitate choiceband fast earthquake rockslide hiddenpowerbug fireblast
jolteon voltabsorb leftovers swift thunderbolt hiddenpowerice thunderwave substitute
milotic marvelscale leftovers wall surf icebeam recover toxic`;
const sinnoh = `
heatran flashfire choicescarf swift fireblast earthpower dragonpulse explosion
scizor technician choiceband bulky bulletpunch uturn superpower pursuit
starmie naturalcure lifeorb swift hydropump icebeam thunderbolt rapidspin
tyranitar sandstream lumberry fast dragondance crunch stoneedge earthquake
gliscor hypercutter leftovers wall earthquake roost stealthrock uturn
dragonite innerfocus lumberry atk dragondance outrage firepunch extremespeed
azelf levitate focussash swift stealthrock taunt psychic explosion
breloom poisonheal toxicorb atk spore substitute focuspunch seedbomb
gyarados intimidate leftovers fast dragondance waterfall earthquake stoneedge
rotomwash levitate leftovers wall thunderbolt shadowball hydropump willowisp
jirachi serenegrace choicescarf fast ironhead uturn icepunch trick
infernape blaze lifeorb fast closecombat flareblitz machpunch uturn
swampert torrent leftovers bulky stealthrock waterfall icepunch earthquake
gengar levitate lifeorb swift shadowball focusblast thunderbolt substitute
magnezone magnetpull choicespecs spa thunderbolt flashcannon hiddenpowerfire signalbeam
lucario innerfocus lifeorb atk swordsdance closecombat extremespeed crunch`;
const unova = `
tyranitar sandstream chopleberry bulky crunch pursuit stoneedge stealthrock
latios levitate choiceSpecs swift dracometeor surf psyshock trick
ferrothorn ironbarbs leftovers tank spikes leechseed powerwhip gyroball
landorustherian intimidate choicescarf fast earthquake stoneedge uturn superpower
keldeo justified choicescarf swift hydropump secretsword surf hiddenpowerice
scizor technician choiceband bulky bulletpunch uturn superpower pursuit
dragonite multiscale lumberry atk dragondance outrage extremespeed firepunch
breloom technician lifeorb atk machpunch bulletseed swordsdance rocktomb
starmie naturalcure lifeorb swift rapidspin hydropump icebeam thunderbolt
garchomp roughskin yacheberry fast swordsdance earthquake dragonclaw stoneedge
rotomwash levitate leftovers wall voltswitch hydropump willowisp painsplit
heatran flashfire leftovers tank lavaplume protect toxic stealthrock
excadrill moldbreaker leftovers fast rapidspin earthquake ironhead swordsdance
volcarona flamebody leftovers swift quiverdance fierydance bugbuzz gigadrain
alakazam magicguard focussash swift psychic focusblast shadowball hiddenpowerice
terrakion justified choiceband fast closecombat stoneedge xscissor earthquake`;
const kalos = `
scizor technician scizorite bulky swordsdance bulletpunch roost bugbite
latios levitate lifeorb swift dracometeor psyshock surf defog
landorustherian intimidate rockyhelmet wall earthquake uturn stoneedge stealthrock
rotomwash levitate leftovers wall voltswitch hydropump willowisp painsplit
weavile pressure lifeorb fast knockoff iciclecrash iceshard lowkick
heatran flashfire leftovers tank magmastorm earthpower taunt toxic
charizard blaze charizarditex fast dragondance flareblitz dragonclaw roost
ferrothorn ironbarbs leftovers tank spikes leechseed powerwhip gyroball
azumarill hugepower choiceband bulky aquajet playrough waterfall superpower
garchomp roughskin lumberry fast swordsdance earthquake dragonclaw firefang
clefable magicguard leftovers wall moonblast calmmind softboiled thunderwave
keldeo justified choicespecs swift scald hydropump secretsword icywind
metagross clearbody metagrossite fast meteormash zenheadbutt bulletpunch icepunch
diancie clearbody diancite swift moonblast diamondstorm earthpower protect
manectric lightningrod manectite swift voltswitch thunderbolt overheat hiddenpowerice
serperior contrary leftovers swift leafstorm hiddenpowerfire glare substitute`;
const alola = `
mawile intimidate mawilite bulky swordsdance playrough suckerpunch knockoff
landorustherian intimidate rockyhelmet wall earthquake uturn hiddenpowerice stealthrock
tapukoko electricsurge electriumz swift thunderbolt voltswitch dazzlinggleam roost
greninja protean lifeorb swift hydropump darkpulse icebeam spikes
ferrothorn ironbarbs leftovers tank spikes leechseed powerwhip knockoff
tornadustherian regenerator flyiniumz swift hurricane heatwave knockoff defog
scizor technician scizorite bulky swordsdance roost bulletpunch uturn
toxapex regenerator blacksludge wall scald recover haze toxic
garchomp roughskin rockiumz fast earthquake stoneedge swordsdance stealthrock
tapulele psychicsurge choicescarf swift psychic moonblast psyshock focusblast
heatran flashfire leftovers tank magmastorm earthpower taunt toxic
kartana beastboost choicescarf fast leafblade smartstrike sacredsword knockoff
alakazam magicguard alakazite swift psychic focusblast shadowball recover
volcarona flamebody psychiumz swift quiverdance fireblast bugbuzz psychic
rotomwash levitate leftovers wall hydropump voltswitch willowisp defog
gliscor poisonheal toxicorb tank earthquake roost swordsdance facade`;
const galar = `
landorustherian intimidate leftovers tank earthquake uturn stealthrock toxic
dragapult infiltrator choicespecs swift shadowball dracometeor flamethrower uturn
weavile pressure heavydutyboots fast swordsdance knockoff tripleaxel iceshard
ferrothorn ironbarbs rockyhelmet wall spikes leechseed knockoff powerwhip
tapufini mistysurge leftovers wall moonblast surf taunt calmmind
heatran flashfire leftovers tank magmastorm earthpower taunt toxic
garchomp roughskin leftovers fast swordsdance earthquake scaleshot firefang
corviknight pressure rockyhelmet wall roost defog bodypress uturn
slowkinggalar regenerator assaultvest tank sludgeBomb futuresight flamethrower scald
urshifurapidstrike unseenfist choiceband fast surgingstrikes closecombat aquajet uturn
tapukoko electricsurge heavydutyboots swift thunderbolt dazzlinggleam uturn roost
volcarona flamebody heavydutyboots swift quiverdance flamethrower psychic gigadrain
tyranitar sandstream choiceband bulky stoneedge crunch earthquake firepunch
excadrill sandrush lifeorb fast earthquake ironhead rapidspin swordsdance
rillaboom grassysurge choiceband atk grassyglide woodhammer knockoff uturn
zapdos static heavydutyboots wall discharge hurricane roost defog`;
const paldea = `
greattusk protosynthesis heavydutyboots fast headlongrush closecombat rapidspin knockoff Steel
gholdengo goodasgold airballoon swift makeitrain shadowball nastyplot recover Flying
kingambit supremeoverlord blackglasses bulky kowtowcleave ironhead suckerpunch swordsdance Dark
dragapult infiltrator choicespecs swift dracometeor shadowball flamethrower uturn Ghost
slowkinggalar regenerator heavydutyboots tank futuresight sludgebomb chillyreception flamethrower Water
gliscor poisonheal toxicorb tank spikes earthquake protect knockoff Water
samurotthisui sharpness focussash fast ceaselessedge razorShell aquajet knockoff Water
ironvaliant quarkdrive boosterenergy swift moonblast thunderbolt aurAsphere calmmind Fairy
dragonite multiscale heavydutyboots atk dragondance extremespeed earthquake icespinner Normal
zamazenta dauntlessshield leftovers fast bodypress irondefense crunch substitute Steel
ogerponwellspring waterabsorb wellspringmask fast ivycudgel hornleech knockoff swordsdance Water
ragingbolt protosynthesis leftovers bulkyspa thunderclap dragonpulse calmmind thunderbolt Fairy
landorustherian intimidate rockyhelmet wall earthquake uturn stealthrock taunt Water
primarina torrent assaultvest bulkyspa moonblast surf icebeam flipturn Steel
rillaboom grassysurge choiceband atk woodhammer grassyglide uturn knockoff Grass
cinderace libero heavydutyboots fast pyroball highjumpkick uturn courtchange Fire
tinglu vesselofruin leftovers tank earthquake stealthrock whirlwind ruination Poison
clefable magicguard leftovers wall moonblast moonlight thunderwave knockoff Steel`;
const doubles = `
incineroar intimidate safetygoggles tank fakeout flareblitz knockoff partingshot Grass
rillaboom grassysurge assaultvest bulky fakeout grassyglide woodhammer uturn Fire
urshifurapidstrike unseenfist choicescarf fast surgingstrikes closecombat aquajet uturn Water
tornadus prankster covertcloak swift tailwind bleakwindstorm raindance protect Dark
fluttermane protosynthesis boosterenergy swift moonblast shadowball dazzlinggleam protect Fairy
ragingbolt protosynthesis leftovers bulkyspa thunderclap thunderbolt dracometeor protect Fairy
whimsicott prankster focussash swift tailwind moonblast encore protect Ghost
gholdengo goodasgold lifeorb swift makeitrain shadowball nastyplot protect Steel
dragonite innerfocus choiceband atk extremespeed iceSpinner stompingtantrum outrage Normal
arcanine intimidate sitrusberry bulky flareblitz extremespeed snarl protect Grass
garchomp roughskin clearamulet fast earthquake dragonclaw rockslide protect Ground
pelipper drizzle focussash swift weatherball hurricane tailwind protect Ground
basculegion swiftswim mysticwater atk wavecrash aquajet lastrespects protect Water
kingambit defiant blackglasses bulky kowtowcleave ironhead suckerpunch protect Dark
amoonguss regenerator rockyhelmet wall spore ragepowder pollenpuff protect Water
chiYu beadsofruin choicespecs swift heatwave darkpulse overheat snarl Fire
tyranitar sandstream weaknesspolicy bulky rockslide crunch superpower protect
excadrill sandrush lifeorb fast earthquake ironhead rockslide protect
togekiss serenegrace babiriberry wall followme airslash helpinghand protect
metagross clearbody assaultvest bulky meteormash bulletpunch icepunch stompingtantrum
heatran flashfire shucaberry bulkyspa heatwave earthpower flashcannon protect
cresselia levitate mentalherb wall trickroom icebeam psychic helpinghand
landorustherian intimidate choicescarf fast earthquake rockslide uturn superpower
salamence intimidate yacheberry swift dracometeor flamethrower tailwind protect
zapdos pressure sitrusberry bulkyspa thunderbolt heatwave tailwind protect
latios levitate lifeorb swift dracometeor psychic thunderbolt protect
hitmontop intimidate fightinggem bulky fakeout closecombat wideguard suckerpunch
ludicolo swiftswim lifeorb spa fakeout surf gigadrain icebeam
politoed drizzle dampRock wall scald icebeam helpinghand protect
gyarados intimidate wacanberry fast waterfall icefang dragondance protect
gengar levitate focussash swift shadowball sludgebomb taunt protect
aerodactyl rockhead choiceband fast rockslide earthquake doubleedge aerialace
metagross clearbody leftovers bulky meteormash earthquake explosion protect
swampert torrent sitrusberry bulky earthquake icebeam rockslide protect
zapdos pressure leftovers swift thunderbolt hiddenpowergrass thunderwave protect
snorlax thickfat chestoBerry bulky bodyslam shadowball rest protect
latias levitate lumberry swift psychic thunderbolt calmmind protect`;
// Older doubles predate most modern support moves and held items. Build
// explicit pairs with Earthquake immunities, rain, spread moves and Protect.
const earlyDoubles = `
gengar levitate leftovers swift thunderbolt icepunch willowisp protect
salamence intimidate lumberry fast earthquake rockslide hiddenpowerflying protect
ludicolo swiftswim mysticwater spa fakeout surf icebeam raindance
kingdra swiftswim dragonfang spa surf icebeam hiddenpowerelectric protect
jolteon voltabsorb magnet swift thunderbolt thunderwave hiddenpowerice protect
marowak lightningrod thickclub bulky earthquake rockslide doubleedge protect
arcanine intimidate charcoal spa heatwave extremespeed hiddenpowergrass protect
milotic marvelscale leftovers bulkyspa surf icebeam recover protect
heracross guts salacberry fast megahorn brickbreak rockslide protect
dusclops pressure leftovers wall willowisp nightshade helpinghand protect
starmie naturalcure mysticwater swift surf icebeam thunderbolt protect
gyarados intimidate lumberry fast earthquake hiddenpowerflying dragondance protect
tyranitar sandstream leftovers atk rockslide earthquake crunch protect
weezing levitate leftovers wall sludgebomb willowisp explosion protect
raikou pressure magnet swift thunderbolt hiddenpowergrass reflect protect`;
const sources = [null,early[1],early[2],classic,sinnoh,unova,kalos,alola,galar,paldea];
const spreads = {
  fast:['Jolly','atk','spe'], atk:['Adamant','atk','spe'], bulky:['Adamant','atk','hp'],
  swift:['Timid','spa','spe'], spa:['Modest','spa','spe'], bulkyspa:['Modest','spa','hp'],
  wall:['Bold','def','hp'], tank:['Careful','spd','hp'],
};

function make(line, gen) {
  const [species, ability, item, style, ...moves] = line.toLowerCase().trim().split(/\s+/);
  const [nature, a, b] = spreads[style];
  const set = {species, moves:moves.slice(0,4)};
  if (gen > 1) set.item = item;
  if (gen > 2) {
    set.ability = ability;
    set.evs = {[a]:252, [b]:252, [b === 'hp' ? 'spe' : 'hp']:4};
    set.nature = nature;
  }
  if (gen === 9 && moves[4]) set.teraType = moves[4][0].toUpperCase()+moves[4].slice(1);
  return set;
}

// Include eligible restricted cores when a format actually grants the slots.
const legends = `
kyogre drizzle choicescarf spa waterspout originpulse icebeam thunder Water
zacian intrepidsword rustedsword fast ironhead playrough sacredsword protect Fairy
calyrexshadow asoneSpectrier lifeorb swift astralbarrage psychic nastyplot protect Ghost
groudon drought sitrusberry bulky precipiceblades rockslide firepunch protect Fire
calyrexice asoneglastrier clearamulet bulky glaciallance highhorsepower trickroom protect Water
miraidon hadronengine choicespecs swift electrodrift dracometeor voltswitch discharge Electric
koraidon orichalcumpulse clearamulet fast collisioncourse flareblitz dragonclaw protect Fire
lunala shadowshield powerherb bulkyspa moongeistbeam meteorbeam trickroom protect Fairy
yveltal darkaura assaultvest bulkyspa oblivionwing darkpulse snarl suckerpunch
xerneas fairyaura powerherb spa geomancy moonblast dazzlinggleam protect`;
const cache = new Map();
function library(format) {
  if (cache.has(format)) return cache.get(format);
  const r = rules(format), {gen,width,dex} = r, validator = new TeamValidator(format);
  const table = validator.ruleTable, size = Math.min(6,table.maxTeamSize);
  const quota = table.has('limittworestricted') ? 2 : table.has('limitonerestricted') ? 1 :
    /ubers$|anythinggoes$/.test(format) ? 4 : 0;
  function legal(text) {
    return text.trim().split(/\n+/).map(line => make(line,gen)).filter(set => {
      const mon = dex.species.get(set.species);
      if (!mon.exists || mon.gen > gen) return false;
      return !validator.validateSet(structuredClone(set),{});
    });
  }
  const pool = width > 1 ? legal(doubles + (gen <= 4 ? earlyDoubles : '')) : [];
  if (pool.length < 12) pool.push(...legal(sources[gen]));
  const special = quota ? legal(legends) : [];
  const teams = [], seen = new Set();
  function assemble(candidates,limit = 8) {
    for (let i = 0; i < candidates.length && teams.length < limit; ++i) {
      // Distribute starts across the whole bank. Adjacent windows alone bias
      // every early roster towards the same few species.
      const start = i < 8 && candidates.length > 8 ? Math.floor(i*candidates.length/8) : i;
      const team = [], species = new Set(), items = new Set(), limited = new Set();
      function add(set) {
        const mon = dex.species.get(set.species);
        const item = dex.items.get(set.item || ''), key = item.megaStone ? 'mega' : item.zMove ? 'z' : '';
        if (species.has(mon.num) || (key && limited.has(key)) ||
            (table.has('itemclause') && item.id && items.has(item.id))) return;
        species.add(mon.num); items.add(item.id); limited.add(key);
        team.push(set);
      }
      for (let j=0; j<special.length && team.length<Math.min(size,quota); ++j)
        add(special[(i+j)%special.length]);
      for (let j=0; j<candidates.length && team.length<size; ++j) add(candidates[(start+j)%candidates.length]);
      const key = team.map(s => s.species+s.item).sort().join(',');
      if (team.length !== size || seen.has(key) || validator.validateTeam(structuredClone(team))) continue;
      teams.push(team); seen.add(key);
    }
  }
  if (table.has('sametypeclause') || table.has('samecolorclause')) {
    const typed = table.has('sametypeclause');
    const groups = typed ? ['Water','Steel','Flying','Ground'] : ['Blue','Red','Green','Brown'];
    for (const group of groups) {
      const matches = mon => typed ? mon.types.includes(group) : mon.color === group;
      const subset = pool.filter(set => matches(dex.species.get(set.species)));
      const extra = require('./draft.cjs').supplement(r,validator,subset,matches);
      assemble([...subset,...extra],teams.length+2);
    }
  } else {
    assemble(pool);
    if (teams.length < 2) {
      pool.push(...require('./draft.cjs').supplement(r,validator,pool));
      assemble(pool);
    }
  }
  if (!teams.length) throw Error('No validated library for '+format+'; provide a legal trainer library');
  cache.set(format,teams);
  return teams;
}
module.exports = {library};
