#!/usr/bin/env node
'use strict';
// Owner-only review and a small offline experiment. Never imported by the site,
// the deployed policy, or the referee. No approval or weights are written here.
const fs=require('node:fs');
const path=require('node:path');
const {createHash}=require('node:crypto');
const {parseArgs}=require('node:util');
const {verifyRow,rowsFromPages,reviewKey}=require('./community.cjs');
const {rules}=require('./menu.cjs');
const {scout}=require('./scout.cjs');
const {VIEW,PARTY,MON}=require('./encode.cjs');
const read=file=>JSON.parse(fs.readFileSync(file,'utf8'));
const hash=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex');
const key=x=>typeof x==='string' && /^[0-9a-f]{64}$/.test(x);
function check(ok,message) { if (!ok) throw Error(message); }

// Only the buffer seen by the NPC before it picked its action. Match the
// layout in core/include/omni/battle_ai.h. Do not consult the player's menu
// to infer whether a switch was possible, including hidden trapping effects.
function context(view) {
  check(view instanceof Int16Array && view.length===VIEW,'Invalid policy input');
  const us=12, foe=us+PARTY, width=view[1];
  const active=(side,fn)=>{
    for (let i=0;i<width;i++) {
      const m=side+10+i*MON;
      if (view[m+2]>0 && fn(m)) return true;
    }
    return false;
  };
  const hurt=m=>view[m+2]*2<=view[m+3];
  const impaired=m=>view[m+20]!==0 || view.subarray(m+13,m+18).some(x=>x<0);
  return +active(foe,hurt) | (+active(us,hurt)<<1) | (+active(foe,impaired)<<2) |
    (+view.subarray(foe,foe+4).some(Boolean)<<3) | (+(view[foe+9]>0)<<4) |
    (+(view[foe+8]>width)<<5);
}

function composition(format,team) {
  const {dex}=rules(format);
  // Reordering, changing sets and naming alternate forms must not separate
  // otherwise identical species lineups across the evaluation boundary.
  return hash(team.map(m=>dex.species.get(m.species).baseSpecies).sort());
}

function describe(player,command) {
  const request=player.request, team=request.side.pokemon;
  const name=i=>team[i].details.split(',')[0];
  if (request.teamPreview) return [...command.slice(5)].map(x=>name(+x-1));
  return command.split(', ').map((token,i)=>{
    const option=player.actions[i].options.find(o=>o.id===token);
    if (option.kind==='move') return [name(i),request.active[i].moves[option.slot].move,
      option.mechanic,option.target || ''].filter(Boolean).join(' ');
    if (option.kind==='switch' || option.kind==='revive') return option.kind+' '+name(option.slot);
    return token;
  });
}

// Human review follows the challenger's own history. No unrevealed NPC
// configuration, future information, seeds or predictor labels are displayed.
function situation(player) {
  const {me,foe,field}=scout(player);
  const active=player.request.side.pokemon.filter(m=>m.active).map(m=>[m.details,m.condition]);
  const visible=player.request.teamPreview ? foe.preview :
    foe.active.map(m=>m && [m.details,m.condition,m.boosts,m.moves]);
  return {active,visible,field:[field.weather,field.terrain,me.conditions,foe.conditions]};
}

async function inspect(row,revision,details=false) {
  let parties;
  const samples=[], timeline=[];
  const counts={manualTurns:0,preview:0,replacements:0,retries:0,unpaired:0};
  const report=await verifyRow(row,revision,false,{
    teams(format,home,cpu) { parties=[composition(format,home),composition(format,cpu)].sort(); },
    step({game,step,player,aided,command,accepted,npcInput}) {
      let category;
      if (aided) category=aided===1?'assist':'automatic';
      else if (!accepted || player.error) category='retries';
      else if (player.request.teamPreview) category='preview';
      else if (player.request.forceSwitch) category='replacements';
      else if (!player.request.active || !npcInput) category='unpaired';
      else category='manualTurns';
      if (!aided) ++counts[category];
      if (category==='manualTurns') {
        const switched=command.split(', ').some(cmd=>cmd.startsWith('switch '));
        samples.push([context(npcInput),+switched]);
      }
      if (details) timeline.push({game:game+1,step:step+1,turn:player.turn,category,accepted,
        ...situation(player),choice:describe(player,command),command});
    },
  });
  // No partial data survive a failed replay or terminal-state check.
  const {manual,aided,automatic}=report.counts;
  check(Object.values(counts).reduce((s,n)=>s+n,0)===manual,'Manual count mismatch');
  return {id:report.id,format:report.format,score:report.score,counts:{...report.counts,...counts},
    eligible:!!samples.length && !aided && !automatic,parties,samples,...(details?{timeline}:{})};
}

function list(root) {
  const file=path.join(root,'_sources','community.json');
  if (!fs.existsSync(file)) return {project:null,reports:[]};
  const index=read(file);
  check(index.project && Array.isArray(index.reports),'Invalid review catalog');
  return index;
}

async function review(root,revision,id) {
  const {project,reports}=list(root);
  const info=reports.find(r=>r.id===id);
  check(key(id) && info && Object.hasOwn(revision.formats,info.format),'Missing current record');
  const row=read(path.join(root,info.format,'community','pending',id+'.json'));
  check(row.id===id && row.format===info.format && row.reviewKey===info.reviewKey,'Stale review entry');
  const {samples,parties,...summary}=await inspect(row,revision,true);
  return {...summary,review:summary.eligible && key(row.reviewKey) ?
    {project,id,reviewKey:row.reviewKey,approved:false,reason:''}:null};
}

// Reserve whole series with the same two lineups together. An additional
// embargo excludes either lineup on either seat from training. No labels
// or outcomes participate in the deterministic assignment.
function split(records) {
  const pair=r=>hash(r.parties);
  const groups=[...new Set(records.map(pair))].sort();
  const held=new Set(groups.slice(0,Math.ceil(groups.length/5)));
  const test=records.filter(r=>held.has(pair(r)));
  const unavailable=new Set(test.flatMap(r=>r.parties));
  const train=records.filter(r=>r.parties.every(p=>!unavailable.has(p)));
  return {train,test,excluded:records.length-train.length-test.length};
}

function experiment(records) {
  const {train,test,excluded}=split(records);
  const counts={train:train.length,heldOut:test.length,overlapExcluded:excluded};
  if (!train.length || !test.length) return {status:'insufficient-disjoint-teams',counts};
  const seen=new Uint32Array(64), swaps=new Uint32Array(64);
  let n=0,k=0;
  for (const r of train) for (const [index,y] of r.samples) {
    ++seen[index]; swaps[index]+=y; ++n; k+=y;
  }
  const base=(k+0.5)/(n+1);
  const quantize=p=>Math.round(p*255);
  // Eight prior observations pull sparse states towards the training rate.
  const table=Array.from(seen,(count,i)=>quantize((swaps[i]+8*base)/(count+8)));
  let turns=0,constant=0,conditioned=0;
  for (const r of test) for (const [index,y] of r.samples) {
    constant+=(quantize(base)/255-y)**2;
    conditioned+=(table[index]/255-y)**2;
    ++turns;
  }
  check(n>0 && turns>0,'No usable turns');
  return {status:'research-only',counts:{...counts,trainTurns:n,heldOutTurns:turns},
    brier:{constant:constant/turns,conditioned:conditioned/turns},constantByte:quantize(base),
    switchProbabilityBytes:table};
}

async function study({root,revision,format,reviews,pages}) {
  check(Object.hasOwn(revision.formats,format),'Unknown format');
  const {project,reports}=list(root);
  const current=new Map(rowsFromPages(pages).map(r=>[r.id,r]));
  check(project===pages[0].project_id,'Different owner export');
  const local=new Map(reports.map(r=>[r.id,r]));
  check(Array.isArray(reviews),'Expected an array of reviewed submissions');
  const seen=new Set(), records=[];
  let withdrawn=0, ineligible=0;
  for (const item of reviews) {
    check(item.project===project && key(item.id) && key(item.reviewKey) &&
      typeof item.approved==='boolean' && !seen.has(item.id),'Invalid or duplicate review');
    seen.add(item.id);
    if (!item.approved) continue;
    check(typeof item.reason==='string' && item.reason.trim(),'Missing approval reason');
    const row=current.get(item.id);
    if (!row || reviewKey(project,row)!==item.reviewKey || local.get(item.id)?.reviewKey!==item.reviewKey) {
      ++withdrawn;
      continue;
    }
    if (row.format!==format) continue;
    const data=await inspect(row,revision);
    if (data.eligible) records.push(data);
    else ++ineligible;
  }
  return {format,withdrawnOrStale:withdrawn,ineligible,approved:records.length,...experiment(records)};
}

async function main() {
  const {values:v,positionals:[action]}=parseArgs({allowPositionals:true,options:{
    root:{type:'string',default:'pokemon_data'},id:{type:'string'},format:{type:'string'},
    reviews:{type:'string'},pages:{type:'string'},
  }});
  const revision=read('build/battle-ai/community/revision.json');
  let output;
  if (action==='list') {
    const {project,reports}=list(v.root);
    output={project,records:reports.filter(r=>!v.format||r.format===v.format)
      .map(({id,format,counts,score})=>({id,format,counts,score}))};
  } else if (action==='inspect') output=await review(v.root,revision,v.id);
  else if (action==='study' && v.reviews && v.pages) {
    output=await study({root:v.root,revision,format:v.format,reviews:read(v.reviews),pages:read(v.pages)});
  } else throw Error('Use list [--format ID], inspect --id ID, or study --format ID --reviews FILE --pages FILE');
  console.log(JSON.stringify(output,null,2));
}

module.exports={context,composition,inspect,review,split,experiment,study};
if (require.main===module) main().catch(e=>{console.error(e.message);process.exitCode=1;});
