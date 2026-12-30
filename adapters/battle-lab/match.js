'use strict';
// The UI gets exactly p1's view. p2 is committed inside challenge() before
// the browser is notified. The optional p1 assistant has its own Wasm memory.
const {challenge} = require('/lab/arena/challenge.cjs');
const {createPolicy,chooseTeam,expertPool} = require('/lab/arena/agent.cjs');
const {library} = require('/lab/arena/library.cjs');
const {rules,briefing,advertised} = require('/lab/arena/menu.cjs');
const {ids} = require('/lab/arena/formats.cjs');
const {scout,species,opponent} = require('/lab/arena/scout.cjs');
const {Dex,Teams} = require('/lab/reference.cjs');

const equipment = {
  leftovers:'吃剩的东西',choiceband:'讲究头带',choicescarf:'讲究围巾',choicespecs:'讲究眼镜',
  lifeorb:'生命宝珠',lumberry:'木子果',focussash:'气势披带',toxicorb:'剧毒宝珠',rockyhelmet:'凸凸头盔',
  heavydutyboots:'厚底靴',assaultvest:'突击背心',airballoon:'气球',blackglasses:'黑色眼镜',
  boosterenergy:'驱劲能量',wellspringmask:'水井面具',safetygoggles:'防尘护目镜',covertcloak:'密探斗篷',
  sitrusberry:'文柚果',clearamulet:'清净坠饰',mysticwater:'神秘水滴',weaknesspolicy:'弱点保险',
  mentalherb:'心灵香草',powerherb:'强力香草',whiteherb:'白色香草',blacksludge:'黑色污泥',
  dragonfang:'龙之牙',magnet:'磁铁',thickclub:'粗骨头',charcoal:'木炭',rustedsword:'腐朽的剑',
  expertbelt:'达人带',eviolite:'进化奇石',oranberry:'橙橙果',quickclaw:'先制之爪',brightpowder:'光粉',
  scizorite:'巨钳螳螂进化石',charizarditex:'喷火龙进化石 X',mawilite:'大嘴娃进化石',
  metagrossite:'巨金怪进化石',manectite:'雷电兽进化石',diancite:'蒂安希进化石',alakazite:'胡地进化石',
  electriumz:'电 Z',flyiniumz:'飞行 Z',rockiumz:'岩石 Z',psychiumz:'超能力 Z',
};
const effectsZh = {grassyterrain:'青草场地',mistyterrain:'薄雾场地',electricterrain:'电气场地',
  psychicterrain:'精神场地',raindance:'下雨',sunnyday:'晴天',snow:'下雪',hail:'冰雹',sandstorm:'沙暴',
  primordialsea:'大雨',desolateland:'大晴天',deltastream:'乱流'};
function itemName(dex,id) {
  if (!id) return '';
  const item = dex.items.get(id);
  return equipment[item.id] || item.name;
}

let current = null, running = false, previous;
const draw = () => crypto.getRandomValues(new Uint32Array(1))[0];
function draft(format,token) {
  if (running || !ids.includes(format)) return;
  const {dex} = rules(format);
  const pool = library(format);
  const options = pool.filter(t => t !== previous);
  const choices = pool.includes(previous) ? options : expertPool(format);
  const {index,team} = chooseTeam(format,draw(),choices);
  previous = choices[index];
  const roster = team.map(s => {
    const sp = dex.species.get(s.species);
    return {title:labels.species[sp.num] || sp.name,original:sp.name,types:sp.types,
      item:itemName(dex,s.item),detail:sp.forme || '',
      ability:s.ability ? labels.abilities[dex.abilities.get(s.ability).num] || s.ability : '',
      moves:s.moves.map(name => labels.moves[dex.moves.get(name).num] || name)};
  });
  postMessage({kind:'draft',format,token,roster,raw:JSON.stringify(team,null,2)});
}
function trainer(view,series) {
  const {dex,width} = rules(view.format);
  const {me,foe,field} = scout(view);
  const ability = name => name ? labels.abilities[dex.abilities.get(name).num] || name : '';
  const move = name => {
    const x = dex.moves.get(name);
    const label = labels.moves[x.num] || x.name || name;
    return x.id === 'hiddenpower' ? label+' · '+x.type : label;
  };
  const describe = (m,own) => {
    if (!m) return null;
    const sp = dex.species.get(species(m.details));
    const title = labels.species[sp.num] || sp.name;
    const seen = own ? me.seen.find(x => x.ident === m.ident) : m;
    return {
      title,original:sp.name,detail:sp.forme || '',level:+(m.details.match(/, L(\d+)/)?.[1] || 100),
      hp:m.condition || '',ability:ability(m.ability || m.baseAbility),
      item:itemName(dex,m.item),types:seen?.types || sp.types,
      tera:m.terastallized || m.tera,teraType:m.teraType,nature:m.nature || '',
      boosts:seen?.boosts || {},moves:(m.moves || []).map(move),
    };
  };
  const team = view.request.side.pokemon.map(m => describe(m,true));
  const previewList = opponent(foe,width,true).map(m=>describe({...m,condition:''}));
  const enemy = view.request.teamPreview ? previewList : foe.active.map(m => describe(m));
  const known = foe.seen.filter(mon => !foe.active.includes(mon)).map(mon => describe(mon));
  const menus = view.actions.map((part,i) => (part.options || []).map(x => {
    if (x.kind !== 'move') return x;
    const info = view.request.active[i].moves[x.slot], data = dex.moves.get(info.id);
    const special = x.mechanic === 'zmove' ? view.request.active[i].canZMove[x.slot] :
      x.mechanic === 'dynamax' ? view.request.active[i].maxMoves.maxMoves[x.slot] : null;
    return {...x,move:move(special?.move || info.move),pp:info.pp,type:data.type,base:data.basePower,accuracy:data.accuracy};
  }));
  const effects = side => Object.entries(side.conditions).filter(([,n]) => n).map(([x]) => move(x));
  return {team,enemy,known,previewList,menus,series,sheets:!!foe.sheet,turn:view.turn,preview:!!view.request.teamPreview,
    bring:view.actions[0].bring,maxTotalLevel:view.actions[0].maxTotalLevel || 0,
    forced:!!view.request.forceSwitch,error:view.error,
    field:[field.weather === 'none' ? '' : field.weather,field.terrain,field.trickroom ? '戏法空间' : '',
      ...effects(me).map(x=>'我方 '+x),...effects(foe).map(x=>'对方 '+x)].filter(Boolean).map(x=>effectsZh[x] || x)};
}

function commentary(lines,dex) {
  const out = [];
  const boosts = {atk:'攻击',def:'防御',spa:'特攻',spd:'特防',spe:'速度',accuracy:'命中',evasion:'闪避'};
  const tag = ref => {
    const text = ref?.split(': ').slice(1).join(': ') || '';
    return (ref?.startsWith('p2') ? '对方 ' : '我方 ')+(labels.species[dex.species.get(text).num] || text);
  };
  for (const line of lines) {
    const [,event,ref,arg,value] = line.split('|');
    if (event === 'series') out.push('第 '+ref+' 局　我方 '+arg+' 比 '+value+' 对方');
    if (event === 'turn') out.push('第 '+ref+' 回合');
    if (event === 'move') out.push(tag(ref)+' 使用了 '+(labels.moves[dex.moves.get(arg).num] || arg));
    if (event === 'switch' || event === 'drag') out.push(tag(ref)+' 上场');
    if (event === 'faint') out.push(tag(ref)+' 倒下了');
    if (event === '-damage') out.push(tag(ref)+' 剩余 '+arg);
    if (event === '-heal') out.push(tag(ref)+' 回复至 '+arg);
    if (event === '-status') out.push(tag(ref)+' 陷入 '+arg);
    if (event === '-boost' || event === '-unboost') out.push(tag(ref)+' '+(boosts[arg] || arg)+(event === '-boost' ? ' +' : ' −')+value);
    if (event === '-terastallize') out.push(tag(ref)+' 太晶化为 '+arg);
    if (event === '-mega') out.push(tag(ref)+' 超级进化');
    if (event === '-immune') out.push('对 '+tag(ref)+' 无效');
    if (event === '-miss') out.push(tag(ref)+' 未命中');
    if (event === '-crit') out.push('击中要害');
    if (event === '-supereffective') out.push('效果绝佳');
    if (event === '-resisted') out.push('效果不理想');
    if (event === '-fail') out.push('行动失败');
    if (event === 'cant') out.push(tag(ref)+' 无法行动');
  }
  return out;
}

async function start({format,level,raw,capture}) {
  if (running) return;
  running = true;
  try {
    if (!ids.includes(format)) throw Error('请选择有效赛制');
    const {dex} = rules(format), notes = [], log = [];
    const team = !raw.trim() ? undefined : raw.trim().startsWith('[') ? JSON.parse(raw) : Teams.import(raw);
    if (raw.trim() && !team?.length) throw Error('未识别到队伍，请使用 Showdown 导出文本或 JSON 数组。');
    const assistant = createPolicy(draw());
    function send(kind,body) {
      postMessage({kind,...body,notes:notes.splice(0),log:log.splice(0)});
    }
    let tape;
    const onComplete = capture ? value => { tape = value; } : undefined;
    const result = await challenge({format,level,team,onComplete,show(lines) {
      if (lines) {
        log.push(...lines.split('\n'));
        notes.push(...commentary(lines.split('\n'),dex));
      }
    },ask(view,series) {
      const info = trainer(view,series);
      return new Promise(resolve => {
        current = (command,auto) => {
          const aided = command === 'assist' ? auto ? 2 : 1 : 0;
          if (command === 'assist') command = assistant(view).id;
          if (command !== 'quit' && !advertised(view,command)) {
            send('invalid',{message:'这组指令不能同时选择，请检查换入位置和特殊机制。'});
            return;
          }
          current = null;
          resolve(capture && command !== 'quit' ? {id:command,aided} : command);
        };
        send('position',{info});
      });
    }});
    send('end',tape ? {result,tape} : {result});
  } finally { running = false; current = null; }
}
self.onmessage = async ({data}) => {
  try {
    if (data.kind === 'draft') draft(data.format,data.token);
    else if (data.kind === 'start') await start(data);
    else if (data.kind === 'choose' && current) current(data.id,data.auto);
  } catch (e) { postMessage({kind:'problem',message:e.message}); }
};
postMessage({kind:'ready',formats:ids.map(id => [id,Dex.formats.get(id).name,briefing(rules(id))])});
