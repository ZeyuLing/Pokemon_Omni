'use strict';
const {Dex} = require('../reference.cjs');
const widths = {singles: 1, doubles: 2, triples: 3};
const formats = new Map();
function rules(id) {
  if (formats.has(id)) return formats.get(id);
  if (typeof id !== 'string' || !/^gen[1-9][a-z0-9]+$/.test(id)) throw Error('Expected a named generation format');
  const f = Dex.formats.get(id);
  if (!f.exists || f.id !== id || f.team || !widths[f.gameType]) throw Error('Unsupported bring-your-own-team format: ' + id);
  const table = Dex.formats.getRuleTable(f), dex = Dex.forFormat(f);
  const r = {id, dex, gen: dex.gen, width: widths[f.gameType], bring: table.pickedTeamSize,
    sleepClause: table.has('sleepclausemod')};
  formats.set(id, r);
  return r;
}

function targets(kind, width, actor) {
  if (width === 1 || !['normal','any','adjacentAlly','adjacentAllyOrSelf','adjacentFoe'].includes(kind)) return [0];
  const out = [];
  for (let i = 1; i <= width; ++i) {
    const near = Math.abs(width-i-actor) <= 1, distance = Math.abs(i-1-actor);
    if (kind === 'any' || (near && ['normal','adjacentFoe'].includes(kind))) out.push(i);
    if (kind === 'any' && distance || kind === 'adjacentAllyOrSelf' && distance <= 1 ||
        ['normal','adjacentAlly'].includes(kind) && distance === 1) out.push(-i);
  }
  return out;
}
const down = mon => !mon || mon.condition.endsWith(' fnt');
const pass = {kind: 'pass', id: 'pass'};
function switchCount(request) {
  if (!request.forceSwitch) return 0;
  const team = request.side.pokemon;
  let revive = 0, forced = 0;
  request.forceSwitch.forEach((needed,i) => {
    if (needed) team[i]?.reviving ? ++revive : ++forced;
  });
  return revive + Math.min(forced, team.filter(m => !m.active && !down(m)).length);
}

// Never ask the engine "would this work?" to construct the mask. It could
// disclose trapping, hidden disables or another player's committed choices.
function menus(request, format) {
  if (!request || request.wait) return [];
  const {width, dex} = rules(format), team = request.side.pokemon;
  if (request.teamPreview) return [{kind:'team', count:team.length,
    bring:Math.min(team.length,request.maxChosenTeamSize || team.length)}];
  const forced = request.forceSwitch, required = switchCount(request);
  return Array.from({length:width}, (_,i) => {
    const mon = team[i], a = request.active?.[i], options = [];
    if (forced ? !forced[i] : down(mon) || mon.commanding || !a) return {options:[pass]};
    if (forced && mon.reviving) {
      team.forEach((m,k) => { if (down(m)) options.push({kind:'revive', slot:k, id:'switch '+(k+1)}); });
      return {options};
    }
    if (forced && required < forced.filter(Boolean).length) options.push(pass);
    if (!forced) {
      if (a.moves.length > 4) throw Error('More than four move slots');
      a.moves.forEach((move,k) => {
        const add = (mechanic, kind) => {
          for (const target of targets(kind,width,i)) {
            const id = 'move '+(k+1)+(target ? ' '+target : '')+(mechanic ? ' '+mechanic : '');
            options.push({id,kind:'move',slot:k,target,mechanic});
          }
        };
        const max = a.maxMoves?.maxMoves[k], z = a.canZMove?.[k];
        if (max && !max.disabled && move.pp !== 0) add(a.canDynamax ? 'dynamax' : '',max.target);
        if (z && move.pp !== 0) add('zmove',z.target || dex.moves.get(z.move).target);
        if (move.disabled || move.pp === 0 || (max && !a.canDynamax)) return;
        add('',move.target);
        if (a.canMegaEvo) add('mega',move.target);
        if (a.canMegaEvoX) add('megax',move.target);
        if (a.canMegaEvoY) add('megay',move.target);
        if (a.canUltraBurst) add('ultra',move.target);
        if (a.canTerastallize) add('terastallize',move.target);
      });
      if (width === 3 && i !== 1) options.push({kind:'shift',id:'shift'});
    }
    if (forced || !a.trapped) team.forEach((m,k) => {
      if (!m.active && !down(m)) options.push({kind:'switch',slot:k,id:'switch '+(k+1)});
    });
    if (!options.length || options.length > 72) throw Error('Unsupported advertised menu size: '+options.length);
    return {options};
  });
}

function compatible(parts) {
  const used = new Set();
  for (const p of parts) {
    const key = p.kind === 'switch' || p.kind === 'revive' ? p.id :
      p.mechanic?.startsWith('mega') ? 'mega' : p.mechanic;
    if (!key) continue;
    if (used.has(key)) return false;
    used.add(key);
  }
  return true;
}
function advertised(view, command) {
  const actions = view.actions;
  if (!actions.length || typeof command !== 'string') return false;
  if (actions[0].kind === 'team') {
    const slots = command.slice(5);
    return command.startsWith('team ') && /^[1-6]+$/.test(slots) && slots.length === actions[0].bring &&
      new Set(slots).size === slots.length && [...slots].every(x => +x <= actions[0].count);
  }
  const tokens = command.split(', ');
  if (tokens.length !== actions.length) return false;
  const parts = actions.map((a,i) => a.options.find(p => p.id === tokens[i]));
  return parts.every(Boolean) && compatible(parts) && (!view.request.forceSwitch ||
    parts.filter(p => ['switch','revive'].includes(p.kind)).length === switchCount(view.request));
}
module.exports = {rules, menus, advertised, compatible, switchCount};
