(() => {
  'use strict';

  const plane = .56;
  const turn = Math.PI * 2;
  const grassBudget = 188;
  const creatureArt = typeof module !== 'undefined' && module.exports
    ? require('./island-creature-models.js')
    : globalThis.IslandCreatureModels;
  const campArt = typeof module !== 'undefined' && module.exports
    ? require('./island-camp-models.js')
    : globalThis.IslandCampModels;
  const entityScale = typeof module !== 'undefined' && module.exports
    ? require('./entity-scale.js') : globalThis.EntityScale;
  const frontierIsland = typeof module !== 'undefined' && module.exports
    ? require('./frontier-island.js') : globalThis.FrontierIsland;
  const settlerClans = {
    'settler-human': 'human', 'settler-orc': 'orc', 'settler-elf': 'elf', 'settler-dryad': 'dryad',
    'settler-fungi': 'fungi', 'settler-river': 'river', 'settler-moth': 'moth',
  };
  const jobKinds = new Set(['inspect', 'feed', 'tend', 'greet', 'chop', 'build', 'survey', 'rest',
    'craft', 'fish', 'sleep', 'toilet', 'social', 'hunt', 'mine', 'forage', 'patrol',
    'fire-build', 'fire-light', 'fire-tend', 'fire-forage', 'shelter-upgrade']);
  const constructionJobs = new Set(['build', 'fire-build', 'shelter-upgrade']);
  const fireWork = new Set(['fire-build', 'fire-light', 'fire-tend']);
  const mistJobs = new Set(['mist-survey', 'mist-work']);
  const nocturnal = new Set(['fox', 'marten', 'hedgehog']);
  const pondFloat = { x: 673, y: 396 };
  const quarrySite = { x: 646, y: 316 };
  const berryClusters = [[-23, 24, 14], [-3, 43, 3], [24, 35, 10], [1, 43, -13], [24, 35, -3], [-25, 25, 2]];
  const mineCycle = 1140;
  const forageCycle = 1700;
  const plants = new Set(['grass', 'sedge', 'berry', 'sapling']);
  const legacyCreatures = ['rabbit', 'marten', 'fox'];
  const ambientCreatures = {
    deer: { radius: 55, pace: 19, hip: 14, leg: 1.9, step: 5.4, shore: [20, 12], toes: [[-12, -4.6], [9, -4.6], [-12, 4.6], [9, 4.6]] },
    ibex: { radius: 46, pace: 17, hip: 10.5, leg: 2, step: 4.7, shore: [18, 11], toes: [[-10, -4.2], [8, -4.2], [-10, 4.2], [8, 4.2]] },
    pheasant: { radius: 33, pace: 15, hip: 5.8, leg: 1.1, step: 3.2, shore: [9, 7], toes: [[0, -2.9], [0, 2.9]] },
    hedgehog: { radius: 27, pace: 11, hip: 3.9, leg: 1.3, step: 2.1, shore: [11, 8], toes: [[-6, -3], [5, -3], [-6, 3], [5, 3]] },
    egret: { radius: 43, pace: 12, hip: 13, leg: 1.15, step: 4.8, shore: [10, 8], toes: [[0, -2.7], [0, 2.7]] },
  };
  const optionalWalkers = {
    marten: { radius: 31, pace: 16, hip: 6.9, leg: 1.5, step: 3.9, shore: [17, 11], toes: [[-10, -3.8], [6, -3.8], [-10, 3.8], [6, 3.8]] },
    fox: { radius: 42, pace: 19, hip: 8.6, leg: 1.8, step: 4.6, shore: [19, 12], toes: [[-12, -4.6], [7, -4.6], [-12, 4.6], [7, 4.6]] },
  };
  const creatures = new Set([...legacyCreatures, ...Object.keys(ambientCreatures), 'frog']);
  const mergeable = new Set(['pond', 'marsh', 'soil']);
  const fireIds = new Set(['campfire', 'fire']);
  const measures = {
    grass: 9, sedge: 13, berry: 32, sapling: 15, fungus: 8, rabbit: 10, marten: 8, fox: 10, frog: 8,
    deer: 22, ibex: 17, pheasant: 10, hedgehog: 7, egret: 20, workshop: 18,
    pond: 7, marsh: 5, soil: 3, 'camp-hall': 16, 'camp-granary': 18, 'camp-cistern': 10, 'camp-resident': 21,
    grove: 18, canal: 6, station: 16, shelter: 15, 'camp-shelter': 15, campfire: 8, fire: 8,
  };
  const finite = (point) => Number.isFinite(point?.x) && Number.isFinite(point?.y);
  const idOf = (point) => typeof point === 'string' ? point : point?.id ?? point?.kind ?? point?.feature;
  const shelterIds = new Set(['shelter', 'camp-shelter', 'shelter-frame']);
  const homeHeights = { treehouse: 31, 'hunt-lodge': 14, 'root-den': 11, 'mushroom-home': 17, 'stilt-home': 22 };
  const shelterKind = (kind) => Object.hasOwn(homeHeights, kind) ? kind : 'shelter';
  const warehousePalettes = {
    orc: { wall: [0xb08856, 0xa97648, 0xb89669], roof: [0x946446, 0x995848, 0x845747], ridge: [0xbb8a5d, 0xc88b69, 0xaf785e] },
    dryad: { wall: [0xa18c5d, 0x9c8355, 0xb1a474], roof: [0x59744b, 0x678255, 0x4a6951], ridge: [0x8d9f67, 0x95a56b, 0x7c9d71] },
    fungi: { wall: [0xbda379, 0xba9876, 0xd4b48b], roof: [0x99725b, 0xa37065, 0x8c6375], ridge: [0xc2a17c, 0xca9e83, 0xbd93a0] },
    river: { wall: [0xab9061, 0xa68c5c, 0xb59a74], roof: [0x58776b, 0x4b8076, 0x416b74], ridge: [0x7e9983, 0x79a28c, 0x69969b] },
  };
  const warehouseVariant = (variant) => variant === 'elf' || Object.hasOwn(warehousePalettes, variant) ? variant : 'human';
  const warehouseLevel = ({ level }) => level === 2 || level === 3 ? level : 1;
  const sizeOf = (node) => mergeable.has(idOf(node)) && node?.mergeLevel === 2 ? 1.28
    : idOf(node) === 'granary' ? 1
    : (idOf(node) === 'frog' ? 1.13 : 1) * (node?.level ? 1 + (node.level - 1) * .115 : 1);
  const workerScale = (clan, main) => (clan === 'dryad' ? 1.13 : clan === 'fungi' ? 1.24 : 1.38) * (main ? 1 : .89);
  const hitHeight = (node) => idOf(node) === 'granary' ? 14 + warehouseLevel(node) * 4
    : shelterIds.has(idOf(node)) && Object.hasOwn(homeHeights, node?.kind) ? homeHeights[node.kind]
      : (settlerClans[idOf(node)] === 'moth' ? 24
        : settlerClans[idOf(node)] ? 21 : measures[idOf(node)] ?? 9) * sizeOf(node);
  const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
  const hash = (number) => ((Math.sin(number * 387.11 + 8.1) * 43758.5453) % 1 + 1) % 1;
  const style = {
    bark: 0x66513a, lightBark: 0x9b754c, spruce: 0x4b6b49, leaf: 0x76944f, lime: 0xa4b862,
    reed: 0x4b8272, straw: 0xd5b46d, cream: 0xeee0be, wood: 0x936f45,
    stone: 0x8d9390, darkStone: 0x667277, lightStone: 0xada89a, water: 0x58a3a1,
    ink: 0x4d4d50, hoof: 0x353a40,
  };

  function create(THREE, heightAt, waterAt = () => null, waterDepthAt = () => null) {
    const group = new THREE.Group();
    group.name = 'life-3d';
    const scene = typeof window === 'undefined' ? {} : window;
    const height = (x, z) => {
      const value = heightAt(x, z);
      return Number.isFinite(value) ? value : 0;
    };
    const surfacePosition = (target, x, y, lift = 0) => {
      const sx = x - 500;
      const sz = (y - 295) / plane;
      target.set(sx, height(sx, sz) + lift, sz);
    };
    // The world remains matte and low-poly; only the deliberately organic
    // pieces below receive shared normals. Stone, beams and roof planes stay
    // hard-edged through their own non-shared vertices.
    // This is deliberately a material treatment rather than added hair meshes:
    // a tiny deterministic fibre breakup survives a distant phone camera and
    // costs no draw calls.  `flock` is zero on every hard object, so beams,
    // stone, antlers and roofs keep their dry, crisp language.
    function flockedMaterial(options, scale, strength) {
      const surface = new THREE.MeshStandardMaterial(options);
      surface.onBeforeCompile = (shader) => {
        shader.vertexShader = shader.vertexShader
          .replace('#include <common>', '#include <common>\nattribute float flock;\nvarying float vFlock;\nvarying vec3 vFlockPosition;')
          .replace('#include <begin_vertex>', '#include <begin_vertex>\nvFlock = flock;\nvFlockPosition = position;');
        shader.fragmentShader = shader.fragmentShader
          .replace('#include <common>', '#include <common>\nvarying float vFlock;\nvarying vec3 vFlockPosition;')
          .replace('#include <color_fragment>', `#include <color_fragment>
if (vFlock > 0.001) {
  // A low-frequency cellular nap is stable in object space, so it does not
  // shimmer as the island or camera moves.  It is intentionally much softer
  // than texture noise: close views read as suede/terrain flocking and distant
  // views remain one calm matte colour.
  vec3 flockCell = floor(vFlockPosition * ${scale.toFixed(2)});
  float fibre = fract(sin(dot(flockCell, vec3(12.9898, 78.233, 37.719))) * 43758.5453);
  float nap = (fibre - 0.5) * ${strength.toFixed(3)} * vFlock;
  diffuseColor.rgb *= 1.0 + nap;
}`);
      };
      surface.customProgramCacheKey = () => `card-continent-flock-${scale}-${strength}`;
      return surface;
    }
    const material = flockedMaterial({ vertexColors: true, roughness: .94, flatShading: false }, .74, .075);
    const grassMaterial = flockedMaterial({ vertexColors: true, roughness: 1, side: THREE.DoubleSide }, 1.08, .045);
    const wiltMaterial = new THREE.MeshStandardMaterial({ vertexColors: true, color: 0xa98b66, roughness: 1, side: THREE.DoubleSide });
    const validMaterial = new THREE.MeshBasicMaterial({
      vertexColors: true, color: 0xdaf9cc, opacity: .64, transparent: true, depthWrite: false,
    });
    const blockedMaterial = new THREE.MeshBasicMaterial({
      color: 0xd86956, opacity: .43, transparent: true, depthWrite: false,
    });
    const ringMaterial = new THREE.MeshBasicMaterial({
      color: 0xc4e7a9, transparent: true, opacity: .78, side: THREE.DoubleSide, depthWrite: false,
    });
    const limbMaterial = new THREE.MeshStandardMaterial({ color: style.ink, roughness: 1, flatShading: true });
    const hoofMaterial = new THREE.MeshStandardMaterial({ color: style.hoof, roughness: 1, flatShading: true });
    const lanternMaterial = new THREE.MeshBasicMaterial({ color: 0xffdb86 });
    const glowMaterial = new THREE.MeshBasicMaterial({
      color: 0xffbd60, transparent: true, opacity: .19, depthWrite: false, blending: THREE.AdditiveBlending,
    });
    const lanternLight = new THREE.PointLight(0xffbf69, 0, 56, 1.8);
    lanternLight.name = '3d-moth-lantern-light';
    const fireLight = new THREE.PointLight(0xffa64a, 0, 89, 1.75);
    fireLight.name = '3d-campfire-light';
    const flameMaterial = new THREE.MeshBasicMaterial({ vertexColors: true });
    const sparkMaterial = new THREE.MeshBasicMaterial({ color: 0xffd079 });
    const light = new THREE.Color();
    const transform = new THREE.Object3D();
    const vertex = new THREE.Vector3();
    const up = new THREE.Vector3(0, 1, 0);
    const limbDirection = new THREE.Vector3();
    const modelCache = new Map();
    const models = new Map();
    const shapes = {
      box: new THREE.BoxGeometry(1, 1, 1),
      stone: new THREE.IcosahedronGeometry(1, 0),
      // A modest segment count keeps the silhouette game-readable without the
      // visibly broken triangular patches of the old icosahedron body parts.
      soft: new THREE.SphereGeometry(1, 10, 7),
      post: new THREE.CylinderGeometry(.46, .55, 1, 7),
      cylinder: new THREE.CylinderGeometry(1, 1, 1, 18),
      hat: new THREE.SphereGeometry(1, 8, 3, 0, turn, 0, Math.PI / 2),
      cone: new THREE.ConeGeometry(1, 1, 7),
      roof: new THREE.CylinderGeometry(1, 1, 1, 3, 1, false, 0),
    };
    shapes.roof.rotateX(-Math.PI / 2);
    const blade = new THREE.BufferGeometry();
    blade.setAttribute('position', new THREE.Float32BufferAttribute([
      -.43, 0, 0, .42, 0, 0, .58, .56, -.09,
      -.43, 0, 0, .58, .56, -.09, .06, .61, .14,
      .06, .61, .14, .58, .56, -.09, .69, 1, -.18,
      -.43, 0, 0, .06, .61, .14, -.21, .54, .015,
      -.21, .54, .015, .06, .61, .14, .69, 1, -.18,
    ], 3));
    blade.computeVertexNormals();
    shapes.blade = blade;

    function model(key, paint) {
      if (modelCache.has(key)) return modelCache.get(key);
      const points = [];
      const colors = [];
      const flocks = [];
      const normalKeys = [];
      let component = 0;
      paint((shape, x, y, z, sx, sy, sz, color, rx = 0, ry = 0, rz = 0, finish = null) => {
        const { attributes: { position }, index } = shapes[shape];
        // Never smooth timber, stone, roofs or props: the polish belongs on
        // creature bodies / fur masses, not on the mainland's whole language.
        const componentKey = shape === 'soft' ? `soft:${component}` : null;
        // Only warm-blooded body masses receive the animal nap.  Bird bodies
        // use a much quieter finish so their graphic feather planes remain
        // readable; construction elements never become soft.
        const softFlock = /^(?:deer|ibex|fox|rabbit|sheep-body|hedgehog)/.test(key) && shape === 'soft';
        const featherNap = /^(?:pheasant|egret)/.test(key) && shape === 'soft';
        // These are the living masses authored in this renderer.  Their nap is
        // deliberately below the animal value: leaves, cones and fungus caps
        // stay low-poly masses instead of turning into noisy foliage.
        const vegetationNap = /^(?:berry|sapling|wild-fruit|meadow-pine|fungus|mycelium)/.test(key)
          && (shape === 'soft' || shape === 'cone' || shape === 'hat');
        // `island-creature-models.js` can opt individual mixed-model pieces
        // into the same finish without changing the shared paint API for hard
        // parts.  It is deliberately advisory: the local recipe fallbacks
        // above still cover every model authored in this file.
        const markedFlock = finish === 'flock';
        // The field gets its tactile cue from existing sparse tufts, never a
        // new blanket of blades or a terrain-density change.
        const grassFlock = key === 'meadow-tuft' && shape === 'blade';
        component += 1;
        transform.position.set(x, y, z);
        transform.scale.set(sx, sy, sz);
        transform.rotation.set(rx, ry, rz);
        transform.updateMatrix();
        light.setHex(color);
        for (let i = 0; i < (index?.count ?? position.count); i += 1) {
          const sourceVertex = index ? index.getX(i) : i;
          vertex.fromBufferAttribute(position, sourceVertex).applyMatrix4(transform.matrix);
          points.push(vertex.x, vertex.y, vertex.z);
          colors.push(light.r, light.g, light.b);
          flocks.push(softFlock ? 1 : markedFlock ? .42 : featherNap ? .18 : vegetationNap ? .34 : grassFlock ? .55 : 0);
          // Batched models are non-indexed. Retain the original soft-shape
          // vertex identity so its face normals can be reunited after batching.
          normalKeys.push(componentKey ? `${componentKey}:${sourceVertex}` : null);
        }
      });
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
      geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
      geometry.setAttribute('flock', new THREE.Float32BufferAttribute(flocks, 1));
      geometry.computeVertexNormals();
      const smoothNormals = new Map();
      const faceNormal = new THREE.Vector3();
      const edgeA = new THREE.Vector3();
      const edgeB = new THREE.Vector3();
      const pointA = new THREE.Vector3();
      const pointB = new THREE.Vector3();
      const pointC = new THREE.Vector3();
      for (let vertexIndex = 0; vertexIndex < points.length / 3; vertexIndex += 3) {
        pointA.fromArray(points, vertexIndex * 3);
        pointB.fromArray(points, (vertexIndex + 1) * 3);
        pointC.fromArray(points, (vertexIndex + 2) * 3);
        faceNormal.crossVectors(edgeA.subVectors(pointB, pointA), edgeB.subVectors(pointC, pointA));
        for (let corner = 0; corner < 3; corner += 1) {
          const normalKey = normalKeys[vertexIndex + corner];
          if (!normalKey) continue;
          const accumulated = smoothNormals.get(normalKey) ?? new THREE.Vector3();
          accumulated.add(faceNormal);
          smoothNormals.set(normalKey, accumulated);
        }
      }
      const normals = geometry.getAttribute('normal');
      for (let vertexIndex = 0; vertexIndex < normalKeys.length; vertexIndex += 1) {
        const normal = smoothNormals.get(normalKeys[vertexIndex]);
        if (normal) {
          normal.normalize();
          normals.setXYZ(vertexIndex, normal.x, normal.y, normal.z);
        }
      }
      normals.needsUpdate = true;
      modelCache.set(key, geometry);
      return geometry;
    }

    function tuft(paint, stems, h, spread, palette) {
      for (let index = 0; index < stems; index += 1) {
        const angle = index * 2.399;
        const root = 1.3 + hash(index + 24) * spread;
        paint('blade', Math.cos(angle) * root, 0, Math.sin(angle) * root, h * .26,
          h * (.56 + .42 * hash(index + 17)), 2.1, palette[index % palette.length], .12, angle, -.21);
      }
    }

    function stoneCircle(paint, radiusX, radiusZ, y, count, colors) {
      for (let index = 0; index < count; index += 1) {
        const angle = index * turn / count;
        paint('stone', Math.cos(angle) * radiusX, y + hash(index + 33), Math.sin(angle) * radiusZ,
          6.6 + hash(index + 12) * 3, 6.4 + hash(index + 5) * 2, 6.8,
          colors[index % colors.length], 0, angle, 0);
      }
    }

    function warehouseGeometry(level, variant = 'human') {
      if (variant === 'elf' && campArt?.woodlandStorage) {
        return model('warehouse:elf:' + level, (paint) => campArt.woodlandStorage(paint, level));
      }
      return model('warehouse:' + variant + ':' + level, (paint) => {
        const palette = warehousePalettes[variant];
        const wall = palette?.wall[level - 1] ?? [0xb18b58, 0xb07e54, 0xc3a177][level - 1];
        const roofing = palette?.roof[level - 1] ?? [0x718355, 0xa96342, 0x4e7170][level - 1];
        const ridge = palette?.ridge[level - 1] ?? [0x8e9b64, 0xc58759, 0x73908b][level - 1];
        const wallHeight = 15 + (level - 1) * 5;
        const raised = variant === 'river';
        const floor = (level === 3 ? 5 : 2) + (raised ? 6 : 0);
        const roof = floor + wallHeight;
        if (raised) for (const x of [-17, 17]) for (const z of [-11, 11]) {
          paint('post', x, floor / 2, z, 4.2, floor + .9, 4.2, style.bark);
        }
        paint('box', 0, raised ? floor - 1 : floor / 2 - .4, 0, 44, raised ? 2.35 : floor, 33, level === 3 ? 0x88887e : 0x886b4b);
        paint('box', 0, floor + wallHeight / 2, -13, 38, wallHeight, 4, wall);
        for (const x of [-18, 18]) {
          paint('box', x, floor + wallHeight / 2, -1, 4, wallHeight, 26, wall);
          paint('box', x, floor + wallHeight / 2, 13, 4.4, wallHeight + .8, 4.3, style.bark);
        }
        paint('roof', 0, roof + 4.8, -1, 26.5, level === 1 ? 9.5 : 11.5, 36, roofing);
        paint('box', 0, roof + (level === 1 ? 14.2 : 16.2), -1, 2.8, 2, 36.6, ridge);
        paint('box', 0, roof - 1.2, 13.4, 34, 2.5, 3, 0x6e513c);
        if (level === 1) {
          paint('box', 0, floor + 5.5, -3.4, 31, 10.8, 1.4, 0x615039);
          for (const [x, z, w] of [[-11, 2, 9], [8, 6, 10], [-4, 10, 7]]) {
            paint('box', x, floor + 3, z, w, 6, 7, 0xc39762);
            paint('box', x, floor + 5.9, z, w + .5, 1, 7.4, 0xe4bd83);
            paint('box', x, floor + 2.2, z + 3.6, w * .58, 1.1, .7, 0x886343);
          }
        } else {
          paint('box', 0, floor + wallHeight / 2, 8.8, 33, wallHeight, 3, wall);
          paint('box', 0, floor + 8, 10.7, 19.5, 16, 1.1, 0x4e4134);
          for (const x of [-4.7, 4.7]) {
            paint('box', x, floor + 7.6, 11.4, 8.7, 14.8, 1, 0x856745);
            paint('box', x, floor + 8.8, 12, 8, 1.6, .6, 0xb38d59, 0, 0, x < 0 ? .64 : -.64);
          }
          paint('box', 0, roof - 3.5, 13.9, 10, 3.6, 1.5, 0xdcc295);
          paint('box', 0, floor - .1, 16, 20, 2.1, 6, level === 3 ? 0x9d9b8e : 0xac8255);
          paint('box', -13.4, floor + 3.5, 15.5, 7.5, 7, 7.3, 0xd0a775);
          paint('box', -13.4, floor + 4.8, 19.3, 7, 1.2, .5, 0x856142);
          paint('soft', 13.2, floor + 3.6, 15.6, 4.7, 3.9, 4, 0xe3c381, .14, .37);
        }
        if (level === 3) {
          for (const x of [-15.5, -9, 9, 15.5]) paint('box', x, floor - 2.5, 16.7, 5.7, 3.3, 1.6, 0xa7a394);
          for (const x of [-13.2, 13.2]) paint('box', x, floor + 14.6, 10.6, 4.8, 5.5, 1.1, 0x557572);
          paint('box', 0, roof + 12, -2, 12, 10, 10, 0xac885f);
          paint('box', 0, roof + 13, 3.1, 6.3, 4.1, .6, 0x4f5651);
          paint('roof', 0, roof + 19, -2, 9.5, 5.5, 13, ridge);
          // The third storehouse reads as an expansion rather than a taller box:
          // a side bay, its own shallow roof, and a hand-cart waiting at the door.
          paint('box', 28, floor + 7, 5, 14, 14, 21, wall);
          paint('roof', 28, floor + 16.2, 5, 9.5, 5.5, 25, roofing);
          paint('post', 23.2, floor + 3.8, 14.6, 3.1, 7.6, 3.1, style.bark);
          paint('post', 32.8, floor + 3.8, 14.6, 3.1, 7.6, 3.1, style.bark);
          paint('stone', 29, floor + 1.7, 16.5, 4.6, 3.3, 2.1, 0x665849);
          paint('stone', 33, floor + 1.7, 16.5, 4.6, 3.3, 2.1, 0x665849);
        }
        if (variant === 'orc') {
          for (const side of [-1, 1]) paint('cone', side * 16.3, floor + 5.5, 14.4, 2.25, 7, 2.25, 0xd6c3a0, .17, 0, side * .18);
          paint('box', 0, roof - 5.8, 14.2, 6.5, 6, .9, 0xa65143, -.12, 0, .15);
        } else if (variant === 'dryad') {
          for (const side of [-1, 1]) paint('stone', side * 17.9, floor + 2.8, 7.4, 4.9, 3.7, 6.75, 0x718852, .15, side * .31);
          paint('soft', -12.5, roof + 3.8, -6, 5.1, 3.3, 6.15, 0x789151, .2, .35);
        } else if (variant === 'fungi') {
          for (const [x, z, radius] of [[-16.5, 15.2, 3.8], [18, 15.2, 3.3]]) {
            paint('post', x, floor + 2, z, radius * .72, 4.3, radius * .72, 0xddc5a0);
            paint('hat', x, floor + 3.7, z, radius, 3.1, radius, 0xac785b, .12, x, -.2);
          }
        } else if (raised) {
          paint('box', 0, floor * .47, 19, 11.5, 1.8, 8.4, 0xaa8b60, -.59);
          paint('box', 0, roof - 4.4, 14.4, 7.2, 2.4, 1.1, 0x83a295);
        }
      });
    }

    const recipes = {
      grass(paint) {
        tuft(paint, 14, 21, 13, [0x8eb156, 0xaabd6e, 0x729d51, 0x68994e]);
        for (let index = 0; index < 4; index += 1) {
          paint('stone', 6 * Math.sin(index * 2.3), 15 + index % 3, 7 * Math.cos(index * 2.3), 1.35, 1.35, 1.35, 0xbcdbad);
        }
      },
      sedge(paint) {
        tuft(paint, 12, 27, 11, [0x619789, 0x739f84, 0x4e8777]);
        for (let index = 0; index < 5; index += 1) {
          const x = Math.sin(index * 2.3) * 12;
          const z = Math.cos(index * 2.3) * 10;
          const h = 21 + hash(index) * 11;
          paint('post', x, h / 2, z, 2, h, 2, style.reed, .09, 0, .12);
          paint('stone', x - h * .06, h, z + h * .05, 2.1, 4.9, 1.9, style.straw, 0, 0, .13);
        }
      },
      berry(paint) {
        paint('post', -1, 15, 0, 11, 34, 9, style.bark, -.06, 0, -.06);
        paint('post', -8, 23, 1, 5, 20, 5, style.lightBark, .03, 0, .59);
        paint('post', 7, 23, 2, 5, 22, 5, style.bark, .28, 0, -.63);
        paint('stone', 0, 35, -2, 16, 14, 16, style.leaf, .28, .53);
        paint('stone', -12, 30, 1, 12, 11, 14, 0x68894a, .3, .17);
        paint('stone', 12, 29, 4, 12, 11, 12, 0x809b55, .24, .93);
        paint('stone', -3, 29, 12, 11, 10, 10, 0x769252, .42, .2);
        paint('stone', 4, 33, -11, 11, 10, 10, 0x708b4a, .32, .6);
      },
      sapling(paint) {
        paint('stone', 0, -.8, 0, 13, 2.8, 9.5, 0x927958);
        paint('post', -.7, 9, 0, 4.4, 20, 4.4, 0x866849, 0, .1, -.13);
        paint('post', 3.6, 13.2, .5, 2.2, 12, 2.2, 0x9a8157, 0, .2, -.66);
        paint('soft', 1.7, 21, -1.4, 9.3, 8.8, 7.9, 0x9bb65e, .38, .23, -.12);
        paint('stone', 8.6, 16.4, 1.7, 6.4, 3.6, 5.4, 0xb0c374, .3, .34, .33);
        paint('stone', -5.7, 13.2, 2.2, 5.3, 2.8, 4.7, 0x769654, .33, .15, -.42);
        tuft(paint, 3, 5, 6, [0x839c52, 0x9ca766]);
      },
      fruit(paint) {
        for (const [x, y, z] of [[-13, 27, 10], [14, 25, 13], [-8, 27, -12], [9, 33, -14], [2, 23, 18]]) {
          paint('stone', x, y, z, 2.65, 2.8, 2.65, 0xbfc761, .28, .1);
        }
      },
      'meadow-pine'(paint) {
        paint('post', -1, 10, .2, 5, 22, 4.7, style.bark, 0, 0, -.08);
        paint('cone', -1, 17, 0, 14.3, 21, 12.4, 0x637c4e, .07, .43, -.12);
        paint('cone', 1.2, 25, -1.4, 11.4, 19, 10.9, 0x6e8853, -.08, .82, .15);
        paint('cone', .7, 33, -1, 7.7, 17, 7.4, 0x82945d, .07, .22, -.14);
      },
      'quarry-stones'(paint) {
        paint('stone', 0, .1, 0, 17.1, .9, 12.2, 0xaca184, .03, .1);
        for (const [x, z, w, h, tone] of [
          [-6.8, -1.7, 7.8, 7.5, 0x858f88], [2.9, 1.2, 8.6, 10, 0x9ca09a],
          [10.4, -1.1, 5.2, 5.8, 0x858f94], [-.5, 7.5, 6.1, 4.3, 0xb2a99a],
          [-11.3, 5.2, 3.7, 3.4, 0x979389], [11.2, 6.2, 3.4, 2.9, 0xa6a596],
        ]) {
          paint('stone', x, h * .28, z, w, h * .68, w * .76, tone, .1, .22 * x, .14);
        }
        paint('stone', 2.1, 7.6, 1.2, 5.8, .86, 2.75, 0xbbbbb0, .08, .32, -.16);
      },
      'wild-fruit'(paint) {
        paint('post', 0, 3.5, 0, 4.5, 9.5, 4.1, 0x887354, .09, .12);
        paint('soft', -.7, 8.9, -.9, 9.3, 7.1, 8, 0x68884d, .1, .24);
        paint('stone', -5, 7.2, 3.9, 6.4, 5.3, 5.9, 0x789557, .32, .15);
        paint('stone', 5.7, 7, 3.1, 6, 4.9, 5.4, 0x83995e, .22, .48);
        for (const [x, y, z] of [[-6, 10, 7.5], [2.5, 12.8, 5.5], [7, 9.5, 6.3], [5, 14.3, -1], [-3.5, 13.6, -5]]) {
          paint('stone', x, y, z, 1.85, 1.9, 1.75, 0xc87d50, .21, .25);
        }
      },
      fungus(paint) {
        for (const [x, z, h, radius] of [[-6, -4, 10, 8], [7, -2, 15, 11], [1, 8, 7, 6], [11, 8, 6, 5]]) {
          paint('post', x, h * .39, z, radius * .43, h, radius * .43, 0xe7c99a, .12);
          paint('hat', x, h * .81, z, radius, radius * .48, radius, h > 9 ? 0xc48443 : 0xe2a65d);
        }
      },
      pond(paint) {
        paint('cylinder', 0, -3, 0, 32, 8, 29, style.darkStone);
        stoneCircle(paint, 31, 28, 3, 14, [style.stone, style.lightStone, 0x9a8b76]);
      },
      pondWater(paint) {
        paint('cylinder', 0, 3, 0, 27, 1.8, 25, 0x529ba2);
        paint('stone', -5, 3.92, -4, 16, .22, 11, 0x71b4b2, 0, .31);
      },
      marsh(paint) {
        paint('cylinder', 0, -2.5, 0, 34, 7, 26, 0x817457);
        stoneCircle(paint, 30, 23, -.6, 10, [0x8a8f76, 0x8e927d, 0xa19b86]);
        for (const [x, z] of [[-27, -8], [17, -21], [25, 11], [-12, 18]]) {
          paint('blade', x, .5, z, 5.6, 12.5, 1.8, style.reed, .2, z, -.17);
          paint('blade', x + 2, .5, z, 4.4, 9.5, 1.2, 0x799b75, -.25, z + 1.1, .18);
        }
      },
      marshWater(paint) {
        paint('cylinder', 0, 2, 0, 28, 1.1, 21, 0x6ca48e);
        paint('stone', 6, 2.65, -6, 13, .2, 9, 0x89b39b, 0, -.23);
      },
      soil(paint) {
        paint('box', 0, -2, 0, 65, 10, 40, 0x986a48);
        paint('box', 0, 2.3, 0, 62, 2.2, 37, 0x71523a);
        for (const z of [-13, -4, 5, 14]) {
          paint('stone', 0, 3, z, 29, 2.4, 3.3, 0x9d724b);
          for (const x of [-19, -6, 9, 21]) {
            paint('blade', x, 3.5, z, 3.1, 5.2, 1.1, 0x94a960, 0, x + z, -.24);
          }
        }
        for (const x of [-32, 32]) paint('post', x, 1.8, 0, 5, 40, 5, style.lightStone, Math.PI / 2);
        for (const z of [-20, 20]) paint('post', 0, 1.8, z, 4, 65, 4, 0xaaa18f, 0, 0, Math.PI / 2);
      },
      'camp-hall'(paint, tone) {
        paint('box', 0, -.4, 0, 46, 5, 38, 0x9b8b6b);
        // Hard, low-contrast feet ground the hall without adding a new prop
        // layer or changing the building footprint.
        for (const x of [-18, 18]) for (const z of [-13, 13]) {
          paint('stone', x, 1.6, z, 5.2, 3.2, 5.2, 0x837e72, .04, x * .03);
        }
        paint('roof', 0, 15, 0, 26, 18, 42, tone);
        paint('box', 0, 5, 0, 25, 11, 35, 0xe5cf9c);
        paint('box', 0, 5, 17.7, 10, 12, .7, 0x655142);
        paint('box', 0, 10.8, 18.25, 22, .75, .55, 0x806749);
        paint('post', -24, 17, 12, 2.8, 33, 2.8, style.wood);
        paint('box', -19, 27, 12, 10, 6, 1.6, 0xd9bd7e, 0, .11, -.15);
      },
      'camp-granary'(paint, tone) {
        for (const x of [-13, 13]) for (const z of [-9, 9]) {
          paint('stone', x, .8, z, 5.4, 1.8, 5.4, 0x7d7a70, 0, x * .03);
          paint('post', x, 3, z, 4.3, 9, 4.3, style.bark);
        }
        paint('box', 0, 12, 0, 32, 16, 24, 0xad8b56);
        paint('box', 0, 13, 12.4, 9, 12, 1, 0x5b5441);
        paint('box', 0, 20.1, 12.85, 14, .7, .48, 0x76583e);
        paint('roof', 0, 23, 0, 23, 10, 32, tone);
        paint('box', 11, 3, 16, 11, 5, 10, style.wood);
        paint('post', -14, 5, 14, 7.5, 8, 7.5, 0xc2a275);
      },
      'camp-cistern'(paint) {
        paint('cylinder', -4, 3, 0, 16, 12, 15, style.darkStone);
        stoneCircle(paint, 14, 13, 8, 9, [style.stone, style.lightStone]);
        paint('cylinder', -4, 9, 0, 11, 2, 10, style.water);
        paint('box', 14, 2, 3, 19, 7, 12, style.wood);
        paint('box', 14, 5.7, 3, 18, 1.1, 7.5, style.water);
      },
      'stockpile'(paint) {
        paint('box', 0, .5, 0, 28, 4, 22, 0x8d7759);
        paint('box', -6, 5.5, 0, 11, 10, 13, 0xad8b63);
        paint('box', 7, 4, 3, 10, 7, 11, 0xbd9f6f);
        paint('soft', -2, 7, -7, 6, 5.5, 6, 0xd2b890, 0, .43);
      },
      'camp-resident'(paint, tone, clan, leader) {
        if (!leader) {
          for (const x of [-2.5, 2.5]) paint('post', x, 4, 0, 3.9, 8, 3.9, style.darkStone);
          paint('post', 0, 10, 0, 12, 11, 8.5, tone);
          paint('soft', 0, 17, 0, 4.5, 5.5, 4.3, 0xd1a577);
          paint('stone', 0, 20, 0, 5.2, 3.4, 4.8, style.wood);
          paint('post', 7, 7, 0, 1.6, 17, 1.6, style.bark, 0, 0, -.12);
          return;
        }
        const orc = clan === 'orc';
        const elf = clan === 'elf';
        const shoulder = orc ? 15.8 : elf ? 10.8 : 12.5;
        const skin = orc ? 0x9ba56b : elf ? 0xd9bd8b : 0xd2a77e;
        paint('post', 0, 13, 0, shoulder, 14, 9, tone, .03);
        paint('stone', -.7, 17.3, -1.4, shoulder * .52, 3.8, 5.8, orc ? 0xb67e56 : elf ? 0xa8ab76 : 0x889b9d, .15, .2, -.19);
        paint('box', 0, 10, 0, shoulder * .75, 2.2, 8.8, style.bark);
        paint('box', 0, 10, 4.6, 2.8, 2.3, 1.1, 0xc2a472);
        paint('soft', 0, 22, .5, orc ? 5.6 : 4.6, 5.1, 4.5, skin, .08, .18);
        paint('stone', 0, 25.5, -.2, orc ? 5.6 : 4.8, 3.7, 4.5, orc ? 0x58483d : elf ? 0xba9c67 : 0x765b43);
        for (const side of [-1, 1]) {
          const x = shoulder * .47 * side;
          if (side < 0) {
            paint('post', x, 13.2, .9, 4.5, 10.1, 4.7, tone, -.3, 0, .24 * side);
            paint('stone', x + .8 * side, 9.1, 2.3, 2.35, 2.5, 2.2, skin);
          }
          paint('stone', 1.8 * side, 22.4, 4.4, .55, .58, .5, 0x545242);
          if (orc || elf) {
            paint('cone', (orc ? 5.5 : 4.5) * side, 22.2, .4, orc ? 1.7 : 1.25, elf ? 6 : 3.8, 1.5, skin,
              .22, 0, -side * 1.18);
          }
          if (orc) paint('cone', side * 1.7, 20.1, 4.6, .72, 2.9, .7, style.cream, .22, 0, -.19 * side);
        }
        if (orc) {
          paint('post', -10, 15, 2.8, 1.65, 30, 1.65, style.bark, .05, 0, .1);
          paint('stone', -11.6, 30.7, 3.6, 1.65, 4.9, .9, style.lightStone, -.05, .1, .1);
        } else if (elf) {
          paint('post', -8, 13.6, 3.6, 1.5, 27, 1.5, style.lightBark, .11, 0, -.09);
          paint('stone', -7.1, 27.2, 4.9, 2.7, 1.8, 1.7, style.lime, .05, .13, .38);
          paint('stone', -1.2, 15, -3.2, 4.5, 8, 2.8, 0x788d62, -.12, .2, -.18);
        } else {
          paint('box', -.5, 13.2, -5.5, 7.2, 8.4, 4.4, 0xad8863);
          paint('post', -8.1, 15.1, 2, 1.42, 30, 1.42, style.lightBark, .08, 0, .1);
          paint('box', -12.1, 26.7, 2.2, 7.9, 4.9, 1.1, 0x779396, 0, -.16, .16);
        }
      },
      'dryad-resident'(paint, _tone, _clan, leader) {
        if (!leader) {
          paint('post', -2.8, 4, -.2, 4.5, 9, 4, 0x786345, .08, .2, -.1);
          paint('post', 2.4, 4.4, 1.2, 4.3, 9.5, 4.4, 0x69563d, -.08, .2, .12);
        }
        paint('stone', 0, 13, 0, 6.5, 9, 5.2, 0x89704a, .2, .52, -.17);
        paint('post', -7, 12, .3, 4.1, 13, 4.1, 0x9b8254, 0, 0, -.48);
        if (!leader) paint('post', 7, 12, .7, 3.8, 13, 4, 0x7c6545, .14, 0, .45);
        paint('soft', .5, 22, .3, 5.4, 5.9, 4.9, 0xaa9160, .12, .25);
        paint('stone', 1.4, 21.8, 4.5, 2, 1.2, .9, 0x5b6040);
        paint('post', -3, 26.5, .3, 2.5, 11, 2.5, style.bark, .12, .1, .4);
        paint('post', 4, 27, -.9, 2.6, 10, 2.6, style.bark, -.08, .1, -.43);
        paint('stone', -6, 30, .5, 6.5, 4.2, 4, 0xa4ac62, -.15, .3, -.3);
        paint('stone', 7, 29.8, -.6, 5.2, 3.6, 4.1, 0x7b9958, .12, .5, .3);
        paint('stone', -.6, 17.3, 5, 5.2, 2, 1.6, 0x839b54, .1, 0, -.4);
      },
      'fungi-resident'(paint, tone, _clan, worker) {
        if (!worker) {
          for (const x of [-2.7, 2.7]) paint('post', x, 4, 0, 4, 8, 4.1, 0x797061);
          paint('post', 5.3, 13.3, .7, 4.7, 9.8, 4.8, tone, -.21, 0, .22);
        }
        paint('post', 0, 13.3, 0, 10.6, 15.5, 8, tone, .08, 0, -.09);
        paint('stone', -2, 14, -3, 5.1, 7.3, 2.9, 0xa3855d, .17, .18, .24);
        paint('box', 0, 10.6, 3.9, 7.8, 2, 2.2, 0x796b52, 0, .1, -.12);
        paint('post', -5.1, 13.5, .5, 4.3, 10.4, 4.5, tone, -.22, 0, -.28);
        paint('stone', -6.7, 9.4, 2.2, 2.2, 2.45, 2.15, 0xd1b992);
        paint('soft', 0, 21.6, .4, 4.6, 5.5, 4.3, 0xd5b793, .1, .29);
        for (const x of [-1.7, 1.7]) paint('stone', x, 22, 4.4, .57, .53, .47, 0x665849);
        paint('stone', .3, 25.1, -.2, 9.3, 2.15, 8.3, 0xe1c191, .11, .4, -.12);
        paint('hat', .55, 24.8, -.4, 9.85, 7.1, 8.9, 0xa56c48, .11, .26, -.12);
        paint('stone', 2.6, 29.4, -.9, 4.2, 2.1, 3.6, 0xbd8350, .15, .2, -.32);
        paint('stone', -4.1, 26.7, 4.9, 1.7, 1.0, 1.6, 0xd5a86c, .3);
        paint('post', -8.6, 13.5, 3.2, 1.48, 22, 1.5, 0x786648, .12, 0, .13);
        paint('post', -10.1, 23.3, 4.8, 1.28, 7.6, 1.25, 0x9e784b, -.92, 0, .13);
        paint('stone', -10.6, 23.8, 7.6, 2.2, 2.75, 2.05, 0xe2ba74, .12, .25);
        paint('hat', -10.6, 25.3, 7.6, 2.7, 1.9, 2.5, 0xa77c51, .05, .1, .08);
      },
      'river-resident'(paint, tone, _clan, worker) {
        if (!worker) {
          for (const x of [-3.1, 3.1]) paint('post', x, 4.1, 0, 4.5, 8.7, 4.6, style.darkStone);
          paint('post', 6.8, 13, .7, 5.1, 10.7, 5.3, tone, -.22, 0, .24);
        }
        paint('stone', 0, 6.4, -7.4, 4.7, 3.0, 7.2, 0x8a6f5a, .2, .05, -.03);
        paint('soft', .15, 3.7, -15.1, 6.8, 1.9, 10.8, 0x766056, .11, .07, .015);
        for (const [x, z] of [[-2, -16.1], [2.2, -18.5], [-2.3, -21.2]]) {
          paint('box', x, 5, z, 4.5, .48, 1.35, 0x927863, .02, .48);
        }
        paint('post', 0, 12.8, 0, 13.1, 14.7, 9.7, tone, .04, 0, -.06);
        paint('stone', .4, 18, .1, 7.1, 3.1, 5.2, 0x8caba1, .09, .2, -.12);
        paint('box', .1, 10.2, 0, 10.4, 2.4, 8.6, 0x775e48);
        paint('box', -3.8, 10.4, 4.3, 5.2, 4.6, 2.4, 0x9b855e, .1, 0, -.11);
        paint('post', -6.7, 13.1, .5, 5.3, 10.7, 5.1, tone, -.22, 0, -.29);
        paint('stone', -7.9, 9.5, 2.1, 2.4, 2.6, 2.3, 0xa98568);
        paint('soft', 0, 22.2, .5, 5.85, 5.2, 4.9, 0x9a795d, .05, .18);
        paint('soft', 0, 21, 4.4, 4.35, 2.6, 2.75, 0xc2a588, .12, .23);
        paint('stone', 0, 22.0, 6.6, 2.0, 1.05, 1.05, 0x594b42);
        for (const side of [-1, 1]) {
          paint('stone', side * 4.55, 25, .02, 1.65, 1.95, 1.35, 0x806754, .13, .3 * side);
          paint('stone', side * 2.4, 23.1, 4.5, .59, .61, .56, 0x494036);
          paint('box', side * .61, 19.8, 5.7, .89, 1.28, .91, 0xe5d1b0, .08, 0, -.09 * side);
        }
        paint('stone', 0, 26.05, .35, 6.3, 2.2, 5.2, 0x648680, .08, .25, -.13);
        paint('post', -8.9, 13.1, 2.9, 1.45, 24, 1.45, style.lightBark, .09, 0, .14);
        paint('stone', -10.7, 25.1, 3.7, 2.15, 5.2, 1.1, 0xa88b63, .12, .17, .14);
      },
      'shelter-frame'(paint) {
        paint('box', 0, -.9, 0, 39, 4, 28, 0x9b865d);
        for (const x of [-16, 16]) for (const z of [-10, 10]) {
          paint('stone', x, 1.1, z, 5.2, 2.2, 5.1, 0x7e7769, .03, x * .03);
          paint('post', x, 10, z, 3.9, 23, 3.8, 0x96754c);
        }
        for (const z of [-10, 10]) paint('box', 0, 20, z, 36, 3.2, 3.2, 0xb28a54);
        for (const x of [-16, 16]) paint('box', x, 20, 0, 3.2, 3.2, 23, 0xa17c4e);
        paint('box', 0, 29, 0, 2.6, 2.6, 28, 0xc2a164);
        for (const z of [-11, 10]) for (const side of [-1, 1]) {
          paint('box', side * 8, 24.7, z, 19, 2.7, 2.5, 0xac8650, 0, 0, -side * .52);
        }
        paint('post', -21, 2, 7, 4.6, 18, 4.6, 0xb69261, Math.PI / 2, 0, .12);
        paint('post', -24, 2, 10, 4.4, 18, 4.4, 0x97764f, Math.PI / 2, 0, .07);
      },
      'camp-shelter'(paint) {
        recipes['shelter-frame'](paint);
        paint('box', 0, 8, -10.5, 31, 14.6, 2.8, 0x9e865b);
        paint('box', -15.7, 8, 0, 2.9, 14.6, 20.3, 0xab8d5e);
        paint('roof', 0, 24, -.4, 22.7, 11.7, 30, 0xb8a365);
        for (const z of [-11, -4, 3, 10]) for (const side of [-1, 1]) {
          paint('box', side * 11.2, 29.7, z, 23.5, 1.4, 4.6, z % 2 ? 0xc5ad6c : 0xbca16a, 0, 0, -side * .53);
        }
        paint('soft', 6, 2, 6, 9.4, 2.6, 5.8, 0xd3b883, .16, .38);
      },
      workshop(paint) {
        paint('box', 0, -.2, 0, 52, 4.2, 38, 0xb19a75);
        for (const x of [-21, 21]) for (const z of [-15, 15]) {
          paint('stone', x, 1.2, z, 6.2, 2.4, 6.2, 0x77766d, .03, x * .02);
          paint('post', x, 10, z, 5, 22, 5, style.bark);
        }
        paint('roof', 0, 20, 0, 32, 11.7, 47, 0xa47f5d);
        for (const x of [-18, -9, 0, 9, 18]) paint('box', x, 27.8 - Math.abs(x) * .34, 0, 2, 2.1, 44, 0xc49868);
        paint('box', 0, 20.9, 20.8, 37, .8, .65, 0x78583f);
        paint('box', -6, 7, 9, 28, 4, 11, 0x876645);
        paint('box', -16, 3.6, 8, 5, 7.2, 7.1, style.bark);
        paint('box', 4, 3.6, 8, 5, 7.2, 7.1, style.bark);
        for (const z of [-4, -11, -17]) paint('post', 13, 2.8, z, 6, 20, 6, 0xc49f73, 0, 0, Math.PI / 2);
        // A readable working silhouette: saw horse, stacked logs and a tool rail.
        for (const x of [-13, -3]) {
          paint('post', x, 8, -10, 3, 16, 3, style.wood, 0, 0, .55);
          paint('post', x, 8, -10, 3, 16, 3, style.wood, 0, 0, -.55);
        }
        paint('box', -8, 15.2, -10, 19, 2.1, 3.2, 0xd1aa72);
        paint('blade', -8, 17.3, -10, 16.8, 1.1, 1.1, 0x5c625e, 0, 0, .08);
        for (const [x, y] of [[15, 9], [18, 12], [21, 8]]) paint('post', x, y, 12, 3.3, y * 1.7, 3.3, 0x8f6744, 0, 0, Math.PI / 2);
        paint('box', 14, 17, 14, 17, 1.2, 1.2, 0x68503d);
        paint('blade', 19, 12.5, 13.5, 2.2, 7.5, 1.2, 0x52615d, 0, 0, -.35);
      },
      trail(paint) {
        for (const x of [-14, -7, 1, 9, 15]) paint('stone', x, 0, x * .26, 5.6, 2.7, 4.6, style.lightStone);
      },
      canal(paint) {
        paint('box', 0, 1, 0, 35, 4, 11, style.stone);
        paint('box', 0, 3, 0, 35, .7, 6, style.water);
      },
      station(paint, tone) {
        paint('box', 0, 3, 0, 24, 7, 17, style.wood);
        for (const x of [-8, 8]) for (const z of [-5, 5]) paint('stone', x, .65, z, 4.1, 1.4, 4.1, 0x79766b);
        paint('post', -8, 12, -5, 3, 24, 3, style.wood);
        paint('box', -1, 20, -5, 14, 7, 1.5, tone);
        paint('box', 6, 8, 4, 10, 6, 9, 0xcbab72);
      },
    };
    recipes.grove = recipes.berry;
    if (creatureArt) {
      recipes.berry = creatureArt.berry;
      recipes.frog = (paint) => creatureArt.frog(paint, false);
      recipes['moth-resident'] = creatureArt.mothBody;
    }
    recipes.mycelium = recipes.fungus;
    recipes.cistern = recipes['camp-cistern'];

    function quadruped(paint, id, hasFixedLegs = true) {
      // Small companions share the walk rig, but not the same silhouette. Keeping
      // their detail in this batched recipe costs no extra draw calls.
      if (id === 'rabbit') {
        paint('soft', -4.5, 8.8, 0, 13.2, 7.1, 7.5, 0xbfae91, .14, .2);
        paint('soft', 6.9, 10.5, 0, 7.7, 6.4, 5.9, 0xd9c9ad, .06, .28);
        paint('stone', 12.4, 10.4, 0, 4.5, 3.6, 4.1, 0xbca88d);
        paint('stone', 15.5, 11.1, 0, 1.45, 1.25, 1.5, style.ink);
        for (const side of [-1, 1]) {
          paint('soft', 8.8, 19.2, side * 2.35, 2.05, 9.7, 1.9, 0xcdbb9b, side * .08, .1, .16);
          paint('stone', 9.1, 22.8, side * 2.45, 1.18, 2.35, 1.03, 0xa17965, .14, .2);
          paint('stone', 10.8, 13.4, side * 3.1, 1.1, 1.05, .82, 0x473f39);
          if (hasFixedLegs) for (const x of [-8, 5]) paint('post', x, 3.25, side * 3.15, 3.4, 6.5, 2.8, style.hoof, 0, 0, -.14);
        }
        paint('soft', -14.4, 8.9, 0, 4.75, 4.75, 4.75, 0xf1e2bf, .14, .16);
        paint('stone', -8.6, 5.2, -4.9, 5.4, 1.25, 1.1, 0xf0e2c6, .08, .16);
        return;
      }
      if (id === 'fox') {
        paint('soft', -5.4, 9.3, 0, 17.2, 7.4, 7.6, 0xb9653e, .16, .23);
        paint('soft', 8.2, 12.2, 0, 8.4, 6.4, 5.4, 0xd27b4c, .04, .25);
        paint('stone', 13.4, 11.7, 0, 6.5, 3.7, 4.6, 0xf0d6ae);
        paint('stone', 18.4, 12.2, 0, 1.45, 1.3, 1.55, style.ink);
        for (const side of [-1, 1]) {
          paint('cone', 8.8, 19.4, side * 3.25, 2.45, 8.4, 2.25, 0x6f4d3b, side * .13, .12, .22);
          paint('stone', 11.9, 14.7, side * 3.5, 1.18, 1.15, .88, 0x3e3935);
          if (hasFixedLegs) for (const x of [-10, 5]) paint('post', x, 3.25, side * 3.7, 3.2, 7, 3, style.hoof, 0, 0, -.18);
        }
        paint('soft', -19.5, 9.1, -1.8, 16.4, 6.2, 6.6, 0xb9623d, .22, -.43, .26);
        paint('stone', -27.2, 7.7, -4.4, 7.9, 3.4, 4.6, 0xf0ddc0, .19, -.35, .25);
        return;
      }
      if (id === 'marten') {
        paint('soft', -5.8, 8.1, 0, 20.5, 5.8, 6.2, 0x80604a, .12, .18);
        paint('stone', 10.1, 10.4, 0, 6.4, 4.8, 4.8, 0xc6a378);
        paint('stone', 15.3, 10.1, 0, 1.4, 1.25, 1.5, style.ink);
        for (const side of [-1, 1]) {
          paint('cone', 8.5, 16.1, side * 3.0, 1.8, 5.5, 1.65, 0x5b4439, side * .12, .1, .18);
          if (hasFixedLegs) for (const x of [-11, 5]) paint('post', x, 2.7, side * 3.25, 2.7, 5.7, 2.45, style.hoof, 0, 0, -.16);
        }
        paint('soft', -21.5, 7.7, -1.4, 15.8, 4.1, 4.9, 0x76543f, .18, -.4, .2);
        paint('stone', -29, 6.65, -3.1, 5.7, 2.6, 3.45, 0x4f4038, .16, -.25, .14);
        for (const x of [-22, -26, -30]) paint('box', x, 8.1, -1.9, 1.1, 1.2, 5.1, 0xb59062, 0, .25, .12);
        return;
      }
      const fox = id === 'fox';
      const rabbit = id === 'rabbit';
      const coat = fox ? 0xc07441 : rabbit ? 0xbda882 : 0x806765;
      const lightCoat = fox ? 0xd59663 : rabbit ? 0xd4c4a7 : 0x9c7971;
      const scale = fox ? 1.22 : rabbit ? .78 : 1;
      const shape = (kind, x, y, z, sx, sy, sz, color, rx, ry, rz) =>
        paint(kind, x * scale, y * scale, z * scale, sx * scale, sy * scale, sz * scale, color, rx, ry, rz);
      shape('soft', -3, 10, 0, 14, 7.2, 6.8, coat, .2, .23);
      shape('soft', 8, 13, 0, 8.1, 6.1, 5.6, lightCoat, 0, .24);
      shape('stone', 13, 12, 0, rabbit ? 4.2 : 7, 3.4, 4.4, rabbit ? coat : style.cream);
      shape('stone', 16.3, 13, 0, 1.7, 1.6, 1.8, style.ink);
      for (const z of [-3.8, 3.8]) {
        shape(rabbit ? 'soft' : 'cone', 7, rabbit ? 21 : 19, z * .9,
          rabbit ? 2 : 2.8, rabbit ? 7.3 : 7, rabbit ? 2.1 : 2.9, coat, z * .063, .1, .22);
        shape('stone', 10.5, 15.5, z * 1.2, 1.15, 1.2, 1.1, 0x342e29);
        if (hasFixedLegs) {
          for (const x of [-10, 6]) shape('post', x, 3.5, z, rabbit ? 5 : 3.7, 7.5, 3.6, style.ink, 0, 0, -.2);
        }
        if (rabbit) shape('cone', 10.5, 19, z * .5, 1.35, 4.8, 1.25, 0x9a7957, .17, 0, -.2);
      }
      if (rabbit) shape('soft', -15, 10, 0, 4.2, 4.2, 4.2, style.cream, .19, .2);
      else {
        shape('soft', -17, 9, -2, 12, fox ? 5.3 : 3.8, fox ? 5.4 : 4.3, coat, .25, -.35, .32);
        shape('stone', -23, 7.6, -4, 7, 3.6, 4, fox ? style.cream : 0x644e50, .23, -.31, .31);
      }
    }
    for (const id of legacyCreatures) recipes[id] = (paint) => quadruped(paint, id);

    function deer(paint) {
      paint('soft', -3, 19, 0, 16.8, 8.2, 6.8, 0xe8dfca, .17, .48);
      paint('stone', 8, 19.5, .4, 9.4, 8.1, 6.4, 0xd9c9af, 0, .47);
      paint('post', 13.3, 24.6, 0, 7.4, 17.5, 8, 0xe9dec5, .04, 0, -.57);
      paint('soft', 18.5, 31, .1, 6.8, 5.1, 4.1, 0xe8e0ce, .2, .32);
      paint('stone', 23.3, 29.6, .2, 4.8, 2.8, 3.2, 0xc7b7a2);
      paint('stone', 26.7, 30, 0, 1.4, 1.5, 2.1, 0x68625b);
      paint('stone', -17.8, 21.2, .4, 5.5, 3.6, 3.3, 0xf0e6d2, 0, .1, .54);
      for (const side of [-1, 1]) {
        paint('stone', 15.7, 34, side * 4.7, 4.6, 2.2, 4.1, 0xcfc1aa, -.17, side * .45, .23);
        paint('stone', 20.7, 32.5, side * 3.4, 1.1, 1.25, 1.15, 0x514f48);
        paint('post', 15.9, 38, side * 3.8, 2.1, 10, 1.9, 0x8e795e, side * .28, 0, .5);
        paint('post', 12.2, 44, side * 5.6, 1.6, 9, 1.35, 0x9d8668, side * .18, 0, .43);
        paint('post', 16.5, 42.4, side * 5.1, 1.4, 6.8, 1.3, 0xa08a6e, side * .22, 0, -.51);
      }
    }

    function ibex(paint) {
      paint('soft', -2, 14.4, 0, 15.9, 7.8, 7.4, 0xb09270, .17, .33);
      paint('stone', -9.1, 12.7, -.4, 8.2, 5.4, 6.8, 0x8f775e, -.13, .23);
      paint('post', 9.6, 18.4, 0, 9.4, 14.3, 9.4, 0xb49a7a, -.08, 0, -.62);
      paint('soft', 15.4, 23.6, 0, 6.2, 5.1, 4.8, 0xab8f73, 0, .1);
      paint('stone', 19.1, 21.4, .2, 4, 2.7, 3.5, 0x6d6459, .12);
      paint('cone', 16.3, 17.9, .1, 2.8, 6.7, 2, 0x544e46, .2, .12, Math.PI + .28);
      paint('stone', -16.4, 17.6, .4, 4.7, 3.1, 3.4, 0x80705d, .23, .2, .62);
      for (const side of [-1, 1]) {
        paint('stone', 12.8, 24.8, side * 5.2, 4.2, 2, 3.8, 0xbc9d78, .12, side * .31, .15);
        paint('post', 13.1, 30.5, side * 3.6, 3.3, 10, 3.1, 0x71665d, side * .14, 0, .43);
        paint('post', 8.1, 35.8, side * 4.4, 2.8, 10, 2.5, 0x827466, side * .15, 0, 1.14);
        paint('post', 2.9, 35.1, side * 4.6, 2, 8, 2, 0x9d896f, side * -.08, 0, 2);
        paint('stone', 17.3, 24.5, side * 4.5, 1.05, 1.16, 1.08, 0x403d3a);
      }
    }

    function pheasant(paint) {
      paint('soft', -2, 10.2, 0, 10.2, 5.8, 5.5, 0xb67b43, .16, .16);
      paint('stone', -1.8, 10.4, 3.2, 8.7, 3.7, 2.9, 0xa46c4c, .1, .16);
      paint('stone', -2.5, 10.4, -3.1, 8.7, 3.7, 2.9, 0xa46c4c, .1, -.16);
      paint('post', 6.7, 13, .1, 6.4, 8.4, 6, 0x42634f, .08, 0, -.35);
      paint('cylinder', 6.9, 14.4, .1, 3.3, 1.4, 3, 0xdfd8c3, .1, 0, -.29);
      paint('soft', 8.4, 17.8, .1, 3.5, 3.1, 3.1, 0x3b6153, .2, .3);
      paint('cone', 12.1, 17.4, .1, 1.4, 3.5, 1.3, 0xc9aa65, 0, 0, -Math.PI / 2);
      for (const side of [-1, 1]) {
        paint('stone', 9.5, 18.5, side * 2.5, 1.75, 1.35, .8, 0xb95948);
        paint('stone', 9.8, 19, side * 2.92, .55, .55, .48, 0x413c36);
        paint('stone', -15.8, 10.7, side * 2.1, 12.7, 1.8, 2.25, side > 0 ? 0xb38a52 : 0x8e684a, .08, side * .1, -.15);
      }
      paint('stone', -17.4, 12.3, -.1, 12, 1.4, 1.95, 0xc49b62, 0, .06, -.17);
    }

    function hedgehog(paint) {
      paint('soft', -3, 7.2, 0, 11.8, 7.1, 7.5, 0x79664f, .19, .27);
      paint('stone', 6.3, 5.5, .1, 7.2, 4.5, 5.9, 0xb2a084, .11, .25);
      paint('stone', 11.8, 4.9, .1, 4.9, 2.8, 3.4, 0xb9a889);
      paint('stone', 15, 4.7, .1, 1.8, 1.55, 1.9, 0x514b46);
      for (const side of [-1, 1]) {
        paint('stone', 7.8, 7.1, side * 3.8, 1.2, 1.2, 1.15, 0x4e4740);
        paint('stone', 4.9, 9, side * 4.4, 1.8, 2.4, 1.6, 0xa58b72, .18);
      }
      for (let i = 0; i < 14; i += 1) {
        const angle = i * 2.399;
        const radius = i < 8 ? .62 : .88;
        paint('cone', -3.5 + Math.cos(angle) * 11 * radius, 7.4 + (i < 8 ? 5.1 : 2.7), Math.sin(angle) * 7.6 * radius,
          1.8, 5.6, 1.7, i % 3 ? 0x9b8569 : 0xc0a37d, Math.sin(angle) * .58, 0, -.51 - Math.cos(angle) * .49);
      }
    }

    function egret(paint, probing = false) {
      paint('soft', -3.5, 17.3, 0, 10, 5.6, 5, 0xe8e5d4, .1, .25);
      paint('stone', -4.4, 17.2, 3, 8.7, 3.8, 2.8, 0xf0eddd, .12, .13);
      paint('stone', -5.2, 17.3, -3, 8.9, 3.8, 2.8, 0xdad8ca, .12, -.15);
      paint('stone', -12.6, 17.3, .1, 6.1, 2.5, 2.4, 0xece7d8, .1, .11, -.24);
      if (probing) {
        paint('post', 5.7, 21, .1, 5.1, 11, 5, 0xf2eee0, .03, 0, -.83);
        paint('post', 12.8, 23.1, .1, 3.6, 11, 3.7, 0xece8db, .03, 0, -1.75);
        paint('post', 19.4, 18.8, .1, 3.4, 10.8, 3.5, 0xf4efe4, .02, 0, -2.34);
        paint('soft', 23.4, 14.8, .1, 3.9, 2.7, 2.6, 0xf0ebda, .13, .21);
        paint('cone', 27, 11.4, .1, 1.8, 8.8, 1.55, 0xc4a45b, 0, 0, -2.31);
        return;
      }
      paint('post', 5.5, 21.2, .1, 5.3, 10.2, 5.1, 0xf2eee0, .04, 0, -.36);
      paint('post', 7.1, 28, .1, 3.5, 9.5, 3.6, 0xebe6d8, .04, 0, .14);
      paint('post', 8.9, 33.8, .1, 3.8, 8.9, 3.6, 0xf4efe4, .01, 0, -.52);
      paint('soft', 11.7, 37.2, .1, 4.3, 2.85, 2.75, 0xf0ebda, .2, .18);
      paint('cone', 18.5, 36.4, .1, 1.9, 10.2, 1.75, 0xc4a45b, 0, 0, -Math.PI / 2 - .08);
      for (const side of [-1, 1]) paint('stone', 12.5, 38, side * 2.43, .83, .76, .7, 0x514f48);
    }

    Object.assign(recipes, { deer, ibex, pheasant, hedgehog, egret: (paint) => egret(paint) });

    const colors = { orc: 0xb27850, elf: 0x8da177, human: 0x6f8990, dryad: 0x76915a, fungi: 0xafa07f, river: 0x548579, moth: 0x5a6d80 };
    const skins = { orc: 0x9ba56b, elf: 0xd9bd8b, human: 0xd1a77a, dryad: 0x957c50, fungi: 0xd1b992, river: 0xa98568, moth: 0xd9c4a5 };
    const residentRecipes = { dryad: 'dryad-resident', fungi: 'fungi-resident', river: 'river-resident', moth: 'moth-resident' };
    const recipeFor = (id, clan) => recipes[id === 'camp-resident' ? residentRecipes[clan] ?? id : id] ?? recipes.station;
    const shoulders = { orc: 7.4, elf: 5.2, human: 5.6, dryad: 5.8, fungi: 5.4, river: 6.55, moth: 5.5 };
    const geometryFor = (id = 'station', clan = 'human', leader = false) => model(id + (id.startsWith('camp-') ? ':' + clan : '') + (leader ? ':leader' : ''),
      (paint) => recipeFor(id, clan)(paint, colors[clan] ?? colors.human, clan, leader));
    const fireGeometry = (stage = 'ready') => campArt
      ? model('fire-base:' + stage, (paint) => campArt.fireBase(paint, stage))
      : geometryFor('soil');
    const shelterGeometry = (stage = 1, kind = 'shelter') => campArt
      ? model('camp-shelter:' + kind + ':' + stage, (paint) => (campArt.homes?.[kind] ?? campArt.shelter)(paint, stage))
      : geometryFor(stage === 'building' ? 'shelter-frame' : 'camp-shelter');
    const workerPreview = (clan = 'human') => model('camp-resident:preview:' + clan, (paint) => {
      recipeFor('camp-resident', clan)(paint, colors[clan] ?? colors.human, clan, true);
      for (const x of [-2.9, 2.9]) {
        paint('post', x, 4.3, 0, 4.2, 9.2, 4.1, style.ink);
        paint('box', x, 1.1, 1.2, 3.15, 2.2, 4.6, style.hoof);
      }
      const shoulder = shoulders[clan] ?? shoulders.human;
      paint('post', shoulder, 13.2, .9, 4.6, 10.2, 4.7, clan === 'dryad' ? 0x87704b : colors[clan] ?? colors.human, -.21, 0, .16);
      paint('stone', shoulder + 1, 8.9, 2.1, 2.1, 2.65, 2.1, skins[clan] ?? skins.human);
      if (clan === 'moth' && creatureArt) {
        creatureArt.mothLantern((shape, x, y, z, ...rest) => paint(shape, x + shoulder + 1, y + 8.9, z + 2.1, ...rest));
      }
    });
    const mesh = (geometry, surface = material) => {
      const object = new THREE.Mesh(geometry, surface);
      object.castShadow = object.receiveShadow = surface === material;
      return object;
    };
    const vegetation = (geometry) => mesh(geometry, grassMaterial);
    const woodland = [[358, 218, .78], [390, 207, 1.08], [424, 192, .88]].map(([x, y, scale], index) => {
      const tree = mesh(geometryFor('meadow-pine'));
      tree.name = '3d-meadow-pine';
      tree.visible = false;
      tree.scale.setScalar(scale);
      tree.rotation.y = hash(index + 831) * turn;
      group.add(tree);
      return { x, y, tree, clear: false };
    });
    const tuftGeometry = model('meadow-tuft', (paint) => tuft(paint, 5, 9.2, 3.2, [0x839859, 0x789356, 0xa4aa66]));
    const grass = new THREE.InstancedMesh(tuftGeometry, grassMaterial, grassBudget);
    grass.name = '3d-meadow-grass';
    grass.count = 0;
    grass.frustumCulled = false;
    grass.receiveShadow = true;
    grass.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    group.add(grass);

    const wool = model('sheep-body', (paint) => {
      paint('soft', -1, 13, 0, 16, 9.4, 8, 0xe5d5b2, .13, .6);
      paint('stone', 8, 14, 0, 9, 8, 8.1, 0xe4d6bb, 0, .35);
      paint('stone', -8, 15, 1, 9, 8, 7.5, 0xeee0c0, .17, .3);
      paint('stone', -16, 12, .1, 5.7, 5, 5, 0xd5c8ab, 0, .23);
    });
    const sheepFace = model('sheep-face', (paint) => {
      paint('soft', 4, 0, 0, 5.5, 4.5, 4.4, 0x555457, .12, .2);
      paint('stone', 7.7, -1.4, 0, 3.5, 3.1, 3.7, 0x434447, 0, .28);
      paint('stone', 2, 3.1, 0, 4.4, 2.5, 4.5, 0xe6d7ba, .12, .19);
      for (const z of [-5.3, 5.3]) {
        paint('stone', 2, 1, z, 3.5, 1.65, 4, 0x696160, .1, z * -.18, .1);
        paint('stone', 6.2, 1.2, z * .7, 1.1, 1.05, .93, 0x303035);
      }
    });
    const sheepLeg = new THREE.CylinderGeometry(1.5, 1.05, 1, 4);
    const sheepHoof = new THREE.BoxGeometry(2.65, 2.1, 2.4);
    const flock = scene.MeadowFlock?.create({ seed: 19741, count: 5, isDry: (x, y) => dryGround(x, y) });
    const flockRigs = [];
    function rigSheep() {
      const root = new THREE.Group();
      root.name = '3d-meadow-sheep';
      root.visible = false;
      const body = mesh(wool);
      const head = mesh(sheepFace);
      const legs = [];
      const hooves = [];
      root.add(body, head);
      for (let i = 0; i < 4; i += 1) {
        legs.push(mesh(sheepLeg, limbMaterial));
        hooves.push(mesh(sheepHoof, hoofMaterial));
        root.add(legs[i], hooves[i]);
      }
      group.add(root);
      return { root, body, head, legs, hooves };
    }
    for (let i = 0; i < 5; i += 1) flockRigs.push(rigSheep());
    const hipFront = [-10, 8, -10, 8];
    const hipSide = [-4.6, -4.6, 4.6, 4.6];
    const occupied = (node) => {
      const id = idOf(node);
      const footprint = shelterIds.has(id) ? 'camp-hall' : scene.FrontierRules?.footprintIds?.[id] ?? id;
      return scene.EntityScale?.profile(footprint, node.mergeLevel);
    };
    const landing = new THREE.Group();
    landing.name = '3d-placement-preview';
    landing.visible = false;
    const ringGeometry = new THREE.RingGeometry(.955, 1, 48);
    ringGeometry.rotateX(-Math.PI / 2);
    const ring = mesh(ringGeometry, ringMaterial);
    const ghost = mesh(geometryFor('grass'), validMaterial);
    landing.add(ring, ghost);
    group.add(landing);
    const workFrame = mesh(shelterGeometry('building'));
    workFrame.name = '3d-shelter-frame';
    workFrame.visible = false;
    let campShelterKind = 'shelter';
    const grainGeometry = model('grain-kernels', (paint) => paint('stone', 0, 0, 0, 1.95, .9, 1.4, 0xe8c77e));
    const grains = new THREE.InstancedMesh(grainGeometry, material, 48);
    grains.name = '3d-work-grain';
    grains.frustumCulled = false;
    grains.count = 0;
    grains.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    group.add(workFrame, grains);
    const lineGeometry = new THREE.BufferGeometry();
    const linePoints = new THREE.BufferAttribute(new Float32Array(48), 3);
    lineGeometry.setAttribute('position', linePoints);
    lineGeometry.setDrawRange(0, 0);
    const lineMaterial = new THREE.LineBasicMaterial({ color: 0xece4c6 });
    const fishLines = new THREE.LineSegments(lineGeometry, lineMaterial);
    fishLines.name = '3d-fishing-lines';
    fishLines.frustumCulled = false;
    const floatGeometry = model('fish-float', (paint) => {
      paint('stone', 0, 0, 0, 2.5, 1.85, 2.4, 0xd6b571);
      paint('cone', 0, 1.4, 0, 1.25, 4.1, 1.25, 0xc16b49);
    });
    const floats = new THREE.InstancedMesh(floatGeometry, material, 8);
    floats.name = '3d-fishing-floats';
    floats.frustumCulled = false;
    floats.count = 0;
    floats.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    group.add(fishLines, floats);
    const quarry = mesh(geometryFor('quarry-stones'));
    quarry.name = '3d-quarry-stones';
    quarry.visible = false;
    group.add(quarry);
    function effectInstances(name, geometry, limit, surface = material) {
      const batch = new THREE.InstancedMesh(geometry, surface, limit);
      batch.name = name;
      batch.count = 0;
      batch.frustumCulled = false;
      batch.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      group.add(batch);
      return batch;
    }
    const mineChips = effectInstances('3d-stone-chips', model('stone-chip', (paint) =>
      paint('stone', 0, 0, 0, 1.9, 1.7, 1.75, 0xb0b4a7)), 28);
    const gatheredFruit = effectInstances('3d-gathered-fruit', model('gathered-fruit', (paint) =>
      paint('stone', 0, 0, 0, 1.9, 1.95, 1.85, 0xce8550)), 20);
    const rippleGeometry = new THREE.RingGeometry(.8, 1, 22);
    rippleGeometry.rotateX(-Math.PI / 2);
    const rippleMaterial = new THREE.MeshBasicMaterial({ color: 0xb9d1ba, transparent: true, opacity: .49,
      depthWrite: false, side: THREE.DoubleSide });
    const ripples = effectInstances('3d-fishing-ripples', rippleGeometry, 16, rippleMaterial);
    const frogRippleMaterial = new THREE.MeshBasicMaterial({ color: 0xdaf8d1, transparent: true, opacity: .64,
      depthWrite: false, side: THREE.DoubleSide });
    const frogRipples = effectInstances('3d-frog-ripples', rippleGeometry, 12, frogRippleMaterial);
    frogRipples.renderOrder = 5;
    const egretRipples = effectInstances('3d-egret-ripples', rippleGeometry, 6, rippleMaterial);
    egretRipples.renderOrder = 5;
    const fireSparks = effectInstances('3d-fire-sparks', shapes.stone, 18, sparkMaterial);
    const fieldProps = new Map();

    let patches = [];
    let wetRegions = [];
    let occupancy = [];
    let tufts = [];
    let cells = new Map();
    let geometryKey = '';
    let lastWind;
    let lastTime;
    let grassTime = -Infinity;
    let viewTime = 0;
    let placement = null;
    let activityTime = 0;
    let activityResynced = false;
    let worldMinute = null;
    let worldWeather = null;
    let activityClock = false;
    let jobs = [];
    const activeJobs = new Map();
    let litFire = null;

    function setActivity({ jobs: entries = [], elapsedMs = 0, minute, weather } = {}) {
      activityClock = true;
      activityResynced = true;
      activityTime = Number.isFinite(elapsedMs) ? Math.max(0, elapsedMs) : 0;
      worldMinute = Number.isFinite(minute) ? (minute % 1440 + 1440) % 1440 : null;
      worldWeather = typeof weather === 'string' ? weather : weather?.id;
      jobs = (Array.isArray(entries) ? entries : []).filter((job) => (jobKinds.has(job?.kind) || mistJobs.has(job?.kind))
        && job.actorUid != null && finite(job)
        && Number.isFinite(job.start) && Number.isFinite(job.end) && job.end > job.start);
      readJobs();
      showQuarry();
    }

    const minuteOfDay = () => worldMinute ?? (360 + activityTime * 1440 / (scene.FrontierRules?.dayMs ?? 180000)) % 1440;

    function afterDark() {
      const minute = minuteOfDay();
      return minute < 345 || minute >= 1170;
    }

    function readJobs() {
      activeJobs.clear();
      for (const job of jobs) {
        if (job.start > activityTime || job.end <= activityTime) continue;
        const key = String(job.actorUid);
        const current = activeJobs.get(key);
        if (!current || current.start <= job.start) activeJobs.set(key, job);
      }
    }

    function aroundTree(point, tree) {
      const shape = occupied(point);
      return ((point.x - tree.x) / ((shape?.rx ?? 24) + 19)) ** 2
        + ((point.y - tree.y) / ((shape?.ry ?? 14) + 13)) ** 2 < 1;
    }

    function showWoodland() {
      for (const entry of woodland) entry.tree.visible = entry.clear && !(placement && aroundTree(placement, entry));
    }

    function nearFootprint(point, site, rx, ry) {
      const shape = occupied(site);
      return ((point.x - site.x) / ((shape?.rx ?? 24) + rx)) ** 2
        + ((point.y - site.y) / ((shape?.ry ?? 14) + ry)) ** 2 < 1;
    }

    function decorationClear(point, rx, ry) {
      return leaderGround(point.x, point.y) && !occupancy.some((site) => nearFootprint(point, site, rx, ry));
    }

    function visibleDecoration(point, rx, ry) {
      return decorationClear(point, rx, ry) && !(placement && nearFootprint(point, placement, rx, ry));
    }

    function showQuarry() {
      const enabled = scene.FrontierRules?.cards || [...activeJobs.values()].some(({ kind }) => kind === 'mine');
      quarry.visible = Boolean(enabled) && visibleDecoration(quarrySite, 17, 9);
    }

    function resourceSite(job) {
      if (job.kind === 'fire-forage') return job;
      const target = job.targetId === 'berry' && occupancy.find((node) => node.uid != null
        && String(node.uid) === String(job.targetUid) && idOf(node) === 'berry');
      if (target) return target;
      const stone = job.kind === 'mine';
      const offsets = stone ? [[0, 0], [0, 16], [0, -19], [-25, 12], [23, 13], [0, 30], [0, -32], [-45, -13]]
        : [[0, 0], [23, 0], [-23, 0], [0, 13], [0, -13], [19, 12], [-19, -12]];
      for (const [x, y] of offsets) {
        const point = { x: job.x + x, y: job.y + y };
        if (decorationClear(point, stone ? 17 : 14, stone ? 9 : 8)) return point;
      }
      return job;
    }

    function siteType(node) {
      return node.sparse && ['camp-granary', 'camp-cistern'].includes(idOf(node)) ? 'stockpile' : idOf(node);
    }

    function berryStage(node) {
      if (node.fruitStage === 'bare' || node.wilted || node.population === 0) return 'bare';
      if (node.fruitStage === 'growing' || node.fruitStage === 'ripe') return node.fruitStage;
      return node.food > 0 || (node.food == null && Boolean(scene.FrontierRules?.cards?.berry)) ? 'ripe' : 'bare';
    }

    const fruitGeometry = (stage) => creatureArt
      ? model('berry-fruit:' + stage, (paint) => creatureArt.berryFruit(paint, stage === 'ripe'))
      : geometryFor('fruit');

    function getModel(key, node) {
      const id = idOf(node);
      const clan = settlerClans[id] ?? node.clan;
      const worker = node.leader || Boolean(settlerClans[id]);
      const type = settlerClans[id] ? 'camp-resident' : siteType(node);
      const signature = type + ':' + (clan ?? '') + (worker ? ':worker' : '');
      const previous = models.get(key);
      if (previous?.signature === signature) return previous;
      if (previous) group.remove(previous.root);
      const root = new THREE.Group();
      root.name = '3d-' + id;
      root.userData.uid = node.uid;
      const fire = fireIds.has(id);
      const shelter = shelterIds.has(id);
      const geometry = id === 'granary' ? warehouseGeometry(warehouseLevel(node), warehouseVariant(node.variant))
        : fire ? fireGeometry() : shelter ? shelterGeometry(id === 'shelter-frame' ? 'building' : node.level ?? 1, shelterKind(node.kind))
        : geometryFor(type, clan, worker);
      const art = (id === 'grass' || id === 'sedge' ? vegetation : mesh)(geometry);
      root.add(art);
      const gait = ambientCreatures[id] ?? optionalWalkers[id];
      const walkingArt = optionalWalkers[id] && model(id + '-walking', (paint) => quadruped(paint, id, false));
      const legs = gait?.toes.map(() => {
        const leg = mesh(sheepLeg, limbMaterial);
        const hoof = mesh(sheepHoof, hoofMaterial);
        hoof.scale.set(gait.leg * .58, gait.leg * .5, gait.leg * .61);
        leg.visible = hoof.visible = !walkingArt;
        root.add(leg, hoof);
        return { leg, hoof };
      });
      const water = id === 'pond' || id === 'marsh' ? mesh(geometryFor(id + 'Water')) : null;
      const fruit = id === 'berry' ? mesh(fruitGeometry('ripe')) : null;
      const leader = worker ? makeLeaderRig(root, art, clan, Boolean(node.leader)) : null;
      if (water) root.add(water);
      if (fruit) {
        fruit.name = '3d-berry-fruit';
        root.add(fruit);
      }
      let flame;
      if (fire && campArt) {
        flame = mesh(model('campfire-flame', campArt.fireFlame), flameMaterial);
        flame.name = '3d-campfire-flame';
        flame.visible = false;
        root.add(flame);
      }
      group.add(root);
      const frogAir = id === 'frog' && creatureArt ? model('frog-extended', (paint) => creatureArt.frog(paint, true)) : null;
      const record = { root, art, water, fruit, legs, gait, walkingArt, leader, frogAir, fire, flame, shelter,
        fixedArt: art.geometry, signature, growth: null };
      models.set(key, record);
      return record;
    }

    function campNodes(camp) {
      if (!camp) return [];
      if (Array.isArray(camp)) return camp;
      const entries = Object.entries(camp.sites ?? {}).map(([kind, site]) => ({
        ...site, id: site.kind ?? 'camp-' + kind, level: camp.levels?.[kind] ?? 1, clan: camp.clan, sparse: camp.sparse,
      }));
      if (finite(camp.leader)) {
        entries.push({ ...camp.leader, uid: camp.leader.uid ?? -1, id: 'camp-resident', clan: camp.clan, leader: true });
      } else if (entries.some(({ id }) => id === 'camp-hall')) {
        entries.push({ id: 'camp-resident', x: 602, y: 223, clan: camp.clan });
      }
      if (finite(camp.shelter)) {
        const id = camp.shelter.built === false || camp.shelter.stage === 'building' ? 'shelter-frame' : 'camp-shelter';
        entries.push({ ...camp.shelter, id, uid: camp.shelter.uid ?? -2 });
      }
      return entries;
    }

    function sync(nodes, nextPatches, camp, animals) {
      // 个体节点已经一羊一个，旧的整体羊群采样让位，避免草甸上画两遍。
      flock?.setCount?.(animals ? animals.ibex ?? 0 : 5);
      patches = nextPatches ?? [];
      wetRegions = patches.filter(({ terrain }) => terrain === 'coast' || terrain === 'ocean');
      campShelterKind = shelterKind(camp?.shelterKind);
      const units = [...(nodes ?? []), ...campNodes(camp)].filter(finite);
      occupancy = units.filter((node) => !node.leader);
      for (const entry of woodland) {
        entry.clear = patches.length > 0 && !occupancy.some((point) => aroundTree(point, entry));
        surfacePosition(entry.tree.position, entry.x, entry.y);
      }
      showWoodland();
      surfacePosition(quarry.position, quarrySite.x, quarrySite.y);
      showQuarry();
      const active = new Set();
      for (let index = 0; index < units.length; index += 1) {
        const node = units[index];
        const id = idOf(node);
        if (!id) continue;
        const key = node.uid == null ? id + ':' + index : String(node.uid);
        const record = getModel(key, node);
        record.node = node;
        active.add(key);
        if (record.leader) {
          record.root.visible = !node.hidden;
          syncLeader(record);
          continue;
        }
        // 幼崽小一圈、老兽大一圈：阶段由主程序按出生日算好随节点传进来。
        const stageScale = node.stage === 'young' ? .85 : node.stage === 'old' ? 1.05 : 1;
        record.size = record.shelter ? 1 : sizeOf(node) * stageScale;
        if (id === 'granary') {
          const level = warehouseLevel(node);
          const variant = warehouseVariant(node.variant);
          record.root.userData.level = level;
          record.root.userData.variant = variant;
          record.art.geometry = warehouseGeometry(level, variant);
        }
        record.goal = plants.has(id) && (node.wilted || node.population === 0) ? .39
          : plants.has(id) ? .76 + Math.min(5, node.population ?? 2) * .086 : 1;
        record.growth ??= record.goal;
        record.root.scale.setScalar(record.size);
        record.root.visible = !node.hidden && !(creatures.has(id) && node.population === 0);
        if (plants.has(id)) {
          record.art.material = record.goal < .5 ? wiltMaterial : id === 'berry' ? material : grassMaterial;
        }
        if (record.fruit) {
          const stage = berryStage(node);
          record.fruit.visible = stage !== 'bare';
          record.fruit.userData.stage = stage;
          if (stage !== 'bare') record.fruit.geometry = fruitGeometry(stage);
        }
        if (id === 'frog') {
          syncFrog(record);
          continue;
        }
        if (record.legs && (!record.walk || record.walk.homeX !== node.x || record.walk.homeY !== node.y)) {
          const seed = (Number(node.uid) || node.x * 17 + node.y * 29) * 3.88;
          record.walk = { homeX: node.x, homeY: node.y, x: node.x, y: node.y, seed, choice: 0, phase: hash(seed),
            heading: hash(seed + 1) * turn, waitUntil: viewTime + 320 + hash(seed + 2) * 690 };
        }
        const position = record.walk ?? node;
        surfacePosition(record.root.position, position.x, position.y);
        if (record.shelter) record.pose = { uid: node.uid, x: node.x, y: node.y };
        if (creatures.has(id)) record.pose = {
          uid: node.uid, x: position.x, y: position.y,
          facing: Math.cos(record.walk?.heading ?? record.art.rotation.y) < 0 ? -1 : 1,
          kind: 'rest', body: { lift: 0 },
        };
      }
      for (const [key, { root }] of models) if (!active.has(key)) {
        group.remove(root);
        models.delete(key);
      }
      const hasMoth = units.some((node) => (settlerClans[idOf(node)] ?? node.clan) === 'moth' && (node.leader || settlerClans[idOf(node)]));
      if (hasMoth && !lanternLight.parent) group.add(lanternLight);
      if (!hasMoth && lanternLight.parent) lanternLight.removeFromParent();
      const hasCampfire = units.some((node) => fireIds.has(idOf(node)));
      if (hasCampfire && !fireLight.parent) group.add(fireLight);
      if (!hasCampfire && fireLight.parent) fireLight.removeFromParent();
      updateCamp();
      const solids = occupancy.map((node) => {
        const shape = occupied(node);
        return { x: node.x, y: node.y, rx: (shape?.rx ?? 24) + 4, ry: (shape?.ry ?? 14) + 3 };
      });
      const key = JSON.stringify([patches, solids]);
      if (geometryKey === key) return;
      geometryKey = key;
      tufts = scene.MeadowMotion?.buildMeadow(patches, solids, grassBudget, dryGround) ?? [];
      cells = scene.MeadowMotion?.indexTufts(tufts) ?? new Map();
      grass.count = tufts.length;
      for (let i = 0; i < tufts.length; i += 1) {
        const tuft = tufts[i];
        tuft.surface = new THREE.Vector3();
        surfacePosition(tuft.surface, tuft.x, tuft.y, .3);
        tuft.heading = hash(i + 91) * turn;
      }
      grassTime = -Infinity;
    }

    function makeLeaderRig(root, art, clan, main) {
      const dryad = clan === 'dryad';
      const moth = clan === 'moth' && Boolean(creatureArt);
      const scale = workerScale(clan, main);
      art.scale.setScalar(scale);
      const sleeve = model('work-arm:' + clan, (paint) => {
        paint('post', 0, -4.5, .15, 4.7, 10.3, 4.8, dryad ? 0x87704b : moth ? 0x897460 : colors[clan] ?? colors.human);
        paint('stone', 0, -10.2, .5, 2.2, 2.8, 2.1, moth ? 0x4b3f39 : skins[clan] ?? skins.human);
      });
      const arm = new THREE.Group();
      const shoulder = new THREE.Group();
      shoulder.position.set((shoulders[clan] ?? shoulders.human) * scale, (dryad ? 17.4 : 17.7) * scale, .8);
      arm.add(shoulder);
      const hand = mesh(sleeve);
      hand.scale.setScalar(scale);
      shoulder.add(hand);
      const tool = mesh(sleeve);
      tool.visible = false;
      tool.position.set(0, -10.2 * scale, 1.2);
      tool.scale.setScalar(scale);
      shoulder.add(tool);
      let lantern;
      let glow;
      if (moth) {
        lantern = new THREE.Group();
        lantern.name = '3d-moth-lantern';
        lantern.position.set(0, -10.2 * scale, .8 * scale);
        lantern.scale.setScalar(scale);
        lantern.add(mesh(model('moth-lantern', creatureArt.mothLantern)));
        const flame = mesh(model('moth-lantern-flame', (paint) =>
          paint('soft', 0, -4.4, 0, 1.45, 2.2, 1.45, 0xffffff)), lanternMaterial);
        glow = mesh(shapes.soft, glowMaterial);
        glow.name = '3d-moth-lantern-glow';
        glow.position.y = -4.4;
        glow.scale.setScalar(3.9);
        glow.renderOrder = 6;
        lantern.add(flame, glow);
        lantern.visible = false;
        shoulder.add(lantern);
      }
      root.add(arm);
      const bed = mesh(model('field-bedroll', (paint) => {
        paint('box', 15, .9, 0, 36, 2.8, 16, 0xb7a174);
        paint('soft', 23, 3.4, 0, 12, 3.7, 7.1, 0x8d9c70, .05, .15);
        paint('soft', 3, 2.1, 0, 7.8, 3.3, 6.2, 0xd2ba88, 0, .2);
      }));
      bed.visible = false;
      root.add(bed);
      const legs = [-1, 1].map((side) => {
        const leg = mesh(sheepLeg, limbMaterial);
        const boot = mesh(sheepHoof, hoofMaterial);
        boot.scale.set(dryad ? 1.65 : 1.48, 1.3, 2.1);
        root.add(leg, boot);
        return { leg, boot, side };
      });
      return { legs, dryad, main, arm, shoulder, tool, bed, lantern, glow, usedArrival: false, trip: null, work: null, returnTrip: null };
    }

    function toolFor(kind) {
      return model('work-tool:' + kind, (paint) => {
        if (kind === 'mine') {
          paint('post', 0, 5, 0, 1.9, 23.8, 1.8, style.lightBark, .09);
          paint('stone', 0, 15.2, 1.0, 8.1, 2.2, 1.6, 0x778485, .12, .1, -.07);
          paint('stone', 6.4, 14.7, .8, 3.4, 1.2, 1.22, 0xa7aca3, -.1, .04, -.37);
          paint('stone', -5.6, 15.8, .5, 3.2, 1.27, 1.2, 0x9ea69f, .06, .03, .25);
        } else if (kind === 'forage' || kind === 'fire-forage') {
          paint('cylinder', 0, .1, 1.4, 4.1, 3.7, 3.7, 0x9c774a);
          paint('cylinder', 0, 2.05, 1.4, 4.35, .7, 3.95, 0xc4a06a);
          for (const side of [-1, 1]) {
            paint('post', side * 2.8, 4.3, 1.4, 1.02, 4.7, 1.02, 0xa18050, 0, 0, side * .37);
          }
          paint('post', 0, 6.7, 1.4, .96, 4.4, .96, 0xb69761, 0, 0, Math.PI / 2);
          paint('stone', -1.25, 2.7, .8, 1.5, 1.2, 1.15, 0xbd7c4f, .13, .26);
          paint('stone', 1.25, 2.7, 1.8, 1.4, 1.2, 1.15, 0xcf8a53, .17, .41);
        } else if (kind === 'fire-light') {
          paint('stone', 0, 2.5, .75, 3.8, 2.2, 2.65, 0x989a8d, .24, .31, .26);
          paint('stone', 1.6, 4, 1.75, 2.7, 1.1, 1.4, 0xc2b194, -.11, .27, -.21);
        } else if (kind === 'fire-build' || kind === 'fire-tend') {
          for (const side of [-1, 1]) {
            paint('post', side * 1.9, 3, .3, 2.9, 11.1, 2.7, side > 0 ? style.lightBark : style.bark, .3, 0, side * .18);
          }
        } else if (kind === 'chop' || kind === 'build' || kind === 'tend' || kind === 'craft' || kind === 'shelter-upgrade') {
          paint('post', 0, 4, 0, 1.6, kind === 'chop' ? 17 : 13, 1.6, style.lightBark, .1);
          if (kind === 'chop') {
            paint('stone', 1.9, 11.9, -.2, 4.3, 3.3, 1.5, 0x87918b, .22, .05, -.18);
            paint('box', 5.6, 11.9, -.2, 1.5, 4.1, 1.2, 0xadb6ae, .1, 0, -.08);
          } else if (kind === 'build' || kind === 'craft' || kind === 'shelter-upgrade') {
            paint('box', 0, 10.1, 0, kind === 'craft' ? 5.8 : 8.1, 3.6, 3.4, 0x8b8172);
          } else {
            paint('stone', 0, -2.8, .2, 3.2, 2.5, 1.1, 0x858b79);
          }
        } else if (kind === 'fish') {
          paint('post', 0, 8, 0, 2.05, 24, 2.05, style.lightBark);
          paint('post', 0, 24, 0, 1.07, 11, 1.2, 0xbf9c65);
          paint('stone', 0, 28.8, 0, .85, 1.75, .83, 0xead194);
        } else if (kind === 'hunt') {
          for (const side of [-1, 1]) {
            paint('post', 1.9, 5.2 * side, 0, 1.65, 10.2, 1.62, style.lightBark, 0, 0, -.35 * side);
            paint('post', 5.3, 12.3 * side, 0, 1.4, 7.8, 1.34, 0xb2905f, 0, 0, -1.1 * side);
          }
          paint('post', 7.8, 0, 0, .47, 28.3, .47, 0xe4cf9c);
        } else if (kind === 'feed') {
          paint('hat', 0, 0, -.4, 3.8, 2.1, 3.4, 0xc1a064, Math.PI);
          paint('stone', 0, .1, -.4, 3.2, 1.1, 2.7, 0xdfbb68);
        } else {
          paint('box', 0, 2, 0, 5.2, .8, 6.4, 0xded2a2, .24, .14, .08);
          paint('box', -.9, 2.4, 0, .5, .25, 5.1, 0xa49669, .24, .14, .08);
        }
      });
    }

    const squareMap = () => patches[0]?.shape === 'square';
    const dryGround = (x, y) => !squareMap() || waterAt(x - 500, (y - 295) / plane) == null
      && !wetRegions.some((patch) => frontierIsland?.mistWater(patch, { x, y }) > 1e-7);
    const leaderGround = (x, y) => entityScale.containsLand(patches, { x, y }, 12, 8) && dryGround(x, y);
    const smooth = (ratio) => ratio * ratio * (3 - 2 * ratio);
    function canWalk(from, to) {
      if (!squareMap()) return [0, .16, .32, .5, .68, .84, 1].every((ratio) =>
        leaderGround(from.x + (to.x - from.x) * ratio, from.y + (to.y - from.y) * ratio));
      if (!leaderGround(from.x, from.y) || !leaderGround(to.x, to.y)) return false;
      const steps = Math.max(6, Math.ceil(walkDistance(from, to) / 13));
      for (let step = 1; step < steps; step += 1) {
        const { x, y } = between(from, to, step / steps);
        if (!leaderGround(x, y)) return false;
      }
      return true;
    }
    const yawToward = (from, to) => Math.atan2(to.x - from.x, (to.y - from.y) / plane);
    const walkDistance = (from, to) => Math.hypot(to.x - from.x, (to.y - from.y) / plane);
    const between = (a, b, amount) => ({ x: a.x + (b.x - a.x) * amount, y: a.y + (b.y - a.y) * amount });
    const groundAt = (point) => height(point.x - 500, (point.y - 295) / plane);
    const waterAtPoint = (point) => waterAt(point.x - 500, (point.y - 295) / plane);
    const waterDepthAtPoint = (point) => waterDepthAt(point.x - 500, (point.y - 295) / plane);
    const frogGround = { shore: [5, 4] };
    const bayStops = [[682, 393], [665, 400], [705, 381], [695, 402], [650, 407], [711, 368], [625, 401], [695, 363]];
    const frogCanHop = (node, from, to) => [0.25, 0.5, 0.75, 1].every((mix) => {
      const point = between(from, to, mix);
      return traversable(node, frogGround, point.x, point.y, from);
    });

    function frogPose(record, point, level, kind, phase, water = false, pitch = 0, squash = 1) {
      const { root, art, frog, node } = record;
      const lift = level - groundAt(point);
      root.position.set(point.x - 500, level, (point.y - 295) / plane);
      art.geometry = (phase === 'air' || phase === 'swim') && record.frogAir ? record.frogAir : record.fixedArt;
      art.rotation.set(0, -frog.heading, pitch, 'YXZ');
      art.scale.y = squash;
      frog.position = point;
      record.pose = { uid: node.uid, ...point, facing: Math.cos(frog.heading) >= 0 ? 1 : -1, kind,
        body: { phase, water, lift: Math.max(0, lift), hitHeight: (water ? 8 : 8 * squash) * record.size + lift } };
    }

    function syncFrog(record) {
      const { node } = record;
      const frog = record.frog;
      const wet = frog?.route.find(({ kind }) => kind === 'swim')?.to
        ?? (['enter', 'swim'].includes(frog?.jump?.kind) ? frog.jump.to : null);
      if (!frog || frog.home.x !== node.x || frog.home.y !== node.y || (wet && waterAtPoint(wet) == null)
        || (frog.jump?.kind === 'exit' && waterAtPoint(frog.jump.from) == null)) {
        const seed = (Number(node.uid) || node.x * 17 + node.y * 29) * 4.17;
        const home = { x: node.x, y: node.y };
        record.frog = { home, position: home, heading: .34 + hash(seed) * .45, seed, visits: 0, route: [],
          waitUntil: viewTime + 260 + hash(seed + 3) * 260 };
        frogPose(record, home, groundAt(home), 'rest', 'rest');
      }
    }

    function visitBay(record, reach) {
      const { frog, node } = record;
      let route;
      let nearest = reach;
      for (const [x, y] of bayStops) {
        const water = { x, y };
        const bed = waterAtPoint(water);
        if (bed == null || [[10, 0], [-10, 0], [0, 5.6], [0, -5.6]].some(([dx, dy]) =>
          waterAtPoint({ x: x + dx, y: y + dy }) == null)) continue;
        const angle = Math.atan2((y - 295) / plane, x - 500);
        for (const distance of [31, 37, 44, 51, 57]) {
          const shore = { x: x - Math.cos(angle) * distance, y: y - Math.sin(angle) * distance * plane };
          const travel = walkDistance(frog.position, shore);
          if (travel >= nearest || walkDistance(frog.home, shore) > reach
            || !frogCanHop(node, frog.position, shore)) continue;
          const hops = Math.ceil(travel / 30);
          const approach = travel < 7 ? [] : Array.from({ length: hops }, (_, index) =>
            ({ kind: 'land', to: between(frog.position, shore, (index + 1) / hops) }));
          const launch = approach.length ? shore : frog.position;
          route = [...approach, { kind: 'enter', to: water }, { kind: 'swim', to: water }, { kind: 'exit', to: launch }];
          nearest = travel;
        }
      }
      return route;
    }

    function frogRoute(record) {
      const { frog, node } = record;
      const rain = worldWeather === 'rain' || worldWeather === 'storm';
      const visit = frog.visits++;
      if (visit === 0 || (rain && visit % 4 !== 3) || visit % (worldWeather === 'snow' ? 5 : 2) === 0) {
        const route = visitBay(record, rain ? 116 : 82);
        if (route) return route;
      }
      for (let choice = 0; choice < 10; choice += 1) {
        const seed = frog.seed + visit * 7.37 + choice * 3.19;
        const angle = hash(seed) * turn;
        const reach = 13 + hash(seed + 1.7) * 24;
        const to = { x: frog.home.x + Math.cos(angle) * reach, y: frog.home.y + Math.sin(angle) * reach * plane };
        const length = walkDistance(frog.position, to);
        if (length > 8 && length <= 42 && frogCanHop(node, frog.position, to)) return [{ kind: 'land', to }];
      }
      if (walkDistance(frog.position, frog.home) > 8 && frogCanHop(node, frog.position, frog.home)) return [{ kind: 'land', to: frog.home }];
      return [];
    }

    function animateFrog(record) {
      const { frog } = record;
      if (!frog.jump && viewTime >= frog.waitUntil) {
        if (!frog.route.length) frog.route = frogRoute(record);
        const next = frog.route.shift();
        if (next) {
          const from = frog.position;
          const wet = next.kind === 'swim' || next.kind === 'enter';
          const fromWet = next.kind === 'swim' || next.kind === 'exit';
          const startY = fromWet ? (waterAtPoint(from) ?? groundAt(from)) - 3 : groundAt(from);
          const endY = wet ? (waterAtPoint(next.to) ?? groundAt(next.to)) - 3 : groundAt(next.to);
          if (next.kind !== 'swim') frog.heading = Math.atan2((next.to.y - from.y) / plane, next.to.x - from.x);
          const duration = next.kind === 'swim' ? (worldWeather === 'rain' || worldWeather === 'storm' ? 1660 : 1360)
            : clamp(walkDistance(from, next.to) * 9 + 260, 470, 810);
          frog.jump = { ...next, from, startY, endY, duration, at: viewTime };
        } else frog.waitUntil = viewTime + 950;
      }
      const jump = frog.jump;
      if (!jump) {
        const squash = 1 + Math.sin(viewTime * .004 + frog.seed) * .024;
        frogPose(record, frog.position, groundAt(frog.position), 'rest', 'rest', false, 0, squash);
        return;
      }
      const time = clamp((viewTime - jump.at) / jump.duration, 0, 1);
      if (jump.kind === 'swim') {
        const movement = Math.sin(time * Math.PI) * 5;
        const point = { x: jump.to.x + Math.cos(frog.heading) * movement, y: jump.to.y + Math.sin(frog.heading) * movement * plane };
        frogPose(record, point, jump.endY + Math.sin(time * Math.PI * 5) * .9, 'swim', time < .16 ? 'splash' : 'swim', true, -.045);
      } else {
        const flight = clamp((time - .20) / .70, 0, 1);
        const ease = smooth(flight);
        const point = between(jump.from, jump.to, ease);
        const lift = Math.sin(flight * Math.PI) * (jump.kind === 'land' ? 13 : 21);
        const level = jump.startY + (jump.endY - jump.startY) * ease + lift;
        const landed = flight >= 1;
        const wet = jump.kind === 'enter' && landed;
        if (wet && frog.splash?.jump !== jump) frog.splash = { point: jump.to, at: viewTime, jump };
        const phase = wet ? 'splash' : landed ? 'land' : flight === 0 ? 'crouch' : 'air';
        frogPose(record, point, level, wet ? 'swim' : 'hop', phase, wet,
          flight > 0 && !landed ? .22 * Math.cos(flight * Math.PI) : 0, phase === 'crouch' ? .77 : landed ? .87 : 1);
      }
      if (time < 1) return;
      frog.jump = null;
      frog.waitUntil = viewTime + (frog.route.length ? 0 : 640 + hash(frog.seed + frog.visits) * 530);
    }

    function updateFrogRipples() {
      let count = 0;
      for (const record of models.values()) {
        const splash = record.frog?.splash;
        if (!splash || !record.root.visible || count >= 10) continue;
        const level = waterAtPoint(splash.point);
        if (level == null) continue;
        const age = viewTime - splash.at;
        for (const delay of [0, 150]) {
          const expansion = (age - delay) / 740;
          if (expansion < 0 || expansion > 1) continue;
          effectAt(frogRipples, count++, splash.point.x - 500, level + .35, (splash.point.y - 295) / plane,
            2.5 + 7.4 * expansion);
        }
      }
      frogRipples.count = count;
      if (count) frogRipples.instanceMatrix.needsUpdate = true;
    }

    function standFor(job, from, worker) {
      const candidates = [];
      if (mistJobs.has(job.kind)) {
        if (canWalk(from, job)) return [job];
        const path = squareDetour(from, job, canWalk);
        if (path.length) return path;
      }
      if ((job.kind === 'fish' || job.kind === 'toilet' || job.kind === 'patrol' || job.kind === 'rest' && !job.targetId)
        && (job.kind !== 'patrol' || patrolClear(job, worker))) candidates.push(job);
      if (job.kind === 'sleep' && job.targetId) {
        for (const [dx, dy] of [[-39, 14], [33, 19], [-31, 26], [20, -25]]) {
          candidates.push({ x: job.x + dx, y: job.y + dy });
        }
      }
      const facing = Math.atan2((from.y - job.y) / plane, from.x - job.x);
      const shape = job.targetId && job.kind !== 'fire-forage' && occupied({ id: job.targetId });
      const resource = job.kind === 'mine' || job.kind === 'forage' || job.kind === 'fire-forage'
        || fireWork.has(job.kind) || job.kind === 'shelter-upgrade';
      for (const turnOffset of [0, .72, -.72, 1.43, -1.43, Math.PI]) {
        const angle = facing + turnOffset;
        const close = job.kind === 'social' || job.kind === 'greet';
        const base = close ? 17 : job.kind === 'feed' ? 22 : job.kind === 'build' ? 24 : resource ? 20 : 18;
        const distance = Math.max(base, shape && !close
          ? 1 / Math.hypot(Math.cos(angle) / (shape.rx + 5), Math.sin(angle) * plane / (shape.ry + 4)) + 2 : 0);
        const spot = { x: job.x + Math.cos(angle) * distance, y: job.y + Math.sin(angle) * distance * plane };
        const occupiedSpot = (resource || job.kind === 'patrol') && !patrolClear(spot, worker);
        if (!occupiedSpot) candidates.push(spot);
      }
      const direct = candidates.find((point) => canWalk(from, point));
      if (direct) return [direct];
      for (const point of candidates) {
        const path = squareDetour(from, point, canWalk);
        if (path.length) return path;
      }
      return wetRegions.length ? [] : [from];
    }

    const patrolClear = (point, worker) => !occupancy.some((site) => site.uid !== worker?.uid && nearFootprint(point, site, 5, 4));

    function patrolWaypoint(goal, worker) {
      for (const [dx, dy] of [[-36, 14], [35, -15], [-31, 2], [26, 7], [-25, -10]]) {
        const point = { x: goal.x + dx, y: goal.y + dy };
        if (canWalk(goal, point) && [.25, .5, .75, 1].every((step) => patrolClear(between(goal, point, step), worker))) return point;
      }
      return goal;
    }

    function patrolPose(route, paused) {
      const { goal, waypoint, begins, travel } = route;
      const duration = 3050;
      const time = Math.max(0, activityTime - begins - travel);
      const going = Math.floor(time / duration) % 2 === 0;
      const progress = paused ? .3 : Math.min(1, time % duration / (duration - 510));
      const from = going ? goal : waypoint;
      const to = going ? waypoint : goal;
      const distance = walkDistance(from, to);
      const path = smooth(progress);
      return {
        ...between(from, to, path),
        yaw: distance > 1 && progress < 1 ? yawToward(from, to) : yawToward(to, pondFloat),
        pace: paused || distance <= 1 ? 0 : Math.sin(progress * Math.PI) ** .55 * .86,
        phase: (distance * path / 14.5) * turn, kind: 'patrol', working: true,
      };
    }

    function squareDetour(from, to, clear) {
      if (!squareMap() || !leaderGround(to.x, to.y)) return [];
      const waypoints = patches.flatMap((patch) => {
        if (!wetRegions.includes(patch)) return [patch];
        const points = frontierIsland?.mistPoints(patch);
        if (!points) return [];
        const alongX = Math.abs(points.near.x - points.far.x) > 1;
        return [points.near, points.far].flatMap((bank) => [-1, 0, 1].map((side) => ({
          gx: patch.gx, gz: patch.gz, x: bank.x + (alongX ? 0 : side * 89),
          y: bank.y + (alongX ? side * 89 * plane : 0),
        })));
      });
      const parents = new Map();
      const queue = [];
      for (const point of waypoints) if (clear(from, point)) {
        parents.set(point, null);
        queue.push(point);
      }
      for (let i = 0; i < queue.length; i += 1) {
        const point = queue[i];
        if (clear(point, to)) {
          const reverse = [to];
          for (let step = point; step; step = parents.get(step)) reverse.push(step);
          return reverse.reverse();
        }
        for (const next of waypoints) {
          if (parents.has(next) || Math.abs(next.gx - point.gx) + Math.abs(next.gz - point.gz) > 1 || !clear(point, next)) continue;
          parents.set(next, point);
          queue.push(next);
        }
      }
      return [];
    }

    function walkLegs(points) {
      let distance = 0;
      const legs = [];
      for (let i = 1; i < points.length; i += 1) {
        const from = points[i - 1];
        const to = points[i];
        const length = walkDistance(from, to);
        if (length < 1) continue;
        legs.push({ from, to, length, before: distance });
        distance += length;
      }
      return { legs, distance };
    }

    function travelLeg(path, distance) {
      return path.legs.find(({ before, length }) => distance <= before + length) ?? path.legs.at(-1);
    }

    function workPose(record, job, paused) {
      const { node, leader } = record;
      const previous = leader.anchor ?? record.pose ?? node;
      if (job) {
        const partner = (job.kind === 'social' || job.kind === 'greet') && models.get(String(job.targetUid));
        const person = partner?.leader ? partner.pose ?? partner.node : null;
        const personalRest = (job.kind === 'sleep' || job.kind === 'rest') && !job.targetId;
        const shelter = job.targetId === 'shelter' && occupancy.find(({ id }) => id === 'camp-shelter');
        const resource = job.kind === 'mine' || job.kind === 'forage' || job.kind === 'fire-forage';
        const site = shelter || (personalRest ? node : resource ? resourceSite(job) : job);
        const destination = finite(person) ? { ...job, x: person.x, y: person.y } : { ...job, x: site.x, y: site.y };
        const identity = [job.id ?? job.kind, job.start].join(':');
        const key = [identity, site.x, site.y].join(':');
        if (leader.work?.key !== key) {
          const waypoints = standFor(destination, previous, node);
          const goal = waypoints.at(-1) ?? previous;
          const path = walkLegs([previous, ...waypoints]);
          const retargeted = leader.work?.identity === identity;
          const begins = Math.max(job.start, leader.relocatedAt ?? job.start, retargeted ? activityTime : job.start);
          const travel = Math.min(Math.max(1, job.end - begins) * .48, Math.max(180, Math.min(2200, path.distance * 20)));
          leader.work = { key, identity, begins, goal, path, progress: 0, travel, reachable: waypoints.length > 0 };
          if (job.kind === 'patrol') leader.work.waypoint = patrolWaypoint(goal, node);
          leader.trip = leader.returnTrip = null;
        }
        const { goal, path, travel, begins, reachable } = leader.work;
        if (!reachable) return { x: goal.x, y: goal.y, yaw: yawToward(goal, destination), pace: 0, phase: 0,
          kind: 'rest', working: false };
        const relocating = leader.relocatedAt === begins && activityTime <= begins;
        const next = (paused && !relocating) || path.distance < 2 ? 1 : clamp((activityTime - begins) / travel, 0, 1);
        const progress = leader.work.progress = Math.max(leader.work.progress, next);
        const distance = path.distance * smooth(progress);
        const leg = travelLeg(path, distance);
        const working = progress >= 1;
        if (working && job.kind === 'patrol') return patrolPose(leader.work, paused);
        return {
          ...(leg ? between(leg.from, leg.to, clamp((distance - leg.before) / leg.length, 0, 1)) : goal),
          yaw: working ? (job.kind === 'sleep' && job.targetId ? yawToward(destination, goal)
            : yawToward(goal, job.kind === 'fish' ? pondFloat : destination)) : yawToward(leg.from, leg.to),
          pace: working ? 0 : Math.sin(progress * Math.PI) ** .47,
          phase: distance / 16.5 * turn, kind: job.kind, working,
        };
      }
      if (leader.work) {
        leader.work = null;
        if (!paused && walkDistance(previous, node) > 2) {
          const waypoints = canWalk(previous, node) ? [node] : squareDetour(previous, node, canWalk);
          if (waypoints.length) leader.returnTrip = { path: walkLegs([previous, ...waypoints]), time: viewTime };
        }
      }
      const trip = leader.returnTrip;
      if (!trip) return null;
      const progress = paused ? 1 : clamp((viewTime - trip.time) / Math.min(2200, Math.max(540, trip.path.distance * 19)), 0, 1);
      if (progress >= 1) {
        leader.returnTrip = null;
        return null;
      }
      const distance = trip.path.distance * smooth(progress);
      const leg = travelLeg(trip.path, distance);
      if (!leg) return null;
      return {
        ...between(leg.from, leg.to, clamp((distance - leg.before) / leg.length, 0, 1)),
        yaw: yawToward(leg.from, leg.to), pace: Math.sin(progress * Math.PI) ** .47,
        phase: distance / 16.5 * turn, kind: 'rest', working: false,
      };
    }

    function animateWorkArm(leader, art, action, paused) {
      const { arm, shoulder, tool, lantern, glow } = leader;
      arm.position.y = art.position.y;
      arm.rotation.copy(art.rotation);
      const actionKind = action?.working ? action.kind : 'rest';
      const kind = actionKind === 'mist-survey' ? 'survey' : actionKind === 'mist-work' ? 'build' : actionKind;
      const clock = paused ? 0 : viewTime;
      const strike = (Math.cos(clock * .009) + 1) / 2;
      const step = Math.sin(action?.phase ?? 0) * (action?.pace ?? 0);
      let pitch = step * .29;
      let roll = .12;
      const minute = minuteOfDay();
      const warmLantern = lantern && action?.kind !== 'sleep' && action?.kind !== 'toilet'
        && (action?.kind === 'patrol' || (kind === 'rest' && (minute < 370 || minute >= 1030)));
      switch (kind) {
        case 'chop': pitch = -.54 - 1.48 * strike; roll = .25; break;
        case 'mine': {
          const beat = paused ? .49 : viewTime % mineCycle / mineCycle;
          const raised = beat < .38 ? smooth(beat / .38) : 1 - smooth(clamp((beat - .38) / .2, 0, 1));
          pitch = -.47 - raised * 1.62;
          roll = .28;
          break;
        }
        case 'fire-forage':
        case 'forage': {
          const beat = paused ? .52 : viewTime % forageCycle / forageCycle;
          pitch = -.74 - .63 * Math.sin(beat * Math.PI) ** 2;
          roll = .19 + .37 * beat;
          break;
        }
        case 'build': pitch = -.67 - .92 * strike; roll = .21; break;
        case 'shelter-upgrade': pitch = -.96 - .86 * strike; roll = .25; break;
        case 'fire-build': pitch = -.55 - .81 * strike; roll = .34; break;
        case 'fire-light': pitch = -1.01 - .26 * Math.sin(clock * .019); roll = .24; break;
        case 'fire-tend': pitch = -.93 - .68 * strike; roll = .36; break;
        case 'craft': pitch = -.85 - .48 * Math.sin(clock * .012) ** 2; roll = .22; break;
        case 'fish': pitch = -1.27 - .19 * Math.sin(clock * .003); roll = .2; break;
        case 'hunt': pitch = -1.39 - .22 * Math.sin(clock * .0028); roll = .22; break;
        case 'sleep': pitch = -.12; roll = .08; break;
        case 'toilet': pitch = -.24; roll = .14; break;
        case 'feed': pitch = -1.05 - .27 * Math.sin(clock * .006); roll = .16 + .24 * strike; break;
        case 'tend': pitch = -.85 - .36 * strike; roll = .23; break;
        case 'social':
        case 'greet': pitch = -1.7; roll = .65 + .31 * Math.sin(clock * .009); break;
        case 'survey': pitch = -1.68; roll = .25; break;
        case 'inspect': pitch = -.86 + .14 * Math.sin(clock * .004); roll = .16; break;
      }
      if (warmLantern) {
        pitch = -.63 + step * .12;
        roll = .36 + .035 * Math.sin(clock * .0029);
      }
      shoulder.rotation.set(pitch, 0, roll);
      tool.visible = !['rest', 'greet', 'social', 'sleep', 'toilet', 'patrol'].includes(kind);
      if (tool.visible) tool.geometry = toolFor(kind);
      if (lantern) {
        lantern.visible = Boolean(warmLantern);
        if (warmLantern) {
          lantern.rotation.set(-pitch + .06 * step, 0, -roll);
          glow.scale.setScalar(3.6 + .55 * Math.sin(clock * .013));
        }
      }
    }

    function idleLeader(record, paused) {
      const { leader, node } = record;
      if (!activityClock) return null;
      if (paused) return leader.idlePose ? { ...leader.idlePose, pace: 0 } : null;
      if (afterDark()) {
        const from = leader.idlePose;
        if (from && walkDistance(from, node) > 2 && canWalk(from, node)) {
          leader.returnTrip = { path: walkLegs([from, node]), time: viewTime };
          leader.idleSince = null;
          leader.idlePose = null;
          return { ...from, pace: 0, kind: 'rest' };
        }
        return null;
      }
      leader.idleSince ??= viewTime;
      const seed = Number(node.uid) * 3.29;
      const duration = 12800 + hash(seed + 2) * 2900;
      const spent = viewTime - leader.idleSince;
      const round = Math.floor(spent / duration);
      const moment = spent % duration;
      if (moment < 2550 || moment >= 10300) {
        leader.idlePose = null;
        return null;
      }
      let goal = null;
      for (let choice = 0; choice < 6; choice += 1) {
        const angle = hash(seed + round * 2.6 + choice * 9.1) * turn;
        const reach = 15 + hash(seed + round * 3.1 + choice * 5.8) * 12;
        const spot = { x: node.x + Math.cos(angle) * reach, y: node.y + Math.sin(angle) * reach * plane };
        if (canWalk(node, spot) && !occupancy.some((site) => {
          if (site.uid != null && site.uid === node.uid) return false;
          const shape = occupied(site);
          return ((spot.x - site.x) / ((shape?.rx ?? 24) + 4)) ** 2 + ((spot.y - site.y) / ((shape?.ry ?? 14) + 3)) ** 2 < 1;
        })) {
          goal = spot;
          break;
        }
      }
      if (!goal) return null;
      const outward = moment < 4650;
      const inward = moment >= 8200;
      const progress = outward ? (moment - 2550) / 2100 : inward ? (10300 - moment) / 2100 : 1;
      const path = smooth(progress);
      const pace = outward || inward ? Math.sin(Math.PI * progress) * .69 : 0;
      const yaw = inward ? yawToward(goal, node) : yawToward(node, goal);
      const distance = walkDistance(node, goal);
      leader.idlePose = {
        x: node.x + (goal.x - node.x) * path, y: node.y + (goal.y - node.y) * path, yaw, pace,
        phase: distance * path / 13.4 * turn, kind: pace > .015 ? 'idle' : 'rest', working: false,
      };
      return leader.idlePose;
    }

    function syncLeader(record) {
      const { node, leader } = record;
      if (leader.home && (leader.home.x !== node.x || leader.home.y !== node.y)) {
        leader.trip = leader.work = leader.returnTrip = leader.idleSince = leader.idlePose = null;
        leader.anchor = { x: node.x, y: node.y };
        leader.relocatedAt = activityTime;
        leader.usedArrival = true;
      }
      leader.home = { x: node.x, y: node.y };
      if (node.arriving && !leader.usedArrival) {
        leader.usedArrival = true;
        for (const [offsetX, offsetY] of [[54, -17], [36, -24], [48, 9], [-43, -13]]) {
          const safe = [0, .2, .4, .6, .8, 1].every((ratio) =>
            leaderGround(node.x + offsetX * ratio, node.y + offsetY * ratio));
          if (!safe) continue;
          leader.trip = {
            x: node.x + offsetX, y: node.y + offsetY, time: viewTime,
            yaw: Math.atan2(-offsetX, -offsetY / plane), distance: Math.hypot(offsetX, offsetY / plane),
          };
          break;
        }
      }
      updateLeader(record, false);
    }

    function updateLeader(record, paused) {
      const { root, art, node, leader } = record;
      const job = activeJobs.get(String(node.uid));
      let action = workPose(record, job, paused);
      if (!job && !action && !leader.trip) {
        for (const [key, other] of activeJobs) {
          if ((other.kind !== 'social' && other.kind !== 'greet') || String(other.targetUid) !== String(node.uid)) continue;
          const host = models.get(key);
          if (host?.leader?.working && host.pose && walkDistance(node, host.pose) < 52) {
            action = { x: node.x, y: node.y, yaw: yawToward(node, host.pose), pace: 0, phase: 0, kind: 'social', working: true };
            break;
          }
        }
      }
      let trip = leader.trip;
      if (trip && ((paused && viewTime === trip.time) || viewTime - trip.time >= 1480)) trip = leader.trip = null;
      if (job || action || trip) {
        leader.idleSince = null;
        leader.idlePose = null;
      } else action = idleLeader(record, paused);
      const progress = trip ? clamp((viewTime - trip.time) / 1480, 0, 1) : 1;
      const path = smooth(progress);
      const x = action?.x ?? (trip ? trip.x + (node.x - trip.x) * path : node.x);
      const y = action?.y ?? (trip ? trip.y + (node.y - trip.y) * path : node.y);
      const restYaw = .37 + Math.sin(viewTime * .0012) * .11;
      const turnHome = clamp((progress - .78) / .22, 0, 1);
      const yaw = action?.yaw ?? (trip
        ? trip.yaw + Math.atan2(Math.sin(restYaw - trip.yaw), Math.cos(restYaw - trip.yaw)) * turnHome : restYaw);
      const cosine = Math.cos(yaw);
      const sine = Math.sin(yaw);
      const pace = action?.pace ?? (trip ? Math.sin(Math.PI * progress) ** .47 : 0);
      const phase = action?.phase ?? (trip ? trip.distance * path / 15.8 * turn : 0);
      const breath = Math.sin(viewTime * .0026) * .38;
      const bob = Math.sin(phase * 2) * pace * .82 + breath;
      surfacePosition(root.position, x, y);
      const sleeping = action?.working === true && action.kind === 'sleep';
      const screened = action?.working && action.kind === 'toilet';
      const crouch = screened ? .21 : action?.working
        && (constructionJobs.has(action.kind) || fireWork.has(action.kind)
          || ['feed', 'tend', 'inspect', 'chop', 'craft', 'hunt', 'mine', 'forage', 'fire-forage'].includes(action.kind)) ? .13 : 0;
      art.rotation.set(sleeping ? 1.52 : crouch, yaw,
        sleeping ? 0 : Math.sin(viewTime * .0018 + phase) * (.014 + pace * .025), 'YXZ');
      art.position.y = sleeping ? 6.1 + breath : bob - (screened ? 3.8 : 0);
      leader.bed.visible = sleeping;
      leader.bed.rotation.y = yaw - Math.PI / 2;
      animateWorkArm(leader, art, action ?? { pace, phase }, paused);
      for (const { leg, boot, side } of leader.legs) {
        leg.visible = boot.visible = !sleeping;
        if (sleeping) continue;
        const legPhase = phase + (side > 0 ? Math.PI : 0);
        const sideX = side * (leader.dryad ? 3.5 : 3.9);
        const step = Math.cos(legPhase) * pace * 4.6;
        const lift = Math.max(0, Math.sin(legPhase)) * pace * 3.45;
        const hipX = cosine * sideX;
        const hipZ = -sine * sideX;
        const footX = hipX + sine * step;
        const footZ = hipZ + cosine * step;
        const footY = height(root.position.x + footX, root.position.z + footZ) - root.position.y + 1.42 + lift;
        const hipY = (leader.dryad ? 10.8 : 12.9) * (leader.main ? 1 : .89) + art.position.y;
        limbDirection.set(hipX - footX, hipY - footY, hipZ - footZ);
        leg.scale.set(1.3, Math.max(.5, limbDirection.length()), 1.3);
        leg.quaternion.setFromUnitVectors(up, limbDirection.normalize());
        leg.position.set((hipX + footX) / 2, (hipY + footY) / 2, (hipZ + footZ) / 2);
        boot.position.set(footX, footY, footZ);
        boot.rotation.y = yaw;
      }
      leader.working = Boolean(action?.working);
      leader.anchor = { x, y };
      const reach = sleeping && leaderGround(x + sine * 17, y + cosine * 17 * plane) ? 17 : 0;
      record.pose = { uid: node.uid, x: x + sine * reach, y: y + cosine * reach * plane, facing: sine < 0 ? -1 : 1,
        kind: action?.kind ?? (trip ? 'arrival' : 'rest'), body: {
          lift: 0, phase: action?.stage ?? (pace ? 'walk' : leader.working ? 'work' : 'rest'),
          ...(sleeping ? { hitHeight: 8 } : screened ? { hitHeight: 15 } : {}),
        } };
    }

    function updateSheep(sheep) {
      for (let i = 0; i < flockRigs.length; i += 1) flockRigs[i].root.visible = false;
      for (const member of sheep) {
        const rig = flockRigs[member.id];
        if (!rig || member.opacity <= 0) continue;
        const { root, body, head, legs, hooves } = rig;
        surfacePosition(root.position, member.x, member.y);
        root.visible = true;
        const facing = Math.atan2(Math.sin(member.heading) * .62 / plane, Math.cos(member.heading));
        const cosine = Math.cos(facing);
        const sine = Math.sin(facing);
        const bounce = Math.sin(member.phase * turn * 2) * Math.min(.8, member.speed * .036);
        body.position.y = bounce;
        body.rotation.y = -facing;
        head.position.set(cosine * 12, 14.8 + bounce - member.grazing * 5.4, sine * 12);
        head.rotation.set(0, -facing, -.07 - member.grazing * .78, 'YXZ');
        for (let index = 0; index < member.hooves.length; index += 1) {
          const hoof = member.hooves[index];
          const x = hoof.x - 500;
          const z = (hoof.y - 295) / plane;
          const footX = x - root.position.x;
          const footZ = z - root.position.z;
          const footY = height(x, z) - root.position.y + 1.12 + hoof.lift * .69;
          const hipX = cosine * hipFront[index] - sine * hipSide[index];
          const hipZ = sine * hipFront[index] + cosine * hipSide[index];
          const hipY = 10.4 + bounce;
          const leg = legs[index];
          limbDirection.set(hipX - footX, hipY - footY, hipZ - footZ);
          leg.scale.y = Math.max(1, limbDirection.length());
          leg.quaternion.setFromUnitVectors(up, limbDirection.normalize());
          leg.position.set((hipX + footX) / 2, (hipY + footY) / 2, (hipZ + footZ) / 2);
          hooves[index].position.set(footX, footY, footZ);
          hooves[index].rotation.y = -facing;
        }
      }
    }

    function updateGrass(time, wind, delta, sheep) {
      if (!scene.MeadowMotion) return;
      if (delta > 0) {
        const feet = sheep.flatMap((member) => member.hooves.map((hoof) => ({
          ...hoof, pressure: hoof.pressure * (member.opacity ?? 1), radius: 15,
        })));
        scene.MeadowMotion.pressGrass(tufts, cells, feet, delta);
      }
      scene.MeadowMotion.bendGrass(tufts, time, wind);
      for (let i = 0; i < tufts.length; i += 1) {
        const tuft = tufts[i];
        transform.position.copy(tuft.surface);
        transform.scale.set(.79, tuft.flat / 12.7, .79);
        transform.rotation.set(Math.sin(tuft.heading + time * .0009) * wind * .2, tuft.heading,
          -clamp(tuft.lean / 33, -.8, .8), 'ZXY');
        transform.updateMatrix();
        grass.setMatrixAt(i, transform.matrix);
      }
      grass.instanceMatrix.needsUpdate = true;
    }

    function traversable(node, gait, x, y, origin) {
      const [marginX, marginY] = gait.shore;
      if (!entityScale.containsLand(patches, { x, y }, marginX, marginY) || !dryGround(x, y)) return false;
      if (idOf(node) === 'fox' && litFire) {
        const { x: fireX, y: fireY } = litFire.node;
        const distance = Math.hypot(x - fireX, (y - fireY) / plane);
        const before = origin ? Math.hypot(origin.x - fireX, (origin.y - fireY) / plane) : 62;
        if (distance < 61 && distance < before) return false;
      }
      return !occupancy.some((site) => {
        if (site === node) return false;
        const shape = occupied(site);
        const rx = (shape?.rx ?? 23) + 7;
        const ry = (shape?.ry ?? 14) + 5;
        if (origin && ((origin.x - site.x) / rx) ** 2 + ((origin.y - site.y) / ry) ** 2 < 1) return false;
        return ((x - site.x) / rx) ** 2 + ((y - site.y) / ry) ** 2 < 1;
      });
    }

    function chooseWalk(walk, node, gait) {
      for (let attempt = 0; attempt < 11; attempt += 1) {
        const serial = walk.seed + walk.choice++ * 2.19;
        const angle = hash(serial) * turn;
        const reach = gait.radius * (.46 + hash(serial + 3.18) * .54);
        const x = walk.homeX + Math.cos(angle) * reach;
        const y = walk.homeY + Math.sin(angle) * reach * plane;
        if (!traversable(node, gait, x, y) || Math.hypot(x - walk.x, (y - walk.y) / plane) < 8) continue;
        let supported = true;
        for (const mix of [.12, .27, .43, .59, .75, .9]) {
          if (traversable(node, gait, walk.x + (x - walk.x) * mix, walk.y + (y - walk.y) * mix, walk)) continue;
          supported = false;
          break;
        }
        if (supported) return { x, y };
      }
      return null;
    }

    function foxEscape(record) {
      const { walk, node, gait } = record;
      const fire = litFire?.node;
      if (!fire || walkDistance(fire, walk) >= 63) {
        walk.escape = null;
        return null;
      }
      if (walk.escape?.id === fire.uid) return walk.escape;
      const away = Math.atan2((walk.y - fire.y) / plane, walk.x - fire.x);
      for (const turn of [0, .49, -.49, .98, -.98, 1.4, -1.4]) {
        const x = walk.x + Math.cos(away + turn) * 48;
        const y = walk.y + Math.sin(away + turn) * 48 * plane;
        if ([.25, .5, .75, 1].every((mix) => {
          const spot = between(walk, { x, y }, mix);
          return traversable(node, gait, spot.x, spot.y, walk);
        })) {
          walk.escape = { x, y, id: fire.uid, kind: 'avoid-fire' };
          return walk.escape;
        }
      }
      return null;
    }

    function fieldGeometry(kind) {
      if (kind === 'mine') return geometryFor('quarry-stones');
      if (kind === 'forage') return geometryFor('wild-fruit');
      return model('field-prop:' + kind, (paint) => {
        if (kind === 'craft') {
          for (const x of [-10, 10]) for (const z of [-5, 5]) paint('post', x, 4, z, 2.7, 9, 2.7, style.bark);
          paint('box', 0, 8.8, 0, 25, 2.4, 15, 0xa68251);
          paint('box', -5, 10.6, 1, 8.8, 2.3, 5.2, 0xc1a16b);
          paint('post', 5, 11.4, -3, 1.9, 11.9, 1.9, 0x847965, Math.PI / 2, .3);
        } else if (kind === 'hunt') {
          paint('stone', 0, .25, 0, 12, .54, 12, 0xa09663);
          for (const [x, z] of [[-6.8, 7], [-3.1, 2.5], [1.3, -3], [5.4, -8.2]]) {
            paint('stone', x - 1.35, .76, z, 1.45, .43, 2.25, 0x6f6146, 0, -.23);
            paint('stone', x + 1.35, .76, z, 1.36, .43, 2.25, 0x6f6146, 0, .2);
          }
        } else {
          for (const [x, z, y, scale] of [[-9, 8, 9, 1.05], [4, 11, 9, 1], [12, 3, 8, .86]]) {
            paint('stone', x, y, z, 10 * scale, 13 * scale, 8.5 * scale, 0x698650, .3, z * .08);
            paint('stone', x + 1.5, y + 4, z + 1, 7.3 * scale, 10 * scale, 7.5 * scale, 0x87985a, .16, z * .05);
          }
        }
      });
    }

    function showProp(key, kind, point) {
      const geometry = fieldGeometry(kind);
      let prop = fieldProps.get(key);
      if (!prop) {
        prop = mesh(geometry);
        fieldProps.set(key, prop);
        group.add(prop);
      } else {
        prop.geometry = geometry;
      }
      prop.name = '3d-work-' + kind;
      prop.visible = true;
      prop.scale.setScalar(1);
      surfacePosition(prop.position, point.x, point.y);
      return prop;
    }

    function updateCamp(paused = false) {
      litFire = null;
      let sparkCount = 0;
      for (const record of models.values()) {
        if ((!record.fire && !record.shelter) || !record.root.visible) continue;
        const { node, root, art, flame } = record;
        if (record.shelter) {
          const job = [...activeJobs.values()].find(({ kind, targetUid, x, y }) => kind === 'shelter-upgrade'
            && (targetUid === node.uid || (x === node.x && y === node.y)));
          const worker = job && models.get(String(job.actorUid));
          const level = node.level ?? 1;
          const home = shelterKind(node.kind);
          const stage = worker?.leader?.working ? 'upgrading-' + (job.targetLevel ?? level + 1)
            : idOf(node) === 'shelter-frame' ? 'building' : level;
          if (record.campStage !== stage || root.userData.kind !== home) {
            record.campStage = root.userData.stage = stage;
            root.userData.kind = home;
            art.geometry = shelterGeometry(stage, home);
          }
          continue;
        }
        let stage = node.fireStage ?? node.stage ?? 'unlit';
        if (stage === 'lit' && Number.isFinite(node.litUntil) && activityTime >= node.litUntil) stage = 'out';
        if (record.campStage !== stage) {
          record.campStage = root.userData.stage = stage;
          art.geometry = fireGeometry(stage === 'building' ? 'building' : stage === 'out' ? 'spent' : 'ready');
        }
        const burning = stage === 'lit';
        if (flame) flame.visible = burning;
        if (!burning) continue;
        litFire ??= record;
        const moment = paused ? 430 : viewTime;
        const flutter = Math.sin(moment * .015 + node.x);
        const pulse = 1 + flutter * .09 + Math.sin(moment * .024 + node.y) * .065;
        if (flame) {
          flame.scale.set(1 + flutter * .065, pulse, 1 - flutter * .045);
          flame.position.y = 4 * (1 - pulse);
          flame.rotation.y = .12 * flutter;
        }
        for (let i = 0; i < 5 && sparkCount < fireSparks.instanceMatrix.count; i += 1) {
          const age = (moment * .00084 + i * .211) % 1;
          const angle = i * 2.399 + age * .8;
          const spread = 2 + age * (4 + i * .75);
          effectAt(fireSparks, sparkCount++, root.position.x + Math.cos(angle) * spread, root.position.y + 12 + age * 22,
            root.position.z + Math.sin(angle) * spread, .27 + .66 * (1 - age) ** .64, angle);
        }
      }
      for (const [key, job] of activeJobs) {
        if (job.kind !== 'fire-light' || !models.get(key)?.leader?.working) continue;
        const target = models.get(String(job.targetUid));
        if (!target?.fire || !target.root.visible || target.campStage === 'lit') continue;
        const moment = paused ? 410 : viewTime;
        const age = (moment % 780 - 265) / 310;
        if (age < 0 || age > 1) continue;
        const { position } = target.root;
        for (let i = 0; i < 4 && sparkCount < fireSparks.instanceMatrix.count; i += 1) {
          const angle = i * 2.399;
          effectAt(fireSparks, sparkCount++, position.x + Math.cos(angle) * 6 * age,
            position.y + 5 + Math.sin(age * Math.PI) * (9 + i * 2), position.z + Math.sin(angle) * 6 * age,
            .4 + .6 * (1 - age), angle);
        }
      }
      if (litFire) {
        const { position } = litFire.root;
        fireLight.position.set(position.x, position.y + 11, position.z);
      }
      fireLight.intensity = litFire ? 830 + (paused ? 0 : Math.sin(viewTime * .013) * 92) : 0;
      fireSparks.count = sparkCount;
      if (sparkCount) fireSparks.instanceMatrix.needsUpdate = true;
    }

    function effectAt(batch, index, x, y, z, size, angle = 0) {
      transform.position.set(x, y, z);
      transform.rotation.set(0, angle, 0);
      transform.scale.setScalar(size);
      transform.updateMatrix();
      batch.setMatrixAt(index, transform.matrix);
    }

    function miningEffect(key, job, count, paused) {
      const point = resourceSite(job);
      if (!visibleDecoration(point, 17, 9)) return count;
      if (point.x !== quarrySite.x || point.y !== quarrySite.y || !quarry.visible) showProp(key, 'mine', point);
      const flight = paused ? .4 : (viewTime % mineCycle / mineCycle - .55) / .38;
      if (flight < 0 || flight > 1) return count;
      const x = point.x - 500;
      const z = (point.y - 295) / plane;
      for (let i = 0; i < 7 && count < mineChips.instanceMatrix.count; i += 1) {
        const angle = i * 2.399;
        const reach = 4 + (8 + hash(i + 94) * 12) * flight;
        const chipX = x + Math.cos(angle) * reach;
        const chipZ = z + Math.sin(angle) * reach;
        if (!leaderGround(chipX + 500, chipZ * plane + 295)) continue;
        const jump = 7.5 + Math.sin(flight * Math.PI) * (6 + hash(i + 104) * 12) - flight * 7;
        effectAt(mineChips, count++, chipX, height(chipX, chipZ) + jump, chipZ, 1.18 - flight * .42, angle + flight * 2.6);
      }
      return count;
    }

    function gatheringEffect(key, job, actor, count, paused) {
      const point = resourceSite(job);
      const liveTree = idOf(point) === 'berry';
      if (liveTree && berryStage(point) !== 'ripe') return count;
      if (!liveTree && job.kind !== 'fire-forage') {
        if (job.targetId === 'berry' || !visibleDecoration(point, 14, 8)) return count;
        showProp(key, 'forage', point);
      }
      const basket = actor.leader.tool.localToWorld(vertex.set(0, 3.1, 1.4));
      const basketX = basket.x;
      const basketY = basket.y;
      const basketZ = basket.z;
      const x = point.x - 500;
      const z = (point.y - 295) / plane;
      const offsetX = (actor.pose.x - point.x) * (liveTree ? .25 : .17);
      const offsetZ = (actor.pose.y - point.y) * (liveTree ? .25 : .17) / plane;
      const tree = liveTree && models.get(String(point.uid));
      let branchX = x + offsetX;
      let branchY = height(x, z) + (liveTree ? 24 : 12.5);
      let branchZ = z + offsetZ;
      if (tree && creatureArt) {
        let nearest = Infinity;
        for (const [x, y, z] of berryClusters) {
          tree.fruit.localToWorld(vertex.set(x, y, z));
          const distance = (vertex.x - basketX) ** 2 + (vertex.z - basketZ) ** 2;
          if (distance >= nearest) continue;
          nearest = distance;
          branchX = vertex.x;
          branchY = vertex.y;
          branchZ = vertex.z;
        }
      }
      const beat = paused ? .64 : viewTime % forageCycle / forageCycle;
      for (let i = 0; i < 3 && count < gatheredFruit.instanceMatrix.count; i += 1) {
        const flight = (beat - .43 - i * .065) / .28;
        if (flight < 0 || flight > 1) continue;
        const beginX = branchX + i * 2;
        const beginZ = branchZ - i * 2.25;
        effectAt(gatheredFruit, count++, beginX + (basketX - beginX) * flight,
          branchY + (basketY - branchY) * flight + Math.sin(flight * Math.PI) * 5.6,
          beginZ + (basketZ - beginZ) * flight, 1.21 - flight * .19, i + flight);
      }
      return count;
    }

    function workEffects(paused) {
      const attraction = new Map();
      workFrame.visible = false;
      for (const prop of fieldProps.values()) prop.visible = false;
      for (const record of models.values()) {
        const site = record.node.forageSite;
        if (!record.fire || !record.root.visible || !['lit', 'out'].includes(record.campStage)
          || record.node.firstForageDone || !finite(site) || !visibleDecoration(site, 8, 5)) continue;
        const fruit = showProp('campfire-forage:' + record.node.uid, 'forage', site);
        fruit.name = '3d-fire-wild-fruit';
      }
      let count = 0;
      let fishingCount = 0;
      let chipCount = 0;
      let fruitCount = 0;
      let rippleCount = 0;
      for (const [key, job] of activeJobs) {
        const actor = models.get(key);
        if (!actor?.leader?.working) continue;
        const progress = clamp((activityTime - job.start) / (job.end - job.start), 0, 1);
        if (job.kind === 'craft' || job.kind === 'hunt') {
          const prop = showProp(key, job.kind, job);
          prop.scale.setScalar(job.kind === 'hunt' ? .87 + .13 * Math.min(1, progress * 2.7) : 1);
        }
        if (job.kind === 'toilet') showProp(key, job.kind, actor.pose);
        if (job.kind === 'mine') chipCount = miningEffect(key, job, chipCount, paused);
        if (job.kind === 'forage' || job.kind === 'fire-forage') fruitCount = gatheringEffect(key, job, actor, fruitCount, paused);
        if (job.kind === 'fish' && fishingCount < 8 && waterAtPoint(pondFloat) != null) {
          const rod = actor.leader.tool;
          rod.updateWorldMatrix(true, false);
          const end = rod.localToWorld(vertex.set(0, 29, 0));
          const floatX = pondFloat.x - 500;
          const nibble = progress > .49 ? (paused ? .42 : viewTime % 1420 / 1420) : 0;
          const floatY = -11.15 + (paused ? 0 : Math.sin(viewTime * .005) * .55) - Math.max(0, .7 - nibble) * (nibble > .1 ? 1.22 : 0);
          const floatZ = (pondFloat.y - 295) / plane;
          linePoints.setXYZ(fishingCount * 2, end.x, end.y, end.z);
          linePoints.setXYZ(fishingCount * 2 + 1, floatX, floatY, floatZ);
          effectAt(floats, fishingCount++, floatX, floatY, floatZ, 1);
          if (nibble > .15 && nibble < .79 && rippleCount < ripples.instanceMatrix.count) {
            effectAt(ripples, rippleCount++, floatX, -11.75, floatZ, 2.6 + nibble * 12);
          }
        }
        const target = job.kind === 'feed' && models.get(String(job.targetUid));
        if (job.kind === 'build' && leaderGround(job.x, job.y)
          && !occupancy.some((site) => (site.id === 'camp-shelter' || site.id === 'shelter-frame') && walkDistance(site, job) < 6)) {
          if (workFrame.userData.kind !== campShelterKind) {
            workFrame.userData.kind = campShelterKind;
            workFrame.geometry = shelterGeometry('building', campShelterKind);
          }
          workFrame.visible = true;
          surfacePosition(workFrame.position, job.x, job.y);
          const initialScale = campShelterKind === 'treehouse' ? .83 : .38;
          workFrame.scale.y = initialScale + (1 - initialScale) * Math.min(1, progress / .8);
        }
        const feeding = job.kind === 'feed' && target?.walk;
        if (!feeding && job.kind !== 'chop' && job.kind !== 'tend' && !constructionJobs.has(job.kind)) continue;
        const toward = feeding ? Math.min(.55, 12 / Math.max(12, walkDistance(job, actor.pose))) : 0;
        const spot = { x: job.x + (actor.pose.x - job.x) * toward, y: job.y + (actor.pose.y - job.y) * toward };
        if (feeding && !traversable(target.node, target.gait, spot.x, spot.y)) {
          spot.x = job.x;
          spot.y = job.y;
        }
        if (feeding && traversable(target.node, target.gait, spot.x, spot.y)) {
          attraction.set(String(job.targetUid), { ...spot, id: job.id ?? job.start });
        }
        const clock = paused ? 1 : viewTime * .0014;
        for (let i = 0; i < (feeding ? 15 : 6) && count < 48; i += 1) {
          const angle = i * 2.399;
          const radius = (feeding ? 5 : 5.6) + hash(i + 101) * (feeding ? 7.7 : 3.5);
          const flight = paused ? 0 : Math.max(0, Math.sin(clock * 6 + i * .29)) ** 2;
          const x = spot.x + Math.cos(angle) * radius;
          const y = spot.y + Math.sin(angle) * radius * plane;
          if (!leaderGround(x, y)) continue;
          surfacePosition(transform.position, x, y, 1 + flight * (feeding ? 4.5 : 6.8));
          transform.rotation.set(i * .27, i * 1.3, flight * .4);
          transform.scale.setScalar(feeding ? 1.14 : .8 + flight * .25);
          transform.updateMatrix();
          grains.setMatrixAt(count++, transform.matrix);
        }
      }
      grains.count = count;
      if (count) grains.instanceMatrix.needsUpdate = true;
      for (const [batch, used] of [[mineChips, chipCount], [gatheredFruit, fruitCount], [ripples, rippleCount]]) {
        batch.count = used;
        if (used) batch.instanceMatrix.needsUpdate = true;
      }
      lineGeometry.setDrawRange(0, fishingCount * 2);
      floats.count = fishingCount;
      if (fishingCount) {
        linePoints.needsUpdate = true;
        floats.instanceMatrix.needsUpdate = true;
      }
      return { attraction };
    }

    function wildHabit(id, walk, pace, lure, sleepy, paused, dark) {
      const wave = paused ? .64 : (Math.sin(viewTime * .007 + walk.seed) + 1) / 2;
      if (lure?.kind === 'avoid-fire') return { kind: 'avoid-fire', tilt: -.10, height: .87 };
      const feeding = lure && walkDistance(walk, lure) < 3.3;
      if (feeding) return { kind: 'feed', tilt: -.18 - .17 * wave, height: .9 };
      if (pace > .32) {
        return dark && (id === 'fox' || id === 'marten') && walk.phase % 4 > 2.1
          ? { kind: 'stalk', tilt: -.17, height: .76 } : { kind: 'idle', tilt: 0, height: 1 };
      }
      if (id === 'hedgehog') return { kind: 'curl', tilt: 0, height: .9, form: 'curled' };
      if (sleepy && id !== 'fox' && id !== 'marten') return { kind: dark ? 'sleep' : 'rest', tilt: -.035, height: .68 };
      if (id === 'pheasant') {
        return { kind: 'peck', tilt: -.16 - .25 * wave ** 2, height: .85 - .11 * wave };
      }
      if (id === 'deer' || id === 'ibex') return { kind: 'graze', tilt: -.17 - .13 * wave, height: .86 };
      if (id === 'egret') return { kind: 'probe', tilt: -.07 - .16 * wave, height: .87, form: 'egret-probe' };
      if (id === 'fox' || id === 'marten') return { kind: dark ? 'stalk' : 'sniff', tilt: -.12 - .13 * wave, height: .79 };
      return { kind: 'rest', tilt: 0, height: 1 };
    }

    function poseForm(record, form) {
      if (form === 'egret-probe') return model(form, (paint) => egret(paint, true));
      if (form === 'curled') return model('hedgehog-curled', (paint) => {
        paint('soft', 0, 6.1, 0, 9.3, 7.7, 8.7, 0x82694e, .28, .26);
        for (let i = 0; i < 13; i += 1) {
          const angle = i * 2.399;
          const reach = i < 7 ? 5.6 : 7.3;
          paint('cone', Math.cos(angle) * reach, i < 7 ? 10.4 : 6.7, Math.sin(angle) * reach,
            1.8, 4.9, 1.75, i % 3 ? 0x9f8666 : 0xb59673, Math.sin(angle) * .68, 0, -Math.cos(angle) * .68);
        }
      });
      return record.walkingArt || record.fixedArt;
    }

    function moveWild(record, gait, delta, ambient, lure, paused, dark) {
      const { walk, node } = record;
      const id = idOf(node);
      const prefersRest = nocturnal.has(id) !== dark;
      const rhythm = (viewTime + walk.seed * 94) % 9600;
      const sleepy = !lure && prefersRest && (paused || rhythm > 3600);
      if (lure) {
        walk.lure = lure.id;
        walk.target = lure;
        walk.waitUntil = viewTime;
        if (paused && lure.kind !== 'avoid-fire' && traversable(node, gait, lure.x, lure.y)) {
          walk.x = lure.x;
          walk.y = lure.y;
        }
      } else if (walk.lure != null) {
        walk.lure = null;
        walk.target = null;
      }
      let stride = 0;
      if (ambient && !sleepy && delta > 0 && viewTime >= walk.waitUntil) {
        walk.target ??= chooseWalk(walk, node, gait);
        if (!walk.target) walk.waitUntil = viewTime + 850;
        else {
          const dx = walk.target.x - walk.x;
          const dz = (walk.target.y - walk.y) / plane;
          const remaining = Math.hypot(dx, dz);
          const desired = Math.atan2(dz, dx);
          const difference = Math.atan2(Math.sin(desired - walk.heading), Math.cos(desired - walk.heading));
          walk.heading += clamp(difference, -delta * .005, delta * .005);
          const velocity = gait.pace * (lure?.kind === 'avoid-fire' ? 2.05 : lure ? 1.45 : 1) * (.46 + Math.min(1, remaining / 10) * .54)
            * (.44 + .56 * Math.max(0, Math.cos(difference)));
          stride = Math.min(remaining, velocity * delta / 1000);
          const portion = remaining ? stride / remaining : 0;
          const x = walk.x + dx * portion;
          const y = walk.y + dz * portion * plane;
          if (traversable(node, gait, x, y, walk)) {
            walk.x = x;
            walk.y = y;
            walk.phase += stride / (gait.step * 2.25 + 3);
          } else {
            stride = 0;
          }
          if (remaining < 1.4 || !stride) {
            walk.target = null;
            walk.waitUntil = viewTime + 530 + hash(walk.seed + walk.choice) * 1500;
          }
        }
      }

      const pace = delta ? stride * 1000 / delta : 0;
      paintWildPose(record, gait, delta, pace, wildHabit(id, walk, pace, lure, sleepy, paused, dark), paused);
    }

    function paintWildPose(record, gait, delta, pace, habit, paused, surface = null) {
      const { walk, node, root, art, legs } = record;
      const cosine = Math.cos(walk.heading);
      const sine = Math.sin(walk.heading);
      walk.swing ??= 0;
      if (delta) walk.swing += (clamp(pace / gait.pace, 0, 1) - walk.swing) * Math.min(1, delta / 135);
      const bob = Math.cos(walk.phase * turn * 2) * walk.swing * .66;
      surfacePosition(root.position, walk.x, walk.y);
      const ground = root.position.y;
      if (surface != null) root.position.y = surface;
      art.position.y = bob;
      const response = paused ? 1 : Math.min(1, delta / 150);
      walk.tilt = (walk.tilt ?? 0) + (habit.tilt - (walk.tilt ?? 0)) * response;
      walk.height = (walk.height ?? 1) + (habit.height - (walk.height ?? 1)) * response;
      const form = habit.form && (paused || walk.height < .96) ? habit.form : '';
      art.geometry = poseForm(record, form);
      art.scale.y = walk.height;
      art.rotation.set(0, -walk.heading, walk.tilt, 'YXZ');
      for (let index = 0; index < legs.length; index += 1) {
        const { leg, hoof } = legs[index];
        leg.visible = hoof.visible = form !== 'curled';
        if (form === 'curled') continue;
        const [front, side] = gait.toes[index];
        const phase = (walk.phase + (legs.length === 2 ? index * .5 : [0, .51, .67, .19][index])) % 1;
        const move = Math.cos(phase * turn) * gait.step * walk.swing;
        const upStep = Math.max(0, Math.sin(phase * turn)) * gait.step * .53 * walk.swing;
        const hipX = cosine * front - sine * side;
        const hipZ = sine * front + cosine * side;
        const hipY = gait.hip * walk.height + Math.sin(walk.tilt) * front + bob;
        const footX = hipX + cosine * move;
        const footZ = hipZ + sine * move;
        const footFloor = surface ?? height(root.position.x + footX, root.position.z + footZ);
        const footY = footFloor - root.position.y + gait.leg * .6 + upStep;
        limbDirection.set(hipX - footX, hipY - footY, hipZ - footZ);
        leg.scale.set(gait.leg / 1.5, Math.max(.6, limbDirection.length()), gait.leg / 1.5);
        leg.quaternion.setFromUnitVectors(up, limbDirection.normalize());
        leg.position.set((hipX + footX) * .5, (hipY + footY) * .5, (hipZ + footZ) * .5);
        hoof.position.set(footX, footY, footZ);
        hoof.rotation.y = -walk.heading;
      }
      record.pose = { uid: node.uid, x: walk.x, y: walk.y, facing: cosine < 0 ? -1 : 1,
        kind: habit.kind, body: { lift: 0, ...(habit.water ? { water: true } : {}),
          hitHeight: (form === 'curled' ? 6 : hitHeight(node) * walk.height) + root.position.y - ground } };
    }

    const egretBanks = [
      [{ x: 603, y: 398 }, { x: 610, y: 408 }],
      [{ x: 620, y: 394 }, { x: 620, y: 406 }],
      [{ x: 603, y: 398 }, { x: 614, y: 408 }],
      [{ x: 694, y: 345 }, { x: 715, y: 354 }],
      [{ x: 694, y: 355 }, { x: 721, y: 355 }],
    ];

    function findEgretBank(record) {
      const { node, gait, walk } = record;
      let nearest = 91;
      let found = null;
      for (const [bank, shallows] of egretBanks) {
        const depth = waterDepthAtPoint(shallows);
        const distance = walkDistance(walk, bank);
        if (depth == null || depth < 2 || depth > 13 || distance >= nearest) continue;
        if (![.18, .36, .54, .72, 1].every((mix) => {
          const spot = between(walk, bank, mix);
          return traversable(node, gait, spot.x, spot.y, walk);
        })) continue;
        found = { bank, shallows, depth, from: { x: walk.x, y: walk.y },
          length: clamp(distance * 44, 500, 4100), start: viewTime };
        nearest = distance;
      }
      return found;
    }

    function animateEgret(record, delta, paused) {
      const { walk, gait } = record;
      walk.nextWade ??= viewTime + 230 + hash(walk.seed + 41) * 220;
      if (!walk.wade && !paused && viewTime >= walk.nextWade) {
        walk.wade = findEgretBank(record);
        if (!walk.wade) walk.nextWade = viewTime + 3200;
      }
      const visit = walk.wade;
      if (!visit) return false;
      if (waterDepthAtPoint(visit.shallows) == null) {
        Object.assign(walk, visit.bank, { wade: null, nextWade: viewTime + 3200, target: null });
        return false;
      }
      const { from, bank, shallows, length, start } = visit;
      const time = viewTime - start;
      const enterMs = 1040;
      const probeMs = 2600;
      const elapsed = time - length;
      const leaving = elapsed >= enterMs + probeMs;
      const probing = elapsed >= enterMs && !leaving;
      if (elapsed >= enterMs * 2 + probeMs) {
        Object.assign(walk, bank, { wade: null, nextWade: viewTime + 3200, target: null });
        return false;
      }
      let position;
      let heading;
      let surface = null;
      let wet = false;
      if (elapsed < 0) {
        position = between(from, bank, smooth(clamp(time / length, 0, 1)));
        heading = Math.atan2((bank.y - from.y) / plane, bank.x - from.x);
      } else {
        const amount = probing ? 1 : leaving ? 1 - (elapsed - enterMs - probeMs) / enterMs : elapsed / enterMs;
        position = between(bank, shallows, smooth(amount));
        const level = waterAtPoint(position);
        wet = level != null;
        const upper = groundAt(bank);
        const bottom = (waterAtPoint(shallows) ?? -12) - visit.depth;
        surface = upper + (bottom - upper) * smooth(amount) + Math.sin(amount * Math.PI) * 4.2;
        heading = Math.atan2((shallows.y - bank.y) / plane, shallows.x - bank.x);
        if (probing) heading = 0;
        if (leaving) heading += Math.PI;
      }
      const yawDelta = Math.atan2(Math.sin(heading - walk.heading), Math.cos(heading - walk.heading));
      walk.heading += clamp(yawDelta, -.008 * delta, .008 * delta);
      const stride = walkDistance(walk, position);
      walk.phase += stride / 10;
      Object.assign(walk, position);
      const dip = probing ? Math.max(0, Math.sin((elapsed - enterMs) * .0068)) ** 2 : 0;
      const habit = { kind: probing ? 'probe' : elapsed < 0 ? 'idle' : 'wade',
        tilt: -.05 - dip * .2, height: probing ? .85 + (1 - dip) * .075 : 1, water: wet,
        form: probing && dip > .25 ? 'egret-probe' : '' };
      paintWildPose(record, gait, delta, delta ? stride * 1000 / delta : 0, habit, paused, surface);
      if (probing && dip > .79) {
        const point = { x: walk.x + Math.cos(walk.heading) * 23, y: walk.y + Math.sin(walk.heading) * 23 * plane };
        if (waterAtPoint(point) != null && (walk.ripple == null || viewTime - walk.ripple.at > 610)) walk.ripple = { point, at: viewTime };
      }
      return true;
    }

    function updateEgretRipples() {
      let count = 0;
      for (const record of models.values()) {
        const ripple = record.walk?.ripple;
        if (!ripple || count >= egretRipples.instanceMatrix.count) continue;
        const level = waterAtPoint(ripple.point);
        const age = (viewTime - ripple.at) / 570;
        if (level == null || age > 1) continue;
        effectAt(egretRipples, count++, ripple.point.x - 500, level + .29, (ripple.point.y - 295) / plane, 1.7 + age * 4.7);
      }
      egretRipples.count = count;
      if (count) egretRipples.instanceMatrix.needsUpdate = true;
    }

    function animate({ time = 0, wind = 45, paused = false, getPose, ambient } = {}) {
      const delta = !paused && lastTime !== undefined ? clamp(time - lastTime, 0, 80) : 0;
      lastTime = time;
      viewTime += delta;
      if (!activityResynced) activityTime += delta;
      activityResynced = false;
      readJobs();
      const breeze = clamp(wind / 100, 0, 1);
      const dark = afterDark();
      let litLantern;
      for (const record of models.values()) if (record.leader) {
        updateLeader(record, paused);
        const lamp = record.leader.lantern;
        if (lamp?.visible && record.root.visible && (!litLantern || record.pose?.kind === 'patrol')) litLantern = lamp;
      }
      if (litLantern) litLantern.localToWorld(lanternLight.position.set(0, -4.4, 0));
      lanternLight.intensity = litLantern ? 420 + Math.sin(viewTime * .009) * 42 : 0;
      updateCamp(paused);
      const { attraction } = workEffects(paused);
      const sheep = flock?.sample({ time: viewTime, patches, nodes: occupancy }) ?? [];
      updateSheep(sheep);
      if (viewTime - grassTime >= 34 || lastWind !== breeze) {
        const grassDelta = delta > 0 ? Math.min(80, viewTime - Math.max(0, grassTime)) : 0;
        updateGrass(viewTime, breeze, grassDelta, sheep);
        grassTime = viewTime;
        lastWind = breeze;
      }
      for (const record of models.values()) {
        const { root, art, water, fruit, node, size, goal } = record;
        if (record.leader) continue;
        const id = idOf(node);
        if (id === 'frog') {
          if (root.visible) animateFrog(record);
          continue;
        }
        if (plants.has(id)) {
          const response = paused ? 1 : 1 - Math.exp(-delta / 290);
          record.growth += (goal - record.growth) * response;
          root.scale.set(size * (.75 + record.growth * .25), size * record.growth, size * (.75 + record.growth * .25));
          art.rotation.z = -Math.sin(viewTime * .003 + node.x * .044) * breeze * (id === 'berry' || id === 'sapling' ? .039 : .123);
          if (fruit) fruit.rotation.z = art.rotation.z;
        }
        if (water) {
          const capacity = node.mergeLevel === 2 ? id === 'pond' ? 7 : 5 : id === 'pond' ? 3 : 2;
          const level = clamp((node.water ?? 0) / capacity, 0, 1);
          water.position.y = (id === 'pond' ? -1.65 : -1.2) + level * 2.15 + Math.sin(viewTime * .003 + node.x) * .17;
          water.scale.x = water.scale.z = .69 + level * .31;
        }
        if (!creatures.has(id)) continue;
        const walk = record.legs && (!record.walkingArt || ambient === true);
        if (record.walkingArt) {
          art.geometry = walk ? record.walkingArt : record.fixedArt;
          for (const { leg, hoof } of record.legs) leg.visible = hoof.visible = walk;
        }
        if (walk) {
          if (id === 'egret' && root.visible && ambient !== false && animateEgret(record, delta, paused)) continue;
          const escape = id === 'fox' ? foxEscape(record) : null;
          const lure = escape ?? attraction.get(String(node.uid));
          if (root.visible) moveWild(record, record.gait, delta, ambient !== false, lure, paused, dark);
          continue;
        }
        const pose = getPose?.(node.uid);
        const jump = Math.max(0, pose?.body?.lift ?? 0) * (id === 'rabbit' ? 29 : 23);
        const x = finite(pose) ? pose.x : node.x;
        const y = finite(pose) ? pose.y : node.y;
        surfacePosition(root.position, x, y, jump);
        const prior = record.lastPosition;
        if (prior && Math.hypot(x - prior.x, y - prior.y) > .025) {
          art.rotation.y = -Math.atan2((y - prior.y) / plane, x - prior.x);
        } else if (!prior) art.rotation.y = pose?.facing === -1 ? Math.PI : -.5;
        record.lastPosition = { x, y };
        record.pose = { uid: node.uid, x, y, facing: pose?.facing ?? (Math.cos(art.rotation.y) < 0 ? -1 : 1),
          kind: pose?.kind ?? 'rest', body: pose?.body ?? { lift: 0 } };
        art.rotation.z = -(pose?.body?.lean ?? 0) * .62;
        art.scale.y = pose?.body?.scaleY ?? 1;
      }
      updateFrogRipples();
      updateEgretRipples();
    }

    function preview(site) {
      landing.visible = finite(site);
      placement = landing.visible ? site : null;
      showWoodland();
      showQuarry();
      if (!landing.visible) return;
      const { x, y, issue } = site;
      const id = idOf(site);
      const isLand = id === 'shoal' || id === 'terrace';
      surfacePosition(landing.position, x, y, .45);
      const size = isLand ? scene.Island?.landTypes?.[id] : occupied(site);
      ring.scale.set(size?.rx ?? 28, 1, (size?.ry ?? 17) / plane);
      ringMaterial.color.setHex(issue ? 0xec9280 : 0xe0f4b4);
      ghost.visible = !isLand;
      if (!isLand) {
        const clan = settlerClans[id] ?? site.clan;
        const worker = id === 'camp-resident' || Boolean(settlerClans[id]);
        const shelter = shelterIds.has(id);
        ghost.geometry = worker ? workerPreview(clan) : shelter ? shelterGeometry(site.level ?? 1, shelterKind(site.kind))
          : id === 'granary' ? warehouseGeometry(warehouseLevel(site), warehouseVariant(site.variant))
          : fireIds.has(id) ? fireGeometry() : geometryFor(id);
        ghost.material = issue ? blockedMaterial : validMaterial;
        ghost.scale.setScalar(worker ? workerScale(clan, id === 'camp-resident') : shelter ? 1 : sizeOf(site));
      }
    }

    function destroy() {
      group.removeFromParent();
      for (const geometry of [...Object.values(shapes), ...modelCache.values(), sheepLeg, sheepHoof, ringGeometry, lineGeometry, rippleGeometry]) geometry.dispose();
      for (const surface of [material, grassMaterial, wiltMaterial, validMaterial, blockedMaterial, ringMaterial, limbMaterial, hoofMaterial,
        lineMaterial, rippleMaterial, frogRippleMaterial, lanternMaterial, glowMaterial, flameMaterial, sparkMaterial]) surface.dispose();
      grass.dispose?.();
      grains.dispose?.();
      floats.dispose?.();
      mineChips.dispose?.();
      gatheredFruit.dispose?.();
      ripples.dispose?.();
      frogRipples.dispose?.();
      egretRipples.dispose?.();
      fireSparks.dispose?.();
      group.clear();
      modelCache.clear();
      models.clear();
      fieldProps.clear();
    }

    const getPose = (uid) => models.get(String(uid))?.pose;
    const actionHeight = (node) => getPose(node?.uid)?.body?.hitHeight ?? hitHeight(node);
    function build(key, clan = 'human', leader = false) {
      const object = new THREE.Mesh(geometryFor(key, clan, leader), material);
      object.userData.sharedAsset = true;
      return object;
    }
    return { group, sync, animate, preview, hitHeight: actionHeight, getPose, setActivity, build, destroy };
  }

  const IslandLife3D = Object.freeze({ create, hitHeight });
  if (typeof window !== 'undefined') window.IslandLife3D = IslandLife3D;
  if (typeof module !== 'undefined' && module.exports) module.exports = IslandLife3D;
})();
