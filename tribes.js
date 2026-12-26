(() => {
  'use strict';

  const commonJS = typeof module !== 'undefined' && module.exports;
  const { cards } = commonJS ? require('./ecology.js') : window.Ecology;
  const island = commonJS ? require('./island.js') : window.Island;
  const calendar = commonJS ? require('./calendar.js') : window.Calendar;
  const minArea = 410;
  const claimRadius = 78;
  const maxTribes = 8;
  const stockLimit = 12;
  const projection = 1.35;
  const actions = Object.freeze({
    found: '选择聚落址',
    gather: '采集资源',
    build: '建造聚落',
    expand: '拓展领地',
    survey: '寻找资源或空地',
    recover: '休养种群',
    dormant: '聚落休眠',
    settled: '维持领地',
  });
  const cultures = Object.freeze({
    plant: Object.freeze({
      name: '植物部落', stores: '蓄露', materials: '根材',
      stages: Object.freeze(['筹备根庭', '根庭聚落', '根脉群落']),
    }),
    animal: Object.freeze({
      name: '动物部落', stores: '粮水', materials: '巢材',
      stages: Object.freeze(['踏勘营地', '兽群营地', '兽群部落']),
    }),
  });
  const rules = {
    plant: { population: 3, build: [3, 2], expand: [1, 2], claimLimit: 5, branch: '根脉' },
    animal: { population: 2, build: [2, 3], expand: [2, 1], claimLimit: 6, branch: '前哨' },
  };

  const point = ({ x, y }) => ({ x, y });
  const count = (value) => Number.isSafeInteger(value) ? Math.min(stockLimit, Math.max(0, value)) : 0;
  const validOwner = (value) => Number.isSafeInteger(value) && value > 0 && value < 1e9;
  const kindOf = (id) => {
    const trophic = Object.hasOwn(cards, id) ? cards[id].trophic : null;
    if (trophic === 'plant') return 'plant';
    return trophic === 'herbivore' || trophic === 'predator' ? 'animal' : null;
  };

  function onLandRoute(start, end, patches) {
    if (island.distance(start, end) === 0) return true;
    const intervals = [];
    for (const { x, y, rx, ry } of patches) {
      const ox = (start.x - x) / rx;
      const oy = (start.y - y) / ry;
      const dx = (end.x - start.x) / rx;
      const dy = (end.y - start.y) / ry;
      const length = dx ** 2 + dy ** 2;
      const along = ox * dx + oy * dy;
      const discriminant = along ** 2 - length * (ox ** 2 + oy ** 2 - 1);
      if (discriminant < 0) continue;
      const half = Math.sqrt(discriminant);
      intervals.push([(-along - half) / length, (-along + half) / length]);
    }
    intervals.sort((a, b) => a[0] - b[0]);
    let reach = 0;
    for (const [startAt, endAt] of intervals) {
      if (startAt > reach + 1e-9) break;
      reach = Math.max(reach, endAt);
      if (reach >= 1 - 1e-9) return true;
    }
    return false;
  }

  function blockingTribe(others, candidate) {
    return others.find((tribe) => tribe.claims.some((claim) => island.distance(claim, candidate) < claimRadius * 2 + 4));
  }

  const unclaimed = (others, candidate) => !blockingTribe(others, candidate);

  function adjacentClaim(claims, candidate, patches) {
    return claims.every((claim) => island.distance(claim, candidate) >= 64)
      && claims.some((claim) => island.distance(claim, candidate) <= 130 && onLandRoute(claim, candidate, patches));
  }

  function restore(saved, patches) {
    const result = [];
    if (!Array.isArray(saved) || !island.area(patches)) return result;
    for (const entry of saved) {
      if (result.length >= maxTribes) break;
      const kind = kindOf(entry?.id);
      if (!kind || !validOwner(entry.owner) || result.some(({ owner }) => owner === entry.owner)
        || island.canPlace(patches, [], entry.home) || !unclaimed(result, entry.home)) continue;
      const home = point(entry.home);
      const claims = [home];
      const built = entry.stage === 1 || entry.stage === 2;
      if (built && Array.isArray(entry.claims)) {
        for (const claim of entry.claims) {
          if (claims.length >= rules[kind].claimLimit) break;
          if (!island.canPlace(patches, [], claim) && unclaimed(result, claim) && adjacentClaim(claims, claim, patches)) {
            claims.push(point(claim));
          }
        }
      }
      result.push({
        owner: entry.owner, id: entry.id, kind, home, claims,
        stage: claims.length > 1 ? 2 : Number(built),
        stores: count(entry.stores), materials: count(entry.materials),
        action: Object.hasOwn(actions, entry.action) ? entry.action : 'found',
        target: island.canPlace(patches, [], entry.target) ? null : point(entry.target),
      });
    }
    return result;
  }

  function samples(origin, radii) {
    return radii.flatMap((radius) => Array.from({ length: 16 }, (_, index) => {
      const angle = index * Math.PI / 8;
      return {
        x: Math.round(origin.x + radius * Math.cos(angle)),
        y: Math.round(origin.y + radius * Math.sin(angle) / projection),
      };
    }));
  }

  function siteNear(founder, occupied, others, patches) {
    return samples(founder, [82, 108, 137, 167, 197]).find((candidate) => !island.canPlace(patches, occupied, candidate)
      && unclaimed(others, candidate) && onLandRoute(founder, candidate, patches));
  }

  function nextClaim(tribe, others, patches, sources) {
    const candidates = tribe.claims.flatMap((origin) => samples(origin, [98, 123]))
      .filter((candidate) => !island.canPlace(patches, [], candidate)
        && adjacentClaim(tribe.claims, candidate, patches));
    // A rooted colony follows moist ground. Animal scouts prefer useful food routes.
    const access = (candidate) => sources.reduce((total, source) =>
      total + Math.max(0, 160 - island.distance(candidate, source)), 0);
    candidates.sort((a, b) => access(b) - access(a)
      || island.distance(a, tribe.home) - island.distance(b, tribe.home));
    const preferred = candidates[0];
    const blocker = preferred && blockingTribe(others, preferred);
    const claim = blocker ? candidates.find((candidate) => unclaimed(others, candidate)) : preferred;
    // Taking a comparable route resolves the detour before it becomes a dispute.
    const contested = blocker && (!claim || access(preferred) - access(claim) >= 36);
    return { claim, preferred, blocker: contested ? blocker : null };
  }

  function gather(tribe, index, nodes, round, harvests, patches, need, compete) {
    const founder = nodes[index];
    const inbound = round.flows.filter(({ to }) => to === index);
    if (tribe.kind === 'plant') {
      const water = inbound.find(({ kind }) => kind === 'water');
      const stores = Number(Boolean(water) && tribe.stores < stockLimit);
      const materials = Number(Boolean(water) && tribe.materials < stockLimit);
      return { stores, materials, target: stores || materials ? nodes[water.from] : null };
    }

    const foragingReach = 230;
    const reachable = (source) => island.distance(founder, source) <= foragingReach && onLandRoute(founder, source, patches);
    const meals = inbound.filter(({ kind }) => ['grass', 'fruit', 'prey'].includes(kind));
    const plantMeals = meals.filter(({ kind, from }) => kind !== 'prey' && reachable(nodes[from]));
    const surplus = plantMeals.find(({ from }) => nodes[from].food > harvests.foodReserve);
    const hunt = meals.find(({ kind, from }) => kind === 'prey' && reachable(nodes[from]));
    const materialsNear = nodes.map((node, i) => ({ node, i }))
      .filter(({ node, i }) => (harvests.branches[i] > 0 || harvests.branchOwner[i]) && reachable(node))
      .sort((a, b) => island.distance(founder, a.node) - island.distance(founder, b.node));
    const material = materialsNear.find(({ i }) => harvests.branches[i] > 0);
    const stores = Number(tribe.stores < stockLimit && Boolean(surplus || hunt));
    const materials = Number(tribe.materials < stockLimit && Boolean(material));
    if (stores && surplus) {
      nodes[surplus.from].food -= 1;
      harvests.foodOwner[surplus.from] = tribe.owner;
    } else if (need.stores && !surplus && !hunt) {
      const taken = plantMeals.find(({ from }) => harvests.foodOwner[from]);
      if (taken) compete(tribe.owner, harvests.foodOwner[taken.from], 'resource', nodes[taken.from]);
    }
    if (materials) {
      harvests.branches[material.i] -= 1;
      harvests.branchOwner[material.i] = tribe.owner;
    } else if (need.materials && !material && materialsNear.length) {
      const { node, i } = materialsNear[0];
      compete(tribe.owner, harvests.branchOwner[i], 'resource', node);
    }
    const foodSource = surplus ?? hunt;
    return {
      stores, materials,
      target: stores ? nodes[foodSource.from] : materials ? material.node : null,
    };
  }

  function advance({ nodes, round, tribes = [], patches, improvements = [], assisted = [], reserved = [], civicPlans = new Map() }) {
    const next = nodes.map((node) => ({ ...node }));
    const settlements = restore(tribes, patches);
    const events = [];
    const pressures = [];
    const recorded = new Set();
    const aid = new Set(assisted);
    const previous = settlements.length;
    const occupied = [...next, ...improvements, ...reserved, ...settlements.map(({ home }) => home)];
    const announce = (message) => events.push({ kind: 'tribe', message });
    function compete(a, b, kind, target) {
      if (!validOwner(a) || !validOwner(b) || a === b) return;
      const key = `${Math.min(a, b)}:${Math.max(a, b)}:${kind}`;
      if (recorded.has(key)) return;
      recorded.add(key);
      pressures.push({ a, b, kind, point: point(target) });
    }
    const timeOfYear = Number.isSafeInteger(round.season) && round.season > 0
      ? calendar.at(round.season).id : 'spring';
    const harvests = {
      branches: next.map((node, index) => kindOf(node.id) === 'plant' && round.conditions[index]?.healthy
        ? Math.floor(node.population / 3) : 0),
      branchOwner: [], foodOwner: [],
      foodReserve: timeOfYear === 'autumn' || timeOfYear === 'winter' ? 2 : 1,
    };

    if (island.area(patches) >= minArea) {
      for (const [index, founder] of next.entries()) {
        if (settlements.length >= maxTribes) break;
        const kind = kindOf(founder.id);
        if (!kind || !validOwner(founder.uid) || !(founder.xp >= 7) || !(founder.population >= rules[kind].population)
          || !round.conditions[index]?.healthy || settlements.some(({ owner }) => owner === founder.uid)) continue;
        const home = siteNear(founder, occupied, settlements, patches);
        if (!home) continue;
        settlements.push({
          owner: founder.uid, id: founder.id, kind, home, claims: [home],
          stage: 0, stores: 0, materials: 0, action: 'found', target: home,
        });
        occupied.push(home);
        announce(`${cards[founder.id].name}在岛上选好了${kind === 'plant' ? '根庭' : '营地'}的位置。`);
      }
    }

    for (const tribe of settlements.slice(0, previous)) {
      const index = next.findIndex((node) => node.uid === tribe.owner && node.id === tribe.id && node.population > 0);
      tribe.target = null;
      if (index === -1) {
        tribe.action = 'dormant';
        continue;
      }
      if (!round.conditions[index]?.healthy || !onLandRoute(next[index], tribe.home, patches)) {
        tribe.action = 'recover';
        continue;
      }
      const rule = rules[tribe.kind];
      const [storeCost, materialCost] = tribe.stage === 0 ? rule.build : rule.expand;
      const supported = tribe.stage > 0 && aid.has(tribe.owner);
      const stores = supported && storeCost >= materialCost ? Math.max(1, storeCost - 1) : storeCost;
      const materials = supported && materialCost > storeCost ? Math.max(1, materialCost - 1) : materialCost;
      const civic = civicPlans.get(tribe.owner);
      const hasSpace = !civic && tribe.claims.length < rule.claimLimit;
      if (tribe.stores >= stores && tribe.materials >= materials && hasSpace) {
        if (tribe.stage === 0) {
          tribe.stage = 1;
          tribe.action = 'build';
          tribe.target = tribe.home;
          announce(`${cards[tribe.id].name}建成${cultures[tribe.kind].stages[1]}。`);
        } else {
          const others = settlements.filter(({ owner }) => owner !== tribe.owner);
          const sources = tribe.kind === 'plant' ? next.filter(({ id }) => ['pond', 'marsh', 'soil'].includes(id))
            : round.flows.filter(({ to, kind }) => to === index && ['grass', 'fruit', 'prey'].includes(kind)).map(({ from }) => next[from]);
          const { claim, preferred, blocker } = nextClaim(tribe, others, patches, sources);
          if (blocker) compete(tribe.owner, blocker.owner, 'territory', preferred);
          if (!claim) {
            tribe.action = 'survey';
            continue;
          }
          tribe.stage = 2;
          tribe.action = 'expand';
          tribe.claims.push(claim);
          tribe.target = claim;
          announce(`${cards[tribe.id].name}用${rule.branch}拓出一片相连领地。`);
        }
        tribe.stores -= stores;
        tribe.materials -= materials;
        continue;
      }

      const need = civic
        ? { stores: tribe.stores < civic.stores, materials: tribe.materials < civic.materials }
        : { stores: hasSpace && tribe.stores < stores, materials: hasSpace && tribe.materials < materials };
      const gathered = gather(tribe, index, next, round, harvests, patches, need, compete);
      tribe.stores = Math.min(stockLimit, tribe.stores + gathered.stores);
      tribe.materials = Math.min(stockLimit, tribe.materials + gathered.materials);
      tribe.action = gathered.target ? 'gather' : tribe.claims.length >= rule.claimLimit ? 'settled' : 'survey';
      tribe.target = gathered.target ? point(gathered.target) : null;
    }
    return { nodes: next, tribes: settlements, events, pressures };
  }

  const tribes = Object.freeze({ minArea, claimRadius, stockLimit, actions, cultures, onLandRoute, restore, advance });
  if (typeof window !== 'undefined') window.Tribes = tribes;
  if (commonJS) module.exports = tribes;
})();
