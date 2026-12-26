(() => {
  'use strict';

  const calendar = typeof window !== 'undefined' ? window.Calendar : require('./calendar.js');
  const disasters = typeof window !== 'undefined' ? window.Disasters : require('./disasters.js');
  const cards = Object.freeze(Object.fromEntries([
    ['grass', '露草', 'life', '植物', '生产者 · 青草', '水和肥力充足时扩成草丛，积累供团角兔取食的青草。', 'plant'],
    ['berry', '青果树', 'life', '植物', '生产者 · 青果', '水和肥力充足时长出更多植株，结出果狸爱吃的青果。', 'plant'],
    ['sedge', '云苇', 'life', '植物', '生产者 · 长根', '根系能从更远处汲水，长出的嫩叶也能喂团角兔。', 'plant'],
    ['rabbit', '团角兔', 'life', '动物', '草食 · 青草', '在附近寻找露草或云苇。食物充足时繁殖，也可能被云狐捕食。', 'herbivore'],
    ['marten', '果狸', 'life', '动物', '果食 · 青果', '在附近寻找青果树。果实充足时繁殖，也可能被云狐捕食。', 'herbivore'],
    ['fox', '云狐', 'life', '动物', '捕食 · 兔或狸', '捕食附近的兔群或狸群。猎场有多群充足猎物时，也能繁殖。', 'predator'],
    ['fungus', '腐殖菌', 'life', '菌类', '分解者', '分解附近动物留下的残余，把养分送回附近沃土。', 'decomposer'],
    ['pond', '蓄雨池', 'building', '建筑', '储水 3', '最多储存 3 点雨水，给附近植物供水。'],
    ['soil', '沃土', 'terrain', '地形', '回收养分', '储存肥力。腐殖菌补回肥力，供附近植物继续生长。'],
    ['marsh', '浅泽', 'terrain', '地形', '储水 2', '最多储存 2 点雨水，适合分几次下雨的天气。'],
    ['rain', '甘霖', 'weather', '天气', '降雨 3／1／0／0', '春雨 3 点、夏雨 1 点，秋冬无雨。适合储水容量较大的蓄雨池。'],
    ['mist', '雾雨', 'weather', '天气', '降雨 1／2／0／1', '春雨 1 点、夏雨 2 点、秋季无雨、冬雨 1 点。适合浅泽。'],
    ['shoal', '云岸', 'land', '扩地', '延伸岛岸', '放在岛缘外，与现有土地接壤，添出一片新的岛面。'],
    ['terrace', '浮岩洲', 'land', '扩地', '宽阔陆块', '接上更宽的一片浮岩，给生灵和建筑留出更多空间。'],
    ['buff_trade', '通商符', 'buff', 'Buff卡', '全岛 · 撮合交易', '下一季向全岛部落发出通商邀请。每对部落按库存、需求和信任决定是否交换。'],
    ['buff_mediation', '和解书', 'buff', 'Buff卡', '全岛 · 调停冲突', '下一季邀请全岛有争执的部落议和。双方按物资缺口、领地争议和信任决定是否停争。'],
    ['buff_alliance', '盟誓令', 'buff', 'Buff卡', '全岛 · 促成结盟', '下一季向全岛部落发出结盟邀请。每对部落按补给、合作利益和信任决定是否结盟。'],
    ...Object.values(disasters.types).map(({ name, card, cardName, preparation }) =>
      [card, cardName, 'prepare', '备灾卡', `全岛 · 应对${name}`, preparation]),
  ].map(([id, name, category, label, role, description, trophic]) => [
    id, Object.freeze({ id, name, category, label, role, description, ...(trophic ? { trophic } : {}) }),
  ])));

  const capacities = { pond: 3, marsh: 2 };
  const diets = { rabbit: 'grass', marten: 'fruit' };
  const produce = { grass: 'grass', sedge: 'grass', berry: 'fruit' };
  const pairings = [['grass', 'rabbit'], ['sedge', 'rabbit'], ['berry', 'marten']];
  const cardIds = Object.keys(cards);
  const landIds = ['shoal', 'terrace'];
  const buffIds = ['buff_trade', 'buff_mediation', 'buff_alliance'];
  const linkRadius = 162;
  const reach = (kind, nodeId) => kind === 'water' && nodeId === 'sedge' ? 190 : linkRadius;
  const distance = (left, right) => Math.hypot(left.x - right.x, (left.y - right.y) * 1.35);

  function drawOffer(ownedIds, rng = Math.random, drawNumber = 1, landUseful = true, buffUseful = false, prepCardId = null) {
    const owned = new Set(ownedIds);
    const missing = ['fungus', 'soil'].filter((id) => !owned.has(id));

    if (!pairings.some((pair) => pair.every((id) => owned.has(id)))) {
      const partial = pairings.filter((pair) => pair.some((id) => owned.has(id)));
      missing.push(...new Set((partial.length ? partial : pairings).flat().filter((id) => !owned.has(id))));
    }

    const hasPond = owned.has('pond');
    const hasMarsh = owned.has('marsh');
    const hasRain = owned.has('rain');
    const hasMist = owned.has('mist');

    if (!(hasPond && (hasRain || hasMist)) && !(hasMarsh && hasMist)) {
      if (hasRain) {
        missing.push('pond');
        if (hasMarsh) missing.push('mist');
      } else if (hasMist) {
        missing.push('pond', 'marsh');
      } else if (hasPond) {
        missing.push('rain', 'mist');
      } else if (hasMarsh) {
        missing.push('mist');
      } else {
        missing.push('pond', 'marsh', 'rain', 'mist');
      }
    }

    const pick = (values) => values[Math.floor(rng() * values.length)];
    const offer = [];
    if (missing.length) offer.push(pick(missing));
    if (typeof prepCardId === 'string' && cards[prepCardId]?.category === 'prepare') offer.push(prepCardId);
    if (drawNumber > 0 && drawNumber % 3 === 0) {
      if (landUseful) offer.push(pick(landIds));
      if (buffUseful && offer.length < 3) offer.push(pick(buffIds));
    }
    const deck = cardIds.filter((id) => {
      if (cards[id].category === 'land') return landUseful;
      if (cards[id].category === 'buff') return buffUseful;
      if (cards[id].category === 'prepare') return false;
      return true;
    });
    while (offer.length < 3) offer.push(pick(deck.filter((id) => !offer.includes(id))));
    for (let index = offer.length - 1; index > 0; index -= 1) {
      const swap = Math.floor(rng() * (index + 1));
      [offer[index], offer[swap]] = [offer[swap], offer[index]];
    }
    return offer;
  }

  // Reassign a contested unit if its current recipient can use another source.
  function allocate(recipients, options, stock) {
    const choices = new Map(recipients.map((index) => [
      index, options(index).filter((source) => stock[source] > 0),
    ]));
    const holders = stock.map(() => []);
    const ordered = [...recipients].sort((left, right) => choices.get(left).length - choices.get(right).length || left - right);

    function claim(index, visited) {
      for (const source of choices.get(index)) {
        if (visited.has(source)) continue;
        visited.add(source);
        const group = holders[source];
        if (group.length < stock[source]) {
          group.push(index);
          return true;
        }
        for (let slot = 0; slot < group.length; slot += 1) {
          if (claim(group[slot], visited)) {
            group[slot] = index;
            return true;
          }
        }
      }
      return false;
    }

    for (const index of ordered) claim(index, new Set());
    const assigned = new Map();
    holders.forEach((group, source) => group.forEach((recipient) => assigned.set(recipient, source)));
    return assigned;
  }

  function simulate(nodes, climateId, seasons = calendar.yearLength * 2) {
    if (!Array.isArray(nodes) || Array.from(nodes).some((node) =>
      !node || !Object.hasOwn(cards, node.id) || ['buff', 'prepare'].includes(cards[node.id].category)
      || !Number.isFinite(node.x) || !Number.isFinite(node.y))) {
      throw new TypeError('请传入带卡牌编号和坐标的神国实体。');
    }
    if (!Number.isSafeInteger(seasons) || seasons < 1) {
      throw new RangeError('预演季数必须为正整数。');
    }

    const ids = nodes.map(({ id }) => id);
    const byTrophic = { plant: [], herbivore: [], predator: [], decomposer: [] };
    ids.forEach((id, index) => byTrophic[cards[id].trophic]?.push(index));
    const neighbors = nodes.map((node, index) => nodes.map((other, otherIndex) => ({
      otherIndex, range: distance(node, other),
    })).filter(({ otherIndex, range }) => otherIndex !== index && range <= 190)
      .sort((left, right) => left.range - right.range || left.otherIndex - right.otherIndex));
    const close = (index, kind) => neighbors[index]
      .filter(({ range }) => range <= reach(kind, ids[index])).map(({ otherIndex }) => otherIndex);

    const emptyStock = () => nodes.map(() => 0);
    const water = emptyStock();
    const fertility = ids.map((id) => Number(id === 'soil'));
    const hasClimate = calendar.hasClimate(climateId);
    const rounds = [];
    let previousWinter = null;

    for (let season = 1; season <= seasons; season += 1) {
      const { id: phase } = calendar.at(season);
      const rain = calendar.rain(climateId, season);
      const food = emptyStock();
      const prey = emptyStock();
      const litter = emptyStock();
      const flows = [];
      const issues = [];
      const report = (index, message) => issues.push({ index, message });
      const transfer = (from, to, kind) => flows.push({ from, to, kind });

      if (!hasClimate) report(null, '还未布置天气卡，神国没有稳定的降水。');
      ids.forEach((id, index) => {
        if (Object.hasOwn(capacities, id)) water[index] = Math.min(capacities[id], water[index] + rain);
      });

      const plantWater = allocate(byTrophic.plant, (index) => close(index, 'water'), water);
      const plantSoil = allocate(byTrophic.plant, (index) => close(index), fertility);
      for (const index of byTrophic.plant) {
        const waterSource = plantWater.get(index);
        const soilSource = plantSoil.get(index);
        const name = cards[ids[index]].name;
        if (waterSource === undefined) {
          report(index, `${name}缺水。移到有存水的蓄雨池或浅泽附近。`);
        } else if (soilSource === undefined) {
          report(index, `${name}缺肥。靠近沃土，并确认分解后的养分可以回流。`);
        } else {
          water[waterSource] -= 1;
          fertility[soilSource] -= 1;
          food[index] = phase === 'autumn' ? 2 : 1;
          transfer(waterSource, index, 'water');
          transfer(soilSource, index, 'fertility');
        }
      }

      const meals = allocate(byTrophic.herbivore, (index) => close(index)
        .filter((source) => produce[ids[source]] === diets[ids[index]]), food);
      for (const index of byTrophic.herbivore) {
        const source = meals.get(index);
        const diet = diets[ids[index]];
        if (source === undefined) {
          const need = diet === 'fruit' ? '结果的青果树' : '生长中的露草或云苇';
          report(index, `${cards[ids[index]].name}缺食。让它靠近${need}。`);
        } else {
          prey[index] = 1;
          litter[index] = 1;
          transfer(source, index, diet);
        }
      }

      const hunts = allocate(byTrophic.predator, (index) => close(index), prey);
      for (const index of byTrophic.predator) {
        const source = hunts.get(index);
        if (source === undefined) {
          report(index, '云狐缺猎物。靠近吃饱的团角兔或果狸，一群猎物每季只够一只云狐。');
        } else {
          litter[source] = 0;
          litter[index] = 1;
          transfer(source, index, 'prey');
        }
      }

      const soilRoom = fertility.map((amount, index) => Number(ids[index] === 'soil' && amount === 0));
      const fungusLitter = allocate(byTrophic.decomposer, (index) => close(index), litter);
      const fungusSoil = allocate(byTrophic.decomposer, (index) => close(index), soilRoom);
      let returned = 0;
      for (const index of byTrophic.decomposer) {
        const source = fungusLitter.get(index);
        const soil = fungusSoil.get(index);
        if (source === undefined) {
          report(index, '腐殖菌缺少残余。让它靠近已经进食的团角兔、果狸或云狐。');
        } else if (soil === undefined) {
          report(index, '腐殖菌的养分无处回流。让它靠近本季给植物供肥的沃土。');
        } else {
          fertility[soil] += 1;
          returned += 1;
          transfer(source, index, 'waste');
          transfer(index, soil, 'nutrient');
        }
      }

      if (returned === 0 && issues.length === 0) {
        const missing = [
          [byTrophic.plant.length, '植物'],
          [byTrophic.herbivore.length, '草食或果食动物'],
          [byTrophic.decomposer.length, '腐殖菌'],
          [ids.includes('soil'), '沃土'],
        ].find(([count]) => !count);
        report(null, missing
          ? `还缺少${missing[1]}，本季没有养分回流。`
          : '本季没有养分回流。检查生物和沃土之间的距离。');
      }

      if (phase === 'winter') {
        if (previousWinter && issues.length === 0) {
          const drained = nodes.findIndex((_, index) => water[index] < previousWinter.water[index]
            || fertility[index] < previousWinter.fertility[index]);
          if (drained !== -1) report(drained, '这里的冬末库存下降。补足供给后再检验。');
        }
        previousWinter = { water: [...water], fertility: [...fertility] };
      }

      rounds.push({
        season, rain, returned, flows, issues, catches: hunts.size,
        water: water.reduce((total, amount) => total + amount, 0),
        fertility: fertility.reduce((total, amount) => total + amount, 0),
      });
    }

    const first = rounds.find((round) => round.issues.length);
    const firstIssue = first ? { ...first.issues[0], season: first.season } : null;
    return { passed: !firstIssue, rounds, firstIssue };
  }

  const ecology = Object.freeze({ cards, drawOffer, simulate, linkRadius, reach, distance });
  if (typeof window !== 'undefined') window.Ecology = ecology;
  if (typeof module !== 'undefined' && module.exports) module.exports = ecology;
})();
