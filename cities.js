(() => {
  'use strict';

  const commonJS = typeof module !== 'undefined' && module.exports;
  const { cards } = commonJS ? require('./ecology.js') : window.Ecology;
  const island = commonJS ? require('./island.js') : window.Island;
  const { cultures, onLandRoute } = commonJS ? require('./tribes.js') : window.Tribes;
  const minArea = 465;
  const minClaims = 4;
  const minPopulation = 4;
  const researchMax = 2;
  const researchCost = Object.freeze({ stores: 1, materials: 1 });
  const constructionCost = Object.freeze({ stores: 3, materials: 3 });
  const paths = Object.freeze({
    plant: Object.freeze({
      tech: 'cistern', name: '引露水法', building: '引露台',
      effect: '附近的蓄雨池与浅泽各增加 1 点储水上限，可与根庭叠加。',
    }),
    animal: Object.freeze({
      tech: 'pantry', name: '藏饲之术', building: '藏饲仓',
      effect: '附近留有余粮的植物，季初各少损耗 1 点余粮。',
    }),
  });

  const boundedProgress = (value) => Number.isSafeInteger(value) ? Math.min(researchMax, Math.max(0, value)) : 0;
  const isFounder = (node, tribe) => node.uid === tribe.owner && node.id === tribe.id && node.population > 0;

  function restore(saved, tribes, patches) {
    if (!Array.isArray(saved) || !saved.length) return [];
    const byOwner = new Map(tribes.filter((tribe) => tribe.stage >= 1 && Object.hasOwn(paths, tribe.kind)
      && !island.canPlace(patches, [], tribe.home)).map((tribe) => [tribe.owner, tribe]));
    const records = new Map();
    for (const entry of saved) {
      if (records.size === byOwner.size) break;
      const owner = entry?.owner;
      if (!Number.isSafeInteger(owner) || owner < 1 || !byOwner.has(owner) || records.has(owner)) continue;
      const progress = boundedProgress(entry.progress);
      if (progress === 0) continue;
      const founded = entry.founded === true && progress === researchMax;
      records.set(owner, { owner, progress, founded, imported: founded ? entry.imported : null });
    }
    for (const city of records.values()) {
      const learned = city.imported;
      const partner = records.get(learned?.from);
      city.imported = null;
      if (!partner?.founded || partner.owner === city.owner || !Number.isSafeInteger(learned.season) || learned.season < 1) continue;
      const source = byOwner.get(partner.owner);
      if (source.kind !== byOwner.get(city.owner).kind && paths[source.kind].tech === learned.tech) {
        city.imported = { tech: learned.tech, from: partner.owner, season: learned.season };
      }
    }
    return [...records.values()].sort((left, right) => left.owner - right.owner);
  }

  function inspect({ tribe, nodes, round, patches, city }) {
    const progress = boundedProgress(city?.progress);
    const founded = city?.founded === true && progress === researchMax;
    const index = nodes.findIndex((node) => isFounder(node, tribe));
    const population = index >= 0 ? nodes[index].population : 0;
    const route = index >= 0 && onLandRoute(nodes[index], tribe.home, patches);
    const healthy = route && (round
      ? round.conditions?.[index]?.healthy === true
      : tribe.action !== 'recover' && tribe.action !== 'dormant');
    const area = island.area(patches);
    const claims = tribe.claims.length;
    const requirements = [
      { id: 'area', label: '神国面积', current: area, required: minArea, unit: '方', met: area >= minArea },
      { id: 'claims', label: '部落领地', current: claims, required: minClaims, unit: '片', met: claims >= minClaims },
      { id: 'population', label: '创立种群', current: population, required: minPopulation, met: population >= minPopulation },
      { id: 'health', label: '种群健康', current: healthy, required: true, met: healthy },
    ];
    const eligible = !founded && tribe.stage >= 1 && requirements.every(({ met }) => met);
    const ready = progress === researchMax;
    const phase = founded ? 'founded' : !eligible ? 'requirements' : ready ? 'ready' : 'research';
    const cost = founded ? null : ready ? constructionCost : researchCost;
    const affordable = Boolean(cost && tribe.stores >= cost.stores && tribe.materials >= cost.materials);
    let reason = '';
    if (!founded) {
      if (tribe.stage < 1) reason = '需要先建成部落聚落。';
      else if (area < minArea) reason = `神国需要扩至 ${minArea} 方。`;
      else if (claims < minClaims) reason = `部落需要拓至 ${minClaims} 片领地。`;
      else if (population < minPopulation) reason = `创立种群需要达到 ${minPopulation}。`;
      else if (!route) reason = '创立种群需要与聚落保持陆路相通。';
      else if (!healthy) reason = '创立种群需要恢复健康。';
      else if (!affordable) reason = ready ? '部落正在储备建城物资。' : '部落正在储备研究物资。';
    }
    return { phase, progress, researchMax, founded, eligible, requirements, cost, affordable, reason };
  }

  function advance({ cities, tribes, nodes, round, patches }) {
    const nextTribes = tribes.map((tribe) => ({ ...tribe }));
    const records = new Map(restore(cities, nextTribes, patches).map((city) => [city.owner, city]));
    const events = [];
    if (!round) return { cities: [...records.values()], tribes: nextTribes, events };
    for (const tribe of nextTribes) {
      if (!Object.hasOwn(paths, tribe.kind) || tribe.stage < 1 || island.canPlace(patches, [], tribe.home)) continue;
      const city = records.get(tribe.owner);
      if (city?.founded) continue;
      const status = inspect({ tribe, nodes, round, patches, city });
      if (!status.eligible || !status.affordable) continue;

      tribe.stores -= status.cost.stores;
      tribe.materials -= status.cost.materials;
      const path = paths[tribe.kind];
      const culture = cultures[tribe.kind];
      const name = cards[tribe.id].name;
      const spent = `投入 ${status.cost.stores} 份${culture.stores}与 ${status.cost.materials} 份${culture.materials}`;
      let message;
      if (status.phase === 'ready') {
        city.founded = true;
        message = `${name}${spent}，在原聚落中心建成${path.building}，立为城邦。`;
      } else {
        const progress = status.progress + 1;
        records.set(tribe.owner, { owner: tribe.owner, progress, founded: false, imported: null });
        message = progress === researchMax
          ? `${name}${spent}，完成${path.name}研究，接下来可营建${path.building}。`
          : `${name}${spent}，开始研究${path.name}（${progress}/${researchMax}）。`;
      }
      events.push({ owner: tribe.owner, kind: 'city', message });
    }
    return { cities: [...records.values()].sort((left, right) => left.owner - right.owner), tribes: nextTribes, events };
  }

  function effects(cities, tribes, nodes) {
    const byOwner = new Map(tribes.map((tribe) => [tribe.owner, tribe]));
    return cities.flatMap((city) => {
      const tribe = byOwner.get(city.owner);
      if (!city.founded || !tribe || !Object.hasOwn(paths, tribe.kind) || !nodes.some((node) => isFounder(node, tribe))) return [];
      const { x, y } = tribe.home;
      const result = [{ owner: city.owner, kind: paths[tribe.kind].tech, x, y }];
      const imported = city.imported?.tech;
      const otherTech = tribe.kind === 'plant' ? paths.animal.tech : paths.plant.tech;
      if (imported === otherTech) result.push({ owner: city.owner, kind: imported, x, y });
      return result;
    });
  }

  const cities = Object.freeze({ minArea, researchMax, paths, restore, inspect, advance, effects });
  if (typeof window !== 'undefined') window.Cities = cities;
  if (commonJS) module.exports = cities;
})();
