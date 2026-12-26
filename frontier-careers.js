(() => {
  'use strict';

  const traits = Object.freeze({
    balanced: Object.freeze({
      name: '均衡',
      description: '完成锻造或巡猎类工作时，获得 1 点对应经验。',
      career: null,
    }),
    dexterous: Object.freeze({
      name: '手巧',
      description: '完成锻造类工作时，多获得 1 点锻造经验。',
      career: 'smith',
    }),
    keen: Object.freeze({
      name: '敏锐',
      description: '完成巡猎类工作时，多获得 1 点巡猎经验。',
      career: 'warrior',
    }),
  });
  const traitIds = Object.keys(traits);
  const experienceCap = 100;

  const node = (id, name, description, rank, xp, homeLevel) =>
    Object.freeze({ id, name, description, rank, xp, homeLevel });
  const careers = Object.freeze({
    smith: Object.freeze({
      name: '铁匠',
      description: '靠伐木、采石和制工具积累锻造经验。',
      nodes: Object.freeze([
        node('smith-1', '锻工学徒', '可制作一级工具，自己采石时额外获得 1 石料。', 1, 2, 1),
        node('smith-2', '精锻铁匠', '可制作二级工具，自己采石时额外获得 2 石料。', 2, 5, 2),
      ]),
    }),
    warrior: Object.freeze({
      name: '战士',
      description: '靠探索、踏勘、放牧、巡岸和狩猎积累巡猎经验。',
      nodes: Object.freeze([
        node('warrior-1', '巡猎战士', '可派去巡猎，每次狩猎额外获得 1 食物。', 1, 2, 1),
        node('warrior-2', '寻踪战士', '每次狩猎额外获得 2 食物。', 2, 5, 2),
      ]),
    }),
  });

  const workCareers = Object.freeze({
    chop: 'smith', mine: 'smith', craft: 'smith',
    survey: 'warrior', hunt: 'warrior', patrol: 'warrior',
  });

  function randomWord(seed, uid, stream) {
    let value = seed ^ Math.imul(uid, 0x9e3779b9) ^ Math.imul(Math.floor(uid / 0x100000000), 0x85ebca6b) ^ stream;
    value = Math.imul(value ^ (value >>> 16), 0x7feb352d);
    value = Math.imul(value ^ (value >>> 15), 0x846ca68b);
    return (value ^ (value >>> 16)) >>> 0;
  }

  function founderTrait(seed, uid) {
    return traitIds[randomWord(seed, uid, 0x7cc60d5f) % traitIds.length];
  }

  function inheritedTrait(seed, uid, parentTraits) {
    if (!Array.isArray(parentTraits) || parentTraits.length !== 2
      || !Object.hasOwn(traits, parentTraits[0]) || !Object.hasOwn(traits, parentTraits[1])) return founderTrait(seed, uid);
    const parents = [...parentTraits].sort();
    const roll = randomWord(seed, uid, 0x6c47a3d1) % 10;
    if (roll < 8) return parents[roll < 4 ? 0 : 1];
    const newTraits = traitIds.filter((trait) => !parents.includes(trait));
    return newTraits[randomWord(seed, uid, 0xc9dbfe0f) % newTraits.length];
  }

  function defaultGrowth(seed, uid) {
    return { trait: founderTrait(seed, uid), parents: [], smithXp: 0, warriorXp: 0, career: null, rank: 0, lastOrderDay: 0 };
  }

  function workExperience(kind, traitId) {
    if (!Object.hasOwn(workCareers, kind)) return null;
    const career = workCareers[kind];
    return { career, xp: 1 + Number(traits[traitId]?.career === career) };
  }

  function practice(growth, taskKind) {
    const experience = workExperience(taskKind, growth.trait);
    if (!experience) return growth;
    const field = experience.career + 'Xp';
    const total = Math.min(experienceCap, growth[field] + experience.xp);
    return total === growth[field] ? growth : { ...growth, [field]: total };
  }

  const FrontierCareers = Object.freeze({
    traits, careers, experienceCap, founderTrait, inheritedTrait, defaultGrowth, workExperience, practice,
  });
  if (typeof module === 'object' && module.exports) module.exports = FrontierCareers;
  if (typeof window !== 'undefined') window.FrontierCareers = FrontierCareers;
})();
