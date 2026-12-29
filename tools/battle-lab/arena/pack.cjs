#!/usr/bin/env node
'use strict';
// Compile a legal trainer library into read-only, correctly typed ROM data.
// There is no JavaScript runtime, validator, interpreter or parser on device.
const fs = require('node:fs');
const path = require('node:path');
const {parseArgs} = require('node:util');
const {createHash} = require('node:crypto');
const {validate} = require('../../legality-reference/validate.cjs');
const {version} = require('../reference.cjs');
const {rules} = require('./menu.cjs');
const {library} = require('./library.cjs');
const {expertPool} = require('./agent.cjs');
const {rosterData} = require('./roster.cjs');
const {PARTY} = require('./encode.cjs');

function initializer(packed) {
  let offset = 0;
  const take = n => [...packed.subarray(offset,(offset+=n))].join(',');
  const group = s => '{'+s+'}';
  const array = n => group(take(n));
  const objects = (n,body) => group(Array.from({length:n},body).join(',\n'));
  const move = () => group([take(14),array(5),array(5)].join(','));
  const mon = () => group([take(4),array(5),array(2),take(2),array(7),take(7),
    array(5),array(2),take(1),objects(4,move)].join(','));
  const party = group([take(10),objects(6,mon)].join(','));
  if (offset !== packed.length) throw Error('Update roster initializer for new ABI');
  return party;
}

function pack(format,candidates=library(format)) {
  const {gen,width} = rules(format);
  if (!Array.isArray(candidates) || !candidates.length || candidates.length>16)
    throw Error('Expected 1–16 complete trainer teams');
  const records = candidates.map((team,i) => {
    const result = validate(team,format);
    if (!result.valid) throw Error('Illegal team '+i+' '+result.errors.join(', '));
    return initializer(rosterData(format,team));
  });
  const name = 'omni_ai_'+format, guard = name.toUpperCase()+'_H';
  const header = [
    '#ifndef '+guard,'#define '+guard,'#include "omni/battle_ai.h"',
    'enum { '+name+'_count = '+records.length+', '+name+'_gen = '+gen+', '+name+'_width = '+width+' };',
    'static const OmniAiParty '+name+'['+name+'_count] = {',records.join(',\n'),'};',
    'typedef char '+name+'_size_check[sizeof(OmniAiParty) == '+2*PARTY+' ? 1 : -1];',
    '#endif','',
  ].join('\n');
  const manifest = {schema:1,format,gen,width,reference:version,count:records.length,bytes:2*PARTY*records.length,
    name,sha256:createHash('sha256').update(header).digest('hex'),teams:candidates};
  return {header,manifest};
}

function main(args) {
  const {values:v} = parseArgs({args,options:{format:{type:'string',default:'gen9ou'},
    out:{type:'string'},pool:{type:'string'},expert:{type:'boolean'}}});
  if (v.pool && v.expert) throw Error('Choose either --pool or --expert');
  v.out ||= v.expert ? 'build/battle-ai/experts' : 'build/battle-ai/rosters';
  const {header,manifest} = pack(v.format,v.pool ? JSON.parse(fs.readFileSync(v.pool,'utf8')) :
    v.expert ? expertPool(v.format) : undefined);
  fs.mkdirSync(v.out,{recursive:true});
  const file = path.join(v.out,v.format);
  fs.writeFileSync(file+'.h',header);
  fs.writeFileSync(file+'.json',JSON.stringify(manifest,null,2)+'\n');
  console.log(file,manifest.count,'teams,',manifest.bytes,'bytes in ROM,',manifest.sha256);
}
if (require.main === module) main(process.argv.slice(2));
module.exports = {pack};
