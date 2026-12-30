'use strict';
const $ = id => document.getElementById(id);
const community = /* COMMUNITY */ null;
const el = (tag,text='',style='') => {
  const node = document.createElement(tag);
  if (style) node.className = style;
  node.textContent = text;
  return node;
};
const types = {Normal:'一般',Fire:'火',Water:'水',Electric:'电',Grass:'草',Ice:'冰',Fighting:'格斗',
  Poison:'毒',Ground:'地面',Flying:'飞行',Psychic:'超能力',Bug:'虫',Rock:'岩石',Ghost:'幽灵',
  Dragon:'龙',Dark:'恶',Steel:'钢',Fairy:'妖精',Stellar:'星晶'};
const colors = {
  Fire:['#8c2f14','#ffeadc'],Fighting:['#922a19','#ffe2da'],Water:['#195395','#e1efff'],
  Flying:['#354e93','#e4ebff'],Electric:['#764e00','#fff0b5'],Grass:['#195933','#daf3dc'],
  Ice:['#165d71','#d8f4fb'],Psychic:['#9b2453','#ffe1ed'],Fairy:['#87385b','#ffe3ef'],
  Poison:['#602e7a','#f0e0ff'],Ground:['#7d470e','#ffedcb'],Ghost:['#553786','#ebe3fe'],
  Bug:['#435e0a','#edf4cd'],Rock:['#755326','#f3ebd7'],Dragon:['#3d3e84','#e5e6ff'],
};
const mechanics = {mega:'超级进化',megax:'超级进化 X',megay:'超级进化 Y',zmove:'Z 招式',
  dynamax:'极巨化',terastallize:'太晶化',ultra:'究极爆发'};
const names = {atk:'攻击',def:'防御',spa:'特攻',spd:'特防',spe:'速度',accuracy:'命中',evasion:'闪避'};
const status = {brn:'灼伤',par:'麻痹',psn:'中毒',tox:'剧毒',slp:'睡眠',frz:'冰冻',fnt:'濒死'};
const typesOf = unit => unit.tera ? [unit.tera] : unit.types;
const text = values => values.filter(Boolean).join('　');
function badge(type) {
  const e = el('span',types[type] || type,'type');
  const [c,bg] = colors[type] || ['#29474c','#e3eeeb'];
  e.style.setProperty('--c',c); e.style.setProperty('--bg',bg);
  return e;
}
function title(unit) {
  const line = el('div','','title');
  line.append(el('b',unit.title),...typesOf(unit).map(badge),el('span',unit.original,'details'));
  return line;
}
function rosterLine(unit,i) {
  const li = el('li','','entry'), content = el('div');
  const build = text([unit.ability,unit.item]);
  content.append(title(unit));
  if (build) content.append(el('div',build,'details'));
  content.append(el('div',unit.moves.join(' / '),'sub'));
  li.append(el('div',String(i+1).padStart(2,'0'),'no'),content);
  return li;
}
function button(name,act,selected) {
  const b = el('button',name);
  b.onclick = act;
  if (selected !== undefined) b.setAttribute('aria-pressed',String(selected));
  return b;
}

let engine, formats, token = 0, generated = '', busy = false, playing = false, automatic = false;
let position, choices = [], teamOrder = [], turns = [], timer;
const isManual = () => !$('manual').hidden;
const format = () => $('format').value;
const showError = msg => {
  $('error').textContent = msg || '';
  $('error').hidden = !msg;
};
function setupState() {
  $('start').disabled = busy || (isManual() ? !$('raw').value.trim() : !generated);
  $('redraft').disabled = busy || isManual() || !generated;
  $('custom').disabled = busy || !formats;
  $('switches').disabled = busy || !formats;
}
function refresh() {
  showError();
  generated = '';
  const lines = formats.find(([id])=>id===format())[2];
  $('brief').replaceChildren(...lines.map((line,i) => el(i ? 'p' : 'strong',line)));
  ++token;
  if (!isManual()) {
    $('progress').textContent = '正在按赛制校验阵容…';
    $('roster').setAttribute('aria-busy','true');
    engine.postMessage({kind:'draft',format:format(),token});
  } else {
    $('roster').setAttribute('aria-busy','false');
    $('progress').textContent = '';
  }
  setupState();
}
function selectGen(gen,selected) {
  const available = formats.filter(([id]) => Number(id[3]) === gen);
  $('format').replaceChildren(...available.map(([id,name]) => new Option(name.replace(/^\[Gen \d\] /,''),id)));
  $('format').value = selected || 'gen'+gen+'ou';
  for (const b of $('generations').children) b.setAttribute('aria-pressed',String(b.textContent === String(gen)));
  refresh();
}
$('format').onchange = refresh;
$('redraft').onclick = refresh;
$('raw').oninput = setupState;
$('custom').onclick = () => {
  $('manual').hidden = !$('manual').hidden;
  $('automatic').hidden = isManual();
  $('custom').textContent = isManual() ? '自动组队' : '导入队伍';
  $('redraft').hidden = isManual();
  refresh();
  if (isManual()) $('raw').focus();
};
$('start').onclick = () => {
  if (busy || $('start').disabled) return;
  showError();
  busy = true;
  setupState();
  turns = [];
  $('history').replaceChildren();
  $('rawLog').textContent = '';
  $('progress').textContent = '正在准备对战…';
  engine.postMessage({kind:'start',format:format(),level:Number($('level').value),capture:!!community,
    raw:isManual() ? $('raw').value : generated});
};

function bar(u) {
  const block = el('div','','unit');
  if (!u) { block.textContent = '空位'; return block; }
  block.append(title(u));
  if (u.hp) {
    const [hp,s] = u.hp.split(' '), [n,max=1] = hp.split('/').map(Number);
    const line = el('div','','health'), fill = el('i');
    fill.style.width = Math.min(100,100*n/max)+'%';
    line.append(fill);
    block.append(line,el('div',text(['Lv.'+u.level,'HP '+hp,status[s],u.tera && '太晶化'])));
  }
  const spec = text([u.item,u.ability,u.nature,u.teraType && '太晶属性 '+(types[u.teraType] || u.teraType)]);
  if (spec) block.append(el('div',spec,'details'));
  const shifts = Object.entries(u.boosts || {}).filter(([,v])=>v).map(([k,v]) =>
    (names[k] || k)+(v>0 ? '+' : '')+v);
  if (shifts.length) block.append(el('div',shifts.join(' / ')));
  if (u.moves.length) block.append(el('div',u.moves.join(' / '),'sub'));
  return block;
}
function stage(p) {
  const s = $('stage');
  s.replaceChildren(el('h3',p.preview ? p.sheets ? '对方公开队表' : '对方公开阵容' : '对方在场'));
  const enemy = el('div','','turnside enemy');
  enemy.append(...p.enemy.map(bar));
  s.append(enemy);
  if (p.preview) return;
  if (p.field.length) s.append(el('p',p.field.join(' / '),'muted'));
  const mine = el('div','','turnside');
  mine.append(...p.team.slice(0,p.menus.length).map(bar));
  s.append(el('h3','我方在场'),mine);
  if (p.known.length || p.previewList.length) {
    const details = el('details');
    details.append(el('summary','对方已公开的信息'));
    if (p.sheets) {
      const sheet = el('div','','turnside enemy');
      sheet.append(...p.previewList.map(bar));
      details.append(el('p','赛前公开队表','muted'),sheet);
    } else if (p.previewList.length)
      details.append(el('p','选出前预览　'+p.previewList.map(x => x.title+' '+x.detail).join(' / '),'muted'));
    const seen = el('div','','turnside enemy');
    seen.append(...p.known.map(bar));details.append(seen);s.append(details);
  }
}
function updateSubmit() {
  const p = position;
  $('submit').disabled = busy || automatic || (p.preview ? teamOrder.length !== p.bring : !choices.every(Boolean));
  $('submit').textContent = p.preview ? '确认出战（'+teamOrder.length+' / '+p.bring+'）' :
    p.forced ? '确认换人' : '确认行动';
  $('assist').disabled = busy || automatic;
  $('orders').inert = busy || automatic;
}
function preview(p) {
  const list = el('div','','choices');
  const budget = el('p','','muted');
  const total = order => order.reduce((sum,i)=>sum+p.team[i].level,0);
  // Only suggest picks which still allow a complete legal lineup.
  function fits(i) {
    if (!p.maxTotalLevel) return true;
    const chosen = [...teamOrder,i];
    const rest = p.team.map((m,k)=>k).filter(k=>!chosen.includes(k))
      .sort((a,b)=>p.team[a].level-p.team[b].level);
    return total(chosen.concat(rest.slice(0,p.bring-chosen.length))) <= p.maxTotalLevel;
  }
  const update = () => {
    if (p.maxTotalLevel) budget.textContent = '上场总等级 '+total(teamOrder)+' / '+p.maxTotalLevel;
    [...list.children].forEach((b,i) => {
      const pos = teamOrder.indexOf(i), mon = p.team[i];
      b.setAttribute('aria-pressed',String(pos !== -1));
      b.disabled = pos === -1 && teamOrder.length < p.bring && !fits(i);
      b.replaceChildren(el('b',(pos === -1 ? '' : (pos+1)+' · ')+mon.title+' '+mon.detail),
        el('span',text([p.maxTotalLevel && 'Lv.'+mon.level,mon.ability,mon.item])),el('span',mon.moves.join(' / ')));
    });
    updateSubmit();
  };
  p.team.forEach((m,i) => list.append(button('',() => {
    if (teamOrder.includes(i)) teamOrder = teamOrder.filter(x => x !== i);
    else if (teamOrder.length < p.bring) teamOrder.push(i);
    else { showError('已选满，先点已选成员取消，再换人。'); return; }
    showError();update();
  })));
  $('orders').append(el('h2','按出场顺序选 '+p.bring+' 只'));
  if (p.maxTotalLevel) $('orders').append(budget);
  $('orders').append(list,button('按阵容顺序补齐',()=>{
    for (let i=0;i<p.team.length && teamOrder.length<p.bring;++i)
      if (!teamOrder.includes(i) && fits(i)) teamOrder.push(i);
    showError();update();
  }));
  update();
}
function order(p,i) {
  const menu = p.menus[i], section = el('section','','action'), list = el('div','','choices');
  const options = [...new Set(menu.filter(x=>x.kind==='move').map(x=>x.mechanic))];
  const mode = el('select');
  mode.id = 'mechanic'+i;
  const bench = el('details'), swaps = el('div','','choices');
  const summary = el('summary','替换在场成员');
  bench.append(summary,swaps);
  const controls = [];
  const headline = (i+1)+' · '+(p.team[i]?.title || '空位');
  section.append(el('h2',headline));
  if (options.length) {
    options.sort((a,b) => !a ? -1 : !b ? 1 : 0);
    for (const m of options) mode.append(new Option(mechanics[m] || '普通招式',m));
    if (options.length>1) {
      const label = el('label','出招方式');
      label.htmlFor = mode.id; section.append(label,mode);
    }
  }
  const mark = () => {
    for (const [b,x] of controls) b.setAttribute('aria-pressed',String(choices[i] === x.id));
    const swap = controls.find(([,x]) => choices[i] === x.id && x.kind === 'switch');
    summary.textContent = swap ? '将换入 '+p.team[swap[1].slot].title : '替换在场成员';
    updateSubmit();
  };
  const draw = () => {
    list.replaceChildren();swaps.replaceChildren();controls.length = 0;
    for (const x of menu) {
      if (x.kind==='move' && mode.value !== x.mechanic) continue;
      const b = button('',()=>{ choices[i] = x.id; showError(); mark(); });
      let label, help;
      if (x.kind === 'move') {
        label = x.move;
        if (x.target) {
          const ally = x.target<0, at = Math.abs(x.target)-1;
          const name = (ally ? p.team : p.enemy)[at]?.title || '空位';
          label += ' · '+(ally ? '我' : '敌')+(at+1)+' '+name;
        }
        help = text([types[x.type] || x.type,x.base && '威力 '+x.base,x.pp != null && 'PP '+x.pp]);
      } else if (x.kind==='switch' || x.kind==='revive') {
        const mon = p.team[x.slot];
        label = (x.kind==='switch' ? '换入 ' : '复活 ')+mon.title+' '+mon.detail;
        help = text([mon.hp,mon.item]);
        b.append(el('b',label),el('span',help),el('span',mon.moves.join(' / ')));
      } else label = x.kind === 'shift' ? '移至中间' : '跳过';
      if (!b.childNodes.length) {
        b.append(el('b',label));
        if (help) b.append(el('span',help));
      }
      if (x.kind === 'switch' && !p.forced) swaps.append(b);
      else list.append(b);
      controls.push([b,x]);
    }
    bench.hidden = !swaps.childElementCount;
    if (menu.length === 1) choices[i] = menu[0].id;
    mark();
  };
  mode.onchange = () => { choices[i] = null;showError();draw(); };
  section.append(list,bench); $('orders').append(section);
  draw();
}
function positionView(p) {
  const first = !playing;
  playing = true;busy = false;position = p;
  choices = Array(p.menus.length).fill(null);teamOrder = [];
  $('setup').hidden = true;$('arena').hidden = false;$('leave').hidden = false;
  $('context').textContent = '第 '+format()[3]+' 世代　'+$('format').selectedOptions[0].text+'　/　'+$('level').selectedOptions[0].text;
  if (p.series) $('context').textContent += '　/　第 '+(p.series.games+1)+' 局　我方 '+p.series.p1+' 比 '+p.series.p2+' 对方';
  $('heading').textContent = p.preview ? '选择首发' : '第 '+p.turn+' 回合'+(p.forced ? '　换人' : '');
  $('progress').textContent = p.error ? '裁判要求重新选择，可用指令已更新。' : '';
  showError();
  $('orders').replaceChildren();$('buttons').hidden = false;$('again').hidden = true;
  stage(p);
  if (p.preview) preview(p); else p.menus.forEach((_,i)=>order(p,i));
  updateSubmit();
  if (first || !automatic) {
    $('heading').focus({preventScroll:true});window.scrollTo(0,0);
  }
  schedule();
}
function choose(id) {
  if (busy || !playing || !position) return;
  clearTimeout(timer);
  busy = true;updateSubmit();showError();
  $('progress').textContent = '裁判结算中…';
  engine.postMessage({kind:'choose',id,auto:automatic});
}
$('submit').onclick = () => choose(position.preview ? 'team '+teamOrder.map(n=>n+1).join('') : choices.join(', '));
$('assist').onclick = () => choose('assist');
function schedule() {
  clearTimeout(timer);
  if (automatic && playing && !busy && !$('confirm').open) timer = setTimeout(()=>choose('assist'),850);
}
function automate(value) {
  automatic = value;
  $('auto').textContent = automatic ? '暂停自动对战' : '自动对战';
  $('auto').setAttribute('aria-pressed',String(automatic));
  if (position) updateSubmit();
  schedule();
}
$('auto').onclick = () => automate(!automatic);
$('leave').onclick = () => { clearTimeout(timer);$('confirm').showModal(); };
$('cancel').onclick = () => $('confirm').close();
$('confirm').onclose = schedule;
$('quit').onclick = () => { automate(false);$('confirm').close();home(); };
function home() {
  community?.reset();
  playing = false; position = null;busy = false;
  automate(false);
  $('setup').hidden = false;$('arena').hidden = true;$('leave').hidden = true;
  $('context').textContent = 'BATTLE LAB';
  $('heading').textContent = '挑战对战 AI';
  $('heading').focus();showError();
  init(true);
}
$('again').onclick = home;
$('save').onclick = () => {
  const link = el('a');
  link.href = URL.createObjectURL(new Blob([turns.join('\n')+'\n'],{type:'text/plain;charset=utf-8'}));
  link.download = 'omni-'+format()+'-p1.txt';link.click();
  setTimeout(()=>URL.revokeObjectURL(link.href),1500);
};
function message({data}) {
  if (data.notes) {
    const h = $('history');
    for (const note of data.notes) h.append(el('li',note,note.startsWith('第 ') ? 'round' : ''));
    h.scrollTop = h.scrollHeight;
    turns.push(...data.log);
    $('rawLog').textContent = turns.join('\n');
  }
  switch (data.kind) {
  case 'ready': {
    formats = data.formats;
    const chosen = format() || community?.initial(formats) || 'gen9ou';
    $('generations').replaceChildren(...Array.from({length:9},(_,i)=>{
      const b = button(String(i+1),()=>selectGen(i+1),i===8);
      b.setAttribute('aria-label','第 '+(i+1)+' 世代');
      return b;
    }));
    selectGen(Number(chosen[3]),chosen);
    break;
  }
  case 'draft':
    if (data.token !== token) return;
    generated = data.raw;
    $('progress').textContent = '';
    $('lineup').replaceChildren(...data.roster.map(rosterLine));
    $('roster').setAttribute('aria-busy','false');setupState();
    break;
  case 'position': positionView(data.info);break;
  case 'invalid':
    busy = false;showError(data.message);$('progress').textContent = '';automate(false);break;
  case 'end': {
    community?.finish(data.tape);
    position = null;busy = false;playing = false;automate(false);
    const result = data.result;
    const winner = result.winner === 'p1' ? '我方获胜' : result.winner ? '对手获胜' : result.truncated ? '已达回合上限' : '平局';
    $('heading').textContent = result.series ? winner+'　·　'+result.series.p1+' 比 '+result.series.p2 :
      winner+'　·　第 '+result.turn+' 回合';
    if (result.series) $('context').textContent = $('format').selectedOptions[0].text+'　/　系列赛结束';
    $('orders').replaceChildren();$('stage').replaceChildren(el('h2','本局结束'),el('p','可以导出本局玩家视角记录。','muted'));
    $('progress').textContent = '';
    $('buttons').hidden = true;$('leave').hidden = true;$('again').hidden = false;
    $('heading').focus(); break;
  }
  case 'problem':
    busy = false;
    if (playing) home();
    $('progress').textContent = '';
    $('roster').setAttribute('aria-busy','false');showError(data.message);setupState();break;
  }
}
let script;
async function init(restart=false) {
  if (engine) engine.terminate();
  $('start').disabled = true;$('switches').disabled = true;$('custom').disabled = true;$('redraft').disabled = true;
  $('progress').textContent = '正在载入本地裁判和策略…';
  function failed(e) {
    $('progress').textContent = '';
    showError('无法启动本地对战，请用支持 WebAssembly 和解压流的新版浏览器重新打开。 '+(e.message || ''));
  }
  try {
    if (!restart) {
      const data = Uint8Array.from(atob($('payload').textContent),c => c.charCodeAt(0));
      const stream = new Blob([data]).stream().pipeThrough(new DecompressionStream('gzip'));
      script = URL.createObjectURL(new Blob([await new Response(stream).arrayBuffer()],{type:'text/javascript'}));
    }
    engine = new Worker(script);
    engine.onmessage = message;engine.onerror = failed;
  } catch (e) { failed(e); }
}
init();
