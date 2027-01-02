(() => {
  'use strict';

  const tokenInterval = 3;
  const resourceCap = 24;
  const uint32Range = 0x100000000;
  const validSeed = (seed) => Number.isSafeInteger(seed) && seed >= 0 && seed < uint32Range;
  const validTurn = (turn) => Number.isSafeInteger(turn) && turn >= 0;

  const clans = Object.freeze({
    orc: Object.freeze({
      name: '兽人', title: '山野采集者',
      description: '云苇能从较远处取水。团角兔吃到青草时，兽人额外收集 1 木材。',
      kit: Object.freeze(['sedge', 'rabbit', 'fungus']), climate: 'mist', pool: 'pond',
    }),
    elf: Object.freeze({
      name: '精灵', title: '青果守护者',
      description: '从浅泽和青果树起步。果狸吃到青果时，精灵额外收集 1 粮食。',
      kit: Object.freeze(['berry', 'marten', 'fungus']), climate: 'mist', pool: 'marsh',
    }),
    human: Object.freeze({
      name: '人族', title: '营地建造者',
      description: '蓄雨池储存丰沛的春雨。人族升级建筑少花 1 木材。',
      kit: Object.freeze(['grass', 'rabbit', 'fungus']), climate: 'rain', pool: 'pond',
    }),
  });

  const buildings = Object.freeze({
    hall: Object.freeze({ name: '营帐', description: '提高每季木材产出，升级后开放其他建筑的高阶工程。' }),
    granary: Object.freeze({ name: '粮仓', description: '为健康植物提供采种和育苗支持，提高每季食物产量。' }),
    cistern: Object.freeze({ name: '蓄水渠', description: '每季从岛边聚集水露，给岛上的蓄雨池和浅泽补水。' }),
  });

  const stages = {
    hall: [
      { name: '坚木营帐', wood: 4, food: 3, effect: '每季多收 1 木材，开放粮仓和蓄水渠的三级工程。' },
      { name: '探索大厅', wood: 8, food: 6, effect: '每季多收 2 木材和 1 粮食。' },
    ],
    granary: [
      { name: '架空粮仓', wood: 3, food: 4, effect: '健康植物每季多产 1 食物。' },
      { name: '丰收粮仓', wood: 7, food: 7, effect: '健康植物每季多产 2 食物。' },
    ],
    cistern: [
      { name: '集露水渠', wood: 4, food: 2, effect: '每季为岛上的蓄水设施补 1 水。' },
      { name: '环岛水渠', wood: 8, food: 5, effect: '每季为岛上的蓄水设施补 2 水。' },
    ],
  };

  const events = {
    calm: Object.freeze({ id: 'calm', kind: 'calm', title: '平静一季', text: '按平常的节奏生长和觅食。', rainDelta: 0, forageBonus: 0 }),
    shower: Object.freeze({ id: 'shower', kind: 'rain', title: '暖雨过境', text: '一阵暖雨带来 1 点额外降雨。', rainDelta: 1, forageBonus: 0 }),
    seedfall: Object.freeze({ id: 'seedfall', kind: 'forage', title: '飞鸟送种', text: '健康的植物本季多产 1 食物。', rainDelta: 0, forageBonus: 1 }),
    bloom: Object.freeze({ id: 'bloom', kind: 'forage', title: '小岛丰年', text: '健康的植物本季多产 2 食物。', rainDelta: 0, forageBonus: 2 }),
    drywind: Object.freeze({ id: 'drywind', kind: 'dry', title: '干风卷岛', text: '本季少下 1 点雨，提前看看储水够不够。', rainDelta: -1, forageBonus: 0 }),
  };

  function randomBucket(seed, turn) {
    let value = seed ^ Math.imul(turn, 0x9e3779b9) ^ Math.imul(Math.floor(turn / uint32Range), 0x85ebca6b);
    value = Math.imul(value ^ (value >>> 16), 0x7feb352d);
    value = Math.imul(value ^ (value >>> 15), 0x846ca68b);
    return ((value ^ (value >>> 16)) >>> 0) % 100;
  }

  function forecast(camp, nextTurn) {
    if (!camp || !validSeed(camp.seed) || !validTurn(nextTurn) || nextTurn <= camp.foundedTurn) return events.calm;
    const roll = randomBucket(camp.seed, nextTurn);
    if (roll < 25) return events.shower;
    if (roll < 47) return events.seedfall;
    if (roll < 57) return events.bloom;
    // The first year is a recovery window. Dry winds only affect naturally wet summers after that.
    if (roll >= 83 && nextTurn - camp.foundedTurn > 4 && nextTurn % 4 === 2) return events.drywind;
    return events.calm;
  }

  function create(clan, seed, turn = 0, firstTicketAfter = tokenInterval) {
    if (typeof clan !== 'string' || !Object.hasOwn(clans, clan) || !validSeed(seed) || !validTurn(turn)) return null;
    return {
      clan, seed, foundedTurn: turn, turn, wood: 1, food: 1, token: 0, lastDrawTurn: null,
      firstTicketAfter: firstTicketAfter === 2 ? 2 : tokenInterval,
      levels: { hall: 1, granary: 1, cistern: 1 }, lastEvent: null, lastYield: null,
    };
  }

  const count = (value, fallback, max = resourceCap) => validTurn(value) ? Math.min(value, max) : fallback;

  const eligibleTokenTurn = (camp) => camp.lastDrawTurn == null
    ? camp.foundedTurn + (camp.firstTicketAfter ?? tokenInterval) : camp.lastDrawTurn + tokenInterval;
  const nextTokenTurn = (camp) => !camp || camp.token ? null : eligibleTokenTurn(camp);

  function yieldNotes({ healthy, clanBonus, recycled, harvested, hall, token }, clan) {
    const notes = [healthy ? '营地日常采集' : '营地基础补给'];
    if (recycled) notes.push('养分回到沃土，获得额外木材');
    if (harvested) notes.push('岛上有收成，获得额外粮食');
    if (clanBonus) notes.push(clan === 'orc' ? '兽人沿觅食路线采集木材' : '精灵收集果狸找到的食物');
    if (hall) notes.push('升级的营帐提高物资产出');
    if (token) notes.push('勘探队送回一张抽卡券');
    return notes;
  }

  function restore(saved, turn) {
    if (!saved || !validTurn(turn) || saved.turn !== turn || !validTurn(saved.foundedTurn) || saved.foundedTurn > turn) return null;
    const base = create(saved.clan, saved.seed, saved.foundedTurn, saved.firstTicketAfter);
    if (!base) return null;
    const levels = {};
    for (const id of Object.keys(buildings)) levels[id] = Math.max(1, count(saved.levels?.[id], 1, 3));
    const age = turn - base.foundedTurn;
    for (const id of Object.keys(levels)) {
      if (age < 2) levels[id] = 1;
      else if (age < 4 || (id !== 'hall' && levels.hall < 2)) levels[id] = Math.min(levels[id], 2);
    }
    const firstTurn = eligibleTokenTurn(base);
    const lastDrawTurn = validTurn(saved.lastDrawTurn) && saved.lastDrawTurn >= firstTurn
      && saved.lastDrawTurn <= turn ? saved.lastDrawTurn : null;
    const data = { ...base, turn, lastDrawTurn, wood: count(saved.wood, 1), food: count(saved.food, 1), levels };
    data.token = Number(saved.token === 1 && turn >= nextTokenTurn(data));
    if (age > 0) data.lastEvent = forecast(data, turn);
    if (age > 0 && saved.lastYield && typeof saved.lastYield === 'object') {
      const previous = saved.lastYield;
      const earned = {
        wood: count(previous.wood, 0, 5), food: count(previous.food, 0, 4),
        token: previous.token === true && turn >= firstTurn,
        healthy: previous.healthy === true, clanBonus: previous.clanBonus === true && data.clan !== 'human',
        recycled: previous.recycled === true, harvested: previous.harvested === true, hall: previous.hall === true,
      };
      data.lastYield = { ...earned, notes: yieldNotes(earned, data.clan) };
    }
    return data;
  }

  function advance(camp, round) {
    const turn = round?.turn ?? round?.season;
    if (!camp || !validTurn(turn) || turn !== camp.turn + 1) return camp;
    const flows = Array.isArray(round.flows) ? round.flows : [];
    const conditions = Array.isArray(round.conditions) ? round.conditions : [];
    const used = (kind) => flows.some((flow) => flow?.kind === kind && flow.amount > 0);
    const healthy = conditions.some((condition) => condition?.healthy === true);
    const recycled = round.returned > 0 || used('nutrient');
    const harvested = conditions.some((condition) => condition?.harvested > 0);
    const orcBonus = camp.clan === 'orc' && used('grass');
    const elfBonus = camp.clan === 'elf' && used('fruit');
    const wood = Math.min(resourceCap, camp.wood + 1 + Number(recycled) + Number(orcBonus) + camp.levels.hall - 1);
    const food = Math.min(resourceCap, camp.food + 1 + Number(harvested) + Number(elfBonus) + Number(camp.levels.hall === 3));
    const token = !camp.token && turn >= nextTokenTurn(camp);
    const earned = {
      wood: wood - camp.wood, food: food - camp.food, token, healthy,
      clanBonus: orcBonus || elfBonus, recycled, harvested, hall: camp.levels.hall > 1,
    };
    return {
      ...camp, turn, wood, food, token: token ? 1 : camp.token, lastEvent: forecast(camp, turn),
      lastYield: { ...earned, notes: yieldNotes(earned, camp.clan) },
    };
  }

  function drawToken(camp) {
    if (!camp || camp.token !== 1 || camp.turn < eligibleTokenTurn(camp)) return null;
    return { ...camp, token: 0, lastDrawTurn: camp.turn };
  }

  function inspect(camp, id) {
    if (!camp || typeof id !== 'string' || !Object.hasOwn(buildings, id)) return null;
    const level = camp.levels[id];
    const stage = stages[id][level - 1];
    if (!stage) {
      return { level, nextName: stages[id][1].name, cost: { wood: 0, food: 0 }, reason: '已达到最高级', ready: false, effect: stages[id][1].effect };
    }
    const cost = { wood: stage.wood - Number(camp.clan === 'human'), food: stage.food };
    const age = camp.turn - camp.foundedTurn;
    let reason = '';
    if (level === 2 && id !== 'hall' && camp.levels.hall < 2) reason = '先把营帐升到 2 级';
    else if (level === 1 && age < 2) reason = '营地运行满 2 季后开放';
    else if (level === 2 && age < 4) reason = '营地运行满 4 季后开放';
    else if (camp.wood < cost.wood || camp.food < cost.food) reason = '物资不足';
    return { level, nextName: stage.name, cost, reason, ready: reason === '', effect: stage.effect };
  }

  function upgrade(camp, id) {
    const project = inspect(camp, id);
    if (!project?.ready) return null;
    return {
      ...camp,
      wood: camp.wood - project.cost.wood, food: camp.food - project.cost.food,
      levels: { ...camp.levels, [id]: project.level + 1 },
    };
  }

  function effects(camp) {
    return { waterBonus: camp ? camp.levels.cistern - 1 : 0, forageBonus: camp ? camp.levels.granary - 1 : 0 };
  }

  const camp = Object.freeze({ clans, buildings, create, restore, forecast, advance, drawToken, inspect, upgrade, effects, nextTokenTurn });
  if (typeof window !== 'undefined') window.Camp = camp;
  if (typeof module !== 'undefined' && module.exports) module.exports = camp;
})();
