(() => {
  'use strict';

  // 部落冲突式 3D 悬岛战场：浮岛地形 + 生物哨位 + 可行走的居民兵种。
  const clamp = (value, lo, hi) => Math.max(lo, Math.min(hi, value));
  const scaleX = 2.55;
  const scaleZ = 3;
  const mapX = (x) => (x - 50) * scaleX;
  const mapZ = (y) => (y - 50) * scaleZ;
  const round1 = (value) => Math.round(value * 10) / 10;

  function create({ host, theme = 'moss', troopNames = {}, onPick }) {
    const T = window.THREE;
    if (!T || !window.IslandTerrain3D || !host) return null;
    let renderer;
    try {
      renderer = new T.WebGLRenderer({ alpha: true, antialias: true, powerPreference: 'high-performance' });
    } catch {
      return null;
    }
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.7));
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = T.PCFSoftShadowMap;
    renderer.setClearColor(0x000000, 0);
    renderer.domElement.className = 'expedition-raid-canvas';
    renderer.domElement.setAttribute('aria-hidden', 'true');
    host.append(renderer.domElement);
    const labelLayer = document.createElement('div');
    labelLayer.className = 'expedition-raid-labels';
    host.append(labelLayer);
    const escapeText = (value) => String(value ?? '').replace(/[&<>"']/g, (character) =>
      ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character]);

    const scene = new T.Scene();
    // 沙盘整体放大：只缩放沙盘内容，不拉近镜头；镜头保持远景俯看。
    const WORLD_SCALE = 3;
    const world = new T.Group();
    world.scale.setScalar(WORLD_SCALE);
    scene.add(world);
    const camera = new T.PerspectiveCamera(36, 1, 2, 12000);
    // 复用主岛的生命建模：居民与野生动物都有现成几何，战场的兵种/守卫不再另做一套。
    const life = window.IslandLife3D?.create?.(T, () => 0, () => null, () => null) ?? null;
    const buildCreature = (key, clan = 'human', leader = false) => {
      try { return life?.build?.(key, clan, leader) ?? null; } catch { return null; }
    };
    const terrain = window.IslandTerrain3D.create(T);
    terrain.update([{ x: 500, y: 295, rx: 150, ry: 84, shape: 'square' }]);
    terrain.setWeather?.('clear');
    terrain.group.traverse((child) => { if (child.name === 'shore-stones') child.visible = false; });
    terrain.group.traverse((child) => {
      if (child.isMesh) { child.castShadow = true; child.receiveShadow = true; }
    });
    world.add(terrain.group);

    const ambient = new T.HemisphereLight(0xf4faf0, 0x8f7b61, 1.83);
    const sun = new T.DirectionalLight(0xffe5b3, 2.18);
    sun.position.set(-360, 550, -285);
    sun.castShadow = true;
    sun.shadow.mapSize.set(1024, 1024);
    Object.assign(sun.shadow.camera, { left: -900, right: 900, top: 900, bottom: -900, near: 15, far: 3200 });
    sun.shadow.normalBias = 1.5;
    scene.add(ambient, sun);

    const units = new Map();
    const effects = [];
    let mode = 'deploy';
    let selectedUid = null;
    let paused = false;
    let alive = true;
    let frameId = 0;
    let last = 0;
    let time = 0;
    let rect = host.getBoundingClientRect();
    let observer = null;

    // 视角：保持主岛浮岛的等轴角度；沙盘本身放大 3 倍，靠拖动平移和滚轮/双指缩放查看。
    const view = { yaw: .28, pitch: .67, zoom: .55, panX: 0, panZ: 0 };
    const ZOOM_MIN = .35;
    const ZOOM_MAX = 3;
    const baseTarget = new T.Vector3(0, -20, 0);
    let viewRadius = 0;
    function placeCamera() {
      const fit = 150 / (Math.tan(camera.fov * Math.PI / 360) * Math.max(.2, camera.aspect)) / .86;
      const radius = clamp(fit / view.zoom, 300, 5200);
      viewRadius = radius;
      const target = new T.Vector3(baseTarget.x + view.panX, baseTarget.y, baseTarget.z + view.panZ);
      const cos = Math.cos(view.pitch);
      camera.position.set(
        target.x + radius * Math.sin(view.yaw) * cos,
        target.y + radius * Math.sin(view.pitch),
        target.z + radius * Math.cos(view.yaw) * cos,
      );
      camera.lookAt(target);
      camera.updateMatrixWorld();
    }

    // 云海：几团软云让岛真正悬空。
    const cloudTexture = (() => {
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = 128;
      const ink = canvas.getContext('2d');
      const gradient = ink.createRadialGradient(64, 64, 4, 64, 64, 64);
      gradient.addColorStop(0, 'rgba(226,242,244,.62)');
      gradient.addColorStop(.55, 'rgba(180,211,216,.22)');
      gradient.addColorStop(1, 'rgba(160,198,204,0)');
      ink.fillStyle = gradient;
      ink.fillRect(0, 0, 128, 128);
      return new T.CanvasTexture(canvas);
    })();
    const clouds = new T.Group();
    clouds.position.y = -104;
    [[-130, 40, 190], [120, -26, 160], [10, 120, 230], [-60, -120, 150], [170, 90, 120]].forEach(([x, z, size]) => {
      const sprite = new T.Sprite(new T.SpriteMaterial({ map: cloudTexture, transparent: true, depthWrite: false, opacity: .42 }));
      sprite.position.set(x, 0, z * .9);
      sprite.scale.set(size, size * .42, 1);
      clouds.add(sprite);
    });
    world.add(clouds);
    clouds.visible = false;

    const shadowTexture = (() => {
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = 128;
      const ink = canvas.getContext('2d');
      const gradient = ink.createRadialGradient(64, 64, 4, 64, 64, 64);
      gradient.addColorStop(0, 'rgba(4,12,16,.42)');
      gradient.addColorStop(1, 'rgba(4,12,16,0)');
      ink.fillStyle = gradient;
      ink.fillRect(0, 0, 128, 128);
      return new T.CanvasTexture(canvas);
    })();
    const drop = new T.Mesh(new T.PlaneGeometry(360, 360), new T.MeshBasicMaterial({
      map: shadowTexture, transparent: true, opacity: .55, depthWrite: false,
    }));
    drop.rotation.x = -Math.PI / 2;
    drop.position.set(0, -112, 0);
    world.add(drop);

    function ground(x, z) {
      return terrain.heightAt(x, z);
    }

    // 部署区：贴在岛南侧的一块半透明地贴，兵种落点就在里面。
    const zone = new T.Group();
    const zoneCenter = { x: 0, z: mapZ(86) };
    const zonePlane = new T.Mesh(new T.PlaneGeometry(206, 54), new T.MeshBasicMaterial({
      color: 0xf1e4c2, transparent: true, opacity: .2, depthWrite: false,
    }));
    zonePlane.rotation.x = -Math.PI / 2;
    zonePlane.position.set(zoneCenter.x, ground(0, zoneCenter.z) + 1.6, zoneCenter.z);
    const zoneEdges = new T.LineSegments(new T.EdgesGeometry(new T.PlaneGeometry(206, 54)), new T.LineBasicMaterial({
      color: 0x7d6740, transparent: true, opacity: .9,
    }));
    zoneEdges.rotation.x = -Math.PI / 2;
    zoneEdges.position.copy(zonePlane.position);
    zone.add(zonePlane, zoneEdges);
    [[-102, -26], [102, -26], [-102, 26], [102, 26]].forEach(([x, z]) => {
      const post = new T.Mesh(new T.ConeGeometry(1.7, 8, 4), new T.MeshLambertMaterial({ color: 0xf0dcab, flatShading: true }));
      post.position.set(zoneCenter.x + x, ground(zoneCenter.x + x, zoneCenter.z + z) + 4, zoneCenter.z + z);
      zone.add(post);
    });
    world.add(zone);

    function labelTexture(name, hp, maxHp, ally, boss = false) {
      const canvas = document.createElement('canvas');
      canvas.width = 256;
      canvas.height = 64;
      const ink = canvas.getContext('2d');
      ink.clearRect(0, 0, 256, 64);
      ink.fillStyle = 'rgba(7,17,23,.82)';
      ink.beginPath();
      ink.roundRect(2, 2, 252, 60, 12);
      ink.fill();
      ink.fillStyle = boss ? '#ffdca8' : '#f2eddb';
      ink.font = `bold ${boss ? 21 : 19}px "Noto Sans SC", "Microsoft YaHei", sans-serif`;
      ink.textBaseline = 'middle';
      ink.fillText(String(name).slice(0, 7), 12, 22);
      ink.textAlign = 'right';
      ink.fillStyle = '#c9d6ce';
      ink.fillText(`${hp}/${maxHp}`, 244, 22);
      ink.fillStyle = 'rgba(255,255,255,.14)';
      ink.fillRect(12, 40, 232, 11);
      ink.fillStyle = ally ? '#8fbf7a' : '#d58a6a';
      ink.fillRect(12, 40, Math.max(0, 232 * clamp(hp / Math.max(1, maxHp), 0, 1)), 11);
      return new T.CanvasTexture(canvas);
    }

    function labelSprite(name, hp, maxHp, ally, boss = false) {
      const texture = labelTexture(name, hp, maxHp, ally, boss);
      const material = new T.SpriteMaterial({ map: texture, transparent: true, depthTest: false, depthWrite: false });
      const sprite = new T.Sprite(material);
      sprite.scale.set(boss ? 48 : 39, boss ? 12 : 9.8, 1);
      sprite.center.set(.5, 0);
      sprite.renderOrder = 20;
      sprite.userData.hp = hp;
      sprite.userData.name = name;
      sprite.userData.maxHp = maxHp;
      sprite.userData.ally = ally;
      sprite.userData.boss = boss;
      return sprite;
    }

    function updateLabel(unit) {
      const sprite = unit.bar;
      if (!sprite || (sprite.userData.hp === unit.hp && sprite.userData.maxHp === unit.maxHp)) {
        renderDomLabel(unit);
        return;
      }
      sprite.userData.hp = unit.hp;
      sprite.userData.maxHp = unit.maxHp;
      if (sprite.visible) {
        sprite.material.map.dispose();
        sprite.material.map = labelTexture(sprite.userData.name, unit.hp, unit.maxHp, sprite.userData.ally,
          sprite.userData.boss);
        sprite.material.needsUpdate = true;
      }
      renderDomLabel(unit);
    }

    function renderDomLabel(unit) {
      if (!unit?.dom) return;
      const ratio = clamp(unit.hp / Math.max(1, unit.maxHp), 0, 1) * 100;
      unit.dom.innerHTML = `<b>${escapeText(unit.domName)}</b><span>${Math.max(0, unit.hp)}/${unit.maxHp}</span>` +
        `<i><s style="width:${ratio}%"></s></i>`;
      unit.dom.dataset.side = unit.ally ? 'ally' : 'enemy';
      unit.dom.dataset.boss = unit.boss ? 'true' : 'false';
      unit.dom.dataset.dead = unit.hp <= 0 ? 'true' : 'false';
    }

    function makeTroop(uid, career, meta = {}) {
      const group = new T.Group();
      let figure = null;
      try {
        figure = buildCreature('camp-resident', meta.clan ?? 'human', meta.leader === true);
      } catch {
        figure = null;
      }
      if (figure) {
        figure.traverse((child) => { if (child.isMesh) child.castShadow = true; });
        group.add(figure);
        if (career === 'warrior' || career === 'smith') {
          const blade = new T.Mesh(new T.BoxGeometry(.7, 8, .7), new T.MeshLambertMaterial({ color: 0xcfd6c8 }));
          blade.position.set(6.2, 11, 2);
          blade.rotation.z = -.28;
          group.add(blade);
        } else {
          const orb = new T.Mesh(new T.SphereGeometry(1.7, 10, 8), new T.MeshBasicMaterial({ color: 0xffca7a }));
          orb.position.set(6, 12, 2);
          group.add(orb);
        }
      } else {
        // WebGL 生命模型缺失时退回低多边形小人。
        const cloak = career === 'warrior' ? 0xb8674c : career === 'smith' ? 0x6e7f9a : 0xc9a35c;
        const body = new T.Mesh(new T.CylinderGeometry(3.2, 4.8, 9.6, 6),
          new T.MeshLambertMaterial({ color: cloak, flatShading: true }));
        body.position.y = 6.2;
        const head = new T.Mesh(new T.SphereGeometry(2.7, 10, 8),
          new T.MeshLambertMaterial({ color: 0xe8c9a0, flatShading: true }));
        head.position.y = 12.6;
        const hood = new T.Mesh(new T.ConeGeometry(3.2, 4.2, 7),
          new T.MeshLambertMaterial({ color: new T.Color(cloak).offsetHSL(0, -.05, .08), flatShading: true }));
        hood.position.y = 15.2;
        group.add(body, head, hood);
        if (career === 'warrior' || career === 'smith') {
          const sword = new T.Mesh(new T.BoxGeometry(.8, 7.2, .8), new T.MeshLambertMaterial({ color: 0xcfd6c8 }));
          sword.position.set(4.6, 8.4, .6);
          sword.rotation.z = -.32;
          group.add(sword);
        }
        group.traverse((child) => { if (child.isMesh) child.castShadow = true; });
      }
      const ring = new T.Mesh(new T.TorusGeometry(4.8, .4, 5, 24), new T.MeshBasicMaterial({
        color: 0xf0dcab, transparent: true, opacity: .85, depthWrite: false,
      }));
      ring.rotation.x = Math.PI / 2;
      ring.position.y = .5;
      group.add(ring);
      group.scale.setScalar(figure ? 1.12 : 1.45);
      group.rotation.y = Math.PI;
      group.userData.ring = ring;
      const bar = labelSprite(meta.name ?? '兵种', 10, 10, true);
      bar.position.y = figure ? 32 : 19.4;
      group.add(bar);
      return { group, bar, lift: 0, ring, faceOffset: 0 };
    }

    function makeGuardFallback(name, boss = false) {
      const group = new T.Group();
      const stone = new T.MeshLambertMaterial({ color: boss ? 0x68736f : 0x87908a, flatShading: true });
      const light = new T.MeshLambertMaterial({ color: boss ? 0x8b9387 : 0xb0b7a8, flatShading: true });
      const crack = new T.MeshBasicMaterial({ color: 0xffb469 });
      const body = new T.Mesh(new T.BoxGeometry(7.6, 10.5, 5.4), stone);
      body.position.y = 8.4;
      const chest = new T.Mesh(new T.BoxGeometry(4.4, 1.2, .4), crack);
      chest.position.set(0, 9.5, 2.85);
      chest.rotation.z = .45;
      const head = new T.Mesh(new T.BoxGeometry(5.2, 4.2, 4.2), light);
      head.position.y = 15.6;
      const eyeL = new T.Mesh(new T.BoxGeometry(1, .8, .4), crack);
      eyeL.position.set(-1.25, 16.2, 2.16);
      const eyeR = eyeL.clone();
      eyeR.position.x = 1.25;
      const armL = new T.Mesh(new T.BoxGeometry(2.5, 9.4, 3), stone);
      armL.position.set(-5.4, 9.2, 0);
      armL.rotation.z = .12;
      const armR = armL.clone();
      armR.position.x = 5.4;
      armR.rotation.z = -.12;
      const legL = new T.Mesh(new T.BoxGeometry(2.9, 6, 3.2), light);
      legL.position.set(-2.1, 3.1, 0);
      const legR = legL.clone();
      legR.position.x = 2.1;
      group.add(body, chest, head, eyeL, eyeR, armL, armR, legL, legR);
      if (boss) {
        const hornL = new T.Mesh(new T.ConeGeometry(1.1, 5, 5), light);
        hornL.position.set(-2.2, 19.2, 0);
        hornL.rotation.z = .3;
        const hornR = hornL.clone();
        hornR.position.x = 2.2;
        hornR.rotation.z = -.3;
        group.add(hornL, hornR);
      }
      group.scale.setScalar(boss ? 1.55 : 1.26);
      group.traverse((child) => { if (child.isMesh) child.castShadow = true; });
      const bar = labelSprite(name, 10, 10, false, boss);
      bar.position.y = boss ? 33 : 24;
      group.add(bar);
      return { group, bar, lift: 0 };
    }

    function makeTowerFallback(name) {
      const group = new T.Group();
      const stone = new T.MeshLambertMaterial({ color: 0x8c948b, flatShading: true });
      const light = new T.MeshLambertMaterial({ color: 0xb3b8a6, flatShading: true });
      const base = new T.Mesh(new T.CylinderGeometry(9.4, 12.2, 30, 8), stone);
      base.position.y = 15;
      const top = new T.Mesh(new T.CylinderGeometry(12.6, 12.6, 3.2, 8), light);
      top.position.y = 31.4;
      group.add(base, top);
      for (let index = 0; index < 8; index += 1) {
        const angle = index / 8 * Math.PI * 2;
        const merlon = new T.Mesh(new T.BoxGeometry(4.4, 4.2, 2.6), light);
        merlon.position.set(Math.sin(angle) * 11.2, 35, Math.cos(angle) * 11.2);
        merlon.rotation.y = angle;
        group.add(merlon);
      }
      const brazier = new T.Mesh(new T.SphereGeometry(2.4, 10, 8), new T.MeshBasicMaterial({ color: 0xffc36a }));
      brazier.position.y = 39.4;
      const lightOrb = new T.PointLight(0xffb45e, 1.5, 90);
      lightOrb.position.set(0, 42, 0);
      group.add(brazier, lightOrb);
      group.traverse((child) => { if (child.isMesh) child.castShadow = true; });
      group.userData.brazier = brazier;
      group.scale.setScalar(1.12);
      const bar = labelSprite(name, 10, 10, false);
      bar.position.y = 47;
      group.add(bar);
      return { group, bar, lift: 0 };
    }

    function creatureMesh(id, scale) {
      try {
        const figure = buildCreature(id, 'human', false);
        if (!figure) return null;
        figure.scale.setScalar(scale);
        figure.traverse((child) => { if (child.isMesh) child.castShadow = true; });
        return figure;
      } catch {
        return null;
      }
    }

    function makeGuard(name, boss = false, id = '') {
      if (boss) {
        const fallback = makeGuardFallback(name, true);
        fallback.faceOffset = -.8;
        return fallback;
      }
      const model = id === 'guard-2' ? 'hedgehog' : 'frog';
      // 守卫沿用主岛动物比例：原尺寸约等于半个成年人，不能压过人。
      const scale = model === 'hedgehog' ? .85 : 1;
      const figure = creatureMesh(model, scale);
      if (!figure) {
        const fallback = makeGuardFallback(name, false);
        fallback.faceOffset = -.8;
        return fallback;
      }
      const group = new T.Group();
      group.add(figure);
      group.rotation.y = -Math.PI / 2;
      const bar = labelSprite(name, 10, 10, false, boss);
      bar.position.y = id === 'guard-2' ? 23 : 21;
      group.add(bar);
      return { group, bar, lift: 0, faceOffset: -Math.PI / 2 };
    }

    function makePerch(name, id = '') {
      const mound = new T.Mesh(new T.CylinderGeometry(12, 16, 5, 8),
        new T.MeshLambertMaterial({ color: 0x74816b, flatShading: true }));
      mound.position.y = 2.5;
      mound.castShadow = mound.receiveShadow = true;
      const nest = new T.Mesh(new T.TorusGeometry(10.5, .9, 5, 22),
        new T.MeshLambertMaterial({ color: 0x8c744f }));
      nest.rotation.x = Math.PI / 2;
      nest.position.y = 5.2;
      const model = id === 'tower-2' ? 'pheasant' : 'egret';
      const figure = creatureMesh(model, 2.15);
      if (!figure) return makeTowerFallback(name);
      figure.position.y = 5;
      const group = new T.Group();
      group.add(mound, nest, figure);
      group.rotation.y = -Math.PI / 2;
      const bar = labelSprite(name, 10, 10, false);
      bar.position.y = id === 'tower-2' ? 44 : 56;
      group.add(bar);
      return { group, bar, lift: 0, faceOffset: -Math.PI / 2 };
    }

    function makeScenery() {
      const group = new T.Group();
      const trunk = new T.MeshLambertMaterial({ color: 0x6d5a42, flatShading: true });
      const leaf = new T.MeshLambertMaterial({ color: 0x54754c, flatShading: true });
      const rock = new T.MeshLambertMaterial({ color: 0xa6a696, flatShading: true });
      [[-108, -58, 4], [-88, 18, 3], [96, -18, 3.6], [84, 92, 2.8], [-46, 104, 3.2], [30, 120, 2.6]]
        .forEach(([x, z, size], index) => {
          const stone = new T.Mesh(new T.IcosahedronGeometry(size, 0), rock);
          stone.position.set(x, ground(x, z) + size * .38, z);
          stone.scale.set(1, .55 + index % 3 * .1, .82);
          stone.rotation.y = index * 1.3;
          stone.castShadow = stone.receiveShadow = true;
          group.add(stone);
        });
      [[-128, -118, 2.1], [-108, 118, 1.9], [118, 108, 2], [126, -92, 1.8], [-120, 42, 1.7], [122, 36, 1.9],
        [-64, -138, 1.6], [72, -132, 1.8], [-74, -48, 1.9], [62, -58, 1.85], [-58, 38, 1.7]]
        .forEach(([x, z, scale], index) => {
        const tree = new T.Group();
        const y = ground(x, z);
        const stem = new T.Mesh(new T.CylinderGeometry(1.2, 1.7, 8, 5), trunk);
        stem.position.y = 4;
        const crown = new T.Mesh(new T.ConeGeometry(6.4, 15, 6), leaf);
        crown.position.y = 13;
        const crown2 = new T.Mesh(new T.ConeGeometry(4.8, 11, 6), leaf);
        crown2.position.y = 18.5;
        tree.add(stem, crown, crown2);
        tree.position.set(x, y, z);
        tree.scale.setScalar(scale);
        tree.rotation.y = index * .7;
        tree.traverse((child) => { if (child.isMesh) child.castShadow = true; });
        group.add(tree);
      });
      return group;
    }
    world.add(makeScenery());

    // 一小片浅水，和主岛上的池塘保持同一套配色。
    const pond = new T.Group();
    const pondShore = new T.Mesh(new T.CircleGeometry(18, 30), new T.MeshLambertMaterial({ color: 0xa5966f }));
    const pondWater = new T.Mesh(new T.CircleGeometry(15, 30), new T.MeshLambertMaterial({ color: 0x7aa5a1 }));
    pondShore.rotation.x = pondWater.rotation.x = -Math.PI / 2;
    pondShore.position.set(72, ground(72, 62) + .35, 62);
    pondWater.position.set(72, ground(72, 62) + .5, 62);
    pond.add(pondShore, pondWater);
    world.add(pond);

    // 敌方营寨：一圈矮墙和中央符文，让塔与守卫看起来守着一个基地。
    function makeFort() {
      const group = new T.Group();
      const stone = new T.MeshLambertMaterial({ color: 0x7d857c, flatShading: true });
      const dark = new T.MeshLambertMaterial({ color: 0x626b64, flatShading: true });
      [[-82, -112, -.35], [-42, -130, -.15], [0, -136, 0], [42, -130, .15], [82, -112, .35],
        [-116, -62, -.8], [116, -62, .8]].forEach(([x, z, turn]) => {
        const wall = new T.Mesh(new T.BoxGeometry(32, 18, 9), stone);
        wall.position.set(x, ground(x, z) + 9, z);
        wall.rotation.y = turn;
        wall.castShadow = true;
        wall.receiveShadow = true;
        group.add(wall);
      });
      const altar = new T.Mesh(new T.CylinderGeometry(14, 17, 6, 8), dark);
      altar.position.set(0, ground(0, -52) + 3, -52);
      const rune = new T.Mesh(new T.RingGeometry(8, 11, 28), new T.MeshBasicMaterial({
        color: 0xffc36a, transparent: true, opacity: .7, side: T.DoubleSide, depthWrite: false,
      }));
      rune.rotation.x = -Math.PI / 2;
      rune.position.set(0, ground(0, -52) + 6.4, -52);
      const crystal = new T.Mesh(new T.ConeGeometry(3, 10, 5), new T.MeshBasicMaterial({ color: 0xffca7a }));
      crystal.position.set(0, ground(0, -52) + 11, -52);
      group.add(altar, rune, crystal);
      group.traverse((child) => { if (child.isMesh) { child.castShadow = true; child.receiveShadow = true; } });
      return group;
    }
    world.add(makeFort());

    function ensureUnit(key, kind, data) {
      let unit = units.get(key);
      if (unit) return unit;
      const meta = troopNames[data.uid];
      if (kind === 'troop') unit = makeTroop(data.uid, data.career, meta ?? { name: '兵种' });
      else if (kind === 'tower') unit = makePerch(data.name ?? '哨兽', data.id);
      else unit = makeGuard(data.name ?? '雾兽', data.kind === 'boss', data.id);
      unit.key = key;
      unit.kind = kind;
      unit.hp = data.hp;
      unit.maxHp = data.maxHp;
      unit.tx = data.x;
      unit.tz = data.y;
      unit.ally = kind === 'troop';
      unit.boss = kind === 'guard' && data.kind === 'boss';
      unit.domName = kind === 'troop' ? (meta?.name ?? '兵种') : (data.name ?? '雾兽');
      unit.faceOffset = unit.faceOffset ?? 0;
      unit.baseScale = unit.group.scale.x;
      unit.bar.visible = false;
      const dom = document.createElement('span');
      dom.className = 'expedition-raid-label';
      unit.dom = dom;
      labelLayer.append(dom);
      renderDomLabel(unit);
      scenes.addUnit(unit);
      units.set(key, unit);
      return unit;
    }

    const scenes = {
      addUnit(unit) {
        world.add(unit.group);
        // 沙盘 ×3，但人物保持原尺寸：单位组反向缩放 1/3，位置仍随沙盘放大。
        unit.group.scale.setScalar((unit.baseScale ?? 1) / WORLD_SCALE);
        const spot = { x: mapX(unit.tx), z: mapZ(unit.tz) };
        unit.group.position.set(spot.x, ground(spot.x, spot.z), spot.z);
        unit.px = unit.group.position.x;
        unit.pz = unit.group.position.z;
        unit.py = unit.group.position.y;
        if (mode === 'deploy' && unit.kind === 'troop' && !unit.deployed) unit.group.visible = false;
      },
    };

    function placeUnit(unit, x, y, immediate = false) {
      unit.tx = x;
      unit.tz = y;
      const worldX = mapX(x);
      const worldZ = mapZ(y);
      if (immediate) {
        const gy = ground(worldX, worldZ);
        unit.group.position.set(worldX, gy, worldZ);
        unit.px = worldX;
        unit.pz = worldZ;
        unit.py = gy;
        unit.group.rotation.z = 0;
        return;
      }
      unit.group.visible = true;
    }

    function revive(unit) {
      unit.dead = 0;
      unit.lunge = null;
      unit.hurt = null;
      unit.group.rotation.z = 0;
      unit.group.visible = true;
      unit.group.scale.setScalar((unit.baseScale ?? 1) / WORLD_SCALE);
      if (unit.bar) unit.bar.visible = false;
    }

    function sync(raid, names = troopNames) {
      if (!raid) return;
      troopNames = names;
      const seen = new Set();
      for (const troop of raid.troops) {
        const key = `a:${troop.uid}`;
        seen.add(key);
        const unit = ensureUnit(key, 'troop', { ...troop, uid: troop.uid, career: troop.career, hp: troop.hp,
          maxHp: troop.maxHp, x: troop.x, y: troop.y });
        unit.deployed = troop.deployed;
        unit.hp = troop.hp;
        unit.maxHp = troop.maxHp;
        if (troop.hp > 0) revive(unit);
        updateLabel(unit);
        if (mode === 'deploy') unit.group.visible = Boolean(troop.deployed);
        if (troop.deployed) placeUnit(unit, troop.x, troop.y, true);
      }
      for (const enemy of raid.enemies) {
        const key = `e:${enemy.id}`;
        seen.add(key);
        const unit = ensureUnit(key, enemy.kind === 'tower' ? 'tower' : 'guard', enemy);
        unit.hp = enemy.hp;
        unit.maxHp = enemy.maxHp;
        if (enemy.hp > 0) revive(unit);
        unit.group.visible = enemy.hp > 0;
        updateLabel(unit);
        placeUnit(unit, enemy.x, enemy.y, true);
      }
      for (const [key, unit] of units) {
        if (seen.has(key)) continue;
        world.remove(unit.group);
        unit.dom?.remove();
        units.delete(key);
      }
      if (mode === 'deploy') {
        for (const troop of raid.troops) {
          const unit = units.get(`a:${troop.uid}`);
          if (unit) unit.group.visible = Boolean(troop.deployed);
        }
      }
      applySelection();
    }

    function applySelection() {
      for (const [key, unit] of units) {
        if (unit.kind !== 'troop' || !unit.ring) continue;
        unit.ring.visible = key === `a:${selectedUid}`;
      }
    }

    function setMode(next) {
      mode = next;
      zone.visible = next === 'deploy';
      if (next === 'deploy') {
        for (const [key, unit] of units) {
          if (unit.kind === 'troop') unit.group.visible = Boolean(unit.deployed);
          else unit.group.visible = true;
        }
      }
      applySelection();
    }

    function setTheme() {
      // 战场统一沿用主岛晴天光照，不再按区域换滤镜。
    }

    function setSelected(uid) {
      selectedUid = uid;
      applySelection();
    }

    function applyFrame(frame) {
      if (!frame) return;
      for (const troop of frame.troops) {
        const unit = units.get(`a:${troop.uid}`);
        if (!unit) continue;
        unit.group.visible = true;
        unit.tx = troop.x;
        unit.tz = troop.y;
        unit.hp = troop.hp;
        if (troop.hp > 0) revive(unit);
        updateLabel(unit);
        if (troop.hp <= 0 && !unit.dead) unit.dead = .001;
      }
      for (const enemy of frame.enemies) {
        const unit = units.get(`e:${enemy.id}`);
        if (!unit) continue;
        unit.tx = enemy.x;
        unit.tz = enemy.y;
        unit.hp = enemy.hp;
        if (enemy.hp > 0) revive(unit);
        updateLabel(unit);
        if (enemy.hp <= 0 && !unit.dead) unit.dead = .001;
      }
    }

    function spriteText(text, color) {
      const canvas = document.createElement('canvas');
      canvas.width = 192;
      canvas.height = 64;
      const ink = canvas.getContext('2d');
      const size = Math.min(40, Math.floor(172 / Math.max(1, text.length)));
      ink.font = `bold ${size}px "Noto Sans SC", "Microsoft YaHei", sans-serif`;
      ink.textAlign = 'center';
      ink.textBaseline = 'middle';
      ink.lineWidth = 6;
      ink.strokeStyle = 'rgba(4,10,14,.85)';
      ink.strokeText(text, 96, 32);
      ink.fillStyle = color;
      ink.fillText(text, 96, 32);
      const texture = new T.CanvasTexture(canvas);
      const sprite = new T.Sprite(new T.SpriteMaterial({ map: texture, transparent: true, depthTest: false }));
      sprite.scale.set(20, 6.7, 1);
      return sprite;
    }

    function burst(position, color = 0xffca7a) {
      const ring = new T.Mesh(new T.RingGeometry(1.4, 2.4, 24), new T.MeshBasicMaterial({
        color, transparent: true, depthWrite: false, side: T.DoubleSide,
      }));
      ring.position.copy(position).multiplyScalar(WORLD_SCALE);
      ring.rotation.x = -Math.PI / 2;
      ring.scale.setScalar(.6);
      scene.add(ring);
      effects.push({ kind: 'burst', ring, t: 0, duration: .36 });
    }

    function spawnShot(event) {
      const from = units.get(event.from);
      const to = units.get(event.to);
      if (!from || !to) return;
      const start = from.group.position.clone().multiplyScalar(WORLD_SCALE);
      start.y += from.lift + 9;
      const end = to.group.position.clone().multiplyScalar(WORLD_SCALE);
      end.y += to.lift + 9;
      const ball = new T.Mesh(new T.SphereGeometry(1.15, 8, 6), new T.MeshBasicMaterial({
        color: event.side === 'enemy' ? 0xff8a63 : 0xffd08a,
      }));
      ball.position.copy(start);
      scene.add(ball);
      effects.push({ kind: 'shot', mesh: ball, start, end, t: 0, duration: .34, event });
    }

    function spawnFloat(position, text, ally, color) {
      const sprite = spriteText(text, color ?? (ally ? '#ffb08a' : '#ffe0a8'));
      sprite.position.copy(position).multiplyScalar(WORLD_SCALE);
      sprite.position.y += 14;
      scene.add(sprite);
      effects.push({ kind: 'float', sprite, t: 0, duration: .85 });
    }

    function playEvents(events = []) {
      for (const event of events) {
        if (event.type === 'death') {
          const unit = units.get(event.from);
          if (unit) {
            unit.dead = unit.dead || .001;
            const at = unit.group.position.clone();
            at.y += unit.lift + 6;
            burst(at, 0xd9c9a8);
          }
          continue;
        }
        if (event.type !== 'shot' && event.type !== 'melee') continue;
        const target = units.get(event.to);
        if (!target) continue;
        const attacker = units.get(event.from);
        let dx = 0;
        let dz = 0;
        if (attacker) {
          dx = target.group.position.x - attacker.group.position.x;
          dz = target.group.position.z - attacker.group.position.z;
          const length = Math.hypot(dx, dz) || 1;
          dx /= length;
          dz /= length;
          const yaw = Math.atan2(dx, dz) + attacker.faceOffset;
          attacker.group.rotation.y = yaw;
        }
        if (event.type === 'shot') {
          if (attacker && attacker.kind === 'tower') {
            const muzzle = attacker.group.position.clone();
            muzzle.y += 16;
            burst(muzzle, 0xffe3a8);
          }
          spawnShot(event);
        } else {
          // 近战：出手者向前突进，受击者后仰一下。
          if (attacker) attacker.lunge = { t: 0, duration: .26, power: 2.6, dx, dz };
          target.hurt = { t: 0, duration: .3, power: 1.5, dx: -dx, dz: -dz };
          const at = target.group.position.clone();
          at.y += target.lift + 7;
          burst(at, event.side === 'enemy' ? 0xff9a72 : 0xffd89a);
        }
        if (event.damage) {
          const at = target.group.position.clone();
          const text = event.blocked ? `格挡 -${event.damage}`
            : event.armorBreak ? `破甲 -${event.damage}` : `-${event.damage}`;
          const color = event.blocked ? '#cfe6ff' : event.armorBreak ? '#ffcf8a' : undefined;
          spawnFloat(at, text, event.side === 'enemy', color);
        }
      }
    }

    function stepEffects(dt) {
      for (const effect of effects) {
        effect.t += dt;
        const progress = Math.min(1, effect.t / effect.duration);
        if (effect.kind === 'shot') {
          const point = new T.Vector3().lerpVectors(effect.start, effect.end, progress);
          point.y += Math.sin(progress * Math.PI) * 14;
          effect.mesh.position.copy(point);
          if (progress >= 1) {
            burst(effect.end);
            scene.remove(effect.mesh);
            effect.mesh.geometry.dispose();
            effect.mesh.material.dispose();
            effect.done = true;
          }
        } else if (effect.kind === 'burst') {
          effect.ring.scale.setScalar(.7 + progress * 2.4);
          effect.ring.material.opacity = 1 - progress;
          if (progress >= 1) {
            scene.remove(effect.ring);
            effect.ring.geometry.dispose();
            effect.ring.material.dispose();
            effect.done = true;
          }
        } else if (effect.kind === 'float') {
          effect.sprite.position.y += dt * 16;
          effect.sprite.material.opacity = 1 - progress;
          if (progress >= 1) {
            scene.remove(effect.sprite);
            effect.sprite.material.map.dispose();
            effect.sprite.material.dispose();
            effect.done = true;
          }
        }
      }
      for (let index = effects.length - 1; index >= 0; index -= 1) if (effects[index].done) effects.splice(index, 1);
    }

    const projected = new T.Vector3();
    function updateDomLabels() {
      for (const unit of units.values()) {
        if (!unit.dom) continue;
        const visible = unit.group.visible && !unit.dead;
        unit.dom.style.display = visible ? '' : 'none';
        if (!visible) continue;
        unit.group.getWorldPosition(projected);
        projected.y += (unit.bar?.position.y ?? 20) * unit.baseScale;
        projected.project(camera);
        if (projected.z < -1 || projected.z > 1) { unit.dom.style.display = 'none'; continue; }
        const x = (projected.x + 1) / 2 * rect.width;
        const y = (1 - projected.y) / 2 * rect.height;
        if (x < 4 || x > rect.width - 4 || y < 2 || y > rect.height + 12) {
          unit.dom.style.display = 'none';
          continue;
        }
        unit.dom.style.transform = `translate(-50%, -100%) translate(${x}px, ${y}px)`;
      }
    }

    function frame(now) {
      frameId = 0;
      if (!alive) return;
      if (!rect.width || !rect.height) { resize(); return; }
      const dt = last ? Math.min(.05, (now - last) / 1000) : .016;
      last = now;
      if (!paused) {
        time += dt;
        stepEffects(dt);
        for (const unit of units.values()) {
          const wx = mapX(unit.tx);
          const wz = mapZ(unit.tz);
          const gy = ground(wx, wz);
          const speed = unit.kind === 'troop' ? 6 : 4;
          if (!Number.isFinite(unit.px)) { unit.px = wx; unit.pz = wz; unit.py = gy; }
          const dx = wx - unit.px;
          const dz = wz - unit.pz;
          if ((unit.kind === 'troop' || unit.kind === 'guard') && Math.hypot(dx, dz) > .6) {
            const yaw = Math.atan2(dx, dz) + unit.faceOffset;
            const delta = Math.atan2(Math.sin(yaw - unit.group.rotation.y), Math.cos(yaw - unit.group.rotation.y));
            unit.group.rotation.y += delta * Math.min(1, dt * 9);
          }
          unit.px += dx * Math.min(1, dt * speed);
          unit.pz += dz * Math.min(1, dt * speed);
          const bob = unit.kind === 'troop' ? Math.sin(time * 5 + (unit.key.length * 1.7)) * .45 : 0;
          unit.py += (gy + bob - unit.py) * Math.min(1, dt * 8);
          // 打斗位移只叠加在表现层：突进/后仰不会改规则坐标。
          let ox = 0;
          let oz = 0;
          let oy = 0;
          if (unit.lunge) {
            unit.lunge.t += dt;
            const progress = unit.lunge.t / unit.lunge.duration;
            if (progress >= 1) unit.lunge = null;
            else {
              const push = Math.sin(progress * Math.PI) * unit.lunge.power;
              ox += unit.lunge.dx * push;
              oz += unit.lunge.dz * push;
            }
          }
          if (unit.hurt) {
            unit.hurt.t += dt;
            const progress = unit.hurt.t / unit.hurt.duration;
            if (progress >= 1) unit.hurt = null;
            else {
              const push = Math.sin(progress * Math.PI) * unit.hurt.power;
              ox += unit.hurt.dx * push;
              oz += unit.hurt.dz * push;
            }
          }
          if (unit.dead) {
            unit.dead += dt;
            // 先侧倒，再下沉并缩小。
            const fall = Math.min(1, unit.dead / .5);
            unit.group.rotation.z = -fall * Math.PI / 2;
            oy = -Math.max(0, unit.dead - .55) * 9;
            if (unit.dead > .45) {
              unit.group.scale.setScalar((unit.baseScale ?? 1) / WORLD_SCALE * Math.max(.25, 1 - (unit.dead - .45) * 1.1));
            }
            unit.bar.visible = false;
            if (unit.dead > 1.05) unit.group.visible = false;
          }
          unit.group.position.set(unit.px + ox, unit.py + oy, unit.pz + oz);
          if (unit.kind === 'tower' && unit.group.userData.brazier) {
            unit.group.userData.brazier.scale.setScalar(1 + Math.sin(time * 7) * .08);
          }
        }
        clouds.position.y = -104 + Math.sin(time * .5) * 2;
      }
      updateDomLabels();
      renderer.render(scene, camera);
      requestFrame();
    }

    function requestFrame() {
      if (!alive || frameId || document.hidden) return;
      frameId = requestAnimationFrame(frame);
    }

    function resize() {
      rect = host.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      camera.aspect = rect.width / rect.height;
      camera.updateProjectionMatrix();
      renderer.setSize(rect.width, rect.height, false);
      placeCamera();
    }

    function attach(nextHost) {
      if (!nextHost || nextHost === host) return;
      observer?.disconnect();
      host = nextHost;
      host.append(renderer.domElement);
      host.append(labelLayer);
      observer = new ResizeObserver(resize);
      observer.observe(host);
      resize();
    }

    const raycaster = new T.Raycaster();
    const pointer = new T.Vector2();
    const plane = new T.Plane(new T.Vector3(0, 1, 0), 0);
    const hit = new T.Vector3();
    function pick(client) {
      const bounds = host.getBoundingClientRect();
      pointer.set((client.x - bounds.left) * 2 / bounds.width - 1, 1 - (client.y - bounds.top) * 2 / bounds.height);
      raycaster.setFromCamera(pointer, camera);
      const surface = raycaster.intersectObjects(terrain.surface, false)[0];
      let point = surface?.point;
      if (!point) {
        plane.constant = 0;
        point = raycaster.ray.intersectPlane(plane, hit);
      }
      if (!point) return null;
      const localX = point.x / WORLD_SCALE;
      const localZ = point.z / WORLD_SCALE;
      return { x: round1(clamp(localX / scaleX + 50, 4, 96)), y: round1(clamp(localZ / scaleZ + 50, 4, 96)) };
    }

    const pointers = new Map();
    let gesture = null;
    const pinchDistance = () => {
      const [a, b] = [...pointers.values()];
      return Math.max(20, Math.hypot(a.x - b.x, a.y - b.y));
    };
    renderer.domElement.addEventListener('pointerdown', (event) => {
      pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
      renderer.domElement.setPointerCapture?.(event.pointerId);
      if (pointers.size === 1) {
        gesture = { mode: 'pan', x: event.clientX, y: event.clientY, moved: 0 };
      } else if (pointers.size === 2) {
        gesture = { mode: 'pinch', distance: pinchDistance(), zoom: view.zoom, moved: 99 };
      }
    });
    renderer.domElement.addEventListener('pointermove', (event) => {
      if (!pointers.has(event.pointerId)) return;
      pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
      if (pointers.size >= 2 && gesture?.mode === 'pinch') {
        view.zoom = clamp(gesture.zoom * gesture.distance / pinchDistance(), ZOOM_MIN, ZOOM_MAX);
        placeCamera();
        return;
      }
      if (gesture?.mode !== 'pan' || pointers.size !== 1) return;
      const dx = event.clientX - gesture.x;
      const dy = event.clientY - gesture.y;
      gesture.moved = Math.max(gesture.moved, Math.abs(dx) + Math.abs(dy));
      if (gesture.moved < 5) return;
      const scale = 2 * Math.tan(camera.fov * Math.PI / 360) * viewRadius;
      view.panX = clamp(view.panX - dx * scale * camera.aspect / Math.max(1, rect.width), -220, 220);
      view.panZ = clamp(view.panZ - dy * scale / Math.max(1, rect.height), -220, 220);
      gesture.x = event.clientX;
      gesture.y = event.clientY;
      placeCamera();
    });
    renderer.domElement.addEventListener('pointerup', (event) => {
      const wasTap = gesture?.mode === 'pan' && gesture.moved < 6;
      pointers.delete(event.pointerId);
      if (!pointers.size) {
        const tap = wasTap && mode === 'deploy';
        gesture = null;
        if (tap) {
          const point = pick({ x: event.clientX, y: event.clientY });
          if (point) onPick?.(point);
        }
      } else if (pointers.size === 1) {
        const [only] = [...pointers.values()];
        gesture = { mode: 'pan', x: only.x, y: only.y, moved: 99 };
      }
    });
    renderer.domElement.addEventListener('pointercancel', (event) => {
      pointers.delete(event.pointerId);
      if (!pointers.size) gesture = null;
    });
    renderer.domElement.addEventListener('wheel', (event) => {
      event.preventDefault();
      view.zoom = clamp(view.zoom * (1 - event.deltaY * .0012), ZOOM_MIN, ZOOM_MAX);
      placeCamera();
    }, { passive: false });

    observer = new ResizeObserver(resize);
    observer.observe(host);
    placeCamera();
    resize();
    requestFrame();
    setTheme(theme);

    return {
      attach,
      sync,
      setMode,
      setTheme,
      setSelected,
      applyFrame,
      playEvents,
      setPaused(value) { paused = Boolean(value); requestFrame(); },
      zoomBy(factor) {
        view.zoom = clamp(view.zoom * factor, ZOOM_MIN, ZOOM_MAX);
        placeCamera();
      },
      get host() { return host; },
      dispose() {
        alive = false;
        cancelAnimationFrame(frameId);
        observer?.disconnect();
        renderer.domElement.remove();
        labelLayer.remove();
        scene.traverse((child) => {
          if (child.userData?.sharedAsset) return;
          if (child.isMesh || child.isSprite || child.isLine) {
            child.geometry?.dispose?.();
            if (child.material?.map) child.material.map.dispose();
            child.material?.dispose?.();
          }
        });
        terrain.dispose?.();
        life?.destroy?.();
        cloudTexture.dispose();
        shadowTexture.dispose();
        renderer.dispose();
      },
    };
  }

  const FrontierRaid3D = { create };
  if (typeof window !== 'undefined') window.FrontierRaid3D = FrontierRaid3D;
  if (typeof module !== 'undefined' && module.exports) module.exports = FrontierRaid3D;
})();
