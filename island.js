(() => {
  'use strict';

  const width = 1000;
  const height = 650;
  const base = Object.freeze({ id: 'base', x: 500, y: 295, rx: 230, ry: 127 });
  const landTypes = Object.freeze({
    shoal: Object.freeze({ rx: 147, ry: 83 }),
    terrace: Object.freeze({ rx: 171, ry: 91 }),
  });
  const maxExpansions = 4;
  const minSpacing = 75;
  const bounds = { left: 14, right: width - 14, top: 28, bottom: height - 125 };
  const wholeTurn = Math.PI * 2;

  const pointIsFinite = (point) => point != null && Number.isFinite(point.x) && Number.isFinite(point.y);
  const isLandType = (id) => typeof id === 'string' && Object.hasOwn(landTypes, id);
  const inBounds = ({ x, y }, { rx, ry }) =>
    x - rx >= bounds.left && x + rx <= bounds.right && y - ry >= bounds.top && y + ry <= bounds.bottom;

  function distance(a, b) {
    return pointIsFinite(a) && pointIsFinite(b) ? Math.hypot(a.x - b.x, (a.y - b.y) * 1.35) : Infinity;
  }

  function ellipseRatio(point, ellipse, insetX = 0, insetY = 0) {
    return Math.hypot((point.x - ellipse.x) / (ellipse.rx - insetX), (point.y - ellipse.y) / (ellipse.ry - insetY));
  }

  function extensionError(existing, id, point) {
    if (!isLandType(id) || !pointIsFinite(point)) return '这张扩地牌或落点无效。';
    if (existing.length > maxExpansions) return '这座浮岛已经接上四块土地。';
    const shape = landTypes[id];
    if (!inBounds(point, shape)) return '这里太靠近云图边缘，换一处岛岸试试。';
    if (existing.some((ellipse) => ellipseRatio(point, ellipse) < 1 - 1e-9)) {
      return '扩地的中心要点在岛岸外侧。';
    }

    const touches = existing.some((ellipse) => {
      const dx = point.x - ellipse.x;
      const dy = point.y - ellipse.y;
      const length = Math.hypot(dx, dy);
      const shorelineGap = length - length / ellipseRatio(point, ellipse);
      const newRadius = length / Math.hypot(dx / shape.rx, dy / shape.ry);
      return shorelineGap <= Math.min(45, newRadius * .48);
    });
    if (!touches) return '这里离岛岸太远。把新地块接到原岛边缘。';

    // The outer area must remain usable when several old patches meet at a seam.
    let exposed = 0;
    for (let sample = 0; sample < 12; sample += 1) {
      const angle = sample * wholeTurn / 12;
      const edge = { x: point.x + Math.cos(angle) * shape.rx * .82, y: point.y + Math.sin(angle) * shape.ry * .82 };
      if (existing.every((ellipse) => ellipseRatio(edge, ellipse) > 1)) exposed += 1;
      if (exposed >= 2) return '';
    }
    return '这片土地会被原来的岛岸盖住。试着往外接一点。';
  }

  function patches(lands) {
    const result = [base];
    if (!Array.isArray(lands)) return result;
    for (const land of lands) {
      if (result.length > maxExpansions) break;
      if (!land || extensionError(result, land.id, land)) continue;
      result.push({ id: land.id, x: land.x, y: land.y, ...landTypes[land.id] });
    }
    return result;
  }

  function validPatchList(existing) {
    if (!Array.isArray(existing) || existing.length < 1 || existing.length > maxExpansions + 1) return false;
    const first = existing[0];
    if (!first || Object.keys(base).some((key) => first[key] !== base[key])) return false;
    return Array.from(existing.slice(1)).every((ellipse, index) => ellipse
      && isLandType(ellipse.id)
      && ellipse.rx === landTypes[ellipse.id].rx
      && ellipse.ry === landTypes[ellipse.id].ry
      && !extensionError(existing.slice(0, index + 1), ellipse.id, ellipse));
  }

  function canPlace(existing, nodes, point) {
    if (!pointIsFinite(point)) return '这个落点无效。';
    if (!validPatchList(existing) || !Array.isArray(nodes) || !Array.from(nodes).every(pointIsFinite)) return '岛屿的位置数据无效。';
    if (!existing.some((ellipse) => ellipseRatio(point, ellipse, 13, 10) < 1)) return '请把牌放在岛面上，离云海边缘留一点空间。';
    if (nodes.some((node) => distance(node, point) < minSpacing)) return '这里离已有造物太近，请留一点间距。';
    return '';
  }

  function canExpand(existing, id, point) {
    if (!validPatchList(existing)) return '岛屿的位置数据无效。';
    return extensionError(existing, id, point);
  }

  function unionArea(existing) {
    let total = 0;
    const step = 4;
    for (let y = step / 2; y < height; y += step) {
      const spans = [];
      for (const ellipse of existing) {
        const rise = (y - ellipse.y) / ellipse.ry;
        if (Math.abs(rise) >= 1) continue;
        const halfWidth = ellipse.rx * Math.sqrt(1 - rise * rise);
        spans.push([ellipse.x - halfWidth, ellipse.x + halfWidth]);
      }
      spans.sort((a, b) => a[0] - b[0]);
      let right = -Infinity;
      for (const [start, end] of spans) {
        total += Math.max(0, end - Math.max(start, right)) * step;
        right = Math.max(right, end);
      }
    }
    return total;
  }

  const initialArea = unionArea([base]);
  function area(existing) {
    if (!validPatchList(existing)) return 0;
    return Math.round(240 * unionArea(existing) / initialArea);
  }

  function landOptions(existing, id) {
    if (!validPatchList(existing) || !isLandType(id) || existing.length > maxExpansions) return [];
    const candidates = [];
    for (const ellipse of existing) {
      for (let sample = 0; sample < 36; sample += 1) {
        const angle = sample * wholeTurn / 36;
        const dx = Math.cos(angle);
        const dy = Math.sin(angle);
        const radius = 1 / Math.hypot(dx / ellipse.rx, dy / ellipse.ry);
        for (const gap of [10, 23, 36]) {
          const point = { x: Math.round(ellipse.x + dx * (radius + gap)), y: Math.round(ellipse.y + dy * (radius + gap)) };
          if (!extensionError(existing, id, point)) candidates.push(point);
        }
      }
    }

    const chosen = [];
    for (let direction = 0; direction < 6; direction += 1) {
      const bearing = direction * wholeTurn / 6;
      const alignment = (point) => Math.cos(bearing - Math.atan2((point.y - base.y) * 1.35, point.x - base.x));
      const best = candidates.filter((point) => chosen.every((other) => distance(point, other) >= 105))
        .sort((a, b) => alignment(b) - alignment(a))[0];
      if (best) chosen.push(best);
    }
    return chosen;
  }

  const island = Object.freeze({ width, height, base, landTypes, maxExpansions, minSpacing, patches, distance, canPlace, canExpand, area, landOptions });
  if (typeof window !== 'undefined') window.Island = island;
  if (typeof module !== 'undefined' && module.exports) module.exports = island;
})();
