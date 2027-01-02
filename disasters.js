(() => {
  'use strict';

  const calendar = typeof window !== 'undefined' ? window.Calendar : require('./calendar.js');
  const types = Object.freeze({
    flood: Object.freeze({
      kind: 'flood', name: '洪水', phase: 'spring', card: 'prepare_flood', cardName: '防洪堤符', unit: '点肥力',
      warning: '洪水会冲掉沃土肥力，也会损坏在运的联邦水渠。已布置天气时，降雨增加 1 点。',
      preparation: '护住沃土肥力和联邦水渠，保留洪水带来的降雨。',
    }),
    drought: Object.freeze({
      kind: 'drought', name: '旱灾', phase: 'summer', card: 'prepare_drought', cardName: '储水令', unit: '点降雨',
      warning: '旱灾会减少 1 点降雨，也会损坏在运的联邦水渠。',
      preparation: '保住旱灾将减少的 1 点降雨，并护住联邦水渠。',
    }),
    cold: Object.freeze({
      kind: 'cold', name: '寒潮', phase: 'winter', card: 'prepare_cold', cardName: '御寒令', unit: '点食物需求',
      warning: '寒潮会增加动物的食物需求，也会损坏在运的联邦粮仓。',
      preparation: '免去每个动物种群额外的 1 点口粮需求，并护住联邦粮仓。',
    }),
  });
  const schedule = [types.flood, types.drought, types.cold];
  const uint32Range = 0x100000000;
  const validSeed = (seed) => Number.isSafeInteger(seed) && seed >= 0 && seed < uint32Range;

  function annualRoll(seed, year) {
    // Mix the seed and year before taking a unit-interval sample, even for adjacent years or seeds.
    let value = seed ^ Math.imul(year, 0x9e3779b9) ^ Math.imul(Math.floor(year / uint32Range), 0x85ebca6b);
    value = Math.imul(value ^ (value >>> 16), 0x85ebca6b);
    value = Math.imul(value ^ (value >>> 13), 0xc2b2ae35);
    return ((value ^ (value >>> 16)) >>> 0) / uint32Range;
  }

  function forecast(seed, turn) {
    if (!validSeed(seed) || !Number.isSafeInteger(turn) || turn <= calendar.yearLength) return null;
    const { year, id: phase } = calendar.at(turn);
    const event = schedule[Math.floor(annualRoll(seed, year) / 0.22)];
    return event?.phase === phase ? event : null;
  }

  const disasters = Object.freeze({ types, validSeed, forecast });
  if (typeof window !== 'undefined') window.Disasters = disasters;
  if (typeof module !== 'undefined' && module.exports) module.exports = disasters;
})();
