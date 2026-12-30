#!/usr/bin/env node
'use strict';
// Local, two-channel exhibition. The UI sees only p1. Compute and retain p2's
// choice BEFORE asking for input, including across invalid user submissions.
const fs = require('node:fs');
const {parseArgs} = require('node:util');
const {randomBytes} = require('node:crypto');
const {createInterface} = require('node:readline/promises');
const {BattleEnvironment} = require('../environment.cjs');
const {Teams} = require('../reference.cjs');
const {chooseOpponent,createSeriesPolicy} = require('./agent.cjs');
const {rules,briefing,advertised} = require('./menu.cjs');
const {encodeTeam,encodeAction} = require('./recording.cjs');

const draw = () => randomBytes(4).readUInt32LE(0);

async function game({format,human,cpu,coach,ask,show,series,tape}) {
  const seed = Array.from({length:4},() => draw()>>>16);
  const env = new BattleEnvironment({arena:true,format,teams:[human,cpu],
    seed,maxTurns:1000});
  const policy = draw(), ai = coach.start(policy);
  const steps = [];
  let cursor = 0;
  try {
    for (;;) {
      const player = env.observe('p1'), opponent = env.observe('p2');
      const locked = ai(opponent);
      show(player.history.slice(cursor).join('\n'));
      cursor = player.history.length;
      if (player.terminated || player.truncated) {
        const result = env.result();
        if (tape && player.terminated) {
          if (tape.team === undefined) {
            try { tape.team = encodeTeam(format,human,env.configuration().teams[0]); }
            catch { tape.team = null; } // Unsupported imports stay local.
          }
          tape.games.push({seed,policy,steps,turn:result.turn,winner:result.winner});
        }
        return result;
      }
      const choices = {};
      let aided = 0;
      if (locked) choices.p2 = locked.id;
      if (player.actions.length) {
        let input;
        do {
          const reply = await ask(player,series);
          aided = reply?.aided || 0;
          input = reply?.id ?? reply;
          if (input === null || input === 'quit') return {reason:'quit'};
        } while (!advertised(player,input));
        choices.p1 = input;
      }
      if (tape) steps.push([aided,encodeAction(player,choices.p1),encodeAction(opponent,choices.p2)]);
      env.step(choices);
    }
  } finally { env.close(); }
}

function standing(bestOf,results) {
  const wins = side => results.filter(r=>r.winner===side).length;
  const p1 = wins('p1'), p2 = wins('p2'), ties = results.length-p1-p2;
  const threshold = Math.floor((bestOf-ties)/2)+1;
  const winner = p1>=threshold ? 'p1' : p2>=threshold ? 'p2' : null;
  return {bestOf,games:results.length,p1,p2,ties,winner,ended:!!winner || results.length===bestOf};
}

async function challenge({format,team,level=2,ask,show,onComplete}) {
  const {bestOf} = rules(format);
  const roster = draw(), cpu = chooseOpponent(format,roster,level).team;
  const coach = createSeriesPolicy(format,level);
  const human = team || chooseOpponent(format,draw()).team;
  const tape = onComplete ? {format,level,roster,games:[]} : null;
  const results = [];
  // Keep both full rosters fixed. A fresh game starts with a new independent
  // battle seed, public team sheets if required, and a new bring-N selection.
  while (results.length<bestOf) {
    const series = bestOf>1 ? Object.freeze(standing(bestOf,results)) : undefined;
    if (series) show('|series|'+(series.games+1)+'|'+series.p1+'|'+series.p2);
    const result = await game({format,human,cpu,coach,ask,show,series,tape});
    if (!result.terminated) return result;
    coach.finish(result.winner);
    results.push(result);
    const score = standing(bestOf,results);
    // A completed first map must not reveal a locked roster during a series.
    if (score.ended && tape && tape.team !== null) onComplete(tape);
    if (bestOf===1) return result;
    if (score.ended) return {...result,series:score,winner:score.winner,reason:score.winner ? 'win' : 'draw'};
  }
  throw Error('Invalid series length');
}

function menu(view) {
  const lines = [];
  if (view.error) lines.push(view.error);
  view.request.side.pokemon.forEach((m,i) => {
    lines.push((i+1)+(m.active?' * ':'   ')+m.details+'  '+m.condition+'  '+
      [m.ability || m.baseAbility,m.item,m.teraType].filter(Boolean).join(' / ')+'  '+m.moves.join(', '));
  });
  if (view.request.teamPreview) {
    lines.push('按首发顺序输入 '+view.actions[0].bring+' 个编号，例如 team '+
      '123456'.slice(0,view.actions[0].bring));
  } else {
    view.actions.forEach((slot,i) => {
      const moves = view.request.active?.[i]?.moves || [];
      if (moves.length) lines.push(moves.map((x,k) => (k+1)+' '+x.move+' '+(x.pp ?? '-')+' PP').join(' / '));
      lines.push('位置 '+(i+1)+'   '+slot.options.map(p => p.id).join(' | '));
    });
    if (view.actions.length > 1) lines.push('每个位置一条指令，用英文逗号分隔。目标正数指对方，负数指己方。');
  }
  return lines.join('\n');
}

async function main() {
  const {values:v} = parseArgs({options:{format:{type:'string',default:'gen9ou'},team:{type:'string'},
    level:{type:'string',default:'2'}}});
  let team;
  if (v.team) {
    const raw = fs.readFileSync(v.team,'utf8');
    team = v.team.endsWith('.json') ? JSON.parse(raw) : Teams.import(raw);
    if (!team?.length) throw Error('Empty or invalid team');
  }
  const ui = createInterface({input:process.stdin,output:process.stdout});
  try {
    console.log(briefing(rules(v.format)).join('\n'));
    console.log('你是 p1。输入菜单中的指令，输入 quit 退出。');
    const result = await challenge({format:v.format,team,level:+v.level,show:line => { if (line) console.log(line); },
      ask:async view => {
        console.log(menu(view));
        const input = (await ui.question('> ')).trim().toLowerCase().replace(/\s*,\s*/g,', ');
        if (input !== 'quit' && !advertised(view,input)) console.log('该组合不可选，请重新输入。');
        return input;
      }});
    console.log(result);
  } finally { ui.close(); }
}
if (require.main === module) main().catch(err => { console.error(err.message); process.exitCode = 1; });
module.exports = {challenge,menu,standing};
