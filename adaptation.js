(() => {
  'use strict';

  const commonJS = typeof module !== 'undefined' && module.exports;
  const { cards } = commonJS ? require('./ecology.js') : window.Ecology;
  const island = commonJS ? require('./island.js') : window.Island;
  const { cultures, onLandRoute } = commonJS ? require('./tribes.js') : window.Tribes;
  const diplomacy = commonJS ? require('./relations.js') : window.Relations;
  const siteRange = 230;
  const experienceLimit = 999;
  const projects = Object.freeze({
    flood: Object.freeze({
      name: '护土堤', stores: 0, materials: 3,
      effect: '洪水时护住这块沃土的 1 点肥力。',
      risk: '春汛时可能冲走肥力。',
    }),
    drought: Object.freeze({
      name: '蓄水池护槽', stores: 1, materials: 2,
      effect: '平时最多储存 1 点余水，旱灾造成入库减少时用它补水。',
      risk: '夏旱时可能少蓄 1 点降雨。',
    }),
    cold: Object.freeze({
      name: '储粮窖', stores: 1, materials: 1,
      effect: '平时最多储存 1 点余粮，寒潮时用它补足这个草食种群的额外口粮。',
      risk: '冬季寒潮会增加这个种群的口粮需求。',
    }),
  });

  const array = (value) => Array.isArray(value) ? value : [];
  const validUid = (value) => Number.isSafeInteger(value) && value > 0 && value < 1e9;
  const positiveInteger = (value) => Number.isSafeInteger(value) && value > 0;
  const key = (value, kind) => `${value}:${kind}`;
  const pairKey = (a, b) => a < b ? `${a}:${b}` : `${b}:${a}`;
  const projectOrder = (a, b) => a.learned - b.learned || a.owner - b.owner || a.kind.localeCompare(b.kind);
  const title = (tribe) => `${cards[tribe.id].name}城邦`;
  const cleanText = (text) => typeof text === 'string' ? text.replace(/[<>&"'\x00-\x1f]/g, '').trim().slice(0, 180) : '';

  function targetMatches(node, kind) {
    if (!node) return false;
    if (kind === 'flood') return node.id === 'soil';
    if (kind === 'drought') return node.id === 'pond' || node.id === 'marsh';
    return kind === 'cold' && cards[node.id]?.trophic === 'herbivore';
  }

  const foundedTribes = (tribes, cities) => {
    const founded = new Set(array(cities).filter((entry) => entry?.founded === true).map(({ owner }) => owner));
    return new Map(tribes.filter((tribe) => founded.has(tribe.owner) && validUid(tribe.owner)
      && tribe.stage >= 1 && Object.hasOwn(cultures, tribe.kind) && Object.hasOwn(cards, tribe.id))
      .map((tribe) => [tribe.owner, tribe]));
  };

  const reaches = (tribe, node, patches) => island.distance(tribe.home, node) <= siteRange
    && onLandRoute(tribe.home, node, patches);
  const isFounder = (node, tribe) => node.uid === tribe.owner && node.id === tribe.id && node.population > 0;
  const liveTarget = (node, kind) => targetMatches(node, kind) && (kind !== 'cold' || node.population > 0);

  function restoredContributors(saved, owner, project) {
    const result = new Map();
    for (const entry of array(saved)) {
      if (!validUid(entry?.owner) || result.has(entry.owner) || result.size >= 8
        || !Number.isSafeInteger(entry.stores) || !Number.isSafeInteger(entry.materials)
        || entry.stores < 0 || entry.stores > project.stores
        || entry.materials < 1 || entry.materials > project.materials
        || (entry.owner !== owner && (entry.stores !== 0 || entry.materials !== 1))) continue;
      result.set(entry.owner, { owner: entry.owner, stores: entry.stores, materials: entry.materials });
    }
    return [...result.values()];
  }

  function restore(saved, tribes, cities, nodes = []) {
    const owners = foundedTribes(tribes, cities);
    const byUid = new Map(nodes.map((node) => [node.uid, node]));
    const owned = new Set();
    const occupied = new Set();
    const records = [];
    for (const entry of array(saved)) {
      if (!entry || !owners.has(entry.owner) || !Object.hasOwn(projects, entry.kind)
        || !validUid(entry.target) || !positiveInteger(entry.learned) || !positiveInteger(entry.experience)) continue;
      const { owner, kind, target, learned } = entry;
      if (owned.has(key(owner, kind)) || occupied.has(key(target, kind))
        || (byUid.has(target) && !targetMatches(byUid.get(target), kind))) continue;
      const project = projects[kind];
      const built = positiveInteger(entry.built) && entry.built > learned ? entry.built : null;
      records.push({
        owner, kind, target, learned, experience: Math.min(experienceLimit, entry.experience),
        reason: cleanText(entry.reason) || project.risk, built,
        contributors: built ? restoredContributors(entry.contributors, owner, project) : [],
      });
      owned.add(key(owner, kind));
      occupied.add(key(target, kind));
    }
    return records.sort(projectOrder);
  }

  function context({ tribes, cities, federation, relations, nodes, round, patches, pressures = [] }) {
    const owners = foundedTribes(tribes, cities);
    const living = new Set();
    const active = new Set();
    for (const [owner, tribe] of owners) {
      const i = nodes.findIndex((node) => isFounder(node, tribe) && onLandRoute(node, tribe.home, patches));
      if (i < 0) continue;
      living.add(owner);
      if (round ? round.conditions?.[i]?.healthy === true : !['recover', 'dormant'].includes(tribe.action)) active.add(owner);
    }
    const members = new Set(array(federation?.members).map(({ owner }) => owner));
    const byPair = new Map(array(relations).map((relation) => [pairKey(relation.a, relation.b), relation]));
    const disputed = new Set(pressures.filter(({ kind }) => kind === 'resource' || kind === 'territory')
      .map(({ a, b }) => pairKey(a, b)));
    const byUid = new Map(nodes.map((node) => [node.uid, node]));
    return { owners, living, active, members, byPair, disputed, byUid, patches, round };
  }

  function aidCandidates(tribe, data) {
    if (!data.members.has(tribe.owner)) return [];
    return [...data.owners.values()].filter((other) => {
      if (other.owner === tribe.owner || !data.members.has(other.owner) || !data.active.has(other.owner)
        || other.materials < 3) return false;
      const pair = pairKey(tribe.owner, other.owner);
      const relation = data.byPair.get(pair);
      if (data.disputed.has(pair) || (relation && diplomacy.status(relation).tone === 'hostile')) return false;
      if (island.distance(tribe.home, other.home) <= 450 && onLandRoute(tribe.home, other.home, data.patches)) return true;
      const station = relation?.work;
      return station && island.distance(tribe.home, station) <= 225 && island.distance(other.home, station) <= 225
        && onLandRoute(tribe.home, station, data.patches) && onLandRoute(other.home, station, data.patches);
    }).sort((a, b) => b.materials - a.materials || island.distance(a.home, tribe.home) - island.distance(b.home, tribe.home)
      || a.owner - b.owner);
  }

  function review(entry, data) {
    const { owner, kind, target, built, learned } = entry;
    const tribe = data.owners.get(owner);
    const anchor = data.byUid.get(target);
    const project = projects[kind];
    const result = { ...entry, status: 'paused', reasonDetail: '', missing: { stores: 0, materials: 0 }, availableContributors: [] };
    if (!liveTarget(anchor, kind)) {
      result.reasonDetail = anchor ? '项目对应的种群已经消失。' : '项目锚点暂未摆在岛上。';
      return result;
    }
    if (!data.living.has(owner)) {
      result.reasonDetail = '等待创立种群回到岛上，并恢复通往城址的陆路。';
      return result;
    }
    if (!reaches(tribe, anchor, data.patches)) {
      result.reasonDetail = '项目锚点暂离城邦可到达的范围。';
      return result;
    }
    if (built) {
      result.status = 'built';
      result.reasonDetail = '项目已投运，在对应灾害来临时发挥作用。';
      return result;
    }
    if (data.round?.disaster || data.round?.season <= learned) {
      result.reasonDetail = '计划已登记，等待下一次无灾季施工。';
      return result;
    }

    const ownStores = Math.min(project.stores, tribe.stores);
    const ownMaterials = Math.min(project.materials, tribe.materials);
    const aid = ownMaterials > 0 && ownMaterials < project.materials
      ? aidCandidates(tribe, data).slice(0, project.materials - ownMaterials) : [];
    result.missing = {
      stores: project.stores - ownStores,
      materials: project.materials - ownMaterials - aid.length,
    };
    result.availableContributors = [
      { owner, stores: ownStores, materials: ownMaterials },
      ...aid.map((other) => ({ owner: other.owner, stores: 0, materials: 1 })),
    ].filter(({ stores, materials }) => stores > 0 || materials > 0);
    if (result.missing.stores || result.missing.materials) {
      result.status = 'materials';
      result.reasonDetail = ownMaterials === 0 ? '城邦须先备好至少 1 份自筹建材。' : '等候库存或联邦富余建材补足缺口。';
    } else {
      result.status = 'ready';
      result.reasonDetail = aid.length ? '本城与联邦成员的建材已凑齐。' : '本城库存已备齐。';
    }
    return result;
  }

  function inspect(input) {
    const data = context(input);
    return restore(input.adaptation, input.tribes, input.cities, input.nodes).map((entry) => review(entry, data));
  }

  function learn(records, data, nodes, announce) {
    const { kind, exposures } = data.round.disaster;
    if (!Object.hasOwn(projects, kind)) return;
    const season = data.round.season;
    const targets = new Map();
    for (const entry of array(exposures)) {
      const node = nodes[entry?.index];
      if (!validUid(node?.uid) || !liveTarget(node, kind) || !positiveInteger(entry.amount)) continue;
      targets.set(node.uid, Math.max(entry.amount, targets.get(node.uid) ?? 0));
    }
    const existing = new Set(records.filter((entry) => entry.kind === kind).map(({ owner }) => owner));
    const occupied = new Set(records.filter((entry) => entry.kind === kind).map(({ target }) => target));
    for (const entry of records) {
      if (entry.kind !== kind || entry.learned >= season || !data.living.has(entry.owner)
        || !targets.has(entry.target) || !reaches(data.owners.get(entry.owner), data.byUid.get(entry.target), data.patches)) continue;
      entry.experience = Math.min(experienceLimit, entry.experience + targets.get(entry.target));
    }

    const candidates = [];
    for (const owner of data.living) {
      if (existing.has(owner)) continue;
      const tribe = data.owners.get(owner);
      for (const [target, experience] of targets) {
        if (occupied.has(target)) continue;
        const node = data.byUid.get(target);
        if (reaches(tribe, node, data.patches)) {
          candidates.push({ owner, target, experience, distance: island.distance(tribe.home, node) });
        }
      }
    }
    candidates.sort((a, b) => b.experience - a.experience || a.distance - b.distance || a.target - b.target || a.owner - b.owner);
    for (const { owner, target, experience } of candidates) {
      if (existing.has(owner) || occupied.has(target)) continue;
      existing.add(owner);
      occupied.add(target);
      const name = cards[data.byUid.get(target).id].name;
      const project = projects[kind];
      const reason = `亲历本季灾害，观察到${name}${project.risk}`;
      records.push({ owner, kind, target, learned: season, experience: Math.min(experienceLimit, experience),
        reason, built: null, contributors: [] });
      announce(`${title(data.owners.get(owner))}提出${project.name}计划。${reason}`);
    }
  }

  function build(records, data, announce) {
    for (const entry of records) {
      if (entry.built) continue;
      const plan = review(entry, data);
      if (plan.status !== 'ready') continue;
      entry.built = data.round.season;
      entry.contributors = plan.availableContributors;
      const spending = entry.contributors.map(({ owner, stores, materials }) => {
        const tribe = data.owners.get(owner);
        tribe.stores -= stores;
        tribe.materials -= materials;
        const culture = cultures[tribe.kind];
        const supplies = [stores ? `${stores} 份${culture.stores}` : '', `${materials} 份${culture.materials}`]
          .filter(Boolean).join('与 ');
        return `${title(tribe)}投入 ${supplies}`;
      }).join('，');
      const tribe = data.owners.get(entry.owner);
      const anchor = cards[data.byUid.get(entry.target).id].name;
      const action = entry.contributors.length > 1 ? '与联邦成员合资建成' : '独资建成';
      announce(`${title(tribe)}为${anchor}${action}${projects[entry.kind].name}。${spending}。`);
    }
  }

  function advance(input) {
    const tribes = input.tribes.map((tribe) => ({ ...tribe }));
    const records = restore(input.adaptation, tribes, input.cities, input.nodes);
    const events = [];
    const data = context({ ...input, tribes });
    const announce = (message) => events.push({ kind: 'adaptation', message });
    if (positiveInteger(data.round?.season)) {
      if (data.round.disaster) learn(records, data, input.nodes, announce);
      else build(records, data, announce);
    }
    return { adaptation: records.sort(projectOrder), tribes, events };
  }

  function effects(adaptation, tribes, nodes, patches) {
    const byOwner = new Map(tribes.map((tribe) => [tribe.owner, tribe]));
    const byUid = new Map(nodes.map((node) => [node.uid, node]));
    return array(adaptation).flatMap(({ owner, kind, target, built }) => {
      const tribe = byOwner.get(owner);
      const anchor = byUid.get(target);
      if (!built || !tribe || !liveTarget(anchor, kind) || !reaches(tribe, anchor, patches)
        || !nodes.some((node) => isFounder(node, tribe) && onLandRoute(node, tribe.home, patches))) return [];
      return [{ owner, kind, target }];
    });
  }

  const adaptation = Object.freeze({ projects, restore, inspect, advance, effects });
  if (typeof window !== 'undefined') window.Adaptation = adaptation;
  if (commonJS) module.exports = adaptation;
})();
