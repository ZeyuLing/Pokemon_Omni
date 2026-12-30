'use strict';
// Local preview/test only, using the exact packaged Worker and SQLite schema.
// Does not create files, store access logs or contact the production service.
const {DatabaseSync} = require('node:sqlite');
const {createServer} = require('node:http');
const {readFileSync} = require('node:fs');
const {pathToFileURL} = require('node:url');
const {resolve} = require('node:path');

async function preview() {
  const base=resolve('build/battle-ai/community');
  const {default:worker}=await import(pathToFileURL(base+'/dist/server/index.js').href);
  const revision=JSON.parse(readFileSync(base+'/revision.json'));
  const db=new DatabaseSync(':memory:');
  db.exec(readFileSync(base+'/drizzle/0000_matches.sql','utf8'));
  const env={DB:{prepare(sql) {
    const stmt=db.prepare(sql);
    return {bind(...args) {
      return {run:()=>({meta:stmt.run(...args)}),first:()=>stmt.get(...args)};
    }};
  }}};
  let url;
  const server=createServer(async(req,res)=>{
    try {
      const parts=[];
      for await (const part of req) parts.push(part);
      const request=new Request(url+req.url,{headers:req.headers,method:req.method,
        body:parts.length?Buffer.concat(parts):undefined});
      const answer=await worker.fetch(request,env);
      res.writeHead(answer.status,Object.fromEntries(answer.headers));
      res.end(Buffer.from(await answer.arrayBuffer()));
    } catch { res.writeHead(500);res.end(); }
  });
  await new Promise((ok,fail)=>{ server.once('error',fail);server.listen(0,'127.0.0.1',ok); });
  url='http://127.0.0.1:'+server.address().port;
  return {url,db,revision,request:r=>worker.fetch(r,env),close(){server.close();db.close();}};
}

module.exports={preview};
if (require.main===module) preview().then(({url})=>console.log(url));
