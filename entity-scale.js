(() => {
  'use strict';

  const size = (width, height, rx, ry, anchor = .82) => Object.freeze({ width, height, rx, ry, anchor });
  const generic = size(72, 58, 32, 19);
  const sizes = Object.freeze({
    grass: size(60, 44, 19, 9, .79),
    sedge: size(62, 77, 18, 11, .86),
    berry: size(110, 125, 26, 17, .86),
    // Art uses a shared world scale; reserve the original gameplay footprints for old islands.
    rabbit: size(22, 24, 19, 11, .91),
    marten: size(37, 27, 25, 12, .89),
    fox: size(54, 40, 34, 17, .90),
    fungus: size(50, 41, 15, 9, .78),
    pond: size(132, 69, 56, 25, .62),
    soil: size(113, 55, 49, 20, .62),
    marsh: size(151, 66, 64, 28, .60),
    grove: size(94, 60, 38, 21, .70),
    trail: size(91, 38, 39, 15, .63),
    mycelium: size(78, 51, 32, 18, .70),
    rain: size(76, 66, 26, 15, .62),
    mist: size(76, 66, 26, 15, .62),
    'camp-resident': size(37, 60, 32, 19, .89),
    'camp-hall': size(90, 83, 32, 19, .84),
    'camp-granary': size(63, 58, 32, 19, .84),
    'camp-cistern': size(65, 60, 32, 19, .66),
  });
  const upgraded = Object.freeze({
    pond: size(165, 87, 72, 33, .62),
    soil: size(143, 71, 63, 27, .62),
    marsh: size(184, 84, 80, 37, .60),
  });

  const finite = (point) => point != null && Number.isFinite(point.x) && Number.isFinite(point.y);
  const epsilon = 1e-7;
  const squareGrids = new WeakMap();

  function squareGrid(patches) {
    const prior = squareGrids.get(patches);
    if (prior?.length === patches.length) return prior.grid;
    const first = patches[0];
    let grid = null;
    if (first?.shape === 'square' && first.rx > 0 && first.ry > 0) {
      const width = first.rx * 2;
      const height = first.ry * 2;
      const cells = new Set();
      const aligned = patches.every((patch) => {
        if (patch?.shape !== 'square' || patch.rx !== first.rx || patch.ry !== first.ry) return false;
        const column = (patch.x - first.x) / width;
        const row = (patch.y - first.y) / height;
        const i = Math.round(column);
        const j = Math.round(row);
        if (!(Math.abs(column - i) < epsilon && Math.abs(row - j) < epsilon)) return false;
        cells.add(`${i},${j}`);
        return true;
      });
      if (aligned) grid = { x: first.x - first.rx, y: first.y - first.ry, width, height, cells };
    }
    squareGrids.set(patches, { length: patches.length, grid });
    return grid;
  }

  function insideSquares({ x: originX, y: originY, width, height, cells }, { x, y }, rx, ry) {
    const columns = [Math.floor((x - rx - originX - epsilon) / width), Math.floor((x + rx - originX + epsilon) / width)];
    const rows = [Math.floor((y - ry - originY - epsilon) / height), Math.floor((y + ry - originY + epsilon) / height)];
    let covered = false;
    for (let row = rows[0]; row <= rows[1]; row += 1) {
      for (let column = columns[0]; column <= columns[1]; column += 1) {
        const left = originX + column * width;
        const top = originY + row * height;
        const dx = Math.max(0, left - x, x - left - width);
        const dy = Math.max(0, top - y, y - top - height);
        const inside = cells.has(`${column},${row}`);
        if (dx <= epsilon && dy <= epsilon && inside) covered = true;
        // A missing square can touch the edge of a footprint, but cannot contain any of it.
        if (!inside && rx > 0 && ry > 0 && (dx / rx) ** 2 + (dy / ry) ** 2 < 1 - epsilon) return false;
      }
    }
    return covered;
  }

  function containsLand(patches, point, marginX = 0, marginY = marginX) {
    if (!finite(point) || !Array.isArray(patches) || !Number.isFinite(marginX) || !Number.isFinite(marginY)
      || marginX < 0 || marginY < 0) return false;
    const grid = squareGrid(patches);
    if (grid) return marginX || marginY
      ? insideSquares(grid, point, Math.max(epsilon, marginX), Math.max(epsilon, marginY))
      : insideSquares(grid, point, 0, 0);
    return patches.some(({ x, y, rx, ry, shape }) => {
      if (rx <= marginX || ry <= marginY) return false;
      const dx = Math.abs(point.x - x) / (rx - marginX);
      const dy = Math.abs(point.y - y) / (ry - marginY);
      return shape === 'square' ? Math.max(dx, dy) <= 1 : dx ** 2 + dy ** 2 <= 1;
    });
  }

  function profile(id, mergeLevel) {
    if (mergeLevel === 2 && Object.hasOwn(upgraded, id)) return upgraded[id];
    return Object.hasOwn(sizes, id) ? sizes[id] : generic;
  }

  function footprint(site) {
    return profile(site.id ?? site.kind ?? site.feature, site.mergeLevel);
  }

  function proximity(a, b) {
    const left = footprint(a);
    const right = footprint(b);
    return Math.hypot((a.x - b.x) / (left.rx + right.rx), (a.y - b.y) / (left.ry + right.ry));
  }

  function onLand(patches, { x, y }, { rx, ry }) {
    const grid = squareGrid(patches);
    if (grid) return insideSquares(grid, { x, y }, rx, ry);
    // Check complete horizontal chords so an overlap between two shores can support an object.
    for (let row = -12; row <= 12; row += 1) {
      const offset = row / 12;
      const halfWidth = rx * Math.sqrt(1 - offset * offset);
      const height = y + offset * ry;
      const spans = [];
      for (const patch of patches) {
        const rise = (height - patch.y) / patch.ry;
        if (Math.abs(rise) > 1) continue;
        const edge = patch.shape === 'square' ? patch.rx : patch.rx * Math.sqrt(1 - rise * rise);
        spans.push([patch.x - edge, patch.x + edge]);
      }
      spans.sort(([left], [right]) => left - right);
      let shore = x - halfWidth;
      let supported = false;
      for (const [left, right] of spans) {
        if (right < shore - epsilon) continue;
        if (left > shore + epsilon) break;
        shore = Math.max(shore, right);
        if (shore >= x + halfWidth - epsilon) {
          supported = true;
          break;
        }
      }
      if (!supported) return false;
    }
    return true;
  }

  function blocked(patches, occupied, point) {
    if (!finite(point)) return '这个落点无效。';
    if (!Array.isArray(patches) || !patches.length || !Array.from(patches).every((patch) => finite(patch)
      && Number.isFinite(patch.rx) && patch.rx > 0 && Number.isFinite(patch.ry) && patch.ry > 0)
      || !Array.isArray(occupied) || !Array.from(occupied).every(finite)) return '岛屿的位置数据无效。';

    if (!onLand(patches, point, footprint(point))) return '请把造物完整放在岛面上，给岛岸留一点空间。';
    if (occupied.some((site) => proximity(point, site) < 1)) return '这件造物和已有造物的占地重叠，请留一点间距。';
    return '';
  }

  const EntityScale = Object.freeze({ profile, blocked, proximity, containsLand });
  if (typeof window !== 'undefined') window.EntityScale = EntityScale;
  if (typeof module !== 'undefined' && module.exports) module.exports = EntityScale;
})();
