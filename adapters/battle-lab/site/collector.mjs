import {CONSENT,LIMIT,shape,inspectTape} from './contract.mjs';

const reply = (status,code) => Response.json({code},{status,headers:{
  'Cache-Control':'no-store','X-Content-Type-Options':'nosniff',
}});
async function sha(text) {
  const hash = await crypto.subtle.digest('SHA-256',new TextEncoder().encode(text));
  return Array.from(new Uint8Array(hash),n=>n.toString(16).padStart(2,'0')).join('');
}
async function input(request) {
  if (Number(request.headers.get('Content-Length'))>LIMIT) throw Error('size');
  const reader = request.body.getReader(), decoder = new TextDecoder('utf-8',{fatal:true});
  let bytes=0, text='';
  for (;;) {
    const {value,done}=await reader.read();
    if (done) break;
    bytes+=value.length;
    if (bytes>LIMIT) { await reader.cancel(); throw Error('size'); }
    text+=decoder.decode(value,{stream:true});
  }
  return JSON.parse(text+decoder.decode());
}

export async function collect(request,env,build,formats) {
  // There is no public listing or replay retrieval endpoint.
  if (!['POST','DELETE'].includes(request.method)) return reply(405,'method');
  if (request.headers.get('Origin')!==new URL(request.url).origin ||
      !/^application\/json(?:;|$)/i.test(request.headers.get('Content-Type') || '')) return reply(403,'origin');
  let payload;
  try { payload = await input(request); } catch { return reply(400,'body'); }
  if (typeof payload?.receipt!=='string' || !/^[0-9a-f]{48}$/.test(payload.receipt)) return reply(400,'receipt');
  const proof = await sha(payload.receipt);
  try {
    if (request.method==='DELETE') {
      if (!shape(payload,['receipt'])) return reply(400,'input');
      await env.DB.prepare('DELETE FROM matches WHERE receipt_hash=?').bind(proof).run();
      return reply(200,'removed');
    }
    if (!shape(payload,['receipt','consent','build','tape']) || payload.consent!==CONSENT) return reply(400,'consent');
    if (payload.build!==build) return reply(409,'version');
    let stats;
    try { stats = inspectTape(payload.tape,formats); } catch { return reply(400,'input'); }
    if (!stats.manual) return reply(422,'automatic');
    const {format,level,team,roster,games}=payload.tape;
    const tape=JSON.stringify({format,level,roster,team,games:games.map(({seed,policy,steps,turn,winner})=>
      ({seed,policy,steps,turn,winner}))});
    const id=await sha(build+'\n'+tape), now=Math.floor(Date.now()/1000);
    // A bounded write window without storing network identifiers. Only
    // structural validation happens here. Local replay and review are required.
    const saved=await env.DB.prepare(
      'INSERT OR IGNORE INTO matches (id,receipt_hash,created_at,consent,build,format,manual,aided,automatic,tape) '+
      'SELECT ?,?,?,?,?,?,?,?,?,? WHERE (SELECT COUNT(*) FROM matches WHERE created_at>=?) < 120'
    ).bind(id,proof,now,CONSENT,build,format,stats.manual,stats.aided,stats.automatic,tape,now-60).run();
    if (!saved.meta?.changes) {
      const prior=await env.DB.prepare('SELECT 1 AS ok FROM matches WHERE id=? AND receipt_hash=?').bind(id,proof).first();
      if (!prior) return reply(429,'limited');
    }
    return reply(200,'pending');
  } catch {
    return reply(503,'unavailable');
  }
}
