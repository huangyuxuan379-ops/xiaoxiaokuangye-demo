(() => {
  'use strict';

  const Ecology = typeof window !== 'undefined' ? window.Ecology : require('./ecology.js');
  const role = (node) => Ecology.cards[node?.id]?.trophic;
  const point = ({ x, y }) => ({ x, y });
  const mix = (a, b, t) => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
  const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
  const angleOffsets = [0, .52, -.52, 1.05, -1.05, 1.57, -1.57, Math.PI];
  const motionLimit = 6400;
  const clamp = (value) => Math.max(0, Math.min(1, value));
  const smooth = (value) => {
    const t = clamp(value);
    return t * t * (3 - 2 * t);
  };
  const gaits = {
    idle: { beat: 410, height: .13, bend: 14 },
    forage: { beat: 330, height: .19, bend: 15 },
    hunt: { beat: 245, height: .17, bend: 7 },
    flee: { beat: 210, height: .23, bend: 11 },
  };

  function span(a, b, { x, y, rx, ry }) {
    const ax = (a.x - x) / rx;
    const ay = (a.y - y) / ry;
    const dx = (b.x - a.x) / rx;
    const dy = (b.y - a.y) / ry;
    const quadratic = dx * dx + dy * dy;
    const constant = ax * ax + ay * ay - 1;
    if (!quadratic) return constant <= 0 ? [0, 1] : null;
    const linear = ax * dx + ay * dy;
    const discriminant = linear * linear - quadratic * constant;
    if (discriminant < 0) return null;
    const root = Math.sqrt(discriminant);
    const start = Math.max(0, (-linear - root) / quadratic);
    const end = Math.min(1, (-linear + root) / quadratic);
    return start <= end ? [start, end] : null;
  }

  function onLand(a, b, patches) {
    const spans = patches.map((patch) => span(a, b, patch)).filter(Boolean).sort(([a], [b]) => a - b);
    let reach = 0;
    for (const [start, end] of spans) {
      if (start > reach + 1e-8) return false;
      reach = Math.max(reach, end);
      if (reach >= 1 - 1e-8) return true;
    }
    return false;
  }

  function route(start, end, patches) {
    if (onLand(start, end, patches)) return [point(start), point(end)];
    const waypoints = [...patches.map(point), point(end)];
    const paths = [[point(start)]];
    // Connected land can still have a concave coastline between two entities.
    for (const path of paths) {
      const tail = path.at(-1);
      for (let i = waypoints.length - 1; i >= 0; i -= 1) {
        const next = waypoints[i];
        if (!onLand(tail, next, patches)) continue;
        if (i === waypoints.length - 1) return [...path, next];
        paths.push([...path, next]);
        waypoints.splice(i, 1);
      }
    }
    return null;
  }

  function near(home, angle, radius, patches) {
    for (const offset of angleOffsets) {
      const bearing = angle + offset;
      const away = { x: home.x + Math.cos(bearing) * radius, y: home.y + Math.sin(bearing) * radius * .7 };
      if (onLand(home, away, patches)) return away;
    }
    return point(home);
  }

  function lengthOf(path) {
    return path.slice(1).reduce((length, end, i) => length + distance(path[i], end), 0);
  }

  function travelTime(path, speed) {
    return Math.round(Math.max(260, Math.min(1450, lengthOf(path) * speed)));
  }

  function plan({ nodes, patches, round }) {
    const tracks = new Map();
    const end = (index) => {
      const phase = tracks.get(index)?.at(-1);
      return phase ? phase.start + phase.duration : 0;
    };
    function add(index, kind, start, duration, path, label = '', amount = null) {
      if (!tracks.has(index)) tracks.set(index, []);
      tracks.get(index).push({ kind, start, duration, path, label, amount });
      return start + duration;
    }
    function showShortages(trophic) {
      (round?.conditions ?? []).forEach(({ before, need, fed }, index) => {
        if (role(nodes[index]) !== trophic || before < 1 || need <= fed) return;
        add(index, 'hungry', end(index), 1680, [point(nodes[index])], fed ? '没吃饱' : '没找到食物');
      });
    }

    const flows = (round?.flows ?? []).filter(({ from, to, amount }) => nodes[from] && nodes[to] && amount > 0);
    let forageEnd = 0;
    for (const { from, to, kind, amount } of flows) {
      if ((kind !== 'grass' && kind !== 'fruit') || role(nodes[to]) !== 'herbivore' || role(nodes[from]) !== 'plant') continue;
      const path = route(nodes[to], nodes[from], patches);
      if (!path) continue;
      const travel = travelTime(path, 5);
      const arrived = add(to, 'forage', Math.max(end(to), to % 4 * 90), travel, path, '觅食');
      const fed = add(to, 'eat', arrived, 560, [path.at(-1)], kind === 'grass' ? '吃草' : '吃果', amount);
      const returned = add(to, 'forage', fed, Math.round(travel * .7), [...path].reverse());
      forageEnd = Math.max(forageEnd, returned);
    }
    showShortages('herbivore');

    const hunts = flows.filter(({ from, to, kind }) => kind === 'prey'
      && role(nodes[to]) === 'predator' && role(nodes[from]) === 'herbivore');
    const finalHunt = new Map(hunts.map((hunt) => [hunt.from, hunt]));
    for (const hunt of hunts) {
      const { from, to, amount } = hunt;
      const path = route(nodes[to], nodes[from], patches);
      if (!path) continue;
      const prey = path.at(-1);
      const preceding = path.at(-2);
      const approachEnd = mix(prey, preceding, Math.min(.5, 28 / Math.max(1, distance(prey, preceding))));
      const escape = near(prey, Math.atan2(prey.y - preceding.y, prey.x - preceding.x), 24, patches);
      const approach = [...path.slice(0, -1), approachEnd];
      const start = Math.max(forageEnd + 120, end(from), end(to));
      const chase = add(to, 'hunt', start, travelTime(approach, 4), approach, '追猎');
      add(from, 'flee', chase, 420, [prey, escape], '逃避');
      const contact = add(to, 'hunt', chase, 420, [approachEnd, prey, escape], '追猎');
      const caught = add(to, 'catch', contact, 620, [escape], '捕到猎物', amount);
      add(from, 'caught', contact, 620, [escape], '被捕', amount);
      if (round.conditions?.[from]?.after !== 0 || finalHunt.get(from) !== hunt) {
        add(from, 'flee', caught, 330, [escape, prey]);
      }
      const home = [escape, ...[...path].reverse()];
      add(to, 'hunt', caught, travelTime(home, 3), home);
    }

    showShortages('predator');

    const duration = Math.max(0, ...[...tracks.keys()].map(end));
    const scale = duration > motionLimit ? motionLimit / duration : 1;
    return {
      duration: duration * scale,
      tracks: [...tracks].map(([index, phases]) => ({ index, phases: phases.map((phase) => ({
        ...phase, start: phase.start * scale, duration: phase.duration * scale,
      })) })),
    };
  }

  function routeTime(kind, progress) {
    if (kind === 'idle') {
      if (progress <= .42) return .5 * smooth(progress / .42);
      return .5 + .5 * smooth((progress - .58) / .42);
    }
    if (kind === 'forage') {
      if (progress <= .4) return .4 * smooth((progress - .07) / .33);
      return .4 + .6 * smooth((progress - .45) / .55);
    }
    if (kind === 'hunt') return smooth((progress - .07) / .93);
    if (kind === 'flee') return 1 - (1 - clamp((progress - .025) / .93)) ** 2;
    return progress;
  }

  function along(path, time, patches, bend = 0) {
    let remaining = lengthOf(path) * time;
    for (let i = 1; i < path.length; i += 1) {
      const from = path[i - 1];
      const to = path[i];
      const length = distance(from, to);
      if (length > 0 && remaining < length) {
        const facing = to.x < from.x ? 'left' : to.x > from.x ? 'right' : null;
        const fraction = remaining / length;
        const where = mix(from, to, fraction);
        if (bend && fraction > 0) {
          const offset = Math.sign(bend) * Math.min(Math.abs(bend), length * .2);
          const midpoint = mix(from, to, .5);
          const dx = (from.y - to.y) / length * offset;
          const dy = (to.x - from.x) / length * offset;
          const control = { x: midpoint.x + dx, y: midpoint.y + dy };
          // A quadratic whose control triangle lies inside one ellipse stays on land.
          const inside = (node, land) => Math.hypot((node.x - land.x) / land.rx, (node.y - land.y) / land.ry) <= 1;
          if (patches.some((land) => [from, to, control].every((node) => inside(node, land)))) {
            const arc = 2 * fraction * (1 - fraction);
            where.x += dx * arc;
            where.y += dy * arc;
          }
        }
        return { where, facing };
      }
      remaining -= length;
    }
    return { where: path.at(-1), facing: null };
  }

  function sampleMotion(phase, progress, node, patches, index) {
    const { kind, path, duration, label } = phase;
    const t = clamp(progress);
    const gaitKind = !label && (kind === 'hunt' || kind === 'flee') ? 'idle' : kind;
    const gait = gaits[gaitKind];
    const seed = Number.isSafeInteger(node.uid) ? node.uid : index;
    const ground = along(path, routeTime(gaitKind, t), patches, (seed % 2 ? 1 : -1) * (gait?.bend ?? 0));
    const body = { lift: 0, scaleX: 1, scaleY: 1, lean: 0, mark: '', alpha: 0 };
    if (gait) {
      const resting = (gaitKind === 'idle' && t > .42 && t < .58) || (gaitKind === 'forage' && t > .4 && t < .45);
      if (resting) {
        body.lean = Math.sin(t * 39) * .065;
        body.scaleY = 1.035;
      } else {
        const cycles = Math.max(1, Math.round(duration / gait.beat));
        const beat = (t * cycles) % 1;
        const up = beat >= .18 && beat <= .72;
        const arc = up ? Math.sin(Math.PI * (beat - .18) / .54) : 0;
        const load = beat < .18 ? Math.sin(Math.PI * beat / .18)
          : beat > .72 ? Math.sin(Math.PI * (beat - .72) / .28) : 0;
        const species = node.id === 'rabbit' ? 1.2 : node.id === 'fox' ? .78 : .9;
        body.lift = arc * gait.height * species;
        body.scaleX = 1 + load * .17 - arc * .09;
        body.scaleY = 1 - load * .24 + arc * .16;
        body.lean = (gaitKind === 'hunt' ? .17 : gaitKind === 'flee' ? .13 : .07) * (arc + load * .5);
      }
      if (gaitKind === 'hunt' || gaitKind === 'flee') {
        body.mark = gaitKind === 'hunt' ? 'dash' : 'sweat';
        body.alpha = Math.sin(Math.PI * t) * .84;
      }
    } else if (kind === 'eat' || kind === 'catch') {
      const dip = smooth(t / .18) * smooth((1 - t) / .23);
      const bite = Math.sin(t * 6 * Math.PI) * dip;
      const berry = label === '吃果';
      body.lift = dip * (berry ? .025 : -.035);
      body.lean = dip * (berry ? -.14 : .31) + bite * .05;
      body.scaleX += dip * .10;
      body.scaleY -= dip * .22 - bite * .055;
      body.mark = kind === 'catch' ? 'spark' : berry ? 'fruit' : 'leaf';
      body.alpha = Math.sin(Math.PI * t) * (.5 + Math.abs(bite) * .5);
    } else if (kind === 'hungry' || kind === 'caught') {
      const droop = smooth(t / .25) * smooth((1 - t) / .2);
      body.lift = -droop * .035;
      body.scaleX += droop * .055;
      body.scaleY -= droop * .16;
      body.lean = kind === 'caught' ? Math.sin(t * 14) * droop * .22 : droop * .19;
      body.mark = kind === 'caught' ? 'spark' : 'sigh';
      body.alpha = Math.sin(Math.PI * t) * .86;
    }
    return { ...ground, body };
  }

  function create({ board, getCamera, onFrame, project = (point) => point }) {
    const browser = board.ownerDocument.defaultView;
    const reduced = browser.matchMedia?.('(prefers-reduced-motion: reduce)');
    const elements = new Map();
    const painted = new Set();
    const headings = new Map();
    let nodes = [];
    let patches = [];
    let layout = '';
    let ambient = [];
    let session = null;
    let lastSeason = null;
    let idle = false;
    let paused = false;
    let elapsed = 0;
    let idleTime = 0;
    let request = null;
    let previous = null;

    function draw(element, camera, where, activity, facing, body) {
      const point = project(where, camera.angle);
      element.style.setProperty('--x', `${100 * (point.x - camera.x) / camera.width}%`);
      element.style.setProperty('--y', `${100 * (point.y - camera.y) / camera.height}%`);
      element.style.setProperty('--rank', String(Math.round(point.y)));
      if (facing && element.dataset.facing !== facing) element.dataset.facing = facing;
      if (!facing && element.dataset.facing) delete element.dataset.facing;
      if (body) {
        element.dataset.motionBody = '';
        element.style.setProperty('--motion-rise', `${-100 * body.lift}%`);
        element.style.setProperty('--motion-sx', body.scaleX.toFixed(3));
        element.style.setProperty('--motion-sy', body.scaleY.toFixed(3));
        element.style.setProperty('--motion-lean', `${(body.lean * (facing === 'left' ? -1 : 1)).toFixed(3)}rad`);
        element.style.setProperty('--motion-shadow', (1 - Math.max(0, body.lift) * 1.5).toFixed(3));
        element.style.setProperty('--motion-mark-alpha', body.alpha.toFixed(3));
        if (body.mark) element.dataset.motionMark = body.mark;
        else delete element.dataset.motionMark;
      } else {
        delete element.dataset.motionBody;
        delete element.dataset.motionMark;
      }
      const label = activity?.label ? `${activity.label}${activity.amount === null ? '' : ` · ${activity.amount}`}` : '';
      if (element.dataset.caption !== label) {
        element.dataset.caption = label;
        const caption = element.querySelector?.('.motion-caption');
        if (caption) caption.textContent = label;
      }
      if (activity) {
        element.dataset.activity = activity.kind;
        if (activity.label) element.dataset.activityLabel = activity.label;
        else delete element.dataset.activityLabel;
        if (activity.amount !== null) element.dataset.activityAmount = String(activity.amount);
        else delete element.dataset.activityAmount;
      } else {
        delete element.dataset.activity;
        delete element.dataset.activityLabel;
        delete element.dataset.activityAmount;
      }
    }

    function paint() {
      const camera = getCamera();
      const next = new Set();
      const poses = onFrame ? [] : null;
      function drawAt(index, { where, facing, body }, activity) {
        const element = elements.get(index);
        if (!element) return;
        if (facing) headings.set(index, facing);
        const heading = reduced?.matches ? null : headings.get(index);
        draw(element, camera, where, activity, heading, body);
        poses?.push({ uid: nodes[index].uid, x: where.x, y: where.y, facing: heading, kind: activity?.kind, body });
        next.add(index);
      }

      if (session) {
        for (const { index, phases } of session.tracks) {
          const phase = phases.find(({ start, duration }) => elapsed >= start && elapsed < start + duration);
          if (!phase) continue;
          if (reduced?.matches) {
            if (['eat', 'catch', 'caught', 'hungry'].includes(phase.kind)) drawAt(index, { where: nodes[index] }, phase);
          } else drawAt(index, sampleMotion(phase, (elapsed - phase.start) / phase.duration, nodes[index], patches, index), phase);
        }
      } else if (idle && !reduced?.matches) {
        for (const { index, path } of ambient) {
          const time = (idleTime + index * 1793) % 7400;
          if (time < 1760) {
            const phase = { kind: 'idle', amount: null, duration: 1760, path };
            drawAt(index, sampleMotion(phase, time / 1760, nodes[index], patches, index), phase);
          }
        }
      }

      for (const index of painted) {
        if (next.has(index)) continue;
        headings.delete(index);
        if (nodes[index] && elements.has(index)) {
          const { uid, x, y } = nodes[index];
          draw(elements.get(index), camera, nodes[index]);
          poses?.push({ uid, x, y });
        }
      }
      painted.clear();
      for (const index of next) painted.add(index);
      if (poses?.length) onFrame(poses);
    }

    function schedule() {
      const running = !paused && (session || (idle && ambient.length && !reduced?.matches));
      if (running && request === null) request = browser.requestAnimationFrame(tick);
      if (!running && request !== null) {
        browser.cancelAnimationFrame(request);
        request = null;
      }
      if (!running) previous = null;
    }

    function tick(now) {
      request = null;
      const delta = previous === null ? 0 : Math.min(100, now - previous);
      previous = now;
      if (session) {
        elapsed += delta;
        if (elapsed >= session.duration) session = null;
      } else idleTime += delta;
      paint();
      schedule();
    }

    function sync({ nodes: current, patches: terrain, idle: roam = true, paused: freeze = false }) {
      const nextLayout = JSON.stringify([current.map(({ id, uid, x, y }) => [id, uid, x, y]), terrain]);
      if (nextLayout !== layout) {
        session = null;
        headings.clear();
      }
      layout = nextLayout;
      nodes = current;
      patches = terrain;
      idle = roam;
      paused = freeze;
      elements.clear();
      for (const element of board.querySelectorAll('.island-node[data-index]')) {
        elements.set(Number(element.dataset.index), element);
      }
      ambient = nodes.flatMap((node, index) => {
        if (!(node.population > 0) || !['herbivore', 'predator'].includes(role(node))) return [];
        const seed = Number.isFinite(node.uid) ? node.uid : index;
        const away = near(node, seed * 2.4, 20, patches);
        return distance(node, away) ? [{ index, path: [point(node), away, point(node)] }] : [];
      });
      paint();
      schedule();
    }

    function play(round, { replay = false } = {}) {
      if (!round || !Number.isSafeInteger(round.season) || (!replay && round.season === lastSeason)) return false;
      lastSeason = round.season;
      const next = plan({ nodes, patches, round });
      session = next.duration ? next : null;
      headings.clear();
      elapsed = 0;
      previous = null;
      paint();
      schedule();
      return Boolean(session);
    }

    function setPaused(value) {
      paused = Boolean(value);
      schedule();
    }

    function clear({ forget = false } = {}) {
      session = null;
      headings.clear();
      if (forget) lastSeason = null;
      paint();
      schedule();
    }

    function preferenceChanged() {
      headings.clear();
      paint();
      schedule();
    }
    reduced?.addEventListener?.('change', preferenceChanged);

    function destroy() {
      idle = false;
      clear({ forget: true });
      reduced?.removeEventListener?.('change', preferenceChanged);
    }

    return { sync, play, clear, setPaused, destroy };
  }

  const LivingScene = { plan, create };
  if (typeof module !== 'undefined' && module.exports) module.exports = LivingScene;
  if (typeof window !== 'undefined') window.LivingScene = LivingScene;
})();
