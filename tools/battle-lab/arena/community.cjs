'use strict';
// Offline review of owner-exported D1 rows. Browser submissions are untrusted.
// Rebuild all legal menus and NPC choices before making any example available.
const fs = require('node:fs');
const path = require('node:path');
const {createHash} = require('node:crypto');
const {isDeepStrictEqual,parseArgs} = require('node:util');
const {BattleEnvironment} = require('../environment.cjs');
const {chooseOpponent,chooseTeam,createSeriesPolicy,binary} = require('./agent.cjs');
const {library} = require('./library.cjs');
const {version} = require('../reference.cjs');
const {decodeTeam,decodeAction,encodeAction} = require('./recording.cjs');
const {standing} = require('./challenge.cjs');
const {rules} = require('./menu.cjs');
const {encode} = require('./encode.cjs');
const {ids} = require('./formats.cjs');

const digest = s=>createHash('sha256').update(s).digest('hex');
function check(ok,message) { if (!ok) throw Error(message); }

// The second public release used single-game finalists even in BO3. Keep
// replaying its opt-in rows with the roster table actually used on that page.
// This is a narrow compatibility path, never a fallback for unknown builds.
const previousBuild='b6100a77571dd3fbdea5654b566098af72a2a106317f889215a2dd4e8bcc2279';
const previousWasm='c4261f8ac1ac75d6be13e6900e47876c4c3ad31f4f87a3847d0fefb4597de7bb';
function replayOpponent(format,roster,level,legacy) {
  if (!legacy || rules(format).bestOf===1 || level!==2) return chooseOpponent(format,roster,level).team;
  const indices=require('./finalists-vgc.cjs')[format], pool=library(format);
  return chooseTeam(format,roster,indices?.map(index=>pool[index])).team;
}

function replay(tape,extract=false,legacy=false,review) {
  const {format,level,roster,games} = tape, {bestOf} = rules(format);
  const home = decodeTeam(format,tape.team);
  const cpu = replayOpponent(format,roster,level,legacy);
  const coach = createSeriesPolicy(format,level);
  const results=[], examples=[];
  let acceptedManual=0, rejected=0;
  review?.teams(format,home,cpu);
  for (const [game,g] of games.entries()) {
    check(!standing(bestOf,results).ended,'Game after series end');
    const env = new BattleEnvironment({arena:true,format,teams:[home,cpu],seed:g.seed,maxTurns:1000});
    let npcInput;
    const ai = coach.start(g.policy,review ? ({packed})=>{ npcInput=packed; } : undefined);
    try {
      for (const [step,[aided,human,opponent]] of g.steps.entries()) {
        const p1=env.observe('p1'), p2=env.observe('p2');
        // The same information barrier as in live play, including rejected switches.
        npcInput=undefined;
        const locked=ai(p2)?.id;
        check(isDeepStrictEqual(encodeAction(p2,locked),opponent),'NPC action mismatch');
        const command=decodeAction(p1,human);
        const {accepted}=env.step({p1:command,p2:locked});
        // The optional offline review sees the exact NPC input fixed before
        // decoding the player command. Waiting and retry steps have no sample.
        if (review && command) review.step({game,step,player:p1,aided,command,accepted:accepted.p1,
          npcInput:p2.request?.active && !p2.error ? npcInput : undefined});
        if (accepted.p1===false) ++rejected;
        if (accepted.p1 && !aided) {
          ++acceptedManual;
          if (extract) examples.push({game,step,turn:p1.turn,observation:[...encode(p1)],
            advertised:p1.actions,command});
        }
      }
      const result = env.result();
      check(result.terminated && !result.truncated && result.turn===g.turn && result.winner===g.winner,
        'Inconsistent terminal state');
      coach.finish(result.winner);
      results.push(result);
    } finally { env.close(); }
  }
  const score = standing(bestOf,results);
  check(score.ended,'Unfinished series');
  return {score,acceptedManual,rejected,...(extract?{examples}:{})};
}

async function verifyRow(row,revision,extract=false,review) {
  const {CONSENT,LIMIT,inspectTape} = await import('../../../adapters/battle-lab/site/contract.mjs');
  const legacy=row.build===previousBuild;
  const compatible=legacy ? revision.version===version && version==='0.11.11' &&
    digest(fs.readFileSync(binary))===previousWasm : row.build===revision.build;
  check(row.consent===CONSENT && typeof row.build==='string' && compatible,'Consent or build mismatch');
  check(typeof row.tape==='string' && Buffer.byteLength(row.tape)<=LIMIT &&
    digest(row.build+'\n'+row.tape)===row.id,'Corrupt row');
  const tape=JSON.parse(row.tape);
  const counts=inspectTape(tape,revision.formats);
  check(ids.includes(tape.format) && row.format===tape.format && counts.manual>0 &&
    Object.keys(counts).every(k=>row[k]===counts[k]),'Format or interaction counts changed');
  const report=replay(tape,extract,legacy,review);
  return {id:row.id,format:tape.format,build:row.build,consent:row.consent,
    status:'pending-review',counts,...report};
}

// Separate a submission from an identical re-submission after withdrawal.
// Never retain the receipt or the server's deletion verifier in local records.
function reviewKey(project,row) {
  if (!Number.isSafeInteger(row.created_at) || !/^[a-f0-9]{64}$/.test(row.receipt_hash)) return null;
  return digest(JSON.stringify(['omni-review-1',project,row.id,row.consent,row.created_at,row.receipt_hash]));
}

// Accept only a complete, contiguous export. A filtered or truncated table
// must never be mistaken for a full snapshot of current research consent.
function rowsFromPages(pages) {
  check(Array.isArray(pages) && pages.length>0,'Expected owner export pages');
  check(typeof pages[0]?.project_id==='string' && pages[0].project_id.trim(),'Missing owner project');
  const rows=[], seen=new Set();
  for (const [i,p] of pages.entries()) {
    check(p.project_id===pages[0].project_id && p.table_name==='matches' && p.binding_name==='DB' &&
      p.offset===rows.length && Array.isArray(p.rows) && p.model_projection?.truncated===false &&
      !p.model_projection.omitted_rows && !p.model_projection.omitted_columns && !p.model_projection.truncated_values &&
      (!p.has_more || p.rows.length>0) &&
      p.has_more===(i+1<pages.length) &&
      p.model_projection?.next_offset===(p.has_more ? p.offset+p.rows.length : null),'Incomplete D1 export');
    for (const row of p.rows) {
      check(typeof row?.id==='string' && !seen.has(row.id),'Invalid or duplicate export row');
      seen.add(row.id);rows.push(row);
    }
  }
  return rows;
}

async function syncPages(root,pages,revision) {
  const rows=rowsFromPages(pages), project=pages[0].project_id;
  const catalog=path.join(root,'_sources','community.json');
  const previous=fs.existsSync(catalog) ? JSON.parse(fs.readFileSync(catalog)) : null;
  check(!previous || previous.project===project,'Different owner export');
  const reports=[], rejected=[];
  for (const row of rows) {
    let report;
    try {
      report=await verifyRow(row,revision);
      report.reviewKey=reviewKey(project,row);
    } catch {
      rejected.push(/^[0-9a-f]{64}$/.test(row.id) ? row.id : 'invalid');
      continue;
    }
    // I/O failures must abort the sync, never turn accepted rows into rejections.
    const dir=path.join(root,report.format,'community','pending');
    fs.mkdirSync(dir,{recursive:true,mode:0o700});
    const target=path.join(dir,report.id+'.json');
    // No network addresses, deletion proofs or other server metadata needed.
    fs.writeFileSync(target+'.tmp',JSON.stringify({
      ...report,...report.counts,tape:row.tape,
    })+'\n',{mode:0o600});
    fs.renameSync(target+'.tmp',target);
    reports.push(report);
  }
  fs.mkdirSync(path.dirname(catalog),{recursive:true});
  const active=new Set(reports.map(r=>r.id));
  for (const old of previous?.reports || []) {
    if (/^gen[1-9][a-z0-9]+$/.test(old.format) && /^[0-9a-f]{64}$/.test(old.id) && !active.has(old.id))
      fs.rmSync(path.join(root,old.format,'community','pending',old.id+'.json'),{force:true});
  }
  fs.writeFileSync(catalog+'.tmp',JSON.stringify({project,reports,rejected},null,2)+'\n',{mode:0o600});
  fs.renameSync(catalog+'.tmp',catalog);
  return {rows:rows.length,verified:reports.length,quarantined:rejected.length,approvedForTraining:0};
}

async function main() {
  const {values} = parseArgs({options:{pages:{type:'string'},row:{type:'string'},examples:{type:'boolean'},
    root:{type:'string',default:'pokemon_data'}}});
  const revision=JSON.parse(fs.readFileSync('build/battle-ai/community/revision.json'));
  if (values.row) {
    const report=await verifyRow(JSON.parse(fs.readFileSync(values.row)),revision,values.examples);
    console.log(JSON.stringify(report));
    return;
  }
  if (!values.pages) throw Error('Pass --pages owner-export.json or --row single-row.json');
  const stats=await syncPages(path.resolve(values.root),JSON.parse(fs.readFileSync(values.pages)),revision);
  console.log(stats);
  if (stats.quarantined) process.exitCode=1;
}

module.exports={replay,verifyRow,rowsFromPages,syncPages,reviewKey};
if (require.main===module) main().catch(e=>{console.error(e.message);process.exitCode=1;});
