(() => {
  'use strict';

  const maxTufts = 270;
  const cellSize = 24;
  const sheepPlane = .62;
  const fauna = new Set(['rabbit', 'marten', 'fox']);
  const colors = {
    spring: ['#6d8252', '#8c9d60', '#bac47f'],
    summer: ['#637c4c', '#81965b', '#b7bf78'],
    autumn: ['#807f52', '#a0a066', '#c4b981'],
    winter: ['#6d8573', '#90a78b', '#bdc9ac'],
  };
  const leaves = [
    [[-2, .66, -5.4, 2.35]],
    [[1, 1, 2.7, 2.65], [3.2, .63, 6.6, 1.8]],
    [[-1, .82, .8, 1.3]],
  ];
  const clamp = (value, low, high) => Math.max(low, Math.min(high, value));
  const finite = (point) => Number.isFinite(point?.x) && Number.isFinite(point?.y);
  const key = (x, y) => (x + 16) * 128 + y;
  const snapshots = new WeakMap();
  const entityScale = typeof module !== 'undefined' && module.exports
    ? require('./entity-scale.js') : globalThis.EntityScale;

  function onSurface(x, y, patches, margin = 0) {
    return entityScale.containsLand(patches, { x, y }, margin);
  }

  function buildMeadow(patches, obstacles = [], budget = maxTufts, isDry = () => true) {
    if (!patches.length || budget < 1) return [];
    const left = Math.min(...patches.map(({ x, rx }) => x - rx));
    const right = Math.max(...patches.map(({ x, rx }) => x + rx));
    const top = Math.min(...patches.map(({ y, ry }) => y - ry));
    const bottom = Math.max(...patches.map(({ y, ry }) => y + ry));
    const area = patches.reduce((sum, patch) => sum + (patch.shape === 'square' ? 4 : Math.PI) * patch.rx * patch.ry, 0);
    const spacing = Math.max(13, Math.sqrt(.79 * area / budget));
    let seed = 97531;
    const random = () => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed / 4294967296;
    };
    const tufts = [];
    for (let row = top + spacing * .4; row < bottom; row += spacing) {
      for (let column = left + spacing * .4; column < right; column += spacing) {
        const x = column + (random() - .5) * spacing * .95;
        const y = row + (random() - .5) * spacing * .95;
        const bank = Math.sin(x * .034 + y * .042) * Math.cos(y * .054 - x * .012);
        const density = .67 + .28 * bank;
        if (random() > density || !onSurface(x, y, patches, 5) || !isDry(x, y)) continue;
        if (obstacles.some((obstacle) => ((x - obstacle.x) / obstacle.rx) ** 2
          + ((y - obstacle.y) / obstacle.ry) ** 2 < 1)) continue;
        tufts.push({
          x, y, height: (10.5 + random() * 15) * (1 + .12 * bank), rake: -.9 + random() * 4.5,
          phase: (random() - .5) * .76, chance: random(), press: 0, target: 0, sway: 0, lean: 0, flat: 0,
        });
      }
    }
    if (tufts.length > budget) tufts.sort((a, b) => a.chance - b.chance).length = budget;
    return tufts.sort((a, b) => a.y - b.y);
  }

  function indexTufts(tufts) {
    const cells = new Map();
    for (const tuft of tufts) {
      const bucket = key(Math.floor(tuft.x / cellSize), Math.floor(tuft.y / cellSize));
      if (!cells.has(bucket)) cells.set(bucket, []);
      cells.get(bucket).push(tuft);
    }
    return cells;
  }

  function pressGrass(tufts, cells, feet, delta) {
    for (const tuft of tufts) tuft.target = 0;
    for (const foot of feet) {
      if (!finite(foot) || !(foot.pressure > .02)) continue;
      const radius = foot.radius ?? 16;
      const left = Math.floor((foot.x - radius) / cellSize);
      const right = Math.floor((foot.x + radius) / cellSize);
      const top = Math.floor((foot.y - radius) / cellSize);
      const bottom = Math.floor((foot.y + radius) / cellSize);
      for (let row = top; row <= bottom; row += 1) {
        for (let column = left; column <= right; column += 1) {
          for (const tuft of cells.get(key(column, row)) ?? []) {
            const near = 1 - Math.hypot(tuft.x - foot.x, (tuft.y - foot.y) * 1.14) / radius;
            if (near <= 0) continue;
            const force = Math.min(1, foot.pressure * near * 1.48);
            if (force <= tuft.target) continue;
            tuft.target = force;
            tuft.sway = (foot.x < tuft.x ? 1 : -1) * (.65 + .35 * near);
          }
        }
      }
    }
    const attack = 1 - Math.exp(-delta / 58);
    const release = 1 - Math.exp(-delta / 740);
    let bent = 0;
    for (const tuft of tufts) {
      tuft.press += (tuft.target - tuft.press) * (tuft.target > tuft.press ? attack : release);
      if (tuft.press > .14) bent += 1;
    }
    return bent;
  }

  function bendGrass(tufts, time, wind) {
    let wave = 0;
    for (const tuft of tufts) {
      const primary = Math.sin(time * .0036 - tuft.x * .034 - tuft.y * .016 + tuft.phase);
      const echo = Math.sin(time * .0017 - tuft.x * .018 - tuft.y * .031);
      const gust = wind * (.41 + .40 * primary + .19 * echo);
      tuft.lean = tuft.rake + tuft.height * (gust * (1 - .5 * tuft.press) + .86 * tuft.press * tuft.sway);
      tuft.flat = tuft.height * (1 - .76 * tuft.press - Math.max(0, gust) * .19);
      wave += gust * (1 + tuft.phase);
    }
    return wave;
  }

  function leaf(context, x, y, height, dx, width) {
    const tipX = x + dx;
    const tipY = y - height;
    context.moveTo(x - width * .4, y);
    context.quadraticCurveTo(x - width * .3 + dx * .23, y - height * .68, tipX, tipY);
    context.quadraticCurveTo(x + width * .62 + dx * .59, y - height * .38, x + width * .45, y);
    context.closePath();
  }

  const project = ({ x, y }, { a, b, c, d, e, f }) => ({ x: a * x + c * y + e, y: b * x + d * y + f });

  function projectSheep(member, matrix, angle) {
    const forwardX = Math.cos(member.heading);
    const forwardY = Math.sin(member.heading) * sheepPlane;
    const heading = Math.atan2((matrix.b * forwardX + matrix.d * forwardY) / sheepPlane,
      matrix.a * forwardX + matrix.c * forwardY);
    const turn = Math.PI * 2;
    const nearest = heading + turn * Math.round((member.heading + angle - heading) / turn);
    return {
      ...member, ...project(member, matrix), heading: nearest,
      hooves: member.hooves.map((hoof) => ({ ...hoof, ...project(hoof, matrix) })),
    };
  }

  function create({ scene, board, getPose = () => null }) {
    const document = scene.ownerDocument;
    const browser = document.defaultView;
    const canvas = document.createElement('canvas');
    const context = canvas.getContext('2d');
    if (!context) return null;
    canvas.dataset.meadow = '';
    canvas.setAttribute('aria-hidden', 'true');
    Object.assign(canvas.style, { display: 'block', position: 'absolute', inset: '0', width: '100%', height: '100%', zIndex: '1', pointerEvents: 'none' });
    board.insertBefore(canvas, board.querySelector('.flow-layer'));

    const reduced = browser.matchMedia('(prefers-reduced-motion: reduce)');
    const flock = browser.MeadowFlock?.create?.({ seed: 19741, count: 5 });
    let snapshot;
    let tufts = [];
    let projectedTufts;
    let sourceTufts;
    let viewAngle;
    let groundMatrix;
    let cells = new Map();
    let shore;
    let geometryKey = '';
    let obstacles = [];
    let animals = [];
    let request = null;
    let paused = false;
    let destroyed = false;
    let lastFrame;
    let lastReading = -Infinity;
    let time = 0;
    let tick = 0;
    let peak = 0;
    let sizing = true;
    let lastSheep = [];
    snapshots.set(canvas, () => ({
      time, tick, sheep: lastSheep.map(({ id, x, y, heading, speed, phase, hooves = [] }) => ({
        id, x, y, heading, speed, phase, hooves: hooves.map((hoof) => ({ ...hoof })),
      })),
      tufts: tufts.map(({ x, y, height, lean, flat, press, target }) => ({ x, y, height, lean, flat, press, target })),
    }));

    function invalidated() {
      if (!destroyed && !document.hidden && snapshot && request === null) request = browser.requestAnimationFrame(draw);
    }

    function resize() {
      sizing = true;
      invalidated();
    }

    function sync(data) {
      snapshot = data;
      const sites = data.meadowObstacles ?? data.nodes;
      obstacles = sites.filter(finite);
      animals = data.nodes.filter((node) => fauna.has(node.id) && node.population !== 0 && node.uid !== data.draggingUid).slice(0, 24);
      const solid = obstacles.filter((site) => !fauna.has(site.id)).map((site) => {
        const shape = browser.EntityScale?.profile(site.id ?? site.kind ?? site.feature, site.mergeLevel);
        return { x: site.x, y: site.y, rx: (shape?.rx ?? 24) + 4, ry: (shape?.ry ?? 14) + 3 };
      });
      const nextKey = JSON.stringify([data.patches, solid]);
      if (geometryKey !== nextKey) {
        geometryKey = nextKey;
        tufts = buildMeadow(data.patches, solid);
        cells = indexTufts(tufts);
        shore = new browser.Path2D();
        for (const { x, y, rx, ry, shape } of data.patches) {
          if (shape === 'square') {
            shore.rect(x - rx, y - ry, rx * 2, ry * 2);
            continue;
          }
          shore.moveTo(x + rx, y);
          shore.ellipse(x, y, rx, ry, 0, 0, 2 * Math.PI);
        }
      }
      invalidated();
    }

    function setCamera(camera) {
      if (!snapshot) return;
      snapshot = { ...snapshot, camera };
      invalidated();
    }

    function setPaused(next) {
      if (paused === Boolean(next)) return;
      paused = Boolean(next);
      lastFrame = undefined;
      invalidated();
    }

    function updateProjection(camera) {
      const orbit = browser.IslandOrbit;
      const angle = orbit && Number.isFinite(camera.angle) ? camera.angle : 0;
      if (angle === viewAngle && sourceTufts === tufts) return;
      viewAngle = angle;
      sourceTufts = tufts;
      groundMatrix = angle ? orbit.matrix(angle) : null;
      projectedTufts = groundMatrix
        ? tufts.map((tuft) => ({ tuft, ...project(tuft, groundMatrix) })).sort((a, b) => a.y - b.y)
        : tufts;
    }

    function paintGrass(start, end, palette, camera, view) {
      context.save();
      if (groundMatrix) {
        const { a, b, c, d, e, f } = groundMatrix;
        context.transform(a, b, c, d, e, f);
      }
      context.clip(shore);
      // Project the shore and blade roots. The height above the ground stays vertical in view space.
      if (groundMatrix) context.setTransform(...view);
      const groundX = groundMatrix?.a ?? 1;
      const groundY = groundMatrix?.b ?? 0;
      for (let layer = 0; layer < leaves.length; layer += 1) {
        context.fillStyle = palette[layer];
        context.beginPath();
        for (let i = start; i < end; i += 1) {
          const root = projectedTufts[i];
          if (root.x < camera.x - 35 || root.x > camera.x + camera.width + 35
            || root.y < camera.y || root.y > camera.y + camera.height + 28) continue;
          const tuft = root.tuft ?? root;
          for (const [offset, length, curl, width] of leaves[layer]) {
            leaf(context, root.x + offset * groundX, root.y + offset * groundY,
              tuft.flat * length, tuft.lean * length * groundX + curl, width);
          }
        }
        context.fill();
      }
      context.restore();
    }

    function draw(now) {
      request = null;
      if (destroyed || document.hidden || !snapshot) return;
      const motion = !paused && scene.dataset.worldPaused !== 'true' && !reduced.matches;
      if (motion && lastFrame !== undefined && now - lastFrame < 31) {
        invalidated();
        return;
      }
      const delta = motion && lastFrame !== undefined ? Math.min(60, now - lastFrame) : 0;
      lastFrame = motion ? now : undefined;
      time += delta;
      if (sizing) {
        const { width, height } = board.getBoundingClientRect();
        if (!(width > 0 && height > 0)) return;
        const ratio = Math.min(browser.devicePixelRatio || 1, 1.5, Math.sqrt(430000 / (width * height)));
        canvas.width = Math.max(1, Math.round(width * ratio));
        canvas.height = Math.max(1, Math.round(height * ratio));
        sizing = false;
      }
      const rawWind = Number(scene.dataset.worldWind ?? 58);
      const wind = Number.isFinite(rawWind) ? clamp(rawWind, 0, 100) : 58;
      const sheep = (flock?.sample({ time, patches: snapshot.patches, nodes: obstacles, draggingUid: snapshot.draggingUid }) ?? [])
        .filter((member) => finite(member) && onSurface(member.x, member.y, snapshot.patches))
        .sort((a, b) => a.y - b.y);
      lastSheep = sheep;
      let bent = tufts.reduce((sum, tuft) => sum + Number(tuft.press > .14), 0);
      if (delta > 0) {
        const feet = sheep.flatMap((member) => (member.hooves ?? []).map((hoof) => ({
          x: hoof.x, y: hoof.y, pressure: hoof.pressure * (member.opacity ?? 1),
        })));
        for (const animal of animals) {
          const pose = getPose(animal.uid);
          if (!pose || !finite(pose)) continue;
          const lift = pose.body?.lift ?? 0;
          feet.push({ x: pose.x, y: pose.y, pressure: .72 * clamp(1 - lift * 4, 0, 1), radius: animal.id === 'fox' ? 14 : 10 });
        }
        bent = pressGrass(tufts, cells, feet, delta);
      }
      const wave = bendGrass(tufts, time, reduced.matches ? 0 : (wind / 100) ** .8);
      const { camera, season } = snapshot;
      updateProjection(camera);
      const displaySheep = groundMatrix
        ? sheep.map((member) => projectSheep(member, groundMatrix, viewAngle)).sort((a, b) => a.y - b.y)
        : sheep;
      const sx = canvas.width / camera.width;
      const sy = canvas.height / camera.height;
      const view = [sx, 0, 0, sy, -camera.x * sx, -camera.y * sy];
      context.setTransform(1, 0, 0, 1, 0, 0);
      context.clearRect(0, 0, canvas.width, canvas.height);
      context.setTransform(...view);
      const palette = colors[season] ?? colors.spring;
      let next = 0;
      for (const member of displaySheep) {
        let until = next;
        while (until < projectedTufts.length && projectedTufts[until].y < member.y) until += 1;
        if (until > next) paintGrass(next, until, palette, camera, view);
        flock.draw(context, member);
        next = until;
      }
      if (next < projectedTufts.length) paintGrass(next, projectedTufts.length, palette, camera, view);
      tick += 1;
      peak = Math.max(peak, bent);
      const mode = reduced.matches ? 'reduced' : motion ? 'running' : 'paused';
      if (!motion || mode !== canvas.dataset.meadowMode || now - lastReading >= 200) {
        lastReading = now;
        Object.assign(canvas.dataset, {
          meadowBlades: String(tufts.length * 4), meadowBent: String(bent), meadowPeak: String(peak),
          meadowFlock: String(sheep.length), meadowTick: String(tick), meadowWind: String(wind),
          meadowMode: mode, meadowWave: wave.toFixed(2),
        });
      }
      if (motion) invalidated();
    }

    function visibility() {
      lastFrame = undefined;
      if (document.hidden && request !== null) {
        browser.cancelAnimationFrame(request);
        request = null;
      }
      invalidated();
    }

    const sizeObserver = browser.ResizeObserver ? new browser.ResizeObserver(resize) : null;
    const settingsObserver = browser.MutationObserver ? new browser.MutationObserver(() => {
      lastFrame = undefined;
      invalidated();
    }) : null;
    sizeObserver?.observe(board);
    settingsObserver?.observe(scene, { attributes: true, attributeFilter: ['data-world-wind', 'data-world-paused', 'data-world-light'] });
    browser.addEventListener('resize', resize);
    document.addEventListener('visibilitychange', visibility);
    reduced.addEventListener?.('change', visibility);

    function destroy() {
      destroyed = true;
      if (request !== null) browser.cancelAnimationFrame(request);
      sizeObserver?.disconnect();
      settingsObserver?.disconnect();
      browser.removeEventListener('resize', resize);
      document.removeEventListener('visibilitychange', visibility);
      reduced.removeEventListener?.('change', visibility);
      snapshots.delete(canvas);
      canvas.remove();
    }

    return { sync, setCamera, setPaused, destroy };
  }

  const inspect = (canvas) => snapshots.get(canvas)?.() ?? null;
  const MeadowMotion = Object.freeze({ create, inspect, buildMeadow, indexTufts, pressGrass, bendGrass });
  if (typeof window !== 'undefined') window.MeadowMotion = MeadowMotion;
  if (typeof module !== 'undefined' && module.exports) module.exports = MeadowMotion;
})();
