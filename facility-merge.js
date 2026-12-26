(() => {
  'use strict';

  const { blocked, proximity } = typeof window !== 'undefined' ? window.EntityScale : require('./entity-scale.js');
  const recipes = Object.freeze({
    pond: Object.freeze({ name: '大蓄雨池' }),
    marsh: Object.freeze({ name: '深水泽' }),
    soil: Object.freeze({ name: '连片沃土' }),
  });
  const snapRadius = 1.02;
  const basic = ({ mergeLevel }) => mergeLevel == null || mergeLevel === 1;

  function find({ patches, occupied, source, point }) {
    if (!source || !Object.hasOwn(recipes, source.id) || !basic(source)
      || !Number.isFinite(point?.x) || !Number.isFinite(point?.y) || !Array.isArray(occupied)) return null;
    const { id, uid } = source;
    const ordinary = { x: point.x, y: point.y, id };
    const nearby = occupied.filter((site) => !(uid != null && site?.id === id && site.uid != null && String(site.uid) === String(uid)));
    let target = null;
    let nearest = Infinity;
    for (const site of nearby) {
      if (site?.id !== id || site.uid == null || !basic(site) || proximity(ordinary, site) > snapRadius) continue;
      const distance = Math.hypot(ordinary.x - site.x, ordinary.y - site.y);
      if (!(distance < nearest)) continue;
      target = site;
      nearest = distance;
    }
    if (!target) return null;

    const { name } = recipes[id];
    const result = { id, uid: target.uid, x: target.x, y: target.y, mergeLevel: 2 };
    const issue = blocked(patches, nearby.filter((site) => site !== target), result);
    if (!issue) return { target, result, issue, name };
    if (!blocked(patches, nearby, ordinary)) return null;
    return { target, result, issue: `${name}放不下。${issue}`, name };
  }

  const FacilityMerge = Object.freeze({ recipes, find });
  if (typeof window !== 'undefined') window.FacilityMerge = FacilityMerge;
  if (typeof module !== 'undefined' && module.exports) module.exports = FacilityMerge;
})();
