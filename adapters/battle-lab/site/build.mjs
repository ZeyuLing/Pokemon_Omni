// Standalone Worker build for the isolated Sites checkout. No private inputs.
import fs from 'node:fs';
import {createHash} from 'node:crypto';
import {gunzipSync} from 'node:zlib';
import {fileURLToPath} from 'node:url';

process.chdir(fileURLToPath(new URL('.',import.meta.url)));
const read = file=>fs.readFileSync(file,'utf8');
const page=read('arena.html');
const {build,formats}=JSON.parse(read('revision.json'));
const blob=page.split('id="payload">')[1].split('</script>')[0];
const code=gunzipSync(Buffer.from(blob,'base64'));
if (createHash('sha256').update(code).digest('hex')!==build || !page.includes(build) ||
    page.includes('/* COMMUNITY */ null') || !Object.keys(formats).length) throw Error('Mismatched build');
const entry=[
  read('contract.mjs'),
  read('collector.mjs').replace(/^import .*?;\s*/,''),
  'const page='+JSON.stringify(page)+';',
  'const build='+JSON.stringify(build)+', formats='+JSON.stringify(formats)+';',
  `export default {
    async fetch(request,env) {
      const url = new URL(request.url);
      if (url.pathname==='/api/matches') return collect(request,env,build,formats);
      if (url.pathname!=='/' && url.pathname!=='/index.html') return new Response(null,{status:404});
      if (!['GET','HEAD'].includes(request.method)) return new Response(null,{status:405});
      return new Response(request.method==='HEAD'?null:page,{headers:{
        'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-cache',
        'X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer',
        'Permissions-Policy':'camera=(), microphone=(), geolocation=()',
      }});
    },
  };`,
].join('\n');
fs.mkdirSync('dist/server',{recursive:true});
fs.writeFileSync('dist/server/index.js',entry);
if (fs.existsSync('.openai/hosting.json')) {
  const conf=JSON.parse(read('.openai/hosting.json'));
  if (conf.static || conf.d1!=='DB') throw Error('Expected Worker with DB binding');
  fs.mkdirSync('dist/.openai',{recursive:true});
  fs.copyFileSync('.openai/hosting.json','dist/.openai/hosting.json');
}
console.log(build,Object.keys(formats).length,'formats,',Buffer.byteLength(entry),'Worker bytes');
