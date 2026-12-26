(() => {
  'use strict';

  const commonJS = typeof module !== 'undefined' && module.exports;
  const { cards } = commonJS ? require('./ecology.js') : window.Ecology;
  const island = commonJS ? require('./island.js') : window.Island;
  const stages = [
    { rank: 1, name: '初生', threshold: 0, next: 2 },
    { rank: 2, name: '繁盛', threshold: 2, next: 4 },
    { rank: 3, name: '适应', threshold: 4, next: 7 },
    { rank: 4, name: '启智', threshold: 7, next: null },
  ].map(Object.freeze);
  const maxExperience = stages.at(-1).threshold;
  const maxImprovements = 8;
  const aura = 145;
  const features = Object.freeze({
    grove: Object.freeze({ name: '根庭', description: '附近的蓄雨池和浅泽各能多储 1 点水。' }),
    trail: Object.freeze({ name: '共生小径', description: '附近动物能去更远的地方寻找食物。' }),
    mycelium: Object.freeze({ name: '菌丝沃带', description: '附近腐殖菌能从更远处收集残余，也能把肥力送得更远。' }),
  });
  const kindByTrophic = { plant: 'grove', herbivore: 'trail', predator: 'trail', decomposer: 'mycelium' };
  const targets = {
    grove: (id) => id === 'pond' || id === 'marsh',
    trail: (id) => ['herbivore', 'predator'].includes(cards[id]?.trophic),
    mycelium: (id) => cards[id]?.trophic === 'decomposer',
  };

  function experience(value) {
    return Number.isFinite(value) ? Math.max(0, Math.min(maxExperience, Math.trunc(value))) : 0;
  }

  function level(xp) {
    const amount = experience(xp);
    return stages.find(({ next }) => next === null || amount < next);
  }

  function hasLandPath(start, end, patches) {
    const intervals = [];
    for (const { x, y, rx, ry } of patches) {
      const offsetX = (start.x - x) / rx;
      const offsetY = (start.y - y) / ry;
      const deltaX = (end.x - start.x) / rx;
      const deltaY = (end.y - start.y) / ry;
      // Intersect the construction route with each land ellipse.
      const a = deltaX ** 2 + deltaY ** 2;
      const b = 2 * (offsetX * deltaX + offsetY * deltaY);
      const c = offsetX ** 2 + offsetY ** 2 - 1;
      const discriminant = b ** 2 - 4 * a * c;
      if (discriminant < 0 || a === 0) continue;
      const half = Math.sqrt(discriminant);
      intervals.push([(-b - half) / (2 * a), (-b + half) / (2 * a)]);
    }
    intervals.sort((left, right) => left[0] - right[0]);
    let reach = 0;
    for (const [left, right] of intervals) {
      if (left > reach + 1e-9) return false;
      reach = Math.max(reach, right);
      if (reach >= 1 - 1e-9) return true;
    }
    return false;
  }

  function findSite(owner, kind, nodes, improvements, patches, reserved) {
    const occupied = [...nodes, ...improvements, ...reserved];
    const neighbors = nodes.filter(({ id }) => targets[kind](id));
    let best;
    let bestScore = -1;
    for (const radius of [79, 104, 131]) {
      for (let direction = 0; direction < 16; direction += 1) {
        const angle = direction * Math.PI / 8;
        const point = {
          x: Math.round(owner.x + radius * Math.cos(angle)),
          y: Math.round(owner.y + radius * Math.sin(angle) / 1.35),
        };
        if (island.canPlace(patches, occupied, point) || !hasLandPath(owner, point, patches)) continue;
        const score = neighbors.filter((node) => island.distance(node, point) <= aura).length;
        if (score > bestScore) {
          best = point;
          bestScore = score;
        }
      }
    }
    return best;
  }

  function advance(nodes, round, improvements, patches, reserved = []) {
    const newFeatures = improvements.map((feature) => ({ ...feature }));
    const owners = new Set(newFeatures.map(({ owner }) => owner));
    const events = [];
    const evolved = nodes.map((node, index) => {
      const next = { ...node };
      const card = cards[node.id];
      const kind = kindByTrophic[card?.trophic];
      if (!kind || !(node.population > 0)) return next;

      const before = level(node.xp);
      next.xp = Math.min(maxExperience, experience(node.xp) + Number(round.conditions?.[index]?.healthy === true));
      const current = level(next.xp);
      if (current.rank > before.rank) {
        events.push({ index, kind: 'level', message: card.name + '进阶为' + current.name + '。' });
      }
      const uid = node.uid;
      if (current.rank < 4 || newFeatures.length >= maxImprovements || owners.has(uid)
        || !Number.isSafeInteger(uid) || uid < 1) return next;
      const site = findSite(node, kind, nodes, newFeatures, patches, reserved);
      if (site) {
        newFeatures.push({ ...site, kind, owner: uid });
        owners.add(uid);
        events.push({ index, kind: 'build', message: card.name + '自主改造领土，建成' + features[kind].name + '。' });
      }
      return next;
    });
    return { nodes: evolved, improvements: newFeatures, events };
  }

  const wisdom = Object.freeze({ level, advance, features, maxImprovements });
  if (typeof window !== 'undefined') window.Wisdom = wisdom;
  if (commonJS) module.exports = wisdom;
})();
