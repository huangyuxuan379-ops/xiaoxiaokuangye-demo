(() => {
  'use strict';

  const expeditionRegions = typeof module !== 'undefined' && module.exports
    ? require('./frontier-expedition-regions.js').regions : globalThis.FrontierExpeditionRegions?.regions;
  const cellWidth = 230;
  const mapScale = .56;
  const cellDepth = 128.8;
  const origin = { x: 500, y: 295 };
  const squareBay = Object.freeze({ x: 80, z: 84, rx: 64, rz: 48, cos: .92, sin: -.39 });
  const maxExpansions = 12;
  const minCell = -5;
  const maxCell = 4;
  const epsilon = 1e-7;
  const directions = Object.freeze({ north: [0, -1], east: [1, 0], south: [0, 1], west: [-1, 0] });
  const phases = new Set(['surveying', 'ready', 'working', 'puzzle', 'battle', 'joined']);
  const landTypes = new Set(['shoal', 'terrace', 'meadowland', 'ruinland']);
  const continentSpan = (id) => (landTypes.has(id) ? 2 : 1);
  const landPools = Object.freeze({
    shoal: Object.freeze({ dx: 64, dy: 28, rx: 72, rz: 52 }),
    ruinland: Object.freeze({ dx: 68, dy: 24, rx: 52, rz: 38 }),
  });
  const subtypePools = Object.freeze({
    'reed-marsh': Object.freeze({ dx: 64, dy: 28, rx: 74, rz: 52 }),
    'lotus-pond': Object.freeze({ dx: 42, dy: 18, rx: 78, rz: 58 }),
    'warm-spring': Object.freeze({ dx: 56, dy: 22, rx: 64, rz: 48 }),
    'tidal-cove': Object.freeze({ dx: 68, dy: 30, rx: 80, rz: 54 }),
    'jade-lagoon': Object.freeze({ dx: 48, dy: 24, rx: 68, rz: 54 }),
    'silver-creek': Object.freeze({ dx: 50, dy: 16, rx: 88, rz: 40 }),
    'sun-temple': Object.freeze({ dx: 68, dy: 24, rx: 52, rz: 38 }),
    'moon-altar': Object.freeze({ dx: 52, dy: 22, rx: 58, rz: 44 }),
    'moss-arch': Object.freeze({ dx: 64, dy: 26, rx: 48, rz: 36 }),
    'ember-shrine': Object.freeze({ dx: 68, dy: 24, rx: 52, rz: 38 }),
  });
  const mistId = (id) => typeof id === 'string' && id.startsWith('mist-');
  const mistRegions = () => (typeof module !== 'undefined' && module.exports
    ? require('./frontier-mist.js') : globalThis.FrontierMist)?.regions;
  const mistRegion = (id) => mistId(id) ? mistRegions()?.[id] : null;
  const supportsExpansion = (land) => !mistId(land.id) || land.phase === 'joined';
  const isPoint = (point) => Number.isFinite(point?.x) && Number.isFinite(point?.y);
  const key = (gx, gz) => `${gx},${gz}`;
  const inBounds = (gx, gz) => gx >= minCell && gx <= maxCell && gz >= minCell && gz <= maxCell;

  function cell(gx, gz, span = 1) {
    return {
      x: origin.x + (gx + span * .5) * cellWidth,
      y: origin.y + (gz + span * .5) * cellDepth,
      gx,
      gz,
    };
  }

  function patch(id, gx, gz) {
    const span = continentSpan(id);
    return {
      id,
      ...cell(gx, gz, span),
      rx: (cellWidth * span) / 2,
      ry: (cellDepth * span) / 2,
      ...(span > 1 ? { span } : {}),
      shape: 'square',
    };
  }

  const base = [[-1, -1], [0, -1], [-1, 0], [0, 0]].map(([gx, gz]) => Object.freeze(patch('base', gx, gz)));

  function exactCell(point, span = 1) {
    if (!isPoint(point)) return null;
    const gx = Math.floor((point.x - origin.x) / cellWidth - (span - 1) * .5);
    const gz = Math.floor((point.y - origin.y) / cellDepth - (span - 1) * .5);
    const center = cell(gx, gz, span);
    return Math.abs(center.x - point.x) <= epsilon && Math.abs(center.y - point.y) <= epsilon ? center : null;
  }

  function distance(first, second) {
    return isPoint(first) && isPoint(second) ? Math.hypot(first.x - second.x, (first.y - second.y) / mapScale) : Infinity;
  }

  function subCells(land) {
    const span = land?.span ?? continentSpan(land?.id);
    const cells = [];
    for (let dx = 0; dx < span; dx += 1) {
      for (let dz = 0; dz < span; dz += 1) cells.push([land.gx + dx, land.gz + dz]);
    }
    return cells;
  }

  const occupied = (existing) => {
    const set = new Set();
    for (const land of existing) {
      for (const [cx, cz] of subCells(land)) set.add(key(cx, cz));
    }
    return set;
  };

  function entryFor(existing, point, span = 1) {
    const target = exactCell(point, span);
    if (!target || !Array.isArray(existing)) return null;
    const supporting = [];
    for (const land of existing) {
      if (!supportsExpansion(land)) continue;
      for (const [cx, cz] of subCells(land)) supporting.push([cx, cz]);
    }
    return Object.keys(directions).find((side) => {
      const [dx, dz] = directions[side];
      for (let sx = 0; sx < span; sx += 1) {
        for (let sz = 0; sz < span; sz += 1) {
          if (supporting.some(([cx, cz]) => cx === target.gx + sx + dx && cz === target.gz + sz + dz)) return true;
        }
      }
      return false;
    }) ?? null;
  }

  function canExpand(existing, id, point) {
    if ((!landTypes.has(id) && !mistRegion(id)) || !isPoint(point) || !Array.isArray(existing)) return '这张扩地牌或落点无效。';
    if (existing.length >= base.length + maxExpansions) return '这座浮岛已经接上十二块土地。';
    const span = continentSpan(id);
    const target = exactCell(point, span);
    if (!target) return '把扩地牌拖到岛边发亮的方格。';
    const { gx, gz } = target;
    for (let sx = 0; sx < span; sx += 1) {
      for (let sz = 0; sz < span; sz += 1) {
        if (!inBounds(gx + sx, gz + sz)) return '这里已到云图边缘。';
      }
    }
    const filled = occupied(existing);
    for (let sx = 0; sx < span; sx += 1) {
      for (let sz = 0; sz < span; sz += 1) {
        if (filled.has(key(gx + sx, gz + sz))) return '这个格子已有土地。';
      }
    }
    if (!entryFor(existing, target, span)) return '新土地需要和已纳入的岛面共用一条边。';
    return '';
  }

  function patches(lands) {
    const result = [...base];
    for (const land of Array.isArray(lands) ? lands : []) {
      if (result.length >= base.length + maxExpansions) break;
      if (!land || canExpand(result, land.id, land)) continue;
      const span = continentSpan(land.id);
      const { gx, gz } = exactCell(land, span);
      const site = patch(land.id, gx, gz);
      if (typeof land.subtype === 'string' && land.subtype) site.subtype = land.subtype;
      const region = mistRegion(land.id);
      if (region) {
        const savedEntry = Object.hasOwn(directions, land.entry) ? directions[land.entry] : null;
        const savedSupport = savedEntry && result.some((neighbor) => neighbor.gx === gx + savedEntry[0]
          && neighbor.gz === gz + savedEntry[1] && supportsExpansion(neighbor));
        Object.assign(site, {
          uid: land.uid, entry: savedSupport ? land.entry : entryFor(result, site),
          phase: phases.has(land.phase) ? land.phase : 'surveying', choice: land.choice ?? null, terrain: region.terrain,
        });
        const outcome = land.expeditionOutcome;
        if (site.phase === 'joined' && outcome?.victory === true) {
          if (land.id === 'mist-bell' && site.choice === 'ring') {
            site.expeditionMark = outcome.hasEnemies === true ? 'guard-memorial' : 'supply-beacon';
          } else {
            const endings = expeditionRegions?.[land.id]?.outcomes;
            if (endings && Object.hasOwn(endings, outcome.ending)) site.expeditionMark = endings[outcome.ending].mark;
          }
        }
      }
      result.push(site);
    }
    return result;
  }

  function landOptions(existing, id) {
    if ((!landTypes.has(id) && !mistRegion(id)) || !Array.isArray(existing) || existing.length >= base.length + maxExpansions) return [];
    const span = continentSpan(id);
    if (span > 1) {
      const options = [];
      const unitCells = [];
      for (const land of existing) {
        if (land.id !== 'base' && supportsExpansion(land) && (land.span ?? continentSpan(land.id)) === 1) {
          unitCells.push([land.gx, land.gz]);
        }
      }
      const touchesUnit = (gx, gz) => Object.values(directions).some(([dx, dz]) => {
        for (let sx = 0; sx < span; sx += 1) {
          for (let sz = 0; sz < span; sz += 1) {
            if (unitCells.some(([ux, uz]) => ux === gx + sx + dx && uz === gz + sz + dz)) return true;
          }
        }
        return false;
      });
      for (let gz = minCell; gz <= maxCell - span + 1; gz += 1) {
        for (let gx = minCell; gx <= maxCell - span + 1; gx += 1) {
          const flush = Math.abs(gx % 2) === 1 && Math.abs(gz % 2) === 1;
          if (!flush && !touchesUnit(gx, gz)) continue;
          const candidate = cell(gx, gz, span);
          if (!canExpand(existing, id, candidate)) options.push(candidate);
        }
      }
      return options;
    }
    const visited = occupied(existing);
    const options = [];
    for (const land of existing) {
      if (!supportsExpansion(land)) continue;
      for (const [cx, cz] of subCells(land)) {
        for (const [dx, dz] of Object.values(directions)) {
          const x = cx + dx;
          const z = cz + dz;
          const cellKey = key(x, z);
          if (visited.has(cellKey) || !inBounds(x, z)) continue;
          options.push(cell(x, z));
          visited.add(cellKey);
        }
      }
    }
    return options.sort((first, second) => first.gz - second.gz || first.gx - second.gx);
  }

  function contains(existing, point) {
    return isPoint(point) && Array.isArray(existing) && existing.some(({ x, y, rx, ry }) => Math.abs(point.x - x) <= rx + epsilon
      && Math.abs(point.y - y) <= ry + epsilon);
  }

  function mistPoints(land) {
    if (!isPoint(land) || !Object.hasOwn(directions, land.entry)) return null;
    const [dx, dz] = directions[land.entry];
    const inset = cellWidth / 2 - 26;
    const near = { x: land.x + dx * inset, y: land.y + dz * inset * mapScale };
    const far = { x: land.x - dx * inset, y: land.y - dz * inset * mapScale };
    const marker = { x: near.x - dz * 52, y: near.y + dx * 52 * mapScale };
    return { near, far, marker };
  }

  function mistWater(land, point) {
    if (!isPoint(point) || !isPoint(land) || !Object.hasOwn(directions, land.entry)) return -Infinity;
    const terrain = land.terrain ?? mistRegion(land.id)?.terrain;
    if (terrain !== 'coast' && terrain !== 'ocean') return -Infinity;
    const x = point.x - land.x;
    const z = (point.y - land.y) / mapScale;
    const half = cellWidth / 2;
    if (Math.abs(x) > half + epsilon || Math.abs(z) > half + epsilon) return -Infinity;
    const [dx, dz] = directions[land.entry];
    return half - 46 - Math.abs(dx * x + dz * z);
  }

  function landWater(land, point) {
    if (!isPoint(point) || !isPoint(land)) return false;
    const pool = (land.subtype && subtypePools[land.subtype]) || landPools[land.id];
    if (!pool) return false;
    const u = (point.x - (land.x + pool.dx)) / pool.rx;
    const v = ((point.y - (land.y + pool.dy)) / mapScale) / pool.rz;
    return u * u + v * v < 1;
  }

  function isWet(point, patches = []) {
    if (!isPoint(point)) return false;
    const x = point.x - origin.x - squareBay.x;
    const z = (point.y - origin.y) / mapScale - squareBay.z;
    const u = squareBay.cos * x + squareBay.sin * z;
    const v = -squareBay.sin * x + squareBay.cos * z;
    return (u / squareBay.rx) ** 2 + (v / squareBay.rz) ** 2 < .90
      || patches.some((land) => mistWater(land, point) > epsilon || landWater(land, point));
  }

  function snapLand(existing, id, point) {
    if (!isPoint(point)) return null;
    const span = continentSpan(id);
    const target = exactCell(point, span);
    if (target && !canExpand(existing, id, target)) return target;
    const halfW = (cellWidth * span) / 2;
    const halfH = (cellDepth * span) / 2;
    const withinReach = landOptions(existing, id).filter((candidate) =>
      Math.hypot(Math.max(0, Math.abs(candidate.x - point.x) - halfW),
        Math.max(0, Math.abs(candidate.y - point.y) - halfH) / mapScale) <= 24);
    return withinReach.sort((first, second) => distance(first, point) - distance(second, point))[0] ?? null;
  }

  const FrontierIsland = Object.freeze({
    cellWidth, cellDepth, maxExpansions, patches, canExpand, landOptions, distance, contains, snapLand, squareBay,
    entryFor, mistPoints, mistWater, isWet,
  });
  if (typeof window !== 'undefined') window.FrontierIsland = FrontierIsland;
  if (typeof module !== 'undefined' && module.exports) module.exports = FrontierIsland;
})();
