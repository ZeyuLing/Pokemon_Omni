// A read-only CommonJS module table for this worker. No network, eval,
// process, external files or browser storage are available through require.
const path = {
  resolve(...args) {
    const out = [];
    for (const part of args.join('/').replaceAll('\\','/').split('/')) {
      if (!part || part === '.') continue;
      if (part === '..') out.pop();
      else out.push(part);
    }
    return '/'+out.join('/');
  },
};
const files = {
  readdirSync(name) {
    if (name === '/dist/data/mods') return mods;
    throw Error('Unknown directory');
  },
  readFileSync(name) {
    if (name === '/build/battle-ai/agent.wasm') return wasm;
    throw Error('Unknown file');
  },
};
function equal(a,b) {
  if (Object.is(a,b)) return true;
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object' || Array.isArray(a) !== Array.isArray(b)) return false;
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length && keys.every(k => Object.hasOwn(b,k) && equal(a[k],b[k]));
}
const builtins = {
  path,fs:files,util:{isDeepStrictEqual:equal},'readline/promises':{},
  crypto:{randomBytes(n) {
    const buffer = crypto.getRandomValues(new Uint8Array(n));
    return {readUInt32LE(offset) { return new DataView(buffer.buffer).getUint32(offset,true); }};
  }},
};
const cache = new Map();
function load(name,base='/') {
  name = name.replace(/^node:/,'');
  if (Object.hasOwn(builtins,name)) return builtins[name];
  if (name === 'pokemon-showdown') name = '/lab/reference.cjs';
  if (name.startsWith('.') || name.startsWith('/')) {
    name = path.resolve(name.startsWith('/') ? '/' : base,name).replace(/\.js$/,'');
  }
  if (!Object.hasOwn(modules,name)) throw Object.assign(Error("Cannot find module '"+name+"'"),{code:'MODULE_NOT_FOUND'});
  if (cache.has(name)) return cache.get(name).exports;
  const module = {exports:{}}, dir = name.slice(0,name.lastIndexOf('/'));
  cache.set(name,module);
  try {
    modules[name](module,module.exports,id => load(id,dir),dir);
    return module.exports;
  } catch (e) { cache.delete(name); throw e; }
}
load('/client');
