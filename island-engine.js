(() => {
  'use strict';

  const worldWidth = 1000;
  const worldHeight = 650;
  const worldResolution = 1.35;
  const svgNamespace = 'http://www.w3.org/2000/svg';
  const plants = new Set(['grass', 'sedge', 'berry']);
  const animals = new Set(['rabbit', 'marten', 'fox']);
  const facilities = new Set(['pond', 'marsh', 'soil']);
  const seasonMist = { spring: 0xd5edf4, summer: 0xe8f5fb, autumn: 0xffe6c1, winter: 0xd1e5ff };
  const effectTint = { place: 0xd6bd8a, move: 0xb2c7bc, grow: 0x9cb67f, wilt: 0xc5a17b, fruit: 0xc58b72, merge: 0xc3af88 };
  const isMergedFacility = (node) => node.mergeLevel === 2 && facilities.has(node.id);

  function facilityDetail(pixi, id, texture, anchor) {
    if (id === 'soil') {
      const secondPlot = new pixi.Sprite(texture);
      secondPlot.anchor.set(.5, anchor);
      secondPlot.tint = 0xe6e4cd;
      return secondPlot;
    }
    const detail = new pixi.Graphics();
    if (id === 'pond') {
      const rim = [[-41, 16], [-31, 23], [-17, 29], [-2, 30], [13, 29], [28, 24], [40, 16]];
      rim.forEach(([x, y], index) => {
        detail.poly([x - 7, y - 2, x - 3, y - 6, x + 5, y - 5, x + 8, y, x + 4, y + 5, x - 5, y + 5])
          .fill(index % 2 ? 0x969586 : 0x858879)
          .stroke({ color: 0x566257, width: 1.5, join: 'round' });
        detail.moveTo(x - 4, y - 3).lineTo(x + 4, y - 3).stroke({ color: 0xbdb9a2, width: 1.3, cap: 'round' });
      });
    } else {
      // The sluice lies on the right edge so its boards stay legible beside the water.
      detail.poly([4, -14, 13, -17, 42, 21, 33, 25]).fill(0x544e3d)
        .poly([8, -14, 13, -15, 40, 21, 35, 23]).fill(0x9b7950);
      for (const [x, y] of [[12, -9], [20, 2], [28, 13], [35, 23]]) {
        detail.moveTo(x - 7, y + 3).lineTo(x + 6, y - 3).stroke({ color: 0x624e38, width: 5.4, cap: 'round' })
          .moveTo(x - 7, y + 1.5).lineTo(x + 6, y - 4.5).stroke({ color: 0xb09264, width: 2.5, cap: 'round' })
          .circle(x - 3, y - 1, 1.2).fill(0xd3bd91);
      }
      detail.moveTo(-28, 4).quadraticCurveTo(-30, -14, -37, -23)
        .moveTo(-28, 4).quadraticCurveTo(-27, -16, -21, -24)
        .moveTo(-28, 4).quadraticCurveTo(-34, -6, -41, -10).stroke({ color: 0x526a49, width: 3.1, cap: 'round' })
        .moveTo(-30, -6).quadraticCurveTo(-33, -17, -37, -22).stroke({ color: 0xa1a377, width: 1.3, cap: 'round' });
    }
    return detail;
  }

  function shapeMark(mark, kind) {
    mark.clear();
    if (kind === 'leaf') {
      mark.moveTo(-7, 4).quadraticCurveTo(-7, -6, 7, -7).quadraticCurveTo(6, 6, -7, 4).fill(0x67c658)
        .moveTo(-6, 6).lineTo(3, -2).stroke({ width: 1.5, color: 0xe4ffc3 });
    } else if (kind === 'fruit') {
      mark.circle(-3, 1, 4.5).fill(0xf27d83).circle(4, 2, 4).fill(0xffa26a)
        .moveTo(-3, -4).quadraticCurveTo(0, -8, 4, -6).stroke({ width: 2, color: 0x72ca6c });
    } else if (kind === 'dash') {
      mark.moveTo(-7, -4).lineTo(3, -4).moveTo(-4, 2).lineTo(7, 2).stroke({ width: 2.4, color: 0xffc75a, cap: 'round' });
    } else if (kind === 'sweat') {
      mark.moveTo(0, -8).quadraticCurveTo(10, 4, 3, 7).quadraticCurveTo(-7, 7, 0, -8).fill(0x6dc7f8)
        .circle(1, 3, 1.5).fill(0xe1faff);
    } else if (kind === 'spark') {
      mark.poly([0, -8, 2.6, -2.6, 8, 0, 2.6, 2.6, 0, 8, -2.6, 2.6, -8, 0, -2.6, -2.6]).fill(0xffd45e);
    } else if (kind === 'sigh') {
      mark.circle(-5, 2, 2).circle(0, 0, 2).circle(5, -2, 2).fill(0x93b2df);
    }
  }

  function loadImage(browser, url) {
    return new Promise((resolve, reject) => {
      const image = new browser.Image();
      image.decoding = 'async';
      const address = new URL(url, browser.document.baseURI);
      if (/^https?:$/.test(address.protocol) && address.origin !== browser.location.origin) image.crossOrigin = 'anonymous';
      image.onload = () => resolve(image);
      image.onerror = () => reject(new Error('无法读取场景图片。'));
      image.src = address.href;
    });
  }

  async function embeddedWoodland(browser, woodland, symbols) {
    if (!symbols) return '';
    const original = symbols.localName === 'defs' ? symbols : symbols.querySelector('defs');
    if (!original) return '';
    const definitions = original.cloneNode(true);
    definitions.querySelector('#life-atlas')?.remove();
    const image = definitions.querySelector('#woodland-atlas');
    if (image) {
      let embedded = woodland || image.getAttribute('href');
      if (!embedded) throw new Error('林地图集未配置。');
      if (!embedded.startsWith('data:')) {
        const response = await browser.fetch(embedded);
        if (!response.ok) throw new Error('无法读取林地图集。');
        const blob = await response.blob();
        embedded = await new Promise((resolve, reject) => {
          const reader = new browser.FileReader();
          reader.onload = () => resolve(reader.result);
          reader.onerror = () => reject(new Error('无法嵌入林地图集。'));
          reader.readAsDataURL(blob);
        });
      }
      image.setAttribute('href', embedded);
      image.removeAttributeNS('http://www.w3.org/1999/xlink', 'href');
    }
    return new browser.XMLSerializer().serializeToString(definitions);
  }

  function create({ scene, board, host, backdrop, atlas, woodland, symbols, portraits = {} }) {
    const document = scene.ownerDocument;
    const browser = document.defaultView;
    const worldView = document.body?.hasAttribute('data-world-view') === true;
    const orbit = worldView ? browser.IslandOrbit : null;
    const paintedSky = browser.Landscape?.backdrop?.({ worldView });
    if (paintedSky) scene.style.setProperty('--world-sky', `url("${paintedSky}")`);
    const backdropUrl = paintedSky || backdrop;
    const reduced = browser.matchMedia('(prefers-reduced-motion: reduce)');
    const canvas = document.createElement('canvas');
    canvas.className = 'island-engine-canvas';
    canvas.dataset.renderer = 'webgl';
    canvas.setAttribute('aria-hidden', 'true');
    Object.assign(canvas.style, { display: 'block', width: '100%', height: '100%', pointerEvents: 'none', visibility: 'hidden' });

    const nodeSprites = new Map();
    const poses = new Map();
    const meadow = worldView ? browser.MeadowMotion?.create({
      scene, board, getPose: (uid) => poses.get(String(uid)),
    }) : null;
    const frames = new Map();
    const terrainCache = new Map();
    const bursts = [];
    const reactions = new Map();
    let snapshot = null;
    let nodes = new Map();
    let pixi;
    let pixiScript;
    let starting = false;
    let renderer;
    let stage;
    let world;
    let terrainSprite;
    let groundPlane;
    let coast;
    let coastSections = [];
    let coastAngle;
    let coastKey;
    let groundMatrix;
    let creatures;
    let shadows;
    let worldEffects;
    let backdropSprite;
    let cloudTexture;
    let shadowTexture;
    let atlasTexture;
    let backdropTexture;
    let clouds;
    let cliffMists;
    let drops;
    let definitions = '';
    let loadedKey = null;
    let pending = false;
    let rejectedKey = null;
    let active = false;
    let ready = false;
    let failed = false;
    let lost = false;
    let destroyed = false;
    let paused = false;
    let dirtyLayout = true;
    let geometry;
    let pixels = null;
    let animationFrame = null;
    let previousTime = null;
    let elapsed = 0;

    function show(value) {
      if (active === value && scene.dataset.renderer) return;
      active = value;
      scene.dataset.renderer = value ? 'webgl' : 'dom';
      canvas.style.visibility = value ? 'visible' : 'hidden';
      if (value) delete scene.dataset.rendererError;
    }

    function fromImage(image, minify = false) {
      return new pixi.Texture({ source: new pixi.ImageSource({ resource: image, scaleMode: 'linear', autoGenerateMipmaps: minify }) });
    }

    function fromCanvas(surface) {
      return new pixi.Texture({ source: new pixi.CanvasSource({ resource: surface }) });
    }

    async function rasterize(markup) {
      const width = Math.round(worldWidth * worldResolution);
      const height = Math.round(worldHeight * worldResolution);
      const svg = `<svg xmlns="${svgNamespace}" width="${width}" height="${height}" viewBox="0 0 ${worldWidth} ${worldHeight}" preserveAspectRatio="none">${definitions}${markup}</svg>`;
      const url = browser.URL.createObjectURL(new browser.Blob([svg], { type: 'image/svg+xml' }));
      try {
        const image = await loadImage(browser, url);
        const surface = document.createElement('canvas');
        surface.width = width;
        surface.height = height;
        surface.getContext('2d').drawImage(image, 0, 0);
        return fromCanvas(surface);
      } finally {
        browser.URL.revokeObjectURL(url);
      }
    }

    async function prepareTerrain() {
      if (!ready || !snapshot?.terrain || destroyed || failed) return;
      const { terrainKey, terrain } = snapshot;
      const cached = terrainCache.get(terrainKey);
      if (cached) {
        terrainCache.delete(terrainKey);
        terrainCache.set(terrainKey, cached);
        terrainSprite.texture = cached;
        terrainSprite.width = worldWidth;
        terrainSprite.height = worldHeight;
        loadedKey = terrainKey;
        schedule();
        return;
      }
      show(false);
      if (pending || terrainKey === rejectedKey) return;
      pending = true;
      try {
        const texture = await rasterize(terrain);
        if (destroyed || failed || snapshot.terrainKey !== terrainKey) texture.destroy(true);
        else {
          terrainCache.set(terrainKey, texture);
          if (terrainCache.size > 2) {
            const oldest = terrainCache.keys().next().value;
            terrainCache.get(oldest).destroy(true);
            terrainCache.delete(oldest);
          }
        }
      } catch {
        rejectedKey = terrainKey;
        scene.dataset.rendererError = 'terrain';
      } finally {
        pending = false;
        if (snapshot?.terrainKey !== rejectedKey) prepareTerrain();
      }
    }

    function syncSprites() {
      if (!ready) return;
      for (const [uid, { sprite, fruit, shadow, accent, detail, water }] of nodeSprites) {
        const node = nodes.get(uid);
        if (node && frames.get(node.id) === sprite.texture && Boolean(detail) === isMergedFacility(node)) continue;
        sprite.destroy();
        fruit?.destroy({ children: true });
        shadow?.destroy();
        accent?.destroy();
        detail?.destroy();
        water?.destroy();
        nodeSprites.delete(uid);
      }
      for (const [uid, node] of nodes) {
        if (nodeSprites.has(uid) || !frames.has(node.id)) continue;
        const sprite = new pixi.Sprite(frames.get(node.id));
        sprite.label = `${node.id}:${uid}`;
        const { anchor } = browser.EntityScale.profile(node.id, node.mergeLevel);
        sprite.anchor.set(.5, anchor);
        creatures.addChild(sprite);
        const detail = isMergedFacility(node) ? facilityDetail(pixi, node.id, sprite.texture, anchor) : null;
        if (detail) creatures.addChild(detail);
        let fruit;
        let accent;
        let water;
        const shadow = new pixi.Sprite(shadowTexture);
        shadow.anchor.set(.5);
        shadows.addChild(shadow);
        if (animals.has(node.id)) {
          accent = new pixi.Graphics();
          accent.visible = false;
          creatures.addChild(accent);
        }
        if (node.id === 'pond' || node.id === 'marsh') {
          water = new pixi.Graphics().moveTo(-24, -7).quadraticCurveTo(-10, -4, 5, -7)
            .moveTo(10, 4).quadraticCurveTo(19, 5, 24, 3)
            .stroke({ color: 0xdbfff1, width: 1.6, cap: 'round' });
          creatures.addChild(water);
        }
        if (node.id === 'berry') {
          fruit = new pixi.Container();
          for (const [x, y] of [[-24, -40], [12, -48], [-6, -26], [22, -27]]) {
            const berry = new pixi.Graphics().circle(x, y, 5.1).fill(0xbc4e68)
              .circle(x, y - .7, 4.1).fill(0xfa8875).circle(x - 1.1, y - 2, 1.5).fill(0xffe2a1);
            fruit.addChild(berry);
          }
          creatures.addChild(fruit);
        }
        nodeSprites.set(uid, { sprite, fruit, shadow, accent, detail, water, mark: '' });
      }
    }

    function sync(data) {
      const terrainChanged = !snapshot || data.terrainKey !== snapshot.terrainKey;
      snapshot = data;
      setPaused(data.paused);
      const previous = nodes;
      nodes = new Map(data.nodes.map((node) => [String(node.uid), node]));
      for (const uid of poses.keys()) {
        const a = previous.get(uid);
        const b = nodes.get(uid);
        if (!a || !b || a.id !== b.id || a.x !== b.x || a.y !== b.y) poses.delete(uid);
      }
      meadow?.sync(data);
      dirtyLayout = true;
      if (terrainChanged) prepareTerrain();
      syncSprites();
      schedule();
    }

    function setPoses(changes) {
      for (const pose of changes) {
        const uid = String(pose.uid);
        const node = nodes.get(uid);
        const onWalk = worldView && node && Number.isFinite(pose.x) && Number.isFinite(pose.y)
          && (Math.abs(pose.x - node.x) > .01 || Math.abs(pose.y - node.y) > .01);
        if ((!pose.kind && !onWalk) || pose.kind === 'rest') poses.delete(uid);
        else if (node) poses.set(uid, pose);
      }
      schedule();
    }

    function setCamera(camera) {
      if (!snapshot) return;
      snapshot = { ...snapshot, camera };
      meadow?.setCamera(camera);
      dirtyLayout = true;
      schedule();
    }

    function updateLayout() {
      const surface = host.getBoundingClientRect();
      const area = board.getBoundingClientRect();
      const camera = snapshot.camera;
      if (!surface.width || !surface.height || !area.width || !area.height) return false;
      const width = Math.max(1, Math.round(surface.width));
      const height = Math.max(1, Math.round(surface.height));
      const sx = area.width / camera.width;
      const sy = area.height / camera.height;
      if (pixels?.width !== width || pixels?.height !== height) {
        renderer.resize(width, height);
        pixels = { width, height };
      }
      world.position.set(area.left - surface.left - camera.x * sx, area.top - surface.top - camera.y * sy);
      world.scale.set(sx, sy);
      geometry = { width, height, sx, sy, parallaxX: (camera.x + camera.width / 2) / worldWidth - .5,
        parallaxY: (camera.y + camera.height / 2) / worldHeight - .5 };
      dirtyLayout = false;
      return true;
    }

    function projectGround(point) {
      return orbit ? orbit.project(point, snapshot.camera.angle ?? 0) : point;
    }

    function updateOrbitTerrain() {
      if (!coast || !snapshot.patches) return;
      const angle = snapshot.camera.angle ?? 0;
      if (angle === coastAngle && coastKey === snapshot.terrainKey) return;
      groundMatrix = orbit?.matrix(angle);
      if (groundMatrix) {
        const { a, b, c, d, e, f } = groundMatrix;
        groundPlane.setFromMatrix(new pixi.Matrix(a, b, c, d, e, f));
      }
      coastSections = browser.Landscape.orbitDepth(snapshot.patches, groundMatrix);
      coast.clear();
      for (const { faces } of coastSections) {
        for (const { points, color } of faces) coast.poly(points).fill(color);
      }
      coastAngle = angle;
      coastKey = snapshot.terrainKey;
    }

    function atmosphere() {
      const { width, height, parallaxX, parallaxY } = geometry;
      const phase = elapsed * .00055;
      if (backdropSprite) {
        const fit = (worldView ? 1.04 : 1.13) * Math.max(width / backdropTexture.width, height / backdropTexture.height);
        backdropSprite.scale.set(fit);
        const dx = worldView ? -.025 * parallaxX : -.075 * parallaxX + Math.sin(phase * .24) * .012;
        const dy = parallaxY * (worldView ? -.022 : -.06);
        backdropSprite.position.set(width * (.5 + dx), height * (.5 + dy));
      }
      clouds.forEach(({ sprite, x, y, breadth, opacity, speed }, index) => {
        sprite.width = width * breadth;
        sprite.height = height * (.12 + index % 3 * .032);
        sprite.tint = worldView ? 0xf1eee1 : seasonMist[snapshot.season] ?? seasonMist.spring;
        sprite.alpha = opacity + (Math.sin(phase * .6 + index) + 1) * (worldView ? .009 : .025);
        sprite.position.set(width * (x - parallaxX * speed + Math.sin(phase * speed + index) * (worldView ? .038 : .105)),
          height * (y - parallaxY * speed * .18));
      });
      cliffMists.forEach(({ mist, shade }, index) => {
        if (worldView && coastSections.length) {
          const section = coastSections[index];
          mist.visible = shade.visible = Boolean(section);
          if (!section) return;
          const { shadow } = section;
          shade.width = shadow.rx * 2.12;
          shade.height = shadow.ry * 2.18;
          shade.position.set(shadow.x, shadow.y);
          mist.width = shadow.rx * 2.19;
          mist.height = shadow.ry * 1.44;
          mist.alpha = .055 + Math.sin(phase + index) * .014;
          mist.position.set(shadow.x + Math.sin(phase * .56 + index) * shadow.rx * .09, shadow.y + shadow.ry * .22);
          return;
        }
        const patch = snapshot.patches?.[index];
        mist.visible = shade.visible = Boolean(patch);
        if (!patch) return;
        shade.width = patch.rx * 2.38;
        shade.height = patch.ry * .29;
        shade.position.set(patch.x + patch.rx * .18, patch.y + patch.ry * 1.91);
        mist.width = patch.rx * 2.55;
        mist.height = patch.ry * .23;
        mist.alpha = worldView ? .062 + Math.sin(phase + index) * .015 : .12 + Math.sin(phase + index) * .034;
        mist.position.set(patch.x + patch.rx * Math.sin(phase * .56 + index) * .21, patch.y + patch.ry * 1.91);
      });
      const count = snapshot.rain > 0 ? Math.min(drops.length, worldView ? 5 + snapshot.rain * 4 : 14 + snapshot.rain * 10) : 0;
      drops.forEach((drop, index) => {
        drop.visible = index < count;
        if (!drop.visible) return;
        const progress = (elapsed * (.19 + index % 6 * .025) + index * 47) / (height + 28);
        const cycle = Math.floor(progress);
        const fall = progress - cycle;
        const start = ((index * 47 + cycle * 17) % 109) / 109;
        drop.position.set((start * 1.10 - .05 + fall * .07) * width, fall * (height + 28) - 14);
      });
    }

    function drawCreatures() {
      for (const [uid, item] of nodeSprites) {
        const { sprite, fruit, shadow, accent, detail, water } = item;
        const node = nodes.get(uid);
        const pose = poses.get(uid);
        const body = reduced.matches ? null : pose?.body;
        const profile = browser.EntityScale.profile(node.id, node.mergeLevel);
        const plant = plants.has(node.id);
        const depleted = node.population === 0 && (plant || animals.has(node.id) || node.id === 'fungus');
        const wilted = plant && (node.wilted || depleted);
        const growth = plant ? .8 + .025 * Math.min(node.population, 8) : 1;
        const stretchX = growth * (body?.scaleX ?? 1);
        let stretchY = growth * (wilted ? .74 : 1) * (body?.scaleY ?? 1);
        const reaction = reactions.get(uid);
        if (reaction && !reduced.matches) {
          const impulse = Math.sin(Math.PI * Math.min(1, (elapsed - reaction.start) / 640));
          stretchY *= reaction.type === 'wilt' ? 1 - impulse * .23 : 1 + impulse * .16;
        }
        const { sx, sy } = geometry;
        let direction = pose?.facing === 'left' ? -1 : 1;
        const baseWidth = profile.width;
        const baseHeight = profile.height;
        const artWidth = stretchX * baseWidth;
        const artHeight = stretchY * baseHeight;
        const foot = { x: pose?.x ?? node.x, y: pose?.y ?? node.y };
        if (groundMatrix && pose) {
          const before = item.foot ?? node;
          const dx = foot.x - before.x;
          const dy = foot.y - before.y;
          if (Math.abs(dx) + Math.abs(dy) > .012) item.heading = { x: dx, y: dy };
          const heading = item.heading ?? { x: direction, y: 0 };
          const projectedX = groundMatrix.a * heading.x + groundMatrix.c * heading.y;
          if (Math.abs(projectedX) > .01) direction = Math.sign(projectedX);
        } else item.heading = null;
        item.foot = foot;
        const { x, y: ground } = projectGround(foot);
        const lift = body?.lift ?? 0;
        sprite.scale.set(direction * artWidth / sprite.texture.width, artHeight / sprite.texture.height);
        sprite.position.set(x, ground - lift * baseHeight);
        sprite.zIndex = ground;
        sprite.rotation = wilted ? -.12 : (body?.lean ?? 0) * direction;
        sprite.tint = wilted ? 0xdac997 : depleted && !pose ? 0xa7afb1 : 0xffffff;
        sprite.alpha = String(snapshot.draggingUid) === uid ? .42 : depleted && !pose ? .56 : 1;
        if (detail) {
          detail.position.copyFrom(sprite.position);
          detail.zIndex = sprite.zIndex + .02;
          detail.alpha = sprite.alpha;
          if (node.id === 'soil') {
            sprite.position.set(x - artWidth * .22, ground - artHeight * .06);
            detail.position.set(x + artWidth * .22, ground + artHeight * .06);
            sprite.scale.set(.58 * artWidth / sprite.texture.width, .80 * artHeight / sprite.texture.height);
            detail.scale.copyFrom(sprite.scale);
          } else {
            detail.scale.set(artWidth / 100, artHeight / 100);
          }
        }
        const groundContact = Math.max(.25, 1 - Math.max(0, lift) * 1.8);
        const shadowWidth = animals.has(node.id) ? baseWidth * 1.15 : profile.rx * 2.45;
        const shadowHeight = animals.has(node.id) ? baseHeight * .29 : profile.ry * 2.25;
        shadow.position.set(x + shadowWidth * .12, ground + shadowHeight * .12);
        shadow.width = shadowWidth;
        shadow.height = shadowHeight;
        shadow.alpha = .67 * groundContact * sprite.alpha;
        if (water) {
          const sweep = reduced.matches ? 0 : Math.sin(elapsed * .002 + x * .036);
          water.position.set(x + sweep * artWidth * .025, ground - artHeight * .14);
          water.scale.set(artWidth / 100, artHeight / 100);
          water.zIndex = ground + .015;
          water.alpha = (.43 + sweep * .16) * sprite.alpha;
        }
        if (accent) {
          accent.visible = Boolean(body?.mark && body.alpha > .015);
          if (accent.visible) {
            if (item.mark !== body.mark) {
              shapeMark(accent, body.mark);
              item.mark = body.mark;
            }
            const side = body.mark === 'dash' ? -direction : direction;
            const drift = body.mark === 'sigh' ? 1 - body.alpha : 0;
            accent.position.set(x + side * baseWidth * .40, sprite.y - baseHeight * (.60 + drift * .12));
            accent.scale.set(.78 / sx, .78 / sy);
            accent.zIndex = ground + .04;
            accent.alpha = body.alpha * sprite.alpha;
          }
        }
        if (fruit) {
          fruit.position.copyFrom(sprite.position);
          fruit.scale.set(artWidth / 100, artHeight / 100);
          fruit.zIndex = sprite.zIndex + .01;
          fruit.rotation = sprite.rotation;
          fruit.alpha = sprite.alpha;
          fruit.children.forEach((berry, i) => { berry.visible = !depleted && i < node.food; });
        }
      }
    }

    function effect(type, point) {
      if (!ready || !point || !Number.isFinite(point.x) || !Number.isFinite(point.y) || !Object.hasOwn(effectTint, type)) return;
      if (type === 'grow' || type === 'wilt' || type === 'fruit') reactions.set(String(point.uid), { type, start: elapsed });
      if (reduced.matches || paused || document.hidden) return;
      const group = new pixi.Container();
      const hue = effectTint[type];
      const merge = type === 'merge';
      const ring = new pixi.Graphics().ellipse(0, 0, merge ? 34 : 25, merge ? 16 : 12)
        .stroke({ width: worldView ? 2.1 : 2.7, color: hue, alpha: worldView ? .64 : .87 });
      const ground = projectGround(point);
      group.position.set(ground.x, ground.y);
      group.addChild(ring);
      const count = worldView ? (merge ? 2 : 0) : merge ? 4 : 6;
      const sparks = Array.from({ length: count }, (_, index) => {
        const mote = new pixi.Graphics().circle(0, 0, 2.3 + index % 2).fill(hue);
        group.addChild(mote);
        return mote;
      });
      worldEffects.addChild(group);
      bursts.push({ group, ring, sparks, start: elapsed, merge, point });
      if (bursts.length > 8) bursts.shift().group.destroy({ children: true });
      schedule();
    }

    function drawEffects() {
      for (let index = bursts.length - 1; index >= 0; index -= 1) {
        const { group, ring, sparks, start, merge, point } = bursts[index];
        const t = (elapsed - start) / (merge ? 540 : 700);
        if (t >= 1 || reduced.matches) {
          group.destroy({ children: true });
          bursts.splice(index, 1);
          continue;
        }
        const ground = projectGround(point);
        group.position.set(ground.x, ground.y);
        group.alpha = (merge ? .70 : .90) * (1 - t);
        ring.scale.set(merge ? .82 + t * .54 : .65 + t * 1.3);
        sparks.forEach((spark, i) => {
          const angle = i * 2 * Math.PI / sparks.length;
          spark.position.set(Math.cos(angle) * (13 + t * 34), Math.sin(angle) * (7 + t * 20) - 21 * t);
        });
      }
      for (const [uid, reaction] of reactions) if (elapsed - reaction.start >= 640) reactions.delete(uid);
    }

    function setPaused(value) {
      if (paused !== Boolean(value)) previousTime = null;
      paused = Boolean(value);
      meadow?.setPaused(value);
      schedule();
    }

    function canDraw() {
      return ready && !failed && !lost && !destroyed && !document.hidden && snapshot && loadedKey === snapshot.terrainKey;
    }

    function schedule() {
      if (canDraw() && animationFrame === null) animationFrame = browser.requestAnimationFrame(draw);
    }

    function stopFrame() {
      if (animationFrame !== null) browser.cancelAnimationFrame(animationFrame);
      animationFrame = null;
      previousTime = null;
    }

    function draw(now) {
      animationFrame = null;
      if (!canDraw()) return;
      try {
        if (dirtyLayout && !updateLayout()) return;
        if (renderer.gl.isContextLost()) return onContextLost();
        if (!paused && !reduced.matches && previousTime !== null) elapsed += Math.min(50, now - previousTime);
        previousTime = now;
        updateOrbitTerrain();
        atmosphere();
        drawCreatures();
        drawEffects();
        renderer.render(stage);
        if (renderer.gl.isContextLost()) return onContextLost();
        show(true);
        if (!paused && !reduced.matches) schedule();
      } catch {
        if (renderer.gl?.isContextLost()) return onContextLost();
        failed = true;
        stopFrame();
        show(false);
        scene.dataset.rendererError = 'draw';
      }
    }

    function onContextLost(event) {
      event?.preventDefault();
      lost = true;
      stopFrame();
      show(false);
    }

    function onContextRestored() {
      lost = false;
      dirtyLayout = true;
      schedule();
    }

    function resize() {
      dirtyLayout = true;
      schedule();
    }

    function preference() {
      stopFrame();
      schedule();
    }

    function makeCloud() {
      const surface = document.createElement('canvas');
      surface.width = 128;
      surface.height = 64;
      const context = surface.getContext('2d');
      context.translate(64, 32);
      context.scale(1, .5);
      const tint = context.createRadialGradient(0, 0, 6, 0, 0, 64);
      tint.addColorStop(0, worldView ? 'rgba(250,249,237,.70)' : 'rgba(243,254,255,.76)');
      tint.addColorStop(.45, worldView ? 'rgba(226,234,215,.42)' : 'rgba(205,236,253,.47)');
      tint.addColorStop(1, worldView ? 'rgba(192,213,197,0)' : 'rgba(147,204,241,0)');
      context.fillStyle = tint;
      context.fillRect(-64, -64, 128, 128);
      return fromCanvas(surface);
    }

    function makeGroundShadow() {
      const surface = document.createElement('canvas');
      surface.width = 96;
      surface.height = 48;
      const context = surface.getContext('2d');
      context.scale(1, .5);
      const color = context.createRadialGradient(48, 48, 0, 48, 48, 48);
      color.addColorStop(0, 'rgba(24,54,53,.85)');
      color.addColorStop(.41, 'rgba(27,56,50,.65)');
      color.addColorStop(.76, 'rgba(35,65,51,.27)');
      color.addColorStop(1, 'rgba(35,65,51,0)');
      context.fillStyle = color;
      context.fillRect(0, 0, 96, 96);
      return fromCanvas(surface);
    }

    function buildStage() {
      stage = new pixi.Container({ label: 'floating-island' });
      stage.eventMode = 'none';
      if (backdropTexture) {
        backdropSprite = new pixi.Sprite(backdropTexture);
        backdropSprite.anchor.set(.5);
        stage.addChild(backdropSprite);
      }
      const distant = new pixi.Container({ label: 'cloud-sea' });
      const near = new pixi.Container({ label: 'shore-mist' });
      const weather = new pixi.Container({ label: 'season-weather' });
      const cliff = new pixi.Container({ label: 'cliff-mist' });
      world = new pixi.Container({ label: 'island-world' });
      terrainSprite = new pixi.Sprite();
      if (worldView && browser.Landscape?.orbitDepth) {
        coast = new pixi.Graphics({ label: 'island-coast' });
        groundPlane = new pixi.Container({ label: 'projected-ground' });
        groundPlane.addChild(terrainSprite);
        world.addChild(coast, groundPlane);
      } else world.addChild(terrainSprite);
      shadows = new pixi.Container({ label: 'ground-shadows' });
      creatures = new pixi.Container({ label: 'inhabitants' });
      creatures.sortableChildren = true;
      worldEffects = new pixi.Container({ label: 'landing-effects' });
      world.addChild(cliff, shadows, creatures, worldEffects);
      stage.addChild(distant, world, near, weather);
      cloudTexture = makeCloud();
      shadowTexture = makeGroundShadow();
      cliffMists = Array.from({ length: 5 }, () => {
        const shade = new pixi.Sprite(cloudTexture);
        const mist = new pixi.Sprite(cloudTexture);
        shade.anchor.set(.5);
        mist.anchor.set(.5);
        shade.tint = worldView ? 0x8a9a88 : 0x3263a0;
        shade.alpha = worldView ? .10 : .23;
        cliff.addChild(shade, mist);
        return { mist, shade };
      });
      const cloudBeds = worldView ? [
        [.15, .38, .62, .092, .065], [.91, .31, .65, .086, .07], [.51, .81, .82, .091, .08],
      ] : [
        [.08, .34, .67, .25, .11], [.94, .29, .83, .25, .15], [.54, .89, .94, .24, .20],
        [.04, .72, .56, .22, .31], [.97, .80, .58, .20, .35],
      ];
      clouds = cloudBeds.map(([x, y, breadth, opacity, speed], i) => {
        const sprite = new pixi.Sprite(cloudTexture);
        sprite.anchor.set(.5);
        (i < 3 ? distant : near).addChild(sprite);
        return { sprite, x, y, breadth, opacity, speed };
      });
      drops = Array.from({ length: worldView ? 17 : 48 }, (_, index) => {
        const drop = new pixi.Sprite(pixi.Texture.WHITE);
        drop.width = index % 3 === 0 ? 1.2 : .8;
        drop.height = 9 + index % 8;
        drop.rotation = -.28;
        drop.tint = worldView ? 0x9ac6bc : index % 3 === 0 ? 0xf1fdff : 0x58b8ef;
        drop.alpha = worldView ? .21 + index % 4 * .035 : .35 + index % 4 * .09;
        weather.addChild(drop);
        return drop;
      });
    }

    const observer = browser.ResizeObserver ? new browser.ResizeObserver(resize) : null;

    async function start() {
      if (destroyed || starting || !browser.PIXI?.WebGLRenderer
        || (browser.location.protocol === 'file:' && !atlas?.startsWith('data:'))) return;
      starting = true;
      pixi = browser.PIXI;
      try {
        renderer = new pixi.WebGLRenderer();
        await renderer.init({ canvas, width: 1, height: 1, resolution: Math.min(1.75, browser.devicePixelRatio || 1),
          autoDensity: true, backgroundAlpha: 0, antialias: true, powerPreference: 'low-power' });
        if (destroyed) { renderer.destroy(); return; }
        canvas.addEventListener('webglcontextlost', onContextLost);
        canvas.addEventListener('webglcontextrestored', onContextRestored);
        host.append(canvas);
        const [image, background, defs] = await Promise.all([
          loadImage(browser, atlas), backdropUrl ? loadImage(browser, backdropUrl).catch(() => null) : null,
          embeddedWoodland(browser, woodland, symbols),
        ]);
        if (destroyed) return;
        atlasTexture = fromImage(image, true);
        backdropTexture = background ? fromImage(background) : null;
        definitions = defs;
        const originalAtlas = symbols?.querySelector('#life-atlas');
        const sx = image.naturalWidth / (Number(originalAtlas?.getAttribute('width')) || image.naturalWidth);
        const sy = image.naturalHeight / (Number(originalAtlas?.getAttribute('height')) || image.naturalHeight);
        for (const [id, [x, y, w, h]] of Object.entries(portraits)) {
          const left = x * sx;
          const top = y * sy;
          const width = w * sx;
          const height = h * sy;
          if (left < 0 || top < 0 || width <= 0 || height <= 0
            || left + width > image.naturalWidth + 1e-6 || top + height > image.naturalHeight + 1e-6) {
            throw new Error('生灵图集的裁切区域无效。');
          }
          frames.set(id, new pixi.Texture({ source: atlasTexture.source, frame: new pixi.Rectangle(left, top, width, height) }));
        }
        buildStage();
        ready = true;
        observer?.observe(host);
        observer?.observe(board);
        browser.addEventListener('resize', resize);
        document.addEventListener('visibilitychange', preference);
        reduced.addEventListener?.('change', preference);
        syncSprites();
        prepareTerrain();
      } catch {
        if (destroyed) return;
        failed = true;
        show(false);
        scene.dataset.rendererError = 'initialization';
      }
    }

    function stopWaitingForPixi() {
      if (!pixiScript) return;
      pixiScript.removeEventListener('load', pixiFinished);
      pixiScript.removeEventListener('error', pixiFinished);
      pixiScript = null;
    }

    function pixiFinished(event) {
      stopWaitingForPixi();
      if (event.type === 'load') void start();
    }

    function destroy() {
      if (destroyed) return;
      destroyed = true;
      meadow?.destroy();
      stopWaitingForPixi();
      stopFrame();
      show(false);
      observer?.disconnect();
      browser.removeEventListener('resize', resize);
      document.removeEventListener('visibilitychange', preference);
      reduced.removeEventListener?.('change', preference);
      canvas.removeEventListener('webglcontextlost', onContextLost);
      canvas.removeEventListener('webglcontextrestored', onContextRestored);
      stage?.destroy({ children: true });
      for (const texture of frames.values()) texture.destroy(false);
      for (const texture of terrainCache.values()) texture.destroy(true);
      atlasTexture?.destroy(true);
      backdropTexture?.destroy(true);
      cloudTexture?.destroy(true);
      shadowTexture?.destroy(true);
      if (canvas.parentNode) renderer?.destroy();
      canvas.remove();
    }

    show(false);
    if (browser.PIXI?.WebGLRenderer) {
      void start();
    } else {
      pixiScript = document.querySelector('script[src$="vendor/pixi.min.js"]');
      if (pixiScript) {
        pixiScript.addEventListener('load', pixiFinished);
        pixiScript.addEventListener('error', pixiFinished);
      } else {
        // The single-file build executes the inline Pixi bundle after the game.
        void Promise.resolve().then(start);
      }
    }
    return { sync, setCamera, setPoses, setPaused, effect, destroy };
  }

  window.IslandEngine = Object.freeze({ create });
})();
