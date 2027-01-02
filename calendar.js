(() => {
  'use strict';

  const seasons = Object.freeze([
    Object.freeze({ id: 'spring', name: '春季', short: '春', note: '春雨补水，草木继续生长。' }),
    Object.freeze({ id: 'summer', name: '夏季', short: '夏', note: '趁夏雨蓄水，供秋冬使用。' }),
    Object.freeze({ id: 'autumn', name: '秋季', short: '秋', note: '健康的植物多产 1 点粮。' }),
    Object.freeze({ id: 'winter', name: '冬季', short: '冬', note: '动物暂停繁殖，觅食和捕猎照常。' }),
  ]);
  const yearLength = seasons.length;
  const climates = Object.freeze({ rain: Object.freeze([3, 1, 0, 0]), mist: Object.freeze([1, 2, 0, 1]) });
  const hasClimate = (id) => Object.hasOwn(climates, id);
  const indexOf = (turn) => (turn - 1) % yearLength;

  function at(turn) {
    const index = indexOf(turn);
    const year = Math.floor((turn - 1) / yearLength) + 1;
    const phase = seasons[index];
    return { ...phase, year, index, label: `第 ${year} 年 · ${phase.name}` };
  }

  function rain(id, turn) {
    return hasClimate(id) ? climates[id][indexOf(turn)] : 0;
  }

  const calendar = Object.freeze({ seasons, yearLength, at, rain, hasClimate });
  if (typeof window !== 'undefined') window.Calendar = calendar;
  if (typeof module !== 'undefined' && module.exports) module.exports = calendar;
})();
