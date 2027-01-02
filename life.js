(() => {
  'use strict';

  const Ecology = typeof window !== 'undefined' ? window.Ecology : require('./ecology.js');
  const Calendar = typeof window !== 'undefined' ? window.Calendar : require('./calendar.js');
  const { cards, distance, reach } = Ecology;
  const storage = {
    pond: { base: 3, merged: 7 },
    marsh: { base: 2, merged: 5 },
    soil: { base: 4, merged: 9 },
  };
  const isReservoir = (id) => id === 'pond' || id === 'marsh';
  const harvests = { grass: 'grass', sedge: 'grass', berry: 'fruit' };
  const diets = { rabbit: 'grass', marten: 'fruit' };
  const limits = { plant: 6, herbivore: 6, predator: 6, decomposer: 4 };
  const foodCapacity = 8;
  const granaryBonus = 2;
  const auraRadius = 145;
  const cityRadius = 185;
  const federalRadius = 185;
  const hazardKinds = {
    flood: { season: 'spring', name: '洪水' },
    drought: { season: 'summer', name: '旱灾' },
    cold: { season: 'winter', name: '寒潮' },
  };

  const count = (value, fallback, limit) => Number.isSafeInteger(value) && value >= 0
    ? Math.min(value, limit) : fallback;

  function storageCapacity(node) {
    const id = node?.id;
    if (typeof id !== 'string' || !Object.hasOwn(storage, id)) return 0;
    return node.mergeLevel === 2 ? storage[id].merged : storage[id].base;
  }

  function normalizeRecovery(node, recovery) {
    if (!Number.isSafeInteger(recovery?.since) || recovery.since < 1
      || !Number.isSafeInteger(recovery.target) || recovery.target < 1) return null;
    const { kind, since } = recovery;
    if (kind === 'soil' && node.id === 'soil') {
      return { kind, since, target: Math.min(storageCapacity(node), recovery.target), progress: count(recovery.progress, 0, 2) };
    }
    const role = cards[node.id]?.trophic;
    return kind === 'population' && role ? { kind, since, target: Math.min(limits[role], recovery.target) } : null;
  }

  function initialize(node) {
    const { recovery: savedRecovery, waterReserve: savedWater, winterReserve: savedFood, wilted, mergeLevel, ...data } = node;
    const role = cards[data.id]?.trophic;
    const capacity = storageCapacity(node);
    const recovery = normalizeRecovery(node, savedRecovery);
    const reservoir = isReservoir(data.id);
    const waterReserve = reservoir && count(savedWater, 0, 1);
    const winterReserve = role === 'herbivore' && count(savedFood, 0, 1);
    return {
      ...data,
      population: role ? count(node.population, role === 'decomposer' ? 1 : 2, limits[role]) : 0,
      food: role === 'plant' ? count(node.food, 0, foodCapacity + granaryBonus) : 0,
      water: reservoir ? count(node.water, 0, capacity + 2) : 0,
      fertility: node.id === 'soil' ? count(node.fertility, 2, capacity) : 0,
      xp: role ? count(node.xp, 0, Number.MAX_SAFE_INTEGER) : 0,
      ...(capacity && mergeLevel === 2 ? { mergeLevel } : {}),
      ...(recovery ? { recovery } : {}),
      ...(waterReserve ? { waterReserve } : {}),
      ...(winterReserve ? { winterReserve } : {}),
      ...(role === 'plant' && wilted === true ? { wilted: true } : {}),
    };
  }

  function compareOwners(left, right) {
    if (typeof left === 'number' && typeof right === 'number') return left - right;
    if (typeof left !== typeof right) return typeof left === 'number' ? -1 : 1;
    return left < right ? -1 : Number(left > right);
  }

  function validWorks(federalWorks) {
    const seen = new Set();
    return (Array.isArray(federalWorks) ? federalWorks : []).filter((work) => {
      if (!work || !['canal', 'granary'].includes(work.kind)) return false;
      const { kind, from, to } = work;
      if (![from, to].every((point) => point && Number.isFinite(point.x) && Number.isFinite(point.y))
        || distance(from, to) === 0) return false;
      const endpoints = [`${from.x},${from.y}`, `${to.x},${to.y}`].sort();
      const key = `${kind}:${endpoints.join(':')}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  }

  function beginDisaster(hazard, timeOfYear, hasWeather, normalRain) {
    const kind = hazard?.kind;
    if (!Object.hasOwn(hazardKinds, kind) || hazardKinds[kind].season !== timeOfYear) return null;
    const prepared = hazard.prepared === true;
    const missingRain = kind === 'drought' ? Math.min(1, normalRain) : 0;
    return {
      kind, name: hazardKinds[kind].name, prepared,
      rainDelta: kind === 'flood' ? Number(hasWeather) : missingRain && !prepared ? -missingRain : 0,
      loss: prepared ? 0 : missingRain,
      prevented: prepared ? missingRain : 0,
      affected: [],
      exposures: [],
    };
  }

  function worksByTarget(nodes, adaptations) {
    const validUid = (uid) => (Number.isSafeInteger(uid) && uid > 0) || (typeof uid === 'string' && uid.length > 0);
    const owners = new Map();
    for (const work of Array.isArray(adaptations) ? adaptations : []) {
      if (!work || !Object.hasOwn(hazardKinds, work.kind) || !validUid(work.owner) || !validUid(work.target)) continue;
      const targets = owners.get(work.kind) ?? new Map();
      const previous = targets.get(work.target);
      if (previous === undefined || compareOwners(work.owner, previous) < 0) targets.set(work.target, work.owner);
      owners.set(work.kind, targets);
    }
    return nodes.map((node) => {
      let kind;
      if (node.id === 'soil') kind = 'flood';
      else if (isReservoir(node.id)) kind = 'drought';
      else if (cards[node.id].trophic === 'herbivore') kind = 'cold';
      const owner = owners.get(kind)?.get(node.uid);
      return owner === undefined ? null : { kind, owner };
    });
  }

  function settleRecoveries(nodes, turn, conditions, flows, events) {
    const nourishedSoils = new Set(flows.filter(({ kind }) => kind === 'nutrient').map(({ to }) => to));
    nodes.forEach((node, index) => {
      const record = node.recovery;
      if (!record || record.since >= turn) return;
      let restored = 0;
      let progressed = false;
      let completed;
      if (record.kind === 'soil') {
        if (record.progress < 2 && nourishedSoils.has(index)) {
          record.progress += 1;
          progressed = true;
          if (record.progress === 2 && node.fertility < record.target) {
            node.fertility += 1;
            restored = 1;
          }
        }
        completed = record.progress === 2 && node.fertility >= record.target;
      } else {
        restored = Math.max(0, node.population - conditions[index].before);
        progressed = restored > 0;
        completed = node.population >= record.target;
      }
      if (progressed || completed) events.push({ index, ...record, status: completed ? 'completed' : 'progress', restored });
      if (completed) delete node.recovery;
    });
  }

  function step({
    nodes, climate, season, improvements = [], cityEffects = [],
    federalWorks = [], intactFederalWorks = federalWorks, hazard = null, adaptations = [],
    campEvent = null, campEffects = null,
  }) {
    if (!Array.isArray(nodes) || Array.from(nodes).some((node) => !node
      || !Object.hasOwn(cards, node.id) || !Number.isFinite(node.x) || !Number.isFinite(node.y))) {
      throw new TypeError('请传入带卡牌编号和坐标的岛上实体。');
    }
    if (!Number.isSafeInteger(season) || season < 0 || season >= Number.MAX_SAFE_INTEGER) {
      throw new RangeError('季数必须为非负整数。');
    }
    const next = nodes.map(initialize);
    const turn = season + 1;
    const { id: timeOfYear } = Calendar.at(turn);
    const winter = timeOfYear === 'winter';
    const weather = Calendar.hasClimate(climate);
    const normalRain = Calendar.rain(climate, turn);
    const disaster = beginDisaster(hazard, timeOfYear, weather, normalRain);
    const wetness = [-1, 0, 1].includes(campEvent?.rainDelta) ? campEvent.rainDelta : 0;
    const bonus = (value) => [1, 2].includes(value) ? value : 0;
    const campWater = bonus(campEffects?.waterBonus);
    const campFood = bonus(campEffects?.forageBonus) + bonus(campEvent?.forageBonus);
    const rain = Math.max(0, normalRain + (disaster?.rainDelta ?? 0) + wetness);
    const adapted = worksByTarget(next, adaptations);
    const adaptationSaved = [];
    const flows = [];
    const issues = [];
    const recovery = [];
    const litter = nodes.map(() => 0);
    const conditions = next.map(({ population }) => ({
      before: population, after: population, need: 0, fed: 0, born: 0, lost: 0, healthy: false, reason: '',
    }));
    const cityImpact = { cistern: 0, pantry: 0, byOwner: [] };
    const cityOwners = new Map();
    const cities = cityEffects.filter((effect) => effect
      && (effect.kind === 'cistern' || effect.kind === 'pantry')
      && (Number.isSafeInteger(effect.owner) || typeof effect.owner === 'string')
      && Number.isFinite(effect.x) && Number.isFinite(effect.y));
    const federationImpact = { water: 0, food: 0 };
    const works = validWorks(federalWorks);
    const granaries = works.filter(({ kind }) => kind === 'granary');
    const foodLimits = next.map((node) => cards[node.id].trophic === 'plant'
      && granaries.some(({ from, to }) => distance(node, from) <= federalRadius || distance(node, to) <= federalRadius)
      ? foodCapacity + granaryBonus : foodCapacity);
    let catches = 0;
    let returned = 0;

    const nearby = next.map((node, index) => next.map((other, source) => ({
      source, range: distance(node, other),
    })).filter(({ source, range }) => source !== index && range <= 275)
      .sort((a, b) => a.range - b.range || a.source - b.source));
    const list = (index, radius, matches) => nearby[index]
      .filter(({ source, range }) => range <= radius && matches(next[source]))
      .map(({ source }) => source);
    const aura = (index, kind) => improvements.some((feature) => feature?.kind === kind
      && distance(next[index], feature) <= auraRadius);
    const animalRange = (index) => aura(index, 'trail') ? 275 : 220;
    const fungiRange = (index) => aura(index, 'mycelium') ? 210 : 162;

    function cityFor(node, kind) {
      let nearest = null;
      let nearestRange = cityRadius;
      for (const city of cities) {
        if (city.kind !== kind) continue;
        const range = distance(node, city);
        if (range > nearestRange || (nearest && range === nearestRange
          && compareOwners(city.owner, nearest.owner) >= 0)) continue;
        nearest = city;
        nearestRange = range;
      }
      return nearest;
    }

    function credit(city, amount) {
      if (!city || amount <= 0) return;
      cityImpact[city.kind] += amount;
      let record = cityOwners.get(city.owner);
      if (!record) {
        record = { owner: city.owner, cistern: 0, pantry: 0 };
        cityOwners.set(city.owner, record);
      }
      record[city.kind] += amount;
    }

    function transfer(from, to, kind, amount = 1, via) {
      const flow = flows.find((entry) => entry.from === from && entry.to === to && entry.kind === kind && entry.via === via);
      if (flow) flow.amount += amount;
      else flows.push({ from, to, kind, amount, ...(via ? { via } : {}) });
    }

    function report(index, message) {
      issues.push({ index, message });
      if (index !== null) conditions[index].reason = message;
    }

    function lose(index, amount) {
      const actual = Math.min(amount, next[index].population);
      next[index].population -= actual;
      conditions[index].lost += actual;
      return actual;
    }

    const resting = (index) => next[index].recovery?.kind === 'population'
      && next[index].recovery.since === turn - 1;

    function grow(index, amount) {
      if (resting(index)) return 0;
      const cap = limits[cards[next[index].id].trophic];
      const actual = Math.min(amount, cap - next[index].population);
      next[index].population += actual;
      conditions[index].born += actual;
      return actual;
    }

    function inRole(role) {
      return next.map((node, index) => ({ node, index }))
        .filter(({ node }) => node.population > 0 && cards[node.id].trophic === role)
        .map(({ index }) => index);
    }

    function animalNeed(index) {
      const node = next[index];
      const ordinary = Math.ceil(node.population / 2);
      if (disaster?.kind !== 'cold') return ordinary;
      if (disaster.prepared) {
        disaster.prevented += 1;
        return ordinary;
      }
      if (adapted[index]?.kind === 'cold' && node.winterReserve) {
        delete node.winterReserve;
        adaptationSaved.push({ ...adapted[index], index, amount: 1 });
        return ordinary;
      }
      disaster.loss += 1;
      return ordinary + 1;
    }

    if (!weather) report(null, '还未布置天气卡，岛上只能消耗已经储存的水。');
    next.forEach((node, index) => {
      const adaptation = adapted[index];
      if (disaster?.kind === 'flood' && node.id === 'soil' && node.fertility > 0) {
        disaster.exposures.push({ index, amount: 1 });
        if (disaster.prepared) disaster.prevented += 1;
        else if (adaptation) adaptationSaved.push({ ...adaptation, index, amount: 1 });
        else {
          const target = node.recovery?.kind === 'soil' ? node.recovery.target : node.fertility;
          node.fertility -= 1;
          disaster.loss += 1;
          node.recovery = { kind: 'soil', since: turn, target, progress: 0 };
          recovery.push({ index, ...node.recovery, status: 'started' });
        }
      }
      if (isReservoir(node.id)) {
        const baseCapacity = storageCapacity(node) + Number(aura(index, 'grove'));
        const stored = node.water + rain + campWater;
        const city = cityFor(node, 'cistern');
        const capacity = baseCapacity + Number(Boolean(city));
        const exposure = Number(disaster?.kind === 'drought' && normalRain > 0 && node.water + normalRain <= capacity);
        node.water = Math.min(capacity, stored);
        credit(city, node.water - Math.min(baseCapacity, stored));
        if (exposure) disaster.exposures.push({ index, amount: exposure });
        if (exposure && !disaster.prepared && adaptation && node.waterReserve) {
          node.water += 1;
          delete node.waterReserve;
          adaptationSaved.push({ ...adaptation, index, amount: 1 });
        }
        if (!disaster && adaptation && !node.waterReserve && rain > 0 && stored > capacity) {
          node.waterReserve = 1;
        }
      }
      if (disaster?.kind === 'cold' && cards[node.id].trophic === 'herbivore' && node.population > 0) {
        disaster.exposures.push({ index, amount: 1 });
      }
      if (cards[node.id].trophic === 'plant' && node.food > 0) {
        const city = cityFor(node, 'pantry');
        const afterSpoilage = Math.min(foodLimits[index], node.food - 1);
        node.food = city ? Math.min(foodLimits[index], node.food) : afterSpoilage;
        credit(city, node.food - afterSpoilage);
      }
    });

    function sourcesAt(endpoint) {
      return next.flatMap((node, index) => {
        if (!isReservoir(node.id) || !node.water) return [];
        const range = distance(node, endpoint);
        return range <= federalRadius ? [{ index, range }] : [];
      }).sort((left, right) => left.range - right.range).map(({ index }) => index);
    }

    const canals = works.filter(({ kind }) => kind === 'canal').map(({ from, to }) => ({
      used: false,
      branches: [
        { end: to, sources: sourcesAt(from) },
        { end: from, sources: sourcesAt(to) },
      ],
    }));
    function waterByCanal(index) {
      for (const canal of canals) {
        if (canal.used) continue;
        for (const { end, sources } of canal.branches) {
          if (distance(next[index], end) > federalRadius) continue;
          const source = sources.find((candidate) => next[candidate].water > 0);
          if (source === undefined) continue;
          canal.used = true;
          return source;
        }
      }
      return undefined;
    }

    const plants = inRole('plant');
    const plantSources = new Map(plants.map((index) => [index, {
      water: list(index, reach('water', next[index].id), (node) => node.water > 0),
      soil: list(index, reach('fertility', next[index].id), (node) => node.fertility > 0),
    }]));
    const supplyChoices = (index) => plantSources.get(index).water.length * plantSources.get(index).soil.length;
    plants.sort((a, b) => supplyChoices(a) - supplyChoices(b) || a - b);

    function growPlant(index, fromWater, fromSoil, canal = false) {
      const node = next[index];
      const condition = conditions[index];
      condition.need = 2;
      condition.fed = Number(fromWater !== undefined) + Number(fromSoil !== undefined);
      if (fromWater === undefined || fromSoil === undefined) {
        const absent = fromWater === undefined && fromSoil === undefined ? '缺水、缺肥'
          : fromWater === undefined ? '缺水' : '缺肥';
        const fix = fromWater === undefined ? '检查降雨、储水和根系距离。' : '检查沃土、腐殖菌与养分回流。';
        lose(index, 1);
        report(index, `${cards[node.id].name}${absent}，生长量下降。${fix}`);
        return;
      }
      next[fromWater].water -= 1;
      next[fromSoil].fertility -= 1;
      grow(index, 1);
      const stored = node.food;
      const harvest = 1 + Math.floor(node.population / 2) + Number(timeOfYear === 'autumn') + campFood;
      node.food = Math.min(foodLimits[index], stored + harvest);
      condition.harvested = node.food - stored;
      federationImpact.food += Math.max(0, node.food - Math.max(stored, foodCapacity));
      condition.healthy = true;
      condition.reason = canal ? '联邦水渠送来了缺少的水，长出了新的食物。' : '水和肥力充足，长出了新的食物。';
      if (resting(index)) condition.reason += '种群本季休养，数量不增。';
      if (canal) federationImpact.water += 1;
      transfer(fromWater, index, 'water', 1, canal ? 'canal' : undefined);
      transfer(fromSoil, index, 'fertility');
    }

    const waitingForWater = [];
    for (const index of plants) {
      const { water, soil } = plantSources.get(index);
      const fromWater = water.find((source) => next[source].water > 0);
      const fromSoil = soil.find((source) => next[source].fertility > 0);
      if (canals.length && fromWater === undefined && fromSoil !== undefined) waitingForWater.push(index);
      else growPlant(index, fromWater, fromSoil);
    }
    for (const index of waitingForWater) {
      const fromSoil = plantSources.get(index).soil.find((source) => next[source].fertility > 0);
      const fromWater = fromSoil === undefined ? undefined : waterByCanal(index);
      growPlant(index, fromWater, fromSoil, fromWater !== undefined);
    }
    if (!disaster) {
      next.forEach((node, index) => {
        if (adapted[index]?.kind === 'drought' && !node.waterReserve && node.water > 1) {
          node.water -= 1;
          node.waterReserve = 1;
        }
      });
    }

    const herbivores = inRole('herbivore');
    const foodSources = new Map(herbivores.map((index) => [index, list(index, animalRange(index),
      (node) => harvests[node.id] === diets[next[index].id])]));
    const foodChoices = (index) => foodSources.get(index).filter((source) => next[source].food > 0).length;
    herbivores.sort((a, b) => foodChoices(a) - foodChoices(b) || a - b);
    for (const index of herbivores) {
      const node = next[index];
      const condition = conditions[index];
      const sources = foodSources.get(index);
      condition.need = animalNeed(index);
      for (const source of sources) {
        const amount = Math.min(next[source].food, condition.need - condition.fed);
        if (!amount) continue;
        next[source].food -= amount;
        condition.fed += amount;
        transfer(source, index, diets[node.id], amount);
      }
      if (condition.fed === condition.need) {
        if (!winter) grow(index, 1);
        condition.healthy = true;
        condition.reason = winter ? '找到足量食物，种群健康过冬。' : '找到足量食物，种群可以繁殖。';
        if (!winter && resting(index)) condition.reason = '找到足量食物，种群本季休养。';
      } else {
        const name = cards[node.id].name;
        const expected = node.id === 'rabbit' ? '露草或云苇' : '青果树';
        const struggling = sources.find((source) => !conditions[source].healthy && conditions[source].before > 0);
        const cause = struggling !== undefined ? conditions[struggling].reason
          : sources.length ? '附近食物产量不足，或已被其他动物吃完。' : `觅食范围内没有${expected}。`;
        lose(index, condition.need - condition.fed);
        report(index, `${name}缺食（${condition.fed}/${condition.need}），种群下降。${cause}`);
      }
      litter[index] = Number(condition.fed > 0) + Number(condition.lost > 0);
    }

    for (const index of inRole('predator')) {
      const condition = conditions[index];
      condition.need = animalNeed(index);
      const grounds = list(index, animalRange(index), (node) => cards[node.id].trophic === 'herbivore');
      const hunt = (source, amount) => {
        const captured = lose(source, amount);
        if (!captured) return;
        transfer(source, index, 'prey', captured);
        catches += captured;
        condition.fed += captured;
      };
      for (const source of grounds) {
        hunt(source, condition.need - condition.fed);
        if (condition.fed === condition.need) break;
      }
      if (condition.fed === condition.need) {
        const stocked = grounds.filter((source) => conditions[source].healthy && next[source].population >= 2);
        const spare = stocked.find((source) => next[source].population >= 3);
        if (!winter && !resting(index) && stocked.length >= 2 && spare !== undefined && next[index].population < limits.predator) {
          hunt(spare, 1);
          grow(index, 1);
        }
        condition.healthy = true;
        condition.reason = condition.born ? '猎场供给充足，云狐开始繁殖。'
          : winter ? '捕到了附近的猎物，云狐健康过冬。' : '捕到了附近的猎物。';
        if (!winter && resting(index)) condition.reason += '种群本季休养。';
      } else {
        const cause = grounds.length ? '附近兔群、狸群数量不够。' : '狩猎范围内没有兔群或狸群。';
        const hungry = grounds.find((source) => conditions[source].before > 0 && !conditions[source].healthy);
        lose(index, condition.need - condition.fed);
        report(index, `云狐缺猎物（${condition.fed}/${condition.need}），种群下降。${cause}${hungry === undefined ? '' : conditions[hungry].reason}`);
      }
      litter[index] = Number(condition.fed > 0) + Number(condition.lost > 0);
    }
    if (!disaster) {
      for (const index of herbivores) {
        const node = next[index];
        if (adapted[index]?.kind !== 'cold' || node.winterReserve || !node.population) continue;
        const meal = flows.find(({ to, from, kind }) => to === index && kind === diets[node.id] && next[from].food > 1);
        if (meal) {
          next[meal.from].food -= 1;
          node.winterReserve = 1;
        }
      }
    }

    for (const index of herbivores) {
      const condition = conditions[index];
      if (condition.lost && condition.healthy) {
        condition.reason = `已吃饱，本季也有个体被云狐捕食。`;
        if (next[index].population < condition.before) {
          report(index, `${cards[next[index].id].name}的捕食损失超过了繁殖数量，种群下降。`);
        }
      }
    }

    for (const index of inRole('decomposer')) {
      const condition = conditions[index];
      condition.need = 1;
      const sources = list(index, fungiRange(index), (node) => cards[node.id].trophic === 'herbivore'
        || cards[node.id].trophic === 'predator');
      const source = sources.find((candidate) => litter[candidate] > 0);
      if (source === undefined) {
        lose(index, 1);
        report(index, '腐殖菌缺少动物残余，菌群下降。检查附近动物是否能取食。');
        continue;
      }
      litter[source] -= 1;
      grow(index, 1);
      condition.fed = 1;
      condition.healthy = true;
      transfer(source, index, 'waste');
      const [soil] = list(index, fungiRange(index), (node) => node.id === 'soil' && node.fertility < storageCapacity(node));
      if (soil !== undefined) {
        next[soil].fertility += 1;
        returned += 1;
        condition.reason = '将动物残余分解成了沃土养分。';
        transfer(index, soil, 'nutrient');
      } else {
        const [nearSoil] = list(index, fungiRange(index), (node) => node.id === 'soil');
        if (nearSoil === undefined) report(index, '腐殖菌分解了残余，但附近没有沃土接收养分。');
        else condition.reason = '腐殖菌已分解残余，附近沃土肥力已满。';
      }
    }

    conditions.forEach((condition, index) => {
      condition.after = next[index].population;
      const role = cards[next[index].id].trophic;
      if (role === 'plant') {
        if (condition.healthy) delete next[index].wilted;
        else if (condition.lost) next[index].wilted = true;
      }
      if (role && !condition.after) {
        condition.healthy = false;
        if (condition.before === 0) {
          report(index, `${cards[next[index].id].name}的种群已经消失，可引入新的种群。`);
        }
      }
      if (disaster?.loss && condition.before > 0 && !condition.healthy
        && (role === 'herbivore' || role === 'predator' || (role === 'plant' && disaster.kind !== 'cold'))) {
        disaster.affected.push(index);
      }
    });

    if (returned === 0 && issues.length === 0) {
      if (!inRole('decomposer').length) report(null, '本季没有养分回流。需要腐殖菌分解附近动物留下的残余。');
      else report(null, '本季没有养分回到沃土。检查分解者和沃土之间的距离与存量。');
    }

    if (disaster && !disaster.prepared && (disaster.loss || validWorks(intactFederalWorks).length > works.length)) {
      const declining = conditions.flatMap(({ before, after }, index) => after < before ? [index] : []);
      if (declining.length) {
        // Compare the same starting stock before disaster closures to isolate disaster losses.
        const baseline = step({
          nodes, climate, season, improvements, cityEffects, federalWorks: intactFederalWorks, adaptations, campEvent, campEffects,
        }).nodes;
        for (const index of declining) {
          const node = next[index];
          if (baseline[index].population <= node.population) continue;
          const target = Math.max(conditions[index].before, node.recovery?.target ?? 0);
          node.recovery = { kind: 'population', since: turn, target };
          recovery.push({ index, ...node.recovery, status: 'started' });
          if (!disaster.affected.includes(index)) disaster.affected.push(index);
        }
        disaster.affected.sort((left, right) => left - right);
      }
    }
    settleRecoveries(next, turn, conditions, flows, recovery);

    cityImpact.byOwner = [...cityOwners.values()].sort((left, right) => compareOwners(left.owner, right.owner));
    return {
      nodes: next,
      round: {
        season: turn, rain, returned, catches, flows, issues, conditions,
        cityImpact, federationImpact, disaster, recovery, adaptationSaved,
        water: next.reduce((sum, node) => sum + node.water, 0),
        fertility: next.reduce((sum, node) => sum + node.fertility, 0),
      },
    };
  }

  const life = Object.freeze({ initialize, step, storageCapacity });
  if (typeof window !== 'undefined') window.Life = life;
  if (typeof module !== 'undefined' && module.exports) module.exports = life;
})();
