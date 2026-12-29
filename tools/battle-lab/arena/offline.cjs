#!/usr/bin/env node
'use strict';
// Build a local, text-only exhibition. Bundle only the locked simulator modules,
// our policy/adapters and localized labels. No replay archive or game assets.
const path = require('node:path');
const fs = require('node:fs');
const {createRequire} = require('node:module');
const {gzipSync} = require('node:zlib');
const {Dex,version} = require('../reference.cjs');
const {ids} = require('./formats.cjs');
const {rules} = require('./menu.cjs');
const {binary} = require('./agent.cjs');
const root = path.resolve(__dirname,'../../..');
const ui = path.join(root,'adapters/battle-lab');
const local = file => fs.readFileSync(path.join(ui,file),'utf8');
const resolve = createRequire(path.join(root,'tools/legality-reference/package.json'));
const pkg = resolve.resolve('pokemon-showdown/package.json');
const ps = path.dirname(pkg);
const chacha = createRequire(pkg).resolve('ts-chacha20');
const js = new Map();
const read = f => fs.readFileSync(f,'utf8');

// The upstream loader resolves inherited mods dynamically. Run its own data
// loader at build time and include all the required ancestors.
for (const f of ids) {
  const {dex} = rules(f);
  dex.includeData();
}
Dex.items.get('leftovers'); // trigger lazy description tables used by validation
const modules = Object.keys(require.cache);
for (const file of modules) {
  const key = path.relative(ps,file).replaceAll('\\','/');
  if (!/^dist\/(?:data|sim|config|lib)\/.*\.js$/.test(key)) continue;
  if (/^dist\/lib\//.test(key) && key !== 'dist/lib/utils.js') continue;
  if (['dist/sim/battle-stream.js','dist/sim/index.js'].includes(key)) continue;
  js.set('/'+key.slice(0,-3),read(file));
}
js.set('ts-chacha20',read(chacha));
js.set('/lab/reference.cjs',`module.exports = {version:${JSON.stringify(version)},
  ...require('/dist/sim/dex'),...require('/dist/sim/teams'),
  ...require('/dist/sim/team-validator'),...require('/dist/sim/battle')};`);
for (const f of ['environment','agents','arena/agent','arena/challenge','arena/menu','arena/formats',
    'arena/encode','arena/roster','arena/scout','arena/draft','arena/library','arena/finalists']) {
  js.set('/lab/'+f+'.cjs',read(path.join(__dirname,'..',f+'.cjs')));
}
js.set('/legality-reference/validate.cjs',read(path.join(root,'tools/legality-reference/validate.cjs')));
js.set('/client',local('match.js'));
const definitions = [...js.entries()].sort(([a],[b]) => a<b ? -1 : 1).map(([key,s]) =>
  JSON.stringify(key)+': function(module,exports,require,__dirname){\n'+
  s.replace(/^#!.*\n/,'').replace(/^\/\/# sourceMappingURL=.*$/gm,'')+'\n}');
const mods = fs.readdirSync(path.join(ps,'dist/data/mods')).sort();
const labels = read(path.join(root,'content/pokedex/localization.zh-Hans.json'));
const wasm = fs.readFileSync(binary);
const code = [
  "'use strict';",
  'const modules = {',definitions.join(',\n'),'};',
  'const mods = '+JSON.stringify(mods)+';',
  'const labels = '+labels+';',
  'const wasm = Uint8Array.from(atob("'+wasm.toString('base64')+'"),c => c.charCodeAt(0));',
  local('loader.js'),
].join('\n');
const payload = gzipSync(code,{level:9,mtime:0}).toString('base64');
const licenses = [read(path.join(ps,'LICENSE')),read(path.resolve(chacha,'../../../LICENSE'))]
  .join('\n\n').replaceAll('&','&amp;').replaceAll('<','&lt;');
const html = local('index.html').replace('/* STYLE */',() => local('style.css'))
  .replace('/* APP */',() => local('app.js')).replace('<!-- LICENSE -->',() => licenses)
  .replace('<!-- WORKER -->',() => payload);
const out = path.join(path.dirname(binary),'challenge.html');
fs.writeFileSync(out,html);
console.log(JSON.stringify({out,formats:ids.length,reference:version,modules:js.size,
  wasm:wasm.length,html:Buffer.byteLength(html)}));
