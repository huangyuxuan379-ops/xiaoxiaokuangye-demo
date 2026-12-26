(() => {
  'use strict';

  const scale = .56;
  const frontierIsland = typeof module !== 'undefined' && module.exports
    ? require('./frontier-island.js') : globalThis.FrontierIsland;
  const deepBands = [
    [1, 0, 0x85945d],
    [.998, 7, 0x89945e],
    [.997, 14, 0xa9906a],
    [.991, 35, 0xc2a27a],
    [.985, 39, 0xd9bc91],
    [.976, 65, 0xb39877],
    [.968, 70, 0xcfb393],
    [.949, 96, 0xa0967b],
    [.941, 102, 0xb7ad91],
    [.905, 132, 0x929783],
    [.887, 141, 0xa9ab93],
    [.851, 162, 0x7e8b79],
    [.799, 183, 0x6b7a6a],
  ];
  const shoreBands = [
    [1, 0, 0xc6b99a],
    [.997, 9, 0xb6ad90],
    [.994, 20, 0xa89171],
    [.987, 42, 0xc6a779],
    [.972, 48, 0xb19a7e],
    [.945, 74, 0xa09176],
    [.928, 81, 0xb5a88d],
    [.888, 103, 0x899580],
    [.855, 118, 0xa1aa92],
    [.796, 143, 0x748371],
  ];
  const bay = { x: 158, z: 151, rx: 106, rz: 71 };
  const baySupport = { x: 107, z: 103 };
  const track = [
    [[-197, 46], [-156, 31], [-110, 17], [-56, 8], [-11, 19], [39, 49], [92, 42], [147, 12], [198, -24]],
    [[38, 49], [58, 24], [70, -14], [71, -54], [59, -91], [70, -136]],
  ];
  const trackSegments = track.flatMap((line) => line.slice(1).map(([x, z], i) => {
    const [startX, startZ] = line[i];
    const dx = x - startX;
    const dz = z - startZ;
    return { x: startX, z: startZ, dx, dz, length: dx * dx + dz * dz };
  }));
  const step = 9;
  const squareSteps = 24;
  const clamp = (x, lower, upper) => Math.max(lower, Math.min(upper, x));
  const smooth = (x) => {
    const n = clamp(x, 0, 1);
    return n * n * (3 - 2 * n);
  };
  const gaussian = (x, z, a, b, rx, rz) => Math.exp(-(((x - a) / rx) ** 2 + ((z - b) / rz) ** 2));
  const fieldOf = ({ x: a, z: b, rx, rz }, x, z) => 1 - ((x - a) / rx) ** 2 - ((z - b) / rz) ** 2;
  const fieldUnion = (patches, x, z) => patches.reduce((field, patch) => Math.max(field, fieldOf(patch, x, z)), -Infinity);
  const edgeKey = ({ x, z }) => `${Math.round(x * 1e6)},${Math.round(z * 1e6)}`;
  const squareTerrain = (patches) => patches.every(({ shape }) => shape === 'square');
  const squareBay = frontierIsland?.squareBay;
  const coastWater = ({ terrain }) => terrain === 'coast' || terrain === 'ocean';
  const mistEntries = { north: [0, -1], east: [1, 0], south: [0, 1], west: [-1, 0] };
  const mapPoint = (x, z) => ({ x: x + 500, y: z * scale + 295 });

  function regionPoint(tile, x, z) {
    const [forwardX, forwardZ] = mistEntries[tile.entry] ?? mistEntries.south;
    return { x: tile.x + x * forwardZ + z * forwardX, z: tile.z - x * forwardX + z * forwardZ };
  }

  function regionWater(tile, x, z) {
    return frontierIsland?.mistWater?.(tile.patch, mapPoint(x, z)) ?? -Infinity;
  }

  function cellMargin(tile, x, z) {
    return Math.min(tile.rx - Math.abs(x - tile.x), tile.rz - Math.abs(z - tile.z));
  }

  function mistPerson(paint, x, z, coat, hat) {
    paint('post', x - 2.2, 3.15, z, 3.5, 7, 3.75, 0x4e5149);
    paint('post', x + 2.2, 3.15, z, 3.5, 7, 3.75, 0x4e5149);
    paint('post', x, 10, z, 10.25, 10, 8.55, coat);
    paint('stone', x, 16.7, z, 8.1, 7.85, 7.7, 0xd4ad82);
    paint('post', x, 20.15, z, 10.6, 2.25, 9.6, hat);
  }

  function mistBoat(paint, x, z, cargo) {
    paint('stone', x, .1, z, 14.6, 5.8, 37.5, 0x8a6342, { floating: true });
    paint('box', x, 2.9, z, 9.7, 1.5, 22.8, 0xd0a56f, { floating: true });
    paint('box', x, 4.65, z + 3.4, 11.8, 1.45, 4.15, 0x725741, { floating: true });
    paint('post', x - 4.8, 8.6, z - 4.3, 1.75, 12.3, 1.75, 0xc7a274, { floating: true });
    paint('box', x - 3, 13, z - 4.3, 4.75, 3.45, .8, 0xd5b35f, { floating: true });
    if (cargo) paint('box', x + 1.3, 5.25, z - 7.85, 5.9, 4.15, 6.25, 0x9d825c, { floating: true });
  }

  function mistJetty(paint, z, joined) {
    const shore = Math.sign(z);
    for (let i = 0; i < (joined ? 10 : 5); i += 1) {
      const pz = z - shore * i * 4.3;
      paint('box', 0, 1.4 + Math.max(0, Math.abs(pz) - 72) * .22, pz, 14.7, 1.65, 4.45,
        i % 2 ? 0xa8855d : 0xb5976b, { floating: true, ry: i % 2 ? .013 : -.017 });
    }
    for (const x of [-7.6, 7.6]) {
      paint('post', x, .65, z - shore * 18.5, 3.2, 11.25, 3.2, 0x7e664b, { floating: true });
      if (joined) paint('post', x, -.65, z - shore * 36, 3.05, 8.8, 3.05, 0x7e664b, { floating: true });
    }
  }

  function coastLandmarks(paint, { phase, choice, expeditionMark }) {
    const known = phase !== 'surveying';
    const joined = phase === 'joined';
    paint('stone', 58, 5, 85, 29, 16, 25, 0x93918a, { ry: .34 });
    paint('stone', -52, 4, -89, 32, 16, 31, 0x87968b, { ry: -.2 });
    if (!known) return;
    mistJetty(paint, 78, joined && choice === 'ferry');
    mistPerson(paint, -49, 92, 0x937155, 0xbd9f67);
    paint('post', -28, 9.8, 89, 1.9, 20, 2.0, 0x765f47);
    paint('box', -32.1, 17.2, 89, 8.7, 2.2, 1.8, 0x977955);
    paint('post', -33.7, 14.65, 89, 3.5, 4.65, 3.5, 0xbc9e63);
    for (const z of [83, -84]) {
      paint('box', 27, 2.7, z, 32, 5.1, 15.5, 0x9f9d8e);
      paint('ring', 27, 16.4, z, 28, 28, 11.25, 0x7e8d84, { ry: .12 });
      if (joined && choice === 'ring') paint('ring', 27, 16.4, z - 1, 22.5, 22.5, 6.5, 0x79e5bb, { glow: true, ry: .12 });
    }
    if (joined && choice === 'ferry') {
      mistBoat(paint, -14, 45, true);
      paint('box', 7.6, 6.55, 59.5, 2.9, 4.25, 3.05, 0xf7d594, { floating: true, glow: true });
    }
    if (expeditionMark === 'guard-memorial') {
      paint('box', 67, 2.5, 94, 24, 5.6, 17, 0x858e84);
      paint('box', 66, 14.6, 94, 15.7, 21.3, 10, 0x9da59b, { rz: -.11 });
      paint('stone', 64.6, 26.1, 94, 14.9, 12.6, 12, 0xb0b6a5, { ry: .35 });
      paint('box', 66.4, 15, 99.5, 7.6, 2.3, 1.2, 0x6e8375);
      paint('post', 83.6, 16.7, 88.6, 2.6, 31.8, 2.6, 0x7e6650);
      paint('box', 88.5, 26.9, 88.6, 11.2, 8.2, 1.25, 0xa76249, { rz: -.12 });
    } else if (expeditionMark === 'supply-beacon') {
      for (const [x, y, z, size] of [[62, 4.9, 94, 10.4], [74, 4.3, 92, 9.5], [67.6, 4.7, 105, 10.2]]) {
        paint('box', x, y, z, size, y * 2, size, 0xa48354, { ry: (x - 63) * .027 });
        paint('box', x, y * 2, z, size + .6, 1.5, size + .6, 0xd1b07a, { ry: (x - 63) * .027 });
      }
      paint('post', 85, 13.2, 93.4, 3, 25.8, 3, 0x80664b);
      paint('box', 85, 26.2, 93.4, 8.3, 6.4, 8.3, 0xffd58b, { glow: true });
      paint('cone', 85, 31, 93.4, 11.5, 5.5, 11.5, 0x617b65, { ry: .37 });
    }
  }

  function forestLandmarks(paint, { phase, choice, expeditionMark }) {
    const trees = [[-73, 47, 48], [-60, -33, 62], [-39, -66, 47], [-65, -78, 42], [68, -52, 60],
      [79, -11, 44], [47, -78, 50], [69, 41, 52], [-75, 71, 49], [-49, 74, 43]];
    for (const [index, [x, z, height]] of trees.entries()) {
      paint('post', x, height * .33, z, 7 + index % 3, height * .64, 8.3, 0x715b42, { rz: .08 * Math.sin(index) });
      paint('cone', x - 3, height * .68, z, height * .52, height * .60, height * .51, index % 2 ? 0x4d714f : 0x507851);
      paint('cone', x + 1.8, height * .89, z - 1.6, height * .35, height * .49, height * .35, index % 2 ? 0x5e8957 : 0x76965e);
      paint('stone', x + 7.2, 2.7, z + 6.15, 13.1, 6.3, 11.5, 0x759465, { ry: index * .35 });
    }
    if (phase === 'surveying') return;
    const finished = phase === 'joined';
    for (let index = 0; index < 10; index += 1) {
      const z = 88 - index * 18;
      const x = 9 * Math.sin(index * .47);
      paint('stone', x, .4, z, 20.75, 1.6, 17.75, index % 2 ? 0xb5a67f : 0xa9a17b, { ry: index * .69 });
    }
    mistPerson(paint, -36, 48, 0x68865d, 0xb6a467);
    paint('post', -21.7, 12.5, 60.6, 2.1, 24.3, 2.1, 0x826c4b);
    paint('box', -20.3, 22.8, 60.6, 5.7, 4.1, 3.5, finished ? 0xf3d289 : 0xa98d57, { glow: finished });
    if (!finished) {
      paint('post', 0, 5.3, -12, 10, 45, 10, 0x826849, { rz: Math.PI / 2, ry: -.24 });
      paint('post', 3.3, 5, -24, 8.6, 34, 8.6, 0x927759, { rz: Math.PI / 2, ry: .15 });
    } else if (choice === 'nursery') {
      for (const z of [-21, -3, 16]) {
        paint('box', -33, 1.45, z, 30.35, 3.8, 12.2, 0x90724f);
        paint('box', -33, 3.8, z, 25.5, 1.9, 8.4, 0x69583d);
        for (const x of [-42, -33, -23]) paint('stone', x, 7.1, z, 6.45, 7.2, 6.2, 0x91ad64);
      }
    }
    if (expeditionMark === 'seed-garden') {
      for (const [index, z] of [21, 37, 53, 69].entries()) {
        paint('box', 38, 1.1, z, 35, 2.8, 11.6, 0xb18f60);
        paint('box', 38, 3, z, 31, 1.8, 8.55, 0x6e6147);
        for (const x of [26, 38, 50]) {
          paint('post', x, 5.2, z, 1.6, 5.5, 1.6, 0x7a8655);
          paint('stone', x + 1.4, 8.4, z, 7.2, 5.15, 5.6, index % 2 ? 0xb1bd76 : 0x9cac62, { ry: .55 });
        }
      }
      paint('post', 61, 7.2, 63, 2.25, 13.8, 2.25, 0x806748);
      paint('box', 61, 12.6, 64, 11.5, 4.35, 1.6, 0xe0b96d, { rz: -.1 });
    } else if (expeditionMark === 'timber-yard') {
      for (const [index, z] of [27, 35, 43, 51, 59, 67].entries()) {
        const height = index % 2 ? 10.8 : 4.5;
        paint('post', 37 + index % 2 * 3, height, z, 8.2, 32, 8.2, 0x8c6b47, { rz: Math.PI / 2 });
        paint('box', 52.9 + index % 2 * 3, height, z, 1.4, 6.6, 6.6, 0xc79c68);
      }
      for (const z of [26, 70]) paint('post', 59, 9, z, 3.25, 17, 3.25, 0x7d6245);
      paint('box', 59, 16.65, 48, 3.15, 2.1, 47, 0xaa865c);
    }
  }

  function ridgeLandmarks(paint, { phase, choice, expeditionMark }) {
    const wall = [[-75, 8, 54], [-61, -22, 39], [-47, -38, 52], [-26, -51, 42], [72, 7, 62],
      [56, -20, 43], [44, -38, 46], [23, -51, 39]];
    for (const [index, [x, z, height]] of wall.entries()) {
      paint('stone', x, height * .31, z, 31.5, height, 26.8, index % 2 ? 0x82867c : 0x999b8c, { ry: index * .8, rz: .13 });
      paint('stone', x + 6, 5.4, z + 17, 13.25, 9.3, 13.8, 0x929382, { ry: index });
    }
    if (phase === 'surveying') return;
    const open = phase === 'joined';
    for (const x of [-24, 24]) {
      paint('box', x, 3.15, 20, 16.65, 6.1, 21.15, 0x898b7d);
      paint('box', x, 21.8, 20, 12.85, 34.4, 15.4, 0xa4a495, { rz: .045 * Math.sign(x) });
    }
    paint('box', 0, 38.5, 20, 61.35, 8.5, 17.6, 0x858d84, { rz: .028 });
    mistPerson(paint, 42.4, 53.6, 0x9f6953, 0x877565);
    paint('post', 48.5, 12, 56, 1.4, 23, 1.4, 0x745e44, { rz: -.12 });
    if (!open || choice === 'bypass') {
      paint('box', 0, 10, 23, 33.4, 3.15, 3.25, 0x82664d, { rz: .12 });
      paint('box', 0, 16, 22, 33.4, 3.15, 3.25, 0x82664d, { rz: -.12 });
    }
    if (open && choice === 'truce') {
      paint('box', -40.5, 13.9, 40.9, 9.4, 25.8, 8.1, 0xc3bc9c);
      paint('box', -40.5, 18.45, 45.1, 5.6, 2.9, .62, 0xcbb778);
    } else if (open) {
      for (let index = 0; index < 6; index += 1) paint('stone', 54 + 6 * index, .5, 65 - 21 * index, 13, 2, 14, 0xc1ae84, { ry: index });
      paint('box', 84, 14.75, -55, 8.2, 5.45, 2.45, 0xd6bd77);
      paint('post', 84, 7.6, -55, 2.3, 15, 2.3, 0x876d4d);
    }
    if (expeditionMark === 'truce-banner') {
      for (const x of [-27, 27]) {
        paint('post', x, 22, 46, 3.25, 42.5, 3.25, 0x765b42);
        paint('stone', x, 3.4, 46, 11.8, 6.7, 10.9, 0x888f82);
        paint('box', x, 35.2, 49, 16.7, 17.4, 1.3, 0xbd784d, { rz: x > 0 ? -.12 : .09 });
        paint('box', x, 36.75, 49.82, 3.35, 10.4, .55, 0xe1c083, { rz: x > 0 ? -.12 : .09 });
      }
      paint('box', 0, 25.2, 46, 43, 1.8, 1.6, 0xc0a47b);
    } else if (expeditionMark === 'watchtower') {
      for (const x of [50, 66]) {
        for (const z of [21, 36]) paint('post', x, 19.15, z, 4.1, 38, 4.1, 0x795c45);
      }
      paint('box', 58, 37, 29, 24, 3.6, 23.2, 0xb58c5c);
      paint('box', 58, 44.2, 29, 15, 11.3, 14, 0xa38662);
      paint('cone', 58, 55, 29, 29, 12.4, 26, 0x648177, { ry: .19 });
      paint('box', 58, 45, 37.2, 5.8, 6.1, 1.6, 0xf3d08b, { glow: true });
      paint('box', 54, 17, 40.4, 6.8, 30.5, 1.45, 0x94785a, { rx: -.27 });
    }
  }

  function ruinLandmarks(paint, { phase, choice, expeditionMark }) {
    const revealed = phase !== 'surveying';
    const lit = phase === 'joined';
    paint('stone', 0, 1.2, 7, 105, 4.7, 88, 0x8b8d82);
    paint('stone', 0, 3, 6, 83, 4.1, 69, 0xb9ae8e);
    for (const [x, z, height] of [[-45, 27, 23], [45, 26, 19], [-43, -30, 31], [43, -31, 13]]) {
      paint('box', x, 3.4, z, 17.3, 5.65, 16, 0x99998d);
      paint('post', x, height / 2 + 4, z, 10.3, height, 10.35, 0xb3aa8f, { rz: -.08 * Math.sign(x) });
    }
    if (!revealed) return;
    paint('box', 0, 5.2, 2.6, 41.3, 5.2, 19.1, 0x8b9084);
    for (const x of [-14, 14]) paint('box', x, 15.3, 2, 4.3, 21, 4.9, 0x7f806d);
    const signal = expeditionMark === 'hill-beacon' ? 'hill' : expeditionMark === 'sea-beacon' ? 'sea' : null;
    const facesHill = signal ? signal === 'hill' : choice === 'hill-light';
    paint('ring', 0, 28.5, 1, 39.5, 39.5, 16.2, 0xb09b70, { ry: facesHill ? Math.PI : 0 });
    if (lit) {
      const hue = facesHill ? 0xf1c982 : 0x7cd9c6;
      paint('stone', 0, 28.5, 1, 16.2, 16.2, 8.6, hue, { glow: true, ry: .3 });
      const direction = facesHill ? 1 : -1;
      paint('box', 0, 4.9, facesHill ? 22 : -20, 8.4, 1.2, 21.5, hue, { glow: true });
      if (signal) {
        paint('box', 0, 3.25, direction * 53.3, 19.4, 6.1, 15.25, 0x98998b);
        paint('post', 0, 9.5, direction * 53.3, 10.2, 11.7, 10.2, 0xb6ad91);
        paint('stone', 0, 17, direction * 53.3, 13.6, 12.8, 13.6, hue, { glow: true, ry: .51 });
        paint('box', 0, 2.1, direction * 40.5, 6.8, 1.75, 18.4, hue, { glow: true });
      }
    } else paint('stone', 0, 28.6, 1, 11.8, 12.7, 6.15, 0xa5b8a8, { ry: .45 });
  }

  function oceanLandmarks(paint, { phase, choice, expeditionMark }) {
    const known = phase !== 'surveying';
    const joined = phase === 'joined';
    for (const [x, z] of [[-74, 89], [65, -92], [75, 85], [-58, -85]]) {
      paint('stone', x, 3.8, z, 33.2, 13.8, 28.7, 0x9ba6a0, { ry: x * .024 });
    }
    if (!known) return;
    mistJetty(paint, 78, joined);
    for (const [index, [x, z]] of [[-70, 29], [-38, -28], [9, -42], [63, -28], [68, 30], [22, 49]].entries()) {
      paint('post', x, .15, z, 8.1, 3.4, 8.1, index % 2 ? 0xc09257 : 0x9c7d5e, { floating: true });
      paint('post', x, 4.8, z, 1.8, 8.4, 1.8, 0x765c42, { floating: true });
      paint('box', x + 2.6, 8.1, z, 5.95, 3.4, .82, joined && choice === 'buoy' ? 0xf1cc77 : 0xb79666,
        { floating: true, glow: joined && choice === 'buoy' });
    }
    if (joined) {
      mistBoat(paint, -15.5, 42, choice === 'fishery');
      paint('post', 0, 10.9, -89, 3.35, 20.45, 3.35, 0x7a6951);
      paint('box', 0, 21.4, -89, 5.6, 4.8, 5.6, 0xf4ce79, { glow: true });
    }
    if (expeditionMark === 'rescue-dock') {
      mistJetty(paint, -78, true);
      mistBoat(paint, 16, -46, true);
      paint('post', -9.6, 5.3, -56.6, 2.2, 14.3, 2.2, 0x876c50, { floating: true });
      paint('box', -9.6, 12.2, -56.6, 6, 5.2, 6, 0xf2ce82, { floating: true, glow: true });
    } else if (expeditionMark === 'salvage-rack') {
      for (const x of [54, 74]) {
        paint('post', x, 12.25, 88, 3.85, 24.7, 3.85, 0x7b6149);
        paint('stone', x, 2.15, 88, 10.4, 5.1, 9.9, 0x8d9b91);
      }
      paint('box', 65, 24.4, 88, 29.7, 3.45, 4.5, 0x9f7f59);
      paint('box', 64, 23.65, 78, 4.7, 3.4, 25.2, 0xab8a62, { rx: -.12 });
      paint('post', 64, 14.85, 69.6, 1.8, 15.1, 1.8, 0xd0b78b);
      paint('box', 64, 7.9, 69.6, 9.2, 5.2, 8.7, 0xc29b66);
      paint('stone', 48, 3.6, 80, 13.2, 8.8, 10.2, 0x9fa69a, { ry: .23 });
    }
  }

  const mistLandmarks = { coast: coastLandmarks, forest: forestLandmarks, ridge: ridgeLandmarks, ruin: ruinLandmarks, ocean: oceanLandmarks };

  function bayFieldAt(x, z) {
    if (!squareBay) return -Infinity;
    const { x: cx, z: cz, rx, rz, cos, sin } = squareBay;
    const dx = x - cx;
    const dz = z - cz;
    const along = dx * cos + dz * sin;
    const across = dz * cos - dx * sin;
    return 1 - (along / rx) ** 2 - (across / rz) ** 2;
  }

  function bayPoint(along, across) {
    const { x, z, cos, sin } = squareBay;
    return { x: x + along * cos - across * sin, z: z + along * sin + across * cos };
  }

  function relief(x, z, field) {
    const crest = 13.4 * gaussian(x, z, 76, -95, 113, 96);
    const shoulder = 10.1 * gaussian(x, z, -115, 55, 104, 85);
    const valley = -5.6 * gaussian(x, z, 37, 99, 91, 65);
    const folds = 2.7 * Math.sin(.017 * x + .025 * z) + 1.7 * Math.cos(.032 * x - .026 * z);
    return (crest + shoulder + valley + folds) * smooth(field / .29);
  }

  function cutTriangle(points) {
    const polygon = [];
    for (let i = 0; i < points.length; i += 1) {
      const a = points[i];
      const b = points[(i + 1) % points.length];
      if (a.field >= 0) polygon.push(a);
      if ((a.field >= 0) === (b.field >= 0)) continue;
      const t = a.field / (a.field - b.field);
      polygon.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, z: a.z + (b.z - a.z) * t, field: 0 });
    }
    return polygon;
  }

  function surfaceGrid(bounds, spacing, coverage, height) {
    const left = Math.floor(bounds.left / spacing) * spacing;
    const near = Math.floor(bounds.near / spacing) * spacing;
    const columns = Math.ceil((bounds.right - left) / spacing) + 1;
    const rows = Math.ceil((bounds.far - near) / spacing) + 1;
    const lattice = Array.from({ length: rows * columns }, (_, index) => {
      const x = left + index % columns * spacing;
      const z = near + Math.floor(index / columns) * spacing;
      const field = coverage(x, z);
      return { x, y: height(x, z, field), z, field };
    });
    const points = [];
    const triangles = [];
    const vertices = new Map();
    const edges = new Map();
    function indexOf(point) {
      const key = edgeKey(point);
      if (!vertices.has(key)) {
        vertices.set(key, points.length);
        points.push(point);
      }
      return vertices.get(key);
    }
    function add(triangle) {
      const polygon = cutTriangle(triangle);
      if (polygon.length < 3) return;
      const ids = polygon.map(indexOf);
      for (let i = 1; i < ids.length - 1; i += 1) {
        if (ids[0] !== ids[i] && ids[i] !== ids[i + 1] && ids[i + 1] !== ids[0]) triangles.push(ids[0], ids[i], ids[i + 1]);
      }
      for (let i = 0; i < polygon.length; i += 1) {
        const j = (i + 1) % polygon.length;
        if (ids[i] === ids[j] || polygon[i].field !== 0 || polygon[j].field !== 0) continue;
        const key = [ids[i], ids[j]].sort((a, b) => a - b).join(':');
        // A segment shared by two inside faces is not an exposed side.
        if (edges.has(key)) edges.delete(key);
        else edges.set(key, [polygon[i], polygon[j]]);
      }
    }
    for (let row = 0; row < rows - 1; row += 1) {
      for (let column = 0; column < columns - 1; column += 1) {
        const i = row * columns + column;
        const a = lattice[i];
        const b = lattice[i + 1];
        const c = lattice[i + columns];
        const d = lattice[i + columns + 1];
        add([a, c, b]);
        add([b, c, d]);
      }
    }
    function sample(x, z) {
      const u = (x - left) / spacing;
      const v = (z - near) / spacing;
      const column = Math.floor(u);
      const row = Math.floor(v);
      if (column < 0 || column >= columns - 1 || row < 0 || row >= rows - 1) return 0;
      const i = row * columns + column;
      const a = lattice[i].y;
      const b = lattice[i + 1].y;
      const c = lattice[i + columns].y;
      const d = lattice[i + columns + 1].y;
      const fx = u - column;
      const fz = v - row;
      return fx + fz <= 1 ? a + (b - a) * fx + (c - a) * fz : d + (c - d) * (1 - fx) + (b - d) * (1 - fz);
    }
    return { points, triangles, edges: [...edges.values()], sample };
  }

  function squareTerrainGrid(tiles, height) {
    const resolution = squareSteps;
    const stride = resolution + 1;
    const occupied = new Set(tiles.map(edgeKey));
    const sides = [];
    for (const tile of tiles) {
      const { x, z, rx, rz } = tile;
      const east = x + rx;
      const west = x - rx;
      const south = z + rz;
      const north = z - rz;
      const neighbors = [
        { x: x - rx * 2, z, from: { x: west, z: north }, to: { x: west, z: south }, ix: 0, iz: 0, sx: 0, sz: 1 },
        { x: x + rx * 2, z, from: { x: east, z: south }, to: { x: east, z: north }, ix: resolution, iz: resolution, sx: 0, sz: -1 },
        { x, z: z - rz * 2, from: { x: east, z: north }, to: { x: west, z: north }, ix: resolution, iz: 0, sx: -1, sz: 0 },
        { x, z: z + rz * 2, from: { x: west, z: south }, to: { x: east, z: south }, ix: 0, iz: resolution, sx: 1, sz: 0 },
      ];
      const outside = neighbors.filter((side) => !occupied.has(edgeKey(side)));
      tile.sides = outside;
      tile.seams = neighbors.filter((side) => occupied.has(edgeKey(side)));
      sides.push(...outside);
    }
    function edgeDistance(x, z) {
      let nearest = Infinity;
      for (const { from, to } of sides) {
        const a = x - clamp(x, Math.min(from.x, to.x), Math.max(from.x, to.x));
        const b = z - clamp(z, Math.min(from.z, to.z), Math.max(from.z, to.z));
        nearest = Math.min(nearest, a * a + b * b);
      }
      return Math.sqrt(nearest);
    }
    const points = [];
    const triangles = [];
    const edges = [];
    const shared = new Map();
    for (const tile of tiles) {
      const { x, z, rx, rz, id } = tile;
      const indices = [];
      for (let row = 0; row < stride; row += 1) {
        for (let column = 0; column < stride; column += 1) {
          const px = x - rx + rx * 2 * column / resolution;
          const pz = z - rz + rz * 2 * row / resolution;
          const key = edgeKey({ x: px, z: pz });
          let index = shared.get(key);
          if (index === undefined) {
            const field = edgeDistance(px, pz) / Math.min(rx, rz);
            const seam = tile.seams.some(({ ix, iz, sx }) => sx ? row === iz : column === ix);
            index = points.length;
            points.push({ x: px, z: pz, y: height(px, pz, field, tile), field, id, tile, seam });
            shared.set(key, index);
          }
          indices.push(index);
        }
      }
      tile.indices = indices;
      for (let row = 0; row < resolution; row += 1) {
        for (let column = 0; column < resolution; column += 1) {
          const a = row * stride + column;
          const b = a + 1;
          const c = a + stride;
          const d = c + 1;
          triangles.push(indices[a], indices[c], indices[b], indices[b], indices[c], indices[d]);
        }
      }
      for (const { ix, iz, sx, sz } of tile.sides) {
        for (let segment = 0; segment < resolution; segment += 1) {
          const i = (iz + segment * sz) * stride + ix + segment * sx;
          edges.push([points[indices[i]], points[indices[i + sz * stride + sx]]]);
        }
      }
    }
    function sample(x, z) {
      const tile = tiles.find(({ x: a, z: b, rx, rz }) => Math.abs(x - a) <= rx + 1e-7 && Math.abs(z - b) <= rz + 1e-7);
      if (!tile) return 0;
      const u = clamp((x - tile.x + tile.rx) / (2 * tile.rx) * resolution, 0, resolution);
      const v = clamp((z - tile.z + tile.rz) / (2 * tile.rz) * resolution, 0, resolution);
      const column = Math.min(resolution - 1, Math.floor(u));
      const row = Math.min(resolution - 1, Math.floor(v));
      const i = row * stride + column;
      const a = points[tile.indices[i]].y;
      const b = points[tile.indices[i + 1]].y;
      const c = points[tile.indices[i + stride]].y;
      const d = points[tile.indices[i + stride + 1]].y;
      const fx = u - column;
      const fz = v - row;
      return fx + fz <= 1 ? a + (b - a) * fx + (c - a) * fz : d + (c - d) * (1 - fx) + (b - d) * (1 - fz);
    }
    return { points, triangles, edges, sample };
  }

  const boundsOf = (patches) => ({
    left: Math.min(...patches.map((patch) => patch.x - patch.rx)) - 1,
    right: Math.max(...patches.map((patch) => patch.x + patch.rx)) + 1,
    near: Math.min(...patches.map((patch) => patch.z - patch.rz)) - 1,
    far: Math.max(...patches.map((patch) => patch.z + patch.rz)) + 1,
  });

  function centerOf(patches) {
    const area = patches.reduce((sum, p) => sum + p.rx * p.rz, 0);
    return {
      x: patches.reduce((sum, p) => sum + p.x * p.rx * p.rz, 0) / area,
      z: patches.reduce((sum, p) => sum + p.z * p.rx * p.rz, 0) / area,
    };
  }

  function bandVertex(point, center, band, depth, square = false) {
    const [radius, drop] = band;
    if (!drop) return point;
    const fraction = drop / depth;
    const rough = Math.sin(point.x * .033 + point.z * .012) * .59 + Math.cos(point.z * .031 - point.x * .012) * .41;
    const angle = Math.atan2(point.z - center.z, point.x - center.x);
    const formation = -.052 * Math.cos(4 * angle + .28) + .036 * Math.sin(7 * angle - .35) + .018 * Math.sin(11 * angle + .8);
    const rib = .024 * Math.sin(13 * angle + drop * .049) * Math.sin(fraction * Math.PI);
    const irregularity = (formation + .031 * rough) * fraction ** .78 + rib;
    const reach = Math.hypot(point.x - center.x, point.z - center.z);
    const profile = square ? 1 + (radius - 1 + irregularity * .31) * Math.min(1, 236 / Math.max(1, reach)) : radius + irregularity;
    return {
      x: center.x + (point.x - center.x) * profile,
      y: point.y - drop + 10 * rough * fraction + 5.1 * Math.sin(point.x * .016 + point.z * .019) * Math.sin(fraction * Math.PI),
      z: center.z + (point.z - center.z) * profile,
    };
  }

  function create(THREE) {
    const group = new THREE.Group();
    group.name = 'island-terrain';
    const surface = [];
    const walls = [];
    // The mainland keeps its sparse low-poly silhouette.  This is only a
    // stable, object-space nap on the already-present grass faces: it adds no
    // blades, textures, geometry, or rendering passes, and stays calm at the
    // phone's distant default camera.
    function flockedGroundMaterial(options, scale = .34, strength = .024) {
      const material = new THREE.MeshStandardMaterial(options);
      material.onBeforeCompile = (shader) => {
        shader.vertexShader = shader.vertexShader
          .replace('#include <common>', '#include <common>\nvarying vec3 vGroundFlockPosition;')
          .replace('#include <begin_vertex>', '#include <begin_vertex>\nvGroundFlockPosition = position;');
        shader.fragmentShader = shader.fragmentShader
          .replace('#include <common>', '#include <common>\nvarying vec3 vGroundFlockPosition;')
          .replace('#include <color_fragment>', `#include <color_fragment>
// A broad cellular variation reads as short matte terrain flocking close up;
// unlike screen noise it cannot shimmer while the island or camera moves.
vec3 turfCell = floor(vGroundFlockPosition * ${scale.toFixed(2)});
float turfFibre = fract(sin(dot(turfCell, vec3(12.9898, 78.233, 37.719))) * 43758.5453);
diffuseColor.rgb *= 1.0 + (turfFibre - 0.5) * ${strength.toFixed(3)};`);
      };
      material.customProgramCacheKey = () => `card-continent-ground-flock-${scale}-${strength}`;
      return material;
    }
    const earth = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .96 });
    const grass = flockedGroundMaterial({ vertexColors: true, roughness: .97 });
    const mineral = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .81 });
    const stones = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: .91, flatShading: true });
    const glint = new THREE.LineBasicMaterial({ color: 0xdbf7da, transparent: true, opacity: .30, depthWrite: false });
    const water = new THREE.MeshPhysicalMaterial({
      color: 0x59bcb2, transparent: true, opacity: .43, roughness: .28, metalness: .02,
      clearcoat: .28, clearcoatRoughness: .31, depthWrite: false, side: THREE.DoubleSide,
    });
    const turfShade = new THREE.Color(0x758953);
    const turfLight = new THREE.Color(0xb8c27c);
    const turfEdge = new THREE.Color(0xa5a773);
    const footpath = new THREE.Color(0xc9b785);
    const sand = new THREE.Color(0xd2cca3);
    const deepWater = new THREE.Color(0x4b8c83);
    const swatch = new THREE.Color();
    let groundGrid;
    let mistAssets;
    const waterAreas = [];
    let signature = '';

    function geometry(points, triangles, paint) {
      const xyz = new Float32Array(points.length * 3);
      const rgb = new Float32Array(points.length * 3);
      points.forEach((point, index) => {
        const offset = index * 3;
        xyz[offset] = point.x;
        xyz[offset + 1] = point.y;
        xyz[offset + 2] = point.z;
        const color = paint(point, index);
        rgb[offset] = color.r;
        rgb[offset + 1] = color.g;
        rgb[offset + 2] = color.b;
      });
      const data = new THREE.BufferGeometry();
      data.setAttribute('position', new THREE.BufferAttribute(xyz, 3));
      data.setAttribute('color', new THREE.BufferAttribute(rgb, 3));
      if (triangles) data.setIndex(triangles);
      data.computeVertexNormals();
      data.computeBoundingBox();
      data.computeBoundingSphere();
      return data;
    }

    function add(name, data, material, targets, castShadow = true) {
      const mesh = new THREE.Mesh(data, material);
      mesh.name = name;
      mesh.castShadow = castShadow;
      mesh.receiveShadow = true;
      group.add(mesh);
      targets.push(mesh);
      return mesh;
    }

    function wallGeometry(grid, center, bands, square = false) {
      const vertices = [];
      const shades = [];
      const depth = bands[bands.length - 1][1];
      for (const [a, b] of grid.edges) {
        const grain = Math.sin((a.x + b.x) * .037 + (a.z + b.z) * .026) * .57
          + Math.cos((a.x + b.x) * .029 - (a.z + b.z) * .014) * .43;
        for (let layer = 0; layer < bands.length - 1; layer += 1) {
          const top = bands[layer];
          const bottom = bands[layer + 1];
          const at = bandVertex(a, center, top, depth, square);
          const ab = bandVertex(a, center, bottom, depth, square);
          const bt = bandVertex(b, center, top, depth, square);
          const bb = bandVertex(b, center, bottom, depth, square);
          const ledge = Math.cos((a.x + b.x) * .018 - (a.z + b.z) * .014 + layer * .83);
          const tone = 1 + .14 * grain + .072 * ledge + .042 * Math.sin(layer * 2.5 + grain);
          vertices.push(at, ab, bb, at, bb, bt);
          for (let i = 0; i < 6; i += 1) shades.push([top[2], tone]);
        }
      }
      return geometry(vertices, null, (_, index) => swatch.setHex(shades[index][0]).multiplyScalar(shades[index][1]));
    }

    function addUnderside(grid, center, bands, name, square = false) {
      const band = bands[bands.length - 1];
      const points = grid.points.map((point) => bandVertex(point, center, band, band[1], square));
      const indices = [];
      for (let i = 0; i < grid.triangles.length; i += 3) indices.push(grid.triangles[i], grid.triangles[i + 2], grid.triangles[i + 1]);
      return add(name, geometry(points, indices, () => swatch.setHex(band[2])), earth, walls);
    }

    function paintGrass(point) {
      const { x, y, z, field } = point;
      const swirls = Math.sin(x * .035 + z * .026) * Math.cos(z * .041 - x * .013);
      const flecks = Math.sin(x * .123 + z * .107) * Math.cos(z * .128 - x * .093);
      // Keep the existing hand-painted field variation, but lower its finest
      // contrast now that the material supplies a tiny close-range fibre nap.
      const blend = clamp(.44 + .19 * swirls + y * .023 + .026 * flecks, 0, 1);
      let distance = Infinity;
      for (const segment of trackSegments) {
        const px = x - segment.x;
        const pz = z - segment.z;
        const t = clamp((px * segment.dx + pz * segment.dz) / segment.length, 0, 1);
        distance = Math.min(distance, (px - segment.dx * t) ** 2 + (pz - segment.dz * t) ** 2);
      }
      const path = .74 * (1 - smooth((Math.sqrt(distance) + 2.5 * swirls - 2.7) / 7.2));
      return swatch.copy(turfShade).lerp(turfLight, blend).lerp(turfEdge, .38 * (1 - smooth(field / .095))).lerp(footpath, path);
    }

    const shoalTint = new THREE.Color(0xa8ae83);
    const terraceTint = new THREE.Color(0x94a875);
    const regionTints = {
      coast: new THREE.Color(0xb6b88c), forest: new THREE.Color(0x496a46), ridge: new THREE.Color(0x95958b),
      ruin: new THREE.Color(0xab9d7a), ocean: new THREE.Color(0xb0b4a1),
    };
    const wetTint = new THREE.Color(0x4e908b);
    const oceanTint = new THREE.Color(0x2d7184);
    const dampSand = new THREE.Color();
    function paintSquare(point) {
      paintGrass(point);
      if (point.id === 'shoal') swatch.lerp(shoalTint, .29);
      if (point.id === 'terrace') swatch.lerp(terraceTint, .25);
      const { tile, x, z } = point;
      const tint = regionTints[tile.terrain];
      if (tint) {
        const margin = cellMargin(tile, x, z);
        swatch.lerp(tint, .54 * smooth(margin / 19));
        if (coastWater(tile)) {
          const field = regionWater(tile, x, z);
          if (field > -15) {
            const movement = .09 * Math.cos(x * .23 + z * .17) * Math.sin(z * .16 - x * .081);
            dampSand.copy(sand).lerp(tile.terrain === 'ocean' ? oceanTint : wetTint, smooth(field / 32)).multiplyScalar(1 + movement);
            swatch.lerp(dampSand, smooth((field + 15) / 16));
          }
        }
      }
      if (point.seam && point.field > .03) {
        const edgeGrain = .53 + .47 * Math.sin(point.x * .057 + point.z * .063);
        swatch.multiplyScalar(1 - .065 * edgeGrain);
      }
      const field = bayFieldAt(point.x, point.z);
      if (field > -.30) {
        const caustic = .075 * Math.cos(point.x * .21 - Math.sin(point.z * .175) * 1.9) * Math.cos(point.z * .18 + point.x * .073);
        dampSand.copy(sand).lerp(deepWater, clamp(field * .88, 0, 1)).multiplyScalar(1 + caustic);
        swatch.lerp(dampSand, smooth((field + .30) / .36));
      }
      return swatch;
    }

    function squareGround(x, z, field, tile, waterTiles) {
      let ground = relief(x, z, field);
      if (tile.terrain === 'forest' || tile.terrain === 'ridge' || tile.terrain === 'ruin') {
        const px = x - tile.x;
        const pz = z - tile.z;
        const ease = smooth(cellMargin(tile, x, z) / 29);
        const landform = tile.terrain === 'ridge' ? 28 * gaussian(px, pz, -17, 8, 74, 33)
          : tile.terrain === 'forest' ? 11 * gaussian(px, pz, -33, -38, 71, 64) : -5 * gaussian(px, pz, 0, 0, 62, 62);
        ground += ease * landform;
      }
      const pool = bayFieldAt(x, z);
      if (pool > -.30) {
        const bed = -7 - 28 * Math.max(0, pool) ** .72 + 1.8 * Math.sin(x * .052 + z * .03) * Math.sin(z * .057);
        ground += (bed - ground) * smooth((pool + .30) / .30);
      }
      let lower = ground;
      for (const region of waterTiles) {
        const margin = cellMargin(region, x, z);
        if (margin <= -19) continue;
        const px = clamp(x, region.x - region.rx, region.x + region.rx);
        const pz = clamp(z, region.z - region.rz, region.z + region.rz);
        const shore = regionWater(region, px, pz);
        if (shore <= -14) continue;
        const reach = smooth((margin + 19) / 19);
        const depth = (region.terrain === 'ocean' ? 38 : 25) * smooth(shore / 40);
        const band = ground + (-12 - depth - ground) * smooth((shore + 14) / 14) * reach;
        lower = Math.min(lower, band);
      }
      return lower;
    }

    function addStones(land, coverage, shoreline) {
      const points = [];
      land.forEach((patch, patchIndex) => {
        for (let index = 0; index < (patchIndex ? 5 : 13); index += 1) {
          const angle = index * 2.399 + patchIndex * 1.6 + .25;
          const size = 4.7 + 8.2 * (.5 + .5 * Math.sin(index * 2.44 + patchIndex));
          const x = patch.x + patch.rx * Math.cos(angle) * .955;
          const z = patch.z + patch.rz * Math.sin(angle) * .955;
          if (coverage(x, z) > .18) continue;
          points.push({ x, z, y: groundGrid.sample(x, z), size, angle });
        }
      });
      if (shoreline) {
        for (let index = 0; index < 14; index += 1) {
          const angle = index * .347 + .02;
          const x = bay.x + bay.rx * Math.cos(angle) * .951;
          const z = bay.z + bay.rz * Math.sin(angle) * .951;
          if (coverage(x, z) >= -.035 || shoreline.field(x, z) < .025) continue;
          points.push({ x, z, y: shoreline.sample(x, z), size: 4.5 + (index % 4) * 1.9, angle });
        }
      }
      renderStones(points);
    }

    function addSquareStones() {
      const points = [];
      for (const [index, [a, b]] of groundGrid.edges.entries()) {
        if ((index * 17 + 7) % 29 > 3) continue;
        const dx = b.x - a.x;
        const dz = b.z - a.z;
        const move = .83 + .42 * Math.sin(index * .72);
        const x = (a.x + b.x) / 2 + dz * move;
        const z = (a.z + b.z) / 2 - dx * move;
        points.push({ x, z, y: groundGrid.sample(x, z), size: 5 + 6 * Math.abs(Math.sin(index * 8.13)), angle: index * 2.399 });
      }
      if (squareBay) {
        for (let index = 0; index < 10; index += 1) {
          const angle = index * 2.399 + .35;
          const { x, z } = bayPoint(Math.cos(angle) * squareBay.rx, Math.sin(angle) * squareBay.rz);
          points.push({ x, z, y: groundGrid.sample(x, z), size: 3.4 + (index % 3) * 1.25, angle });
        }
      }
      renderStones(points);
    }

    function renderStones(points) {
      if (!points.length) return;
      const rimColors = [0xb8af95, 0x919985, 0xc9b491, 0x939683, 0xa6a696];
      const shards = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 0), stones, points.length);
      shards.name = 'shore-stones';
      shards.castShadow = true;
      shards.receiveShadow = true;
      const transform = new THREE.Object3D();
      points.forEach(({ x, y, z, size, angle }, index) => {
        transform.position.set(x, y + size * .15, z);
        transform.scale.set(size, size * (.50 + index % 3 * .11), size * .83);
        transform.rotation.set(.26 * Math.sin(angle), angle, .17 * Math.cos(angle));
        transform.updateMatrix();
        shards.setMatrixAt(index, transform.matrix);
        shards.setColorAt(index, swatch.setHex(rimColors[index % rimColors.length]));
      });
      group.add(shards);
    }

    function addBay(coverage) {
      const bounds = boundsOf([{ ...bay, rx: bay.rx + 7, rz: bay.rz + 7 }]);
      const basinField = (x, z) => fieldOf(bay, x, z) + .043 * Math.sin(x * .067 + z * .043) + .031 * Math.cos(z * .072 - x * .046);
      const basinY = (x, z, field) => -7 - 34 * Math.max(0, field) ** .67
        + 2.2 * Math.sin(x * .052 + z * .03) * Math.sin(z * .057);
      const basin = surfaceGrid(bounds, 7, basinField, basinY);
      const paintSand = (point) => {
        const caustic = .095 * Math.cos(point.x * .21 - Math.sin(point.z * .175) * 1.9) * Math.cos(point.z * .18 + point.x * .073);
        return swatch.copy(sand).lerp(deepWater, clamp(point.field * .84, 0, 1)).multiplyScalar(1 + caustic);
      };
      add('bay-bed', geometry(basin.points, basin.triangles, paintSand), mineral, walls);
      add('bay-rock-shelf', wallGeometry(basin, baySupport, shoreBands), earth, walls);
      addUnderside(basin, baySupport, shoreBands, 'bay-bottom');

      const shoreline = { field: basinField, sample: basin.sample };
      const bayWater = (x, z) => Math.min(basinField(x, z) - .105, -coverage(x, z) - .002);
      addWaterSurface(bounds, bayWater, basin, (index) => ({
        x: bay.x + bay.rx * .88 * Math.sin(index * 1.23),
        z: bay.z + bay.rz * .85 * Math.cos(index * 2.19),
      }));
      return shoreline;
    }

    function addSquareBay() {
      if (!squareBay) return;
      const span = squareBay.rx + 8;
      const bounds = boundsOf([{ ...squareBay, rx: span, rz: span }]);
      const bayWater = (x, z) => Math.min(bayFieldAt(x, z) - .10, (-12 - groundGrid.sample(x, z)) / 18);
      addWaterSurface(bounds, bayWater, groundGrid,
        (index) => bayPoint(squareBay.rx * .85 * Math.sin(index * 1.23), squareBay.rz * .82 * Math.cos(index * 2.19)));
    }

    function addWaterSurface(bounds, bayWater, basin, rippleCenter, region) {
      const lake = surfaceGrid(bounds, 6, bayWater, () => -12);
      if (!lake.triangles.length) return;
      const contains = region ? (x, z) => regionWater(region, x, z) > 1e-7 : (x, z) => bayWater(x, z) > .012;
      waterAreas.push({ contains, basin });
      const mesh = add('bay-water', geometry(lake.points, lake.triangles, () => swatch.setHex(0xffffff)), water, walls, false);
      if (region) mesh.userData.mistUid = region.uid;
      mesh.renderOrder = 3;
      const arcs = [];
      for (let index = 0; index < 26; index += 1) {
        const { x, z } = rippleCenter(index);
        const width = 8 + index % 5 * 3;
        for (let mark = 0; mark < 5; mark += 1) {
          const start = (mark / 5 - .5) * width;
          const end = ((mark + 1) / 5 - .5) * width;
          const za = z + Math.cos(start / width * Math.PI) * 2.2;
          const zb = z + Math.cos(end / width * Math.PI) * 2.2;
          if (bayWater(x + start, za) > 0 && bayWater(x + end, zb) > 0) arcs.push(x + start, -11.75, za, x + end, -11.75, zb);
        }
      }
      if (arcs.length) {
        const marks = new THREE.BufferGeometry();
        marks.setAttribute('position', new THREE.Float32BufferAttribute(arcs, 3));
        const sheen = new THREE.LineSegments(marks, glint);
        sheen.name = 'bay-ripple-glints';
        sheen.renderOrder = 4;
        group.add(sheen);
      }
    }

    function addMistWater(tile) {
      const coverage = (x, z) => {
        const margin = cellMargin(tile, x, z);
        if (margin < 0) return margin;
        const shore = regionWater(tile, x, z);
        return Number.isFinite(shore) ? Math.min(margin, shore) : -1;
      };
      addWaterSurface(boundsOf([tile]), coverage, groundGrid,
        (index) => regionPoint(tile, tile.rx * .82 * Math.sin(index * 1.51), 59 * Math.cos(index * 2.11)), tile);
    }

    function regionAssets() {
      if (mistAssets) return mistAssets;
      const shapes = {
        box: new THREE.BoxGeometry(1, 1, 1),
        post: new THREE.CylinderGeometry(.47, .55, 1, 7),
        stone: new THREE.IcosahedronGeometry(.51, 0),
        cone: new THREE.ConeGeometry(.55, 1, 7),
        ring: new THREE.TorusGeometry(.425, .086, 6, 18),
      };
      const resolution = 32;
      const tint = new Uint8Array(resolution * resolution * 4);
      for (let row = 0; row < resolution; row += 1) {
        for (let column = 0; column < resolution; column += 1) {
          const x = (column + .5) / resolution * 2 - 1;
          const z = (row + .5) / resolution * 2 - 1;
          const envelope = 1 - Math.hypot(x, z);
          const wisp = .87 + .13 * Math.sin(8 * x + 4 * z) * Math.cos(7 * z - 3 * x);
          tint.set([224, 235, 225, Math.round(255 * smooth(envelope / .79) * wisp)], (row * resolution + column) * 4);
        }
      }
      const texture = new THREE.DataTexture(tint, resolution, resolution);
      texture.needsUpdate = true;
      texture.magFilter = THREE.LinearFilter;
      const fog = new THREE.MeshBasicMaterial({ map: texture, transparent: true, depthWrite: false, opacity: .69, side: THREE.DoubleSide });
      const glow = new THREE.MeshBasicMaterial({ vertexColors: true });
      mistAssets = { shapes, texture, fog, glow };
      return mistAssets;
    }

    function addMistLandmark(tile) {
      const render = mistLandmarks[tile.terrain];
      if (!render) return;
      const { shapes, fog, glow } = regionAssets();
      const [dx, dz] = mistEntries[tile.entry] ?? mistEntries.south;
      const yaw = Math.atan2(dx, dz);
      const painted = [];
      const lights = [];
      const transform = new THREE.Object3D();
      const vertex = new THREE.Vector3();
      render((shape, x, y, z, sx, sy, sz, color, options = {}) => {
        const point = regionPoint(tile, x, z);
        const base = options.floating ? -12 : groundGrid.sample(point.x, point.z);
        transform.position.set(point.x, base + y, point.z);
        transform.scale.set(sx, sy, sz);
        transform.rotation.set(options.rx ?? 0, yaw + (options.ry ?? 0), options.rz ?? 0, 'YXZ');
        transform.updateMatrix();
        const mesh = shapes[shape];
        const positions = mesh.attributes.position;
        const target = options.glow ? lights : painted;
        for (let index = 0; index < (mesh.index?.count ?? positions.count); index += 1) {
          vertex.fromBufferAttribute(positions, mesh.index ? mesh.index.getX(index) : index).applyMatrix4(transform.matrix);
          target.push({ x: vertex.x, y: vertex.y, z: vertex.z, color });
        }
      }, tile);
      const paint = (point) => swatch.setHex(point.color);
      const info = { mistUid: tile.uid, id: tile.id, terrain: tile.terrain, phase: tile.phase, choice: tile.choice,
        expeditionMark: tile.expeditionMark };
      if (painted.length) {
        const landmark = add('mist-landmark:' + tile.id, geometry(painted, null, paint), earth, []);
        Object.assign(landmark.userData, info);
      }
      if (lights.length) {
        const light = add('mist-light:' + tile.id, geometry(lights, null, paint), glow, [], false);
        Object.assign(light.userData, info);
      }
      if (tile.phase === 'surveying') {
        for (const [x, z, width, length, drop] of [[-25, -20, 170, 149, 0], [40, 34, 140, 124, 8]]) {
          const point = regionPoint(tile, x, z);
          const base = Math.max(-5, groundGrid.sample(point.x, point.z));
          const mist = new THREE.Mesh(new THREE.PlaneGeometry(width, length), fog);
          mist.name = 'mist-fog:' + tile.id;
          Object.assign(mist.userData, info);
          mist.rotation.set(-Math.PI / 2, 0, yaw + .13);
          mist.position.set(point.x, base + 24 + drop, point.z);
          mist.renderOrder = 5;
          group.add(mist);
        }
      }
    }

    function clear() {
      for (const mesh of group.children) mesh.geometry?.dispose();
      group.clear();
      surface.length = 0;
      walls.length = 0;
      groundGrid = undefined;
      waterAreas.length = 0;
    }

    function update(patches = []) {
      const land = patches.filter((patch) => patch?.rx > 0 && patch.ry > 0 && [patch.x, patch.y, patch.rx, patch.ry].every(Number.isFinite))
        .map((patch) => ({ x: patch.x - 500, z: (patch.y - 295) / scale, rx: patch.rx, rz: patch.ry / scale, shape: patch.shape, id: patch.id,
          uid: patch.uid, terrain: patch.terrain, entry: patch.entry, phase: patch.phase, choice: patch.choice,
          expeditionMark: patch.expeditionMark, patch }));
      const next = JSON.stringify(land);
      if (next === signature) return;
      signature = next;
      clear();
      if (!land.length) return;
      const square = squareTerrain(land);
      const coverage = (x, z) => fieldUnion(land, x, z);
      const center = centerOf(land);
      const wetTiles = land.filter(coastWater);
      groundGrid = square ? squareTerrainGrid(land, (x, z, field, tile) => squareGround(x, z, field, tile, wetTiles))
        : surfaceGrid(boundsOf(land), step, coverage, relief);
      add('meadow-ground', geometry(groundGrid.points, groundGrid.triangles, square ? paintSquare : paintGrass), grass, surface);
      add('layered-island-cliff', wallGeometry(groundGrid, center, deepBands, square), earth, walls);
      addUnderside(groundGrid, center, deepBands, 'island-bedrock', square);
      if (square) {
        addSquareBay();
        for (const tile of wetTiles) addMistWater(tile);
        addSquareStones();
        for (const tile of land) addMistLandmark(tile);
      } else {
        const shoreline = addBay(coverage);
        addStones(land, coverage, shoreline);
      }
    }

    function dispose() {
      clear();
      signature = '';
      for (const material of [earth, grass, mineral, water, stones, glint]) material.dispose();
      if (mistAssets) {
        for (const shape of Object.values(mistAssets.shapes)) shape.dispose();
        mistAssets.texture.dispose();
        mistAssets.fog.dispose();
        mistAssets.glow.dispose();
        mistAssets = undefined;
      }
    }

    function setWeather(id = 'clear') {
      const wet = id === 'rain' || id === 'storm';
      const snow = id === 'snow';
      grass.color.setHex(snow ? 0xdce6df : wet ? 0x9fc4ae : 0xffffff);
      earth.color.setHex(snow ? 0xd8ddd6 : wet ? 0xa9b9aa : 0xffffff);
      stones.color.setHex(snow ? 0xe6eceb : wet ? 0x849a94 : 0xffffff);
      water.color.setHex(snow ? 0xb8d7dc : wet ? 0x4e9b9b : 0x6eb9b4);
      water.roughness = wet ? .46 : snow ? .68 : .57;
      water.needsUpdate = true;
    }

    return {
      group, surface, walls, update,
      heightAt: (x, z) => groundGrid?.sample(x, z) ?? 0,
      waterAt: (x, z) => waterAreas.some(({ contains }) => contains(x, z)) ? -12 : null,
      waterDepthAt: (x, z) => {
        const area = waterAreas.find(({ contains }) => contains(x, z));
        return area ? Math.max(0, -12 - area.basin.sample(x, z)) : null;
      },
      dispose, setWeather,
    };
  }

  const IslandTerrain3D = Object.freeze({ create });
  if (typeof window !== 'undefined') window.IslandTerrain3D = IslandTerrain3D;
  if (typeof module !== 'undefined' && module.exports) module.exports = IslandTerrain3D;
})();
