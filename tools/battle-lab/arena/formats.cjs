'use strict';
const {Dex} = require('../reference.cjs');

// Bring-your-own-team formats covered by the device challenge regression.
const variants = [
  '(?:nationaldex|bdsp|letsgo|champions)?(?:ou|ubers|uu|ru|nu|pu|zu|uubl|lc|lcuu|nfe|1v1|monotype|monocolor|anythinggoes)',
  '(?:nationaldex|bdsp|letsgo|champions4v4)?doubles(?:ou|ubers|uu|lc)?', '2v2doubles', 'triples',
  '(?:champions)?(?:vgc[0-9]{4}|bss)(?:reg[a-z]+)?', 'battlespot(?:singles|doubles|triples)',
  'battlestadiumsingles', 'nationaldex', 'nationaldexag', 'bdspbattlefestivaldoubles',
  'nc[0-9]{4}', 'stadium(?:ou|rentals)', 'japaneseou', 'tradebacksou', 'hoennstadium',
  'frlgou', 'orrecolosseum', 'adv200(?:doubles)?', 'platinumou', 'bw1ou', 'gbusingles',
  '(?:champions)?vgc[0-9]{4}reg[a-z]+bo3', 'ounotyranitar', '(?:champions)?(?:natdex)?(?:[46]v[46]doubles|lc)?draft',
  '(?:nationaldex)?ubersuu', 'nationaldexubersunobtainableformes', 'nationaldex35pokes',
  'dlc1nationaldexag', 'cap',
];
const names = new RegExp('^gen[1-9](?:'+variants.join('|')+')$');
const ids = Dex.formats.all().filter(f => !f.team && names.test(f.id)).map(f => f.id).sort();
module.exports = {ids};
