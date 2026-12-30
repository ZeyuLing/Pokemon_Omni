function sharing(build,consent) {
  let tape,receipt='',sending=false;
  function initial(formats) {
    const hash=new URLSearchParams(location.hash.slice(1));
    const format=hash.get('format'), level=hash.get('level');
    $('invite').disabled=false;
    if (!formats.some(([id])=>id===format)) return;
    if (['0','1','2'].includes(level)) $('level').value=level;
    return format;
  }
  $('invite').onclick=async()=>{
    const url=new URL(location.pathname,location.origin);
    url.hash=new URLSearchParams({format:$('format').value,level:$('level').value});
    try {
      await navigator.clipboard.writeText(url.href);
      $('invite').textContent='已复制链接';
      setTimeout(()=>{ $('invite').textContent='复制挑战链接'; },1800);
    } catch {
      window.prompt('复制赛制和难度链接',url.href);
    }
  };
  function reset() {
    tape=null;receipt='';
    $('allow').checked=false;
    $('send').disabled=true;
    $('receipt').textContent=$('inspect').textContent=$('sent').textContent='';
    $('contribute').hidden=$('proof').hidden=true;
    $('proposal').hidden=false;
    $('copy').textContent='复制撤回码';
  }
  function finish(record) {
    reset();
    if (!record) return;
    const counts=[0,0,0];
    for (const g of record.games) for (const [mode,p1] of g.steps) if (p1.length) counts[mode]++;
    if (!counts[0]) return;
    tape=record;
    $('contribute').hidden=false;
    $('counts').textContent='手动 '+counts[0]+' 次 · 辅助 '+counts[1]+' 次 · 自动 '+counts[2]+' 次';
    $('inspect').textContent=JSON.stringify({consent,build,tape},null,2);
  }
  function lock(value) {
    sending=value;
    for (const id of ['again','allow','undo','remove']) $(id).disabled=value;
    $('send').disabled=value || !$('allow').checked;
  }
  async function request(method,data) {
    const response=await fetch('/api/matches',{method,headers:{'Content-Type':'application/json'},
      credentials:'omit',referrerPolicy:'no-referrer',body:JSON.stringify(data),
      signal:AbortSignal.timeout(15000)});
    if (!response.ok) throw Error(String(response.status));
    const body=await response.json();
    if (body.code!==(method==='POST'?'pending':'removed')) throw Error('unexpected');
  }
  $('allow').onchange=()=>{ $('send').disabled=sending || !$('allow').checked; };
  $('send').onclick=async()=>{
    if (!tape || !$('allow').checked || sending) return;
    lock(true);
    receipt ||= Array.from(crypto.getRandomValues(new Uint8Array(24)),v=>v.toString(16).padStart(2,'0')).join('');
    $('sent').textContent='正在提交…';
    try {
      await request('POST',{tape,build,consent,receipt});
      $('proposal').hidden=true;
      $('sent').textContent='已收到，等待复盘审核。';
    } catch (e) {
      $('sent').textContent=e.message==='409'?'版本已更新，本场未提交。':
        e.message==='429'?'提交过于频繁或本场已收录，请稍后重试。':'未能确认提交结果。可以重试，或凭下方撤回码删除。';
    } finally {
      $('receipt').textContent=receipt;
      $('proof').hidden=false;
      lock(false);
    }
  };
  $('copy').onclick=async()=>{
    try { await navigator.clipboard.writeText(receipt); $('copy').textContent='已复制'; }
    catch { $('copy').textContent='请选中上方撤回码复制'; }
  };
  async function remove(code,status) {
    if (sending) return;
    if (!/^[0-9a-f]{48}$/.test(code)) { status.textContent='请检查撤回码是否完整。';return; }
    lock(true);
    status.textContent='正在撤回…';
    try {
      await request('DELETE',{receipt:code});
      if (code===receipt) {
        $('proof').hidden=$('proposal').hidden=true;
        $('sent').textContent='已处理撤回请求。';
        tape=null;receipt='';$('receipt').textContent=$('inspect').textContent='';
      }
      status.textContent='已处理。若撤回码匹配，服务器记录已删除。';
      $('removeCode').value='';
    } catch { status.textContent='撤回未确认，请保留撤回码并重试。'; }
    finally { lock(false); }
  }
  $('undo').onclick=()=>remove(receipt,$('sent'));
  $('remove').onclick=()=>remove($('removeCode').value.trim().toLowerCase(),$('removed'));
  return {initial,reset,finish};
}
