// Shared structural checks for the edge collector and local replay verifier.
// Passing these checks never establishes that a visitor is human or skilled.
export const CONSENT = 'omni-research-1';
export const LIMIT = 96000;
const integer = (v, lo=0, hi=0xffffffff) => Number.isInteger(v) && v>=lo && v<=hi;
const list = (a,min,max,fn) => Array.isArray(a) && a.length>=min && a.length<=max && a.every(fn);
export function shape(value, keys) {
  return !!value && typeof value==='object' && !Array.isArray(value) &&
    Object.keys(value).length===keys.length && keys.every(k=>Object.hasOwn(value,k));
}

function member(x) {
  return list(x,25,28,v=>integer(v,0,32767)) && x[0]>0 && x[4]<=3 && integer(x[5],1,100) &&
    x[6]<=255 && x[7]<=1 && x[8]<=1 && x[9]<=10 &&
    x.slice(12,18).every(v=>v<=255) && x.slice(18,24).every(v=>v<=31) && x.slice(24).every(v=>v>0);
}
const choice = a => list(a,0,6,i=>integer(i,1,72));
export function inspectTape(tape, formats) {
  if (!shape(tape,['format','level','roster','team','games']) || typeof tape.format!=='string' ||
      !Object.hasOwn(formats,tape.format) || !integer(tape.level,0,2) || !integer(tape.roster) ||
      !(integer(tape.team,0,15) || list(tape.team,1,6,member))) throw Error('Invalid match');
  let manual = 0, aided = 0, automatic = 0;
  const bestOf = formats[tape.format];
  const ok = list(tape.games,bestOf===1?1:2,bestOf,g=>
    shape(g,['seed','policy','steps','turn','winner']) && list(g.seed,4,4,n=>integer(n,0,65535)) &&
    integer(g.policy) && integer(g.turn,1,1000) && [null,'p1','p2'].includes(g.winner) &&
    list(g.steps,1,2000,s=>{
      if (!Array.isArray(s) || s.length!==3 || !integer(s[0],0,2) || !choice(s[1]) || !choice(s[2]) ||
          (!s[1].length && (s[0] || !s[2].length))) return false;
      if (s[1].length) {
        if (s[0]===2) ++automatic;
        else if (s[0]===1) ++aided;
        else ++manual;
      }
      return true;
    }));
  if (!ok) throw Error('Invalid game');
  return {manual,aided,automatic};
}
