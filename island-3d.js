(() => {
  'use strict';

  const center = { x: 500, y: 295 };
  const groundScale = .56;
  const fov = 36;
  const surfaceClearance = 24;
  const milestoneDuration = 900;
  const milestoneColors = {
    start: 0xb7e8e6,
    success: 0xffda86,
    warn: 0xffae86,
  };
  const home = Object.freeze({ angle: .28, pitch: .67, zoom: 1, focus: null, pan: null });
  const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
  const worldX = (x) => x - center.x;
  const worldZ = (y) => (y - center.y) / groundScale;
  const islandPoint = ({ x, z }) => ({ x: x + center.x, y: z * groundScale + center.y });

  function cameraPose(view, patches, width, height) {
    const left = Math.min(...patches.map(({ x, rx }) => x - rx));
    const right = Math.max(...patches.map(({ x, rx }) => x + rx));
    const top = Math.min(...patches.map(({ y, ry }) => y - ry));
    const bottom = Math.max(...patches.map(({ y, ry }) => y + ry));
    let defaultFocus = { x: (left + right) / 2, y: (top + bottom) / 2 };
    let extent = Math.max(right - left + 52, (bottom - top) / groundScale + 48, 536);
    if (patches.every(({ shape }) => shape === 'square')) {
      const sin = Math.sin(view.angle);
      const cos = Math.cos(view.angle);
      const projected = patches.flatMap(({ x, y, rx, ry }) => [
        [x - rx, y - ry], [x + rx, y - ry], [x + rx, y + ry], [x - rx, y + ry],
      ]).map(([x, y]) => ({ across: worldX(x) * cos - worldZ(y) * sin, along: worldX(x) * sin + worldZ(y) * cos }));
      const across = projected.map((corner) => corner.across);
      const along = projected.map((corner) => corner.along);
      const minX = Math.min(...across);
      const maxX = Math.max(...across);
      const minZ = Math.min(...along);
      const maxZ = Math.max(...along);
      const x = (minX + maxX) / 2;
      const z = (minZ + maxZ) / 2;
      defaultFocus = islandPoint({ x: x * cos + z * sin, z: z * cos - x * sin });
      extent = Math.max(extent, maxX - minX + 64, (maxZ - minZ) * Math.sin(view.pitch) + 72);
    }
    const focus = view.focus ?? defaultFocus;
    const coverage = Math.min(width * .85, height * .98, 680);
    const distance = extent * height / (2 * Math.tan(fov * Math.PI / 360) * Math.max(1, coverage) * view.zoom);
    const radius = distance * Math.cos(view.pitch);
    const rise = distance * Math.sin(view.pitch);
    const target = {
      x: worldX(focus.x) + (view.pan?.x ?? 0),
      y: Math.max(view.focus ? -12 : -61, surfaceClearance - rise),
      z: worldZ(focus.y) + (view.pan?.z ?? 0),
    };
    return {
      target,
      position: {
        x: target.x + radius * Math.sin(view.angle),
        y: target.y + rise,
        z: target.z + radius * Math.cos(view.angle),
      },
    };
  }

  function create({ scene: host, layer, onFrame, onLoss }) {
    const T = window.THREE;
    if (!T || !window.IslandTerrain3D || !window.IslandLife3D) return null;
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
    renderer.domElement.className = 'island-three-canvas';
    renderer.domElement.setAttribute('aria-hidden', 'true');
    layer.append(renderer.domElement);
    host.dataset.renderer = 'three';

    const scene = new T.Scene();
    const camera = new T.PerspectiveCamera(fov, 1, 3, 18000);
    const ray = new T.Raycaster();
    const pointer = new T.Vector2();
    const cast = new T.Vector3();
    const plane = new T.Plane(new T.Vector3(0, 1, 0), 0);
    const anchorPlane = plane.clone();
    const terrain = window.IslandTerrain3D.create(T);
    const life = window.IslandLife3D.create(T, terrain.heightAt, terrain.waterAt, terrain.waterDepthAt);
    const ambient = new T.HemisphereLight(0xf4faf0, 0x8f7b61, 1.83);
    const sun = new T.DirectionalLight(0xffe5b3, 2.18);
    sun.position.set(-360, 550, -285);
    sun.castShadow = true;
    sun.shadow.mapSize.set(1024, 1024);
    Object.assign(sun.shadow.camera, { left: -610, right: 610, top: 610, bottom: -610, near: 15, far: 1670 });
    sun.shadow.normalBias = 1.5;
    scene.add(ambient, sun, terrain.group, life.group);

    // World-space precipitation: unlike the DOM fallback, it turns with the island.
    const weatherGroup = new T.Group();
    weatherGroup.name = 'island-weather';
    const weatherGeometry = new T.BufferGeometry();
    const weatherPositions = new Float32Array(120 * 3);
    const weatherSeeds = new Float32Array(120 * 3);
    for (let index = 0; index < 120; index += 1) {
      const base = index * 3;
      weatherSeeds[base] = (Math.random() - .5) * 760;
      weatherSeeds[base + 1] = Math.random() * 290;
      weatherSeeds[base + 2] = (Math.random() - .5) * 760;
    }
    weatherGeometry.setAttribute('position', new T.BufferAttribute(weatherPositions, 3));
    const weatherMaterial = new T.PointsMaterial({ color: 0xeaf6ff, size: 3.4, transparent: true, opacity: .72, depthWrite: false, sizeAttenuation: true });
    const precipitation = new T.Points(weatherGeometry, weatherMaterial);
    weatherGroup.add(precipitation);
    scene.add(weatherGroup);

    // The island casts onto a soft floating shadow below the cutaway.
    const shadowCanvas = document.createElement('canvas');
    shadowCanvas.width = shadowCanvas.height = 128;
    const ink = shadowCanvas.getContext('2d');
    const shade = ink.createRadialGradient(64, 64, 2, 64, 64, 64);
    shade.addColorStop(0, 'rgba(38,57,42,.25)');
    shade.addColorStop(.49, 'rgba(38,57,42,.14)');
    shade.addColorStop(1, 'rgba(38,57,42,0)');
    ink.fillStyle = shade;
    ink.fillRect(0, 0, 128, 128);
    const texture = new T.CanvasTexture(shadowCanvas);
    const shadow = new T.Mesh(new T.PlaneGeometry(1, 1), new T.MeshBasicMaterial({
      map: texture, transparent: true, depthWrite: false,
    }));
    shadow.position.set(35, -209, 24);
    shadow.rotation.x = -Math.PI / 2;
    shadow.scale.set(760, 670, 1);
    scene.add(shadow);

    const ring = new T.Mesh(new T.RingGeometry(10, 12, 40), new T.MeshBasicMaterial({
      color: 0xf7edb6, transparent: true, depthWrite: false, side: T.DoubleSide,
    }));
    ring.rotation.x = -Math.PI / 2;
    ring.visible = false;
    scene.add(ring);

    const milestone = new T.Group();
    milestone.name = 'island-milestone';
    milestone.visible = false;
    const milestoneGeometry = new T.RingGeometry(11, 14, 48);
    const milestoneBands = [0xffda86, 0xfff6d4].map((color) => {
      const band = new T.Mesh(milestoneGeometry, new T.MeshBasicMaterial({
        color, transparent: true, depthWrite: false, side: T.DoubleSide, toneMapped: false,
      }));
      band.rotation.x = -Math.PI / 2;
      milestone.add(band);
      return band;
    });
    milestoneBands[1].position.y = .12;
    scene.add(milestone);

    let view = { ...home };
    let rect = host.getBoundingClientRect();
    let patches = [];
    let patchKey = '';
    let poses = new Map();
    let frameId = 0;
    let lastFrame = 0;
    let animationTime = 0;
    let effectAt = -Infinity;
    let milestoneAt = -Infinity;
    let paused = false;
    let dead = false;
    let dirty = true;
    let worldWeather = { id: 'clear', wind: 24 };
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

    function applyPose(pose) {
      camera.position.copy(pose.position);
      camera.lookAt(pose.target.x, pose.target.y, pose.target.z);
      camera.updateMatrixWorld();
    }

    function rayFromClient(client, within = false) {
      const bounds = host.getBoundingClientRect();
      pointer.set((client.x - bounds.left) * 2 / bounds.width - 1, 1 - (client.y - bounds.top) * 2 / bounds.height);
      if (!Number.isFinite(pointer.x) || !Number.isFinite(pointer.y)) return false;
      if (within && (Math.abs(pointer.x) > 1 || Math.abs(pointer.y) > 1)) return false;
      ray.setFromCamera(pointer, camera);
      return true;
    }

    function cameraUpdate(anchor, client) {
      if (!patches.length || !rect.width || !rect.height) return;
      const pose = cameraPose(view, patches, rect.width, rect.height);
      camera.aspect = rect.width / rect.height;
      camera.updateProjectionMatrix();
      applyPose(pose);
      if (anchor && client && rayFromClient(client)) {
        anchorPlane.constant = -anchor.y;
        if (ray.ray.intersectPlane(anchorPlane, cast) && cast.distanceTo(camera.position) < 4 * camera.position.distanceTo(pose.target)) {
          // Translating both ends of the orbit leaves the view direction intact.
          view.pan = { x: (view.pan?.x ?? 0) + anchor.x - cast.x, z: (view.pan?.z ?? 0) + anchor.z - cast.z };
          applyPose(cameraPose(view, patches, rect.width, rect.height));
        }
      }
      host.dataset.worldAngle = String(view.angle);
      host.dataset.worldPitch = String(view.pitch);
      host.dataset.worldZoom = String(view.zoom);
      dirty = true;
      requestFrame();
    }

    function setView(next, { anchor, client } = {}) {
      view = {
        ...view, ...next,
        angle: Math.atan2(Math.sin(next.angle ?? view.angle), Math.cos(next.angle ?? view.angle)),
        pitch: clamp(next.pitch ?? view.pitch, .16, 1.43),
        zoom: clamp(next.zoom ?? view.zoom, .62, 2.65),
      };
      cameraUpdate(anchor, client);
    }

    function zoomAnchor(client) {
      if (!patches.length || !rayFromClient(client, true)) return null;
      const hit = ray.intersectObjects([...terrain.surface, ...terrain.walls], false)[0];
      if (hit) return hit.point;
      const { target } = cameraPose(view, patches, rect.width, rect.height);
      const distance = camera.position.distanceTo(target);
      if (!ray.ray.intersectPlane(plane, cast) || cast.distanceTo(camera.position) > 2 * distance) {
        ray.ray.at(distance, cast);
      }
      return cast.clone();
    }

    function resize() {
      rect = host.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      renderer.setSize(rect.width, rect.height, false);
      cameraUpdate();
    }

    function projectWorld(x, y, z) {
      cast.set(x, y, z).project(camera);
      return {
        x: (cast.x + 1) * rect.width / 2, y: (1 - cast.y) * rect.height / 2, depth: cast.z,
        visible: cast.z > -1 && cast.z < 1 && Math.abs(cast.x) <= 1 && Math.abs(cast.y) <= 1,
      };
    }

    function projectLocal(point, lift = 0) {
      const x = worldX(point.x);
      const z = worldZ(point.y);
      return projectWorld(x, terrain.heightAt(x, z) + lift, z);
    }

    function project(point, lift = 0) {
      const projected = projectLocal(point, lift);
      const bounds = host.getBoundingClientRect();
      projected.x += bounds.left;
      projected.y += bounds.top;
      return projected;
    }

    function projectGround(point, local = false) {
      const projected = projectWorld(worldX(point.x), 0, worldZ(point.y));
      if (local) return projected;
      const bounds = host.getBoundingClientRect();
      return { ...projected, x: projected.x + bounds.left, y: projected.y + bounds.top };
    }

    function pick(client, expanding = false) {
      if (!rayFromClient(client, true)) {
        return { point: null, surface: 'sky', issue: '请把牌拖到岛上。' };
      }
      if (expanding === 'square') {
        const point = ray.ray.intersectPlane(plane, cast);
        return point ? { point: islandPoint(point), surface: 'edge', issue: '' }
          : { point: null, surface: 'sky', issue: '把扩地牌拖到空地块。' };
      }
      const ground = ray.intersectObjects(terrain.surface, false)[0];
      const sides = expanding ? terrain.walls.filter(({ name }) => !name.startsWith('bay-')) : terrain.walls;
      const side = ray.intersectObjects(sides, false)[0];
      if (side && (!ground || side.distance + .02 < ground.distance)) {
        if (expanding && side.point.y >= -38) return { point: islandPoint(side.point), surface: 'edge', issue: '' };
        if (side.object.name === 'bay-water') return { point: null, surface: 'water', issue: '这里是浅湾，请放到干燥的岛面。' };
        return { point: null, surface: 'wall', issue: '这里是岛的侧壁，请放到地表。' };
      }
      if (ground) return { point: islandPoint(ground.point), surface: 'land', issue: '' };
      if (expanding && ray.ray.intersectPlane(plane, cast)) {
        return { point: islandPoint(cast), surface: 'edge', issue: '' };
      }
      return { point: null, surface: 'sky', issue: '这里是云海，请放到岛面。' };
    }

    // Existing ecology and territory paths are authored in save coordinates.
    // Project their horizontal reference plane with the same camera as the meshes.
    function planeTransform() {
      const m = new T.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse).elements;
      const { width, height } = rect;
      const clip = (row) => [m[row], m[8 + row] / groundScale,
        m[12 + row] - center.x * m[row] - center.y * m[8 + row] / groundScale + 14 * m[4 + row]];
      const x = clip(0);
      const y = clip(1);
      const w = clip(3);
      const v = [0, 1, 2].map((i) => [(x[i] + w[i]) * width / 2, (w[i] - y[i]) * height / 2, w[i]]);
      return `matrix3d(${v[0][0]},${v[0][1]},0,${v[0][2]},${v[1][0]},${v[1][1]},0,${v[1][2]},0,0,1,0,${v[2][0]},${v[2][1]},0,${v[2][2]})`;
    }

    function sync({ patches: nextPatches, nodes, camp, animals }) {
      const key = JSON.stringify(nextPatches);
      if (patchKey !== key) {
        patches = nextPatches;
        patchKey = key;
        terrain.update(patches);
        cameraUpdate();
      }
      const uids = new Set(nodes.map(({ uid }) => uid));
      for (const uid of poses.keys()) if (!uids.has(uid)) poses.delete(uid);
      life.sync(nodes, patches, camp, animals);
      dirty = true;
      requestFrame();
    }

    function requestFrame() {
      if (!dead && !frameId && !document.hidden) frameId = requestAnimationFrame(frame);
    }

    function frame(now) {
      frameId = 0;
      const animate = !paused && !reducedMotion.matches;
      if (!dirty && !ring.visible && !milestone.visible && (!animate || now - lastFrame < 30)) {
        if (animate) requestFrame();
        return;
      }
      if (animate && lastFrame) animationTime += Math.min(64, now - lastFrame);
      lastFrame = now;
      dirty = false;
      life.animate({ time: animationTime, wind: Number(host.dataset.worldWind ?? 36), paused: !animate,
        ambient: document.body.classList.contains('frontier-app') || undefined, getPose: (uid) => poses.get(uid) });
      const precipitationKind = ['rain', 'storm', 'snow'].includes(worldWeather.id) ? worldWeather.id : null;
      precipitation.visible = Boolean(precipitationKind) && !reducedMotion.matches;
      if (precipitation.visible && animate) {
        const count = precipitationKind === 'snow' ? 108 : worldWeather.id === 'storm' ? 64 : 82;
        precipitation.geometry.setDrawRange(0, count);
        const fall = precipitationKind === 'snow' ? .025 : worldWeather.id === 'storm' ? .19 : .13;
        const drift = (worldWeather.wind ?? 24) * (precipitationKind === 'snow' ? .00035 : .00013);
        for (let index = 0; index < count; index += 1) {
          const base = index * 3;
          const phase = animationTime * fall + index * 17;
          weatherPositions[base] = weatherSeeds[base] + drift * phase + Math.sin(phase * .035 + index) * (precipitationKind === 'snow' ? 10 : 2);
          weatherPositions[base + 1] = 180 - (phase % 280);
          weatherPositions[base + 2] = weatherSeeds[base + 2] + Math.cos(phase * .027 + index) * (precipitationKind === 'snow' ? 8 : 1);
        }
        weatherGeometry.attributes.position.needsUpdate = true;
      }
      ring.visible = !reducedMotion.matches && now - effectAt < 600;
      if (ring.visible) {
        ring.scale.setScalar(1 + (now - effectAt) / 150);
        ring.material.opacity = 1 - (now - effectAt) / 600;
      }
      const progress = clamp((now - milestoneAt) / milestoneDuration, 0, 1);
      milestone.visible = !reducedMotion.matches && progress < 1;
      if (milestone.visible) {
        const eased = 1 - (1 - progress) ** 2;
        milestoneBands[0].scale.setScalar(1.2 + eased * 2.05);
        milestoneBands[0].material.opacity = .95 * (1 - progress);
        milestoneBands[1].scale.setScalar(.9 + eased * 1.28);
        milestoneBands[1].material.opacity = .65 * (1 - progress) ** 2;
      }
      renderer.render(scene, camera);
      onFrame();
      if (animate || ring.visible || milestone.visible) requestFrame();
    }

    function effect(type, point, tone) {
      if (reducedMotion.matches || !Number.isFinite(point?.x) || !Number.isFinite(point?.y)) return;
      const x = worldX(point.x);
      const z = worldZ(point.y);
      const ground = terrain.heightAt(x, z);
      if (type === 'milestone') {
        milestone.position.set(x, ground + 2.8, z);
        milestoneBands[0].material.color.setHex(Object.hasOwn(milestoneColors, tone) ? milestoneColors[tone] : milestoneColors.success);
        milestoneAt = performance.now();
      } else {
        ring.position.set(x, ground + 2, z);
        ring.material.color.set(type === 'wilt' ? 0xd89267 : 0xffedaa);
        effectAt = performance.now();
      }
      dirty = true;
      requestFrame();
    }

    const resizeObserver = new ResizeObserver(resize);
    resizeObserver.observe(host);
    renderer.domElement.addEventListener('webglcontextlost', () => {
      dead = true;
      cancelAnimationFrame(frameId);
      resizeObserver.disconnect();
      renderer.dispose();
      life.destroy?.();
      terrain.dispose?.();
      weatherGeometry.dispose();
      weatherMaterial.dispose();
      shadow.geometry.dispose();
      shadow.material.dispose();
      texture.dispose();
      ring.geometry.dispose();
      ring.material.dispose();
      milestoneGeometry.dispose();
      for (const band of milestoneBands) band.material.dispose();
      renderer.domElement.remove();
      delete host.dataset.renderer;
      onLoss();
    }, { once: true });
    resize();
    return {
      effect, project, projectLocal, projectGround, pick, planeTransform, sync, setView, zoomAnchor,
      getView: () => ({ ...view }),
      setActivity(activity) {
        life.setActivity?.(activity);
        dirty = true;
        requestFrame();
      },
      setWeather(next = {}) {
        worldWeather = { id: typeof next.id === 'string' ? next.id : 'clear', wind: Number(next.wind) || 24 };
        const snowy = worldWeather.id === 'snow';
        weatherMaterial.color.set(snowy ? 0xf7fbff : worldWeather.id === 'storm' ? 0xa9c5da : 0xd2e9f2);
        weatherMaterial.size = snowy ? 4.2 : worldWeather.id === 'storm' ? 2.4 : 2.8;
        terrain.setWeather?.(worldWeather.id);
        dirty = true;
        requestFrame();
      },
      getPose: (uid) => life.getPose?.(uid) ?? poses.get(uid),
      hitHeight: (node) => life.hitHeight?.(node) ?? 10,
      clearPoses: () => poses.clear(),
      setPoses(next) {
        for (const pose of next) poses.set(pose.uid, pose);
        dirty = true;
        requestFrame();
      },
      setPaused(value) { paused = value; dirty = true; requestFrame(); },
      setLighting({ sky, sun: sunlight, skyPower, sunPower }) {
        ambient.color.setRGB(...sky, T.SRGBColorSpace);
        ambient.intensity = skyPower;
        sun.color.setRGB(...sunlight, T.SRGBColorSpace);
        sun.intensity = sunPower;
        dirty = true;
        requestFrame();
      },
      setLight(light) {
        const looks = {
          dawn: [0xf7ddd0, 1.6, 0xffc396, 1.85],
          day: [0xf4faf0, 1.83, 0xffe5b3, 2.18],
          dusk: [0xd0bfeb, 1.34, 0xffa873, 1.68],
          night: [0x8ea8ef, .89, 0xb0cbff, .64],
        };
        const [sky, skyPower, tint, sunPower] = looks[light] ?? looks.day;
        ambient.color.set(sky);
        ambient.intensity = skyPower;
        sun.color.set(tint);
        sun.intensity = sunPower;
        dirty = true;
        requestFrame();
      },
      preview(value) {
        life.preview(value);
        dirty = true;
        requestFrame();
      },
    };
  }

  const Island3D = { create, cameraPose, home };
  if (typeof window !== 'undefined') window.Island3D = Island3D;
  if (typeof module !== 'undefined' && module.exports) module.exports = Island3D;
})();
