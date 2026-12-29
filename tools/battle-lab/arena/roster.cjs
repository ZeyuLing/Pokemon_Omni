'use strict';
const {rules} = require('./menu.cjs');
const {id} = require('./scout.cjs');
const {record,partyData,encodeMon,PARTY} = require('./encode.cjs');
const stats = ['atk','def','spa','spd','spe'];

// Build-time only. The calculator has no players, no pending actions and a
// constant seed. Use the format's own stat, level and PP rules, including
// Champions Stat Points, rather than applying modern EV rules to every era.
function rosterData(format,team) {
  const {Battle,TeamValidator} = require('../reference.cjs');
  const r = rules(format), builds = structuredClone(team);
  const errors = new TeamValidator(format).validateTeam(builds);
  if (errors) throw Error(errors.join(', '));
  const calculator = new Battle({formatid:format,seed:[1,2,3,4],send() {}});
  try {
    const members = builds.map(set => {
      const sp = r.dex.species.get(set.species);
      const level = set.level || 100;
      for (const k of ['hp',...stats]) {
        set.evs[k] ??= 0;
        set.ivs[k] ??= 31;
      }
      const values = calculator.spreadModify(sp.baseStats,set);
      const hp = sp.maxHP || values.hp;
      const movePP = set.moves.map(name => calculator.calculatePP(r.dex.moves.get(name)));
      return encodeMon(r,null,{details:sp.name+', L'+level,condition:hp+'/'+hp,stats:values,
        moves:set.moves,movePP,baseAbility:id(set.ability),item:id(set.item),teraType:set.teraType},null,0,false);
    });
    return record(partyData({conditions:{},switches:0},members,team.length),PARTY);
  } finally { calculator.destroy(); }
}
module.exports = {rosterData};
