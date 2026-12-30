'use strict';
// Entirely offline. The only payload here is data embedded by book.py.
const main=document.getElementById('main');
function el(tag,text='',cls='') {
  const node=document.createElement(tag);
  node.className=cls;
  node.textContent=text;
  return node;
}
function link(text,href) {
  const node=el('a',text);
  node.href=href;
  return node;
}
function button(id,text,action) {
  const node=el('button',text);
  node.id=id;
  node.type='button';
  node.onclick=action;
  return node;
}
const num=n=>n.toLocaleString('zh-CN');
const stamp=t=>new Date(1000*t).toISOString().slice(0,10);
function banner(format,detail) {
  const head=el('header'), title=el('h1',format);
  head.append(el('b','OMNI　/　'+(detail?'逐回合复盘':'本地对局')),title,
    link('资料库',detail?'../../index.html':'../index.html'));
  main.replaceChildren(head);
  document.title=format+' · 本地复盘';
}

function catalog({format,rows,p90}) {
  banner(format,false);
  const step=24, health=rows.reduce((s,r)=>s+(r[2]?1:0),0);
  const league=rows.reduce((s,r)=>s+r[5],0);
  main.append(el('p','SPL XVII 赛事 '+num(league)+' 场　·　双高分候选 '+num(health)+' 场'+
    (p90?'　·　双方积分门槛 '+num(p90):''),'lead'));
  const form=el('section','','filters'), params=new URLSearchParams(location.hash.slice(1));
  const control=(name,id,kind,list)=>{
    const label=el('label',name),input=el(list?'select':'input');
    if (list) for (const [v,t] of list) input.add(new Option(t,v));
    else { input.type=kind; if (kind==='number') {input.min=0;input.max=9999;} }
    input.id=id;
    const v=params.get(id);
    if (v && (!list || list.some(l=>l[0]===v))) input.value=v;
    label.append(input);form.append(label);return input;
  };
  const source=control('来源','src','',[['','全部来源'],['spl','仅 SPL XVII'],['ranked','仅双高分']]);
  const min=control('双方最低积分','min','number'), turns=control('最少回合','turns','number');
  min.placeholder=p90||'不限';turns.placeholder='不限';
  const search=control('对局编号','q','search');
  search.placeholder='搜索 ID';
  const sort=control('排序','sort','',[['','赛事优先'],['rating','双方积分'],['recent','最新上传'],['turns','回合最多']]);
  const controls=[source,min,turns,search,sort];
  source.options[1].disabled=!league;
  source.options[2].disabled=!health;
  if (!health) {min.disabled=true;min.value='';}
  const reset=button('reset','重置',()=>{controls.forEach(x=>{x.value='';});update();});
  form.append(reset);
  const pager=el('nav'), counter=el('span'), pages=el('span','','controls');
  counter.setAttribute('aria-live','polite');
  const prev=button('prev','上一页',()=>render(offset-1)), next=button('next','下一页',()=>render(offset+1));
  pages.append(prev,next);pager.append(counter,pages);
  const list=el('section','','list');list.id='list';
  main.append(form,pager,list,
    el('p','对局按公开赛事与赛制内双方开局积分筛选。积分无法认证真人身份。回合数少可能是提前退出，建议先核对过程。积分留空时，仍可能显示没有排名的赛事。','note'));
  let results=[],offset=0;
  function update(index=0) {
    const q=search.value.trim().toLowerCase();
    const bound=Math.max(0,+min.value), limit=Math.max(0,+turns.value);
    results=rows.filter(r=>(source.value==='spl'?r[5]:source.value==='ranked'?r[2]:true) &&
      Math.min(r[2],r[3])>=bound && r[4]>=limit && (!q||r[0].includes(q)));
    const k=sort.value;
    if (k) {
      const score=r=>k==='recent'?r[1]:k==='turns'?r[4]:Math.min(r[2],r[3]);
      results.sort((a,b)=>score(b)-score(a));
    }
    render(index);
  }
  function render(index) {
    const count=Math.max(1,Math.ceil(results.length/step));
    offset=Math.min(count-1,Math.max(0,index));
    prev.disabled=!offset;next.disabled=offset+1>=count;
    counter.textContent=num(results.length)+' 场 · 第 '+num(offset+1)+' / '+num(count)+' 页';
    const state=new URLSearchParams();
    for (const c of controls) if (c.value) state.set(c.id,c.value);
    if (offset) state.set('page',offset+1);
    history.replaceState(null,'','#'+state);
    list.replaceChildren();
    if (!results.length) list.append(el('p','没有符合条件的对局。请调整筛选条件。'));
    for (const [id,time,p1,p2,n,spl,part] of results.slice(step*offset,step*(offset+1))) {
      const row=link('','events/'+String(part).padStart(4,'0')+'.html#'+id);
      row.append(el('b',spl?'SPL XVII':'双高分',spl?'league':''), el('code',id),
        el('span',p1?p1+' / '+p2:'积分未列出'), el('span',n+' 回合'+(n<5?' · 短局':'')),
        el('time',stamp(time)), el('strong','复盘 ›'));
      list.append(row);
    }
  }
  for (const c of controls) c.oninput=()=>update();
  const start=Number(params.get('page'));
  update(Number.isSafeInteger(start)?start-1:0);
}

const tags={
  switch:'上场',drag:'被换入',replace:'解除伪装',detailschange:'形态变化',move:'使用',
  cant:'未能出招',faint:'倒下','-heal':'回复后','-sethp':'体力变为','-damage':'受伤后',
  '-status':'进入状态','-curestatus':'解除状态','-mega':'超级进化','-terastallize':'太晶化',
  '-zpower':'释放 Z 力量','-activate':'效果触发','-ability':'特性','-item':'公开道具','-enditem':'失去道具',
  '-immune':'免疫','-miss':'没有命中','-crit':'受到击中要害的攻击','-supereffective':'受到效果绝佳的攻击',
  '-resisted':'受到效果不理想的攻击','-fail':'行动失败',
};
const status={slp:'睡眠',frz:'冰冻',brn:'灼伤',par:'麻痹',psn:'中毒',tox:'剧毒',flinch:'畏缩',recharge:'需要休息'};
const side=slot=>(slot[1]==='1'?'甲':'乙')+slot.slice(2).toUpperCase();
function reader({format,events}) {
  banner(format,true);
  const key=location.hash.slice(1);
  const back=link('返回本赛制','../games.html');
  if (document.referrer.startsWith('file:') && document.referrer.endsWith('/games.html'))
    back.onclick=e=>{e.preventDefault();history.back();};
  const info=el('nav');
  info.append(el('code',key),back);main.append(info);
  if (!Object.hasOwn(events,key)) {main.append(el('p','没有找到对局。请从本赛制列表进入。'));return;}
  const [steps,winner]=events[key];
  if (steps[steps.length-1][0]<5) main.append(el('p','短局 · 不满 5 回合，请核对是否提前结束。','short'));
  const timeline=el('section','','track');
  const pos=el('h2'), slider=el('input');
  slider.type='range'; slider.min=0; slider.max=steps.length-1;
  slider.setAttribute('aria-label','对战时间轴');
  let current=0;
  const controls=el('div','','controls');
  const start=button('first','开场',()=>show(0)), prev=button('prev','上一回合',()=>show(current-1));
  const next=button('next','下一回合',()=>show(current+1)), end=button('last','结局',()=>show(steps.length-1));
  controls.append(start,prev,next,end);
  timeline.append(pos,slider,controls);
  const log=el('ol'),outcome=el('p','','winner');
  log.id='events';pos.setAttribute('aria-live','polite');
  const earlier=el('details'), historyList=el('ol');
  earlier.id='earlier';
  earlier.append(el('summary','此前的上场和形态变化'),historyList);
  main.append(timeline,earlier,log,outcome,
    el('p','按旁观者可见顺序摘录上场、招式和部分效果，省略聊天、昵称和若干结算事件。甲、乙表示双方，A、B、C 表示位置。被其他效果触发的招式也会显示，不能据此推断原始指令。','note'));
  function show(i) {
    current=Math.max(0,Math.min(steps.length-1,i));
    const [turn,items]=steps[current];
    pos.textContent=(turn?'第 '+turn+' 回合':'开场')+' / '+steps[steps.length-1][0];
    slider.value=current;
    start.disabled=prev.disabled=!current;
    end.disabled=next.disabled=current===steps.length-1;
    earlier.hidden=!current;
    historyList.replaceChildren();
    for (let n=0;n<current;n++) {
      const [at,prior]=steps[n];
      for (const [actor,event,value] of prior) if (['switch','drag','replace','detailschange'].includes(event)) {
        const row=el('li','',actor[1]==='1'?'home':'away');
        row.append(el('b',side(actor)),el('span',(at?'第 '+at+' 回合':'开场')+' · '+tags[event]+' '+value));
        historyList.append(row);
      }
    }
    log.replaceChildren();
    for (const [actor,event,value,target] of items) {
      const row=el('li','',actor[1]==='1'?'home':'away');
      const text=el('span',tags[event]||'效果');
      if (value) text.append(el('strong',' '+(Object.hasOwn(status,value)?status[value]:value)));
      if (target) text.append(document.createTextNode(event==='move'?' → '+side(target):' · '+target));
      row.append(el('b',side(actor)),text);log.append(row);
    }
    if (!items.length) log.append(el('li','本段没有可列出的事件。'));
    outcome.hidden=!end.disabled;
    outcome.textContent=end.disabled?({p1:'甲方获胜',p2:'乙方获胜',tie:'平局',end:'比赛已结束，胜方未能确认'})[winner]:'';
  }
  slider.oninput=()=>show(Number(slider.value));
  document.addEventListener('keydown',event=>{
    if (event.target===slider || event.altKey || event.ctrlKey || event.metaKey) return;
    if (event.key==='ArrowLeft') show(current-1);
    if (event.key==='ArrowRight') show(current+1);
  });
  show(0);
}

async function run() {
  const payload=document.getElementById('payload');
  const compressed=atob(payload.textContent);
  payload.remove();
  const bytes=new Uint8Array(compressed.length);
  for (let i=0;i<bytes.length;i++) bytes[i]=compressed.charCodeAt(i);
  const stream=new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
  const data=await new Response(stream).json();
  if (data.rows) catalog(data); else reader(data);
}
run().catch(e=>{
  main.replaceChildren(el('p','打开失败。请使用支持 gzip 解压的现代浏览器，并检查本地文件是否完整。'));
  console.error(e);
});
