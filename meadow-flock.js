(() => {
  'use strict';

  const stepMs = 40;
  const plane = .62;
  const turn = Math.PI * 2;
  const feet = [[-11, -5], [10, -5], [-11, 5], [10, 5]];
  const mix = (a, b, ratio) => a + (b - a) * ratio;
  const clamp = (value, lower, upper) => Math.max(lower, Math.min(upper, value));
  const angleDelta = (a, b) => Math.atan2(Math.sin(b - a), Math.cos(b - a));
  const finitePoint = (point) => Number.isFinite(point?.x) && Number.isFinite(point.y);
  const entityScale = typeof module !== 'undefined' && module.exports
    ? require('./entity-scale.js') : globalThis.EntityScale;

  function random(seed) {
    let state = (seed >>> 0) || 1;
    return () => {
      state ^= state << 13;
      state ^= state >>> 17;
      state ^= state << 5;
      return (state >>> 0) / 4294967296;
    };
  }

  function contains({ x, y, rx, ry }, px, py) {
    return ((px - x) / rx) ** 2 + ((py - y) / ry) ** 2 <= 1;
  }

  function projected(x, y, cosine, sine, front, side, height = 0) {
    return [x + cosine * front - sine * side, y + (sine * front + cosine * side) * plane - height];
  }

  function draw(ctx, sheep) {
    if (!sheep || sheep.opacity <= 0) return;
    const { x, y, heading, grazing, speed, phase, hooves } = sheep;
    const cosine = Math.cos(heading);
    const sine = Math.sin(heading);
    const walk = clamp(speed / 20, 0, 1);
    const bob = Math.cos(phase * turn * 2) * walk * .85;
    const point = ([front, side, height]) => projected(x, y, cosine, sine, front, side, height);

    function polygon(points, fill) {
      ctx.beginPath();
      ctx.moveTo(...points[0]);
      for (let index = 1; index < points.length; index++) ctx.lineTo(...points[index]);
      ctx.closePath();
      ctx.fillStyle = fill;
      ctx.fill();
    }

    function mesh(points, faces) {
      const screen = points.map(point);
      const depth = points.map(([front, side]) => sine * front + cosine * side);
      const layers = faces.map(([color, ...vertices]) => ({
        color, vertices, depth: vertices.reduce((sum, index) => sum + depth[index], 0) / vertices.length,
      }));
      layers.sort((a, b) => a.depth - b.depth);
      for (const { color, vertices } of layers) polygon(vertices.map((index) => screen[index]), color);
    }

    function head() {
      const height = 23 - grazing * 17 + bob;
      const reach = grazing * 4.5;
      const shape = [[10, -5, 4], [18, -5, 5], [23, -4, 1], [23, 4, 1],
        [18, 5, 5], [10, 5, 4], [17, -4, -5], [22, -3, -4], [22, 3, -4], [17, 4, -5]];
      const face = shape.map(([front, side, z]) => [front + reach, side, height + z]);
      const visibleSide = Math.sign(cosine) || 1;
      polygon([[9, visibleSide * 3, 22 + bob], [14 + reach, visibleSide * 4, height + 3],
        [17 + reach, visibleSide * 4, height - 2], [10, visibleSide * 4, 15 + bob]].map(point), '#8b7d6f');
      for (const side of [-1, 1]) {
        polygon([[14, side * 3, 5], [10, side * 9, 4], [12, side * 11, 1], [17, side * 5, 1]]
          .map(([front, width, z]) => point([front + reach, width, height + z])), side * cosine > 0 ? '#635c61' : '#484650');
      }
      mesh(face, [
        ['#8d8379', 0, 1, 2, 3, 4, 5], ['#5c5556', 1, 2, 7, 6],
        ['#554e53', 0, 1, 6, 5], ['#6c6161', 4, 5, 9, 8, 3], ['#3d3b43', 2, 3, 8, 7],
      ]);
      polygon([[11, -4, 4.6], [15, -3, 6.6], [18, 0, 6.2], [14, 4, 5.7], [11, 4, 4.6]]
        .map(([front, side, z]) => point([front + reach, side, height + z])), '#f2e2c3');
      if (Math.abs(cosine) > .44) {
        const side = Math.sign(cosine) * 4.5;
        const [eyeX, eyeY] = point([18 + reach, side, height + 1]);
        ctx.fillStyle = '#29272c';
        ctx.fillRect(eyeX - .65, eyeY - .8, 1.45, 1.55);
      }
    }

    ctx.save();
    ctx.globalAlpha *= sheep.opacity;
    ctx.beginPath();
    ctx.ellipse(x + 3, y + 2, 17, 7.8, heading * .24, 0, turn);
    ctx.fillStyle = 'rgba(25, 38, 41, .23)';
    ctx.fill();

    const drawOrder = hooves.map((hoof, index) => ({ hoof, index })).sort((a, b) => a.hoof.y - b.hoof.y);
    for (const { hoof, index } of drawOrder) {
      const [front, side] = feet[index];
      const [hipX, hipY] = point([front, side, 17 + bob]);
      const hoofY = hoof.y - hoof.lift;
      polygon([[hipX - 1.8, hipY], [hipX + 1.8, hipY], [hoof.x + 1.1, hoofY - 1], [hoof.x - 1.1, hoofY - 1]], '#635b58');
      polygon([[hoof.x - 1.5, hoofY - 3.4], [hoof.x + 1.4, hoofY - 3], [hoof.x + 1.8, hoofY], [hoof.x - 1.5, hoofY + .15]], '#393a43');
    }

    polygon([[-13, -2, 22], [-18, -2, 22], [-20, 1, 17], [-17, 3, 16], [-13, 3, 19]]
      .map(([front, side, height]) => point([front, side, height + bob])), '#c8b79b');
    if (sine < 0) head();

    const fleece = [
      [-14, -5, 13], [10, -6, 13], [11, 6, 12], [-12, 7, 13],
      [-15, -9, 26], [12, -9, 26], [15, 8, 26], [-15, 9, 28],
      [-12, -5, 32], [8, -5, 33], [10, 5, 31], [-11, 5, 34],
    ].map(([front, side, height]) => [front, side, height + bob]);
    mesh(fleece, [
      ['#d2bf9d', 0, 1, 5, 4], ['#d7c8b3', 1, 2, 6, 5], ['#c2b29f', 2, 3, 7, 6],
      ['#c0aa90', 3, 0, 4, 7], ['#f0dfb9', 4, 5, 9, 8], ['#e8d9c0', 5, 6, 10, 9],
      ['#decbb0', 6, 7, 11, 10], ['#e2d1b3', 7, 4, 8, 11], ['#fff0cc', 8, 9, 10, 11],
    ]);
    if (sine >= 0) head();
    ctx.restore();
  }

  function create({ seed = 43021, count = 5, profile = typeof window !== 'undefined' ? window.EntityScale?.profile : null,
    isDry = () => true } = {}) {
    const makeSheep = (index) => ({
      id: index, roll: random(seed ^ Math.imul(index + 1, 2654435761)),
      x: 0, y: 0, heading: 0, phase: 0, speed: 0, grazing: 0, opacity: 0, active: false, wakeAt: 0,
    });
    const herd = Array.from({ length: clamp(Math.trunc(count) || 0, 0, 8) }, (_, index) => makeSheep(index));
    let terrain = [];
    let squarePatches = null;
    let obstacles = [];
    let priorPatches;
    let priorNodes = [];
    let priorDragging;
    let priorTime = null;
    let simulated = 0;
    let accumulator = 0;

    const free = (x, y) => (squarePatches ? entityScale.containsLand(squarePatches, { x, y }, 20, 14)
      : terrain.some((patch) => contains(patch, x, y))) && isDry(x, y)
      && !obstacles.some((site) => contains(site, x, y));

    function syncBoard(patches, nodes, draggingUid) {
      if (patches !== priorPatches) {
        squarePatches = patches[0]?.shape === 'square' ? patches : null;
        terrain = patches.filter((patch) => finitePoint(patch) && patch.rx > 20 && patch.ry > 14)
          .map(({ x, y, rx, ry }) => ({ x, y, rx: rx - 20, ry: ry - 14 }));
        priorPatches = patches;
      }
      if (draggingUid !== priorDragging || nodes.length !== priorNodes.length || nodes.some((node, index) => node !== priorNodes[index])) {
        obstacles = nodes.filter((node) => finitePoint(node) && (draggingUid == null || node.uid !== draggingUid))
          .map((node) => {
            const shape = profile?.(node.id ?? node.kind ?? node.feature, node.mergeLevel);
            return { x: node.x, y: node.y, rx: (shape?.rx ?? 32) + 16, ry: (shape?.ry ?? 19) + 10 };
          });
        priorNodes = nodes.slice();
        priorDragging = draggingUid;
      }
    }

    function crowded(sheep, x, y, spacing = 1) {
      return herd.some((other) => other !== sheep && other.active
        && ((x - other.x) / (30 * spacing)) ** 2 + ((y - other.y) / (18 * spacing)) ** 2 < 1);
    }

    function spawn(sheep, initial = false) {
      const { roll } = sheep;
      for (let attempt = 0; attempt < 48 && terrain.length; attempt++) {
        const first = squarePatches ? sheep.id % Math.min(4, terrain.length) : 0;
        const patch = terrain[attempt < 24 ? first : Math.floor(roll() * terrain.length)];
        const angle = roll() * turn;
        const radius = (attempt < 24 ? .12 : .72) + roll() * (attempt < 24 ? .31 : .21);
        const x = patch.x + patch.rx * (Math.cos(angle) * radius - (attempt < 24 ? .06 : 0));
        const y = patch.y + patch.ry * (Math.sin(angle) * radius + (attempt < 24 ? .2 : 0));
        if (!free(x, y) || crowded(sheep, x, y)) continue;
        Object.assign(sheep, {
          x, y, active: true, phase: roll(), heading: roll() * turn, speed: 0, grazing: 0, blocked: 0,
          pace: 19 + roll() * 10, restUntil: simulated + roll() * 900, target: null,
          opacity: initial ? 1 : 0, previous: null,
        });
        return;
      }
      sheep.wakeAt = simulated + 760 + roll() * 440;
    }

    function route(sheep) {
      const { x, y, roll } = sheep;
      const neighbors = herd.filter((other) => other.active && other !== sheep);
      const center = neighbors.reduce((sum, other) => ({ x: sum.x + other.x, y: sum.y + other.y }), { x: 0, y: 0 });
      const dx = center.x / (neighbors.length || 1) - x;
      const dy = center.y / (neighbors.length || 1) - y;
      const loose = neighbors.length > 0 && Math.hypot(dx, dy / plane) > 103;
      for (let attempt = 0; attempt < 14; attempt++) {
        const heading = loose && attempt < 6 ? Math.atan2(dy / plane, dx) + (roll() - .5) * 1.6 : roll() * turn;
        const reach = 32 + roll() * 52;
        const toX = x + Math.cos(heading) * reach;
        const toY = y + Math.sin(heading) * reach * plane;
        if (crowded(sheep, toX, toY, .9)) continue;
        let clear = true;
        for (let part = 1; part <= 8; part++) {
          if (free(mix(x, toX, part / 8), mix(y, toY, part / 8))) continue;
          clear = false;
          break;
        }
        if (clear) return { x: toX, y: toY, until: simulated + 6200 + roll() * 1800 };
      }
      return null;
    }

    function retire(sheep) {
      sheep.active = false;
      sheep.wakeAt = simulated + 1120 + sheep.roll() * 620;
    }

    function tick(sheep) {
      if (!sheep.active) {
        if (simulated >= sheep.wakeAt) spawn(sheep);
        return;
      }
      if (!free(sheep.x, sheep.y)) return retire(sheep);
      const { x, y, heading, speed, phase, grazing, opacity } = sheep;
      sheep.previous = { x, y, heading, speed, phase, grazing, opacity };
      sheep.opacity = Math.min(1, opacity + .09);
      const target = sheep.target;
      if (target && (simulated >= target.until || Math.hypot(target.x - x, (target.y - y) / plane) < 8)) {
        sheep.target = null;
        sheep.restUntil = simulated + 1350 + sheep.roll() * 2050;
      }
      if (!sheep.target && simulated >= sheep.restUntil) {
        sheep.target = route(sheep);
        if (!sheep.target) sheep.restUntil = simulated + 390 + sheep.roll() * 500;
      }
      let nextSpeed = Math.max(0, speed - 2.4);
      if (sheep.target) {
        const desired = Math.atan2((sheep.target.y - y) / plane, sheep.target.x - x);
        const rotation = angleDelta(heading, desired);
        sheep.heading += clamp(rotation, -.105, .105);
        sheep.grazing = Math.max(0, grazing - .13);
        const pace = sheep.pace * Math.max(.2, Math.cos(rotation));
        nextSpeed = speed + clamp(pace - speed, -2.8, 1.55);
      } else if (nextSpeed < 4) {
        sheep.grazing = Math.min(1, grazing + .09);
      }
      const stride = nextSpeed * stepMs / 1000;
      const nextX = x + Math.cos(sheep.heading) * stride;
      const nextY = y + Math.sin(sheep.heading) * stride * plane;
      if (!free(nextX, nextY) || !free((x + nextX) / 2, (y + nextY) / 2) || crowded(sheep, nextX, nextY, .88)) {
        sheep.speed = 0;
        sheep.blocked++;
        if (sheep.blocked >= 8) {
          sheep.target = null;
          sheep.restUntil = simulated + 480 + sheep.roll() * 480;
        }
        return;
      }
      sheep.blocked = 0;
      sheep.x = nextX;
      sheep.y = nextY;
      sheep.speed = nextSpeed;
      sheep.phase += stride / 17;
    }

    function pose(sheep, ratio) {
      const prev = sheep.previous ?? sheep;
      const x = mix(prev.x, sheep.x, ratio);
      const y = mix(prev.y, sheep.y, ratio);
      const heading = prev.heading + angleDelta(prev.heading, sheep.heading) * ratio;
      const cosine = Math.cos(heading);
      const sine = Math.sin(heading);
      const phase = mix(prev.phase, sheep.phase, ratio);
      const speed = mix(prev.speed, sheep.speed, ratio);
      const strength = clamp(speed / 17, 0, 1);
      const hooves = feet.map(([front, side], index) => {
        const cycle = (phase + [0, .48, .73, .23][index]) % 1;
        const sweep = cycle < .64 ? 1 - cycle / .32 : -Math.cos((cycle - .64) / .36 * Math.PI);
        const lift = cycle < .64 ? 0 : Math.sin((cycle - .64) / .36 * Math.PI) * 4.4 * strength;
        const [xFoot, yFoot] = projected(x, y, cosine, sine, front + sweep * 4.5 * strength, side);
        return { x: xFoot, y: yFoot, lift, pressure: 1 - clamp(lift / 3.1, 0, 1) };
      });
      return {
        id: sheep.id, x, y, heading, phase, speed, hooves,
        vx: (sheep.x - prev.x) * 1000 / stepMs, vy: (sheep.y - prev.y) * 1000 / stepMs,
        grazing: mix(prev.grazing, sheep.grazing, ratio), opacity: mix(prev.opacity, sheep.opacity, ratio),
      };
    }

    function sample({ time = 0, patches = [], nodes = [], draggingUid } = {}) {
      syncBoard(patches, nodes, draggingUid);
      if (priorTime === null) {
        priorTime = time;
        herd.forEach((sheep) => spawn(sheep, true));
      }
      const delta = Math.max(0, time - priorTime);
      priorTime = Math.max(priorTime, time);
      accumulator += Math.min(delta, 600);
      for (const sheep of herd) if (sheep.active && !free(sheep.x, sheep.y)) retire(sheep);
      while (accumulator >= stepMs) {
        simulated += stepMs;
        accumulator -= stepMs;
        herd.forEach(tick);
      }
      return herd.filter((sheep) => sheep.active).map((sheep) => {
        const previousSafe = sheep.previous && free(sheep.previous.x, sheep.previous.y);
        return pose(sheep, previousSafe ? accumulator / stepMs : 1);
      });
    }

    function setCount(next) {
      const size = clamp(Math.trunc(next) || 0, 0, 8);
      while (herd.length < size) herd.push(makeSheep(herd.length));
      if (herd.length > size) herd.length = size;
    }

    return { sample, draw, setCount };
  }

  const MeadowFlock = Object.freeze({ create });
  if (typeof window !== 'undefined') window.MeadowFlock = MeadowFlock;
  if (typeof module !== 'undefined' && module.exports) module.exports = MeadowFlock;
})();
