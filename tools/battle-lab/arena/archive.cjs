'use strict';
// Audited historical rules absent from pokemon-showdown 0.11.11. Only install
// these into the local simulator's config array, before its lazy format load.
// Sources and scope: docs/battle-archived-rules.md. No remote code or replay
// text is evaluated. A change of the pinned referee requires a fresh audit.
const years = {
  2024: ['F','G','H'],
  2025: ['G','H','I','J'],
  2026: ['F','I'],
};
function vgc(year,reg,series) {
  const name = '[Gen 9] VGC '+year+' Reg '+reg+(series ? ' (Bo3)' : '');
  const ruleset = ['Flat Rules','!! Adjust Level = 50','Min Source Gen = 9','VGC Timer'];
  const result = {name,mod:'gen9',gameType:'doubles',ruleset};
  if (series) ruleset.push('Force Open Team Sheets','Best of = 3');
  else if (reg!=='J') ruleset.push('Open Team Sheets');
  if (reg==='G' || reg==='I' || reg==='J') {
    ruleset.push(reg==='G' ? 'Limit One Restricted' : 'Limit Two Restricted');
    result.restricted = ['Restricted Legendary'];
    if (reg==='J') result.restricted.push('Mythical');
  } else if (reg==='H') {
    result.banlist = ['Sub-Legendary','Paradox','Gouging Fire','Iron Boulder','Iron Crown','Raging Bolt'];
  }
  return result;
}
function archived() {
  const result = [];
  for (const [year,regs] of Object.entries(years)) {
    for (const reg of regs) {
      // 2024 G and 2025 I single-game formats are already in the base package.
      if (!['2024G','2025I'].includes(year+reg)) result.push(vgc(year,reg,false));
      result.push(vgc(year,reg,true));
    }
  }
  result.push({
    name:'[Gen 3] OU (no Tyranitar)',mod:'gen3',
    // Expand the March 2018 Standard rules. Moody cannot exist in Gen 3.
    // Inheriting modern OU would silently add unrelated moves and item bans.
    ruleset:['Obtainable','Sleep Clause Mod','Switch Priority Clause Mod','Species Clause',
      'Nickname Clause','OHKO Clause','Evasion Moves Clause','Endless Battle Clause',
      'HP Percentage Mod','Cancel Mod'],
    banlist:['Uber','Smeargle + Ingrain','Tyranitar'],
  });
  return result;
}
module.exports = {archived};
