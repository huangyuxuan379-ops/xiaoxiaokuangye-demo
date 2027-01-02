(() => {
  'use strict';

  const colors = {
    earth: 0x8e7957, ash: 0x61584f, charcoal: 0x453e39,
    darkStone: 0x757573, stone: 0x8a8b82, paleStone: 0xa49f8c,
    woodDark: 0x705139, wood: 0x946d45, woodLight: 0xb88a54, cutWood: 0xc6a16c,
    strawShade: 0x957947, straw: 0xbba065, strawLight: 0xcdb476,
  };

  function timber(paint, from, to, width, color) {
    const dx = to[0] - from[0];
    const dy = to[1] - from[1];
    const dz = to[2] - from[2];
    const length = Math.hypot(dx, dy, dz);
    paint('post', from[0] + dx / 2, from[1] + dy / 2, from[2] + dz / 2,
      width, length, width, color, Math.atan2(dz, dy), 0, -Math.asin(dx / length));
  }

  function log(paint, from, to, width, charred = false) {
    timber(paint, from, to, width, charred ? colors.charcoal : colors.woodDark);
    const end = charred ? colors.ash : colors.cutWood;
    const pointAt = (fraction) => from.map((value, i) => value + (to[i] - value) * fraction);
    timber(paint, pointAt(-.02), pointAt(.055), width * .78, end);
    timber(paint, pointAt(.945), pointAt(1.02), width * .72, end);
  }

  const hearthStones = [
    [-10.8, 1.4, 5.6, 4.2, 2.7, 3.35, colors.stone, -.18],
    [-6.9, 1.85, 10.0, 4.25, 3.08, 3.45, colors.paleStone, .3],
    [-.7, 1.65, 11.5, 4.1, 2.75, 3.45, colors.stone, .52],
    [5.4, 1.4, 9.55, 4.55, 2.65, 3.4, colors.darkStone, -.35],
    [10.1, 1.85, 5.5, 4.2, 3.15, 3.35, colors.paleStone, .34],
    [11.0, 1.5, -.8, 3.95, 2.5, 3.5, colors.stone, -.29],
    [7.6, 1.25, -7.15, 4.15, 2.55, 3.8, colors.darkStone, .29],
    [1.3, 1.55, -10.5, 4.2, 2.85, 3.6, colors.stone, -.21],
    [-5.8, 1.7, -9.35, 4.65, 2.9, 3.65, colors.paleStone, .42],
    [-10.95, 1.45, -4.45, 4.1, 2.75, 3.6, colors.stone, .13],
  ];

  // All stages share the same ground anchor and stone layout. The partial ring
  // exposes the work area, then the remaining stones close it on completion.
  function fireBase(paint, stage = 'ready') {
    const building = stage === 'building';
    const spent = stage === 'spent';
    paint('soft', 0, -.25, 0, 14.3, .95, 13.4, colors.earth, 0, .16);
    paint('soft', 0, .45, -.25, 9.3, .95, 8.9, building ? 0x78684f : colors.ash, 0, .26);
    const stones = building ? hearthStones.slice(5) : hearthStones;
    for (const [x, y, z, sx, sy, sz, color, rotation] of stones) {
      paint('stone', x, y, z, sx, sy, sz, color, .12, rotation, -.13);
    }
    if (building) {
      paint('stone', 9.15, 1.65, 7.55, 4.5, 2.9, 3.45, colors.paleStone, .27, -.28, .2);
      paint('stone', 7.5, 1.15, 13.15, 2.7, 2.05, 2.9, colors.stone, .15, .32);
      log(paint, [-11.7, 1.7, 6.6], [.55, 2.1, 3.65], 4.15);
      log(paint, [-11.2, 1.75, 10.05], [2.45, 2.1, 6.8], 3.65);
      return;
    }

    log(paint, [-6.75, 2.25, -3.3], [6.6, 2.55, 3.1], 4.7, spent);
    log(paint, [-5.1, 2.15, 4.95], [5.2, 2.25, -4.85], 4.4, spent);
    if (spent) {
      for (const [x, z, size] of [[-3, 4.7, 1.25], [3.9, 1.7, 1.55], [.75, -4.6, 1.8]]) {
        paint('stone', x, 2.1, z, size, .65, 1.35, colors.charcoal, 0, x * .2);
      }
    } else {
      log(paint, [-5.05, 4.1, -.3], [4.7, 4.6, 1.15], 3.4);
      timber(paint, [-5.5, 3.15, -4.85], [1.15, 4.85, 3.8], 1.35, colors.woodLight);
    }
  }

  // This mesh can be lit independently. Its lowest edge begins in the top log.
  function fireFlame(paint) {
    paint('soft', 0, 5.3, 0, 5.5, 2.05, 4.35, 0xb85330, 0, .27);
    paint('soft', -.8, 8.15, .2, 4.25, 4.3, 3.7, 0xf48b3a, -.13, .2, -.1);
    paint('cone', -1.2, 12.2, -.7, 3.65, 14.85, 3.15, 0xf18438, .17, .15, -.24);
    paint('cone', 2.7, 10.45, .65, 2.6, 11.4, 2.75, 0xffa043, .27, -.17, .23);
    paint('cone', -.65, 10.2, 1.6, 2.8, 10.3, 2.2, 0xffc861, -.08, .16, -.23);
    paint('cone', .85, 8.75, 1.75, 1.95, 7.7, 1.65, 0xffe39e, .11, 0, .26);
    paint('stone', .25, 5.45, 2.55, 2.3, 1.35, 2.05, 0xffbc58, .17, .29);
  }

  function shelterFrame(paint) {
    paint('box', 0, .35, -.45, 37.4, 1.65, 25.3, colors.earth);
    for (const x of [-16.4, 16.4]) {
      for (const z of [-10.65, 10.65]) {
        timber(paint, [x, .45, z], [x * .987, 22.25, z], 4.15, colors.woodDark);
      }
      paint('box', x, 20.9, 0, 3, 3.3, 25.3, colors.wood);
    }
    for (const z of [-10.65, 10.65]) {
      paint('box', 0, 20.3, z, 35.2, 3.0, 3.25, colors.wood);
      for (const side of [-1, 1]) {
        timber(paint, [side * 18.25, 20.5, z], [0, 32.3, z], 3.05, colors.woodLight);
      }
    }
    paint('box', 0, 31.7, 0, 2.8, 2.5, 28.15, colors.wood);
  }

  function shelterWalls(paint) {
    for (const [x, width, color] of [
      [-11.45, 7.6, 0x9c8359], [-3.9, 7.8, 0xad925e], [3.85, 7.7, 0xa78b5b], [11.4, 7.4, 0xa28a5b],
    ]) {
      paint('box', x, 8.85, -10.7, width, 14.7, 2.65, color);
    }
    paint('box', -16.2, 8.8, -2.75, 2.55, 14.9, 13.3, 0xa38a5e);
    paint('box', -16.0, 15.95, -1.8, 3.05, 1.15, 15.7, 0xbfa46d);
    paint('box', 16.25, 6.9, -5.2, 2.35, 11.2, 9.5, 0x957b54);
    paint('soft', 3.1, 2.1, 3.15, 7.4, 1.75, 5.2, 0xcfb27b, .08, .36);
  }

  function roofSide(paint, side, complete) {
    const slope = -side * .48;
    if (complete) {
      paint('box', side * 10.94, 27.45, 0, 25, 1.55, 29.6, colors.strawShade, 0, 0, slope);
      for (const [index, [z, depth, color]] of [
        [-11.9, 6.3, 0xb49a64], [-6.25, 6.65, 0xc8ad70], [-.55, 6.4, 0xbea166],
        [5.05, 6.55, 0xc2a86b], [11.0, 7.55, 0xd0b274],
      ].entries()) {
        paint('box', side * 10.98, 28.25 + index * .11, z, 25.0, 1.53, depth, color, 0, 0, slope);
      }
      paint('box', side * 21.5, 22.1, 0, 2.55, 2.6, 30.3, colors.woodDark, 0, 0, slope);
      paint('box', side * 11.4, 27.75, 14.8, 25.35, 2.65, 1.65, colors.woodLight, 0, 0, slope);
      paint('box', side * 9.1, 29.85, -1.75, 1.15, 1.45, 25.6, 0xa58b55, 0, 0, slope);
      return;
    }

    for (const [z, width, depth, color] of [
      [-11.6, 22.1, 5.05, 0xb6a068], [-6.1, 24.1, 5.9, colors.strawLight],
      [-.45, 23.4, 5.65, colors.straw], [5.0, 22.4, 5.35, 0xc8ab6c],
      [10.05, 24, 4.85, 0xbba066],
    ]) {
      paint('box', side * (width * .42 + .8), 27.9, z, width, 1.34, depth, color, 0, 0, slope);
    }
  }

  function shelterFooting(paint, inProgress) {
    const stoneRows = [
      [-14.1, -11.1, 5.9, 3.5, colors.darkStone, .25], [-6.7, -11.1, 5.1, 3.4, colors.stone, -.22],
      [1.35, -11.1, 5.8, 3.65, colors.paleStone, .22], [10.05, -11.1, 6.25, 3.55, colors.stone, -.28],
      [17.1, -9.25, 4.3, 5.05, colors.darkStone, .26], [17.1, -2.5, 4.3, 4.6, colors.paleStone, -.2],
      [17.1, 4.45, 4.3, 4.85, colors.stone, .23], [16.35, 10.0, 4.3, 3.9, colors.paleStone, .28],
      [-17.1, -3.7, 4.4, 4.95, colors.paleStone, .2], [-17.25, 3.3, 4.5, 4.6, colors.stone, -.19],
      [-16.35, 10.05, 4.45, 3.95, colors.paleStone, -.3], [-11.2, 10.25, 4.65, 3.15, colors.stone, .12],
    ];
    const rows = inProgress ? stoneRows.slice(4, 8) : stoneRows;
    for (const [x, z, sx, sz, color, angle] of rows) {
      paint('stone', x, 2.6, z, sx, 3.1, sz, color, .13, angle, -.1);
    }
    if (inProgress) {
      paint('stone', -11.9, 1.9, 9.7, 3.45, 2.6, 3.55, colors.stone, .19, .2);
      paint('stone', -7.05, 1.6, 10.9, 2.75, 2.15, 2.8, colors.paleStone, -.2, .31);
    } else {
      paint('box', 0, 2.4, 12.5, 12.2, 3.4, 4.1, colors.darkStone);
      paint('box', 0, 4.35, 11.95, 13.25, 1.45, 5.9, colors.paleStone, 0, -.045, -.015);
      paint('box', 16.6, 4.1, -.1, 3.2, 1.05, 23.1, colors.stone);
      paint('box', -16.7, 4.1, -.5, 3.3, 1.05, 22.3, colors.stone);
    }
  }

  // +Z is the doorway. Levels keep the same posts, doorway, and roof footprint.
  function shelter(paint, stage = 1) {
    shelterFrame(paint);
    if (stage === 'building') {
      log(paint, [-19.3, 1.25, 1.25], [-18.65, 1.4, 12.15], 3.65);
      log(paint, [-21.15, 1.65, 1.1], [-20.2, 1.6, 10.85], 3.1);
      return;
    }

    shelterWalls(paint);
    const levelTwo = stage === 2 || stage === 3 || stage === 'upgrading-3';
    roofSide(paint, -1, levelTwo);
    roofSide(paint, 1, levelTwo || stage === 'upgrading-2');
    if (levelTwo) paint('box', 0, 34.4, 0, 3.05, 2.15, 29.5, colors.strawLight);
    if (stage === 3 || stage === 'upgrading-3') shelterFooting(paint, stage === 'upgrading-3');
  }

  const raisedRailing = (paint, x, y, z, width, color = colors.woodLight) => {
    for (const side of [-1, 1]) paint('post', x + side * (width / 2 - .7), y - 3.4, z, 1.9, 8, 1.9, colors.woodDark);
    paint('box', x, y, z, width, 1.7, 1.9, color);
  };

  function ladder(paint, x, top, zTop, zFoot) {
    for (const side of [-1, 1]) timber(paint, [x + side * 3.5, .7, zFoot], [x + side * 3.5, top, zTop], 1.65, colors.woodDark);
    for (let step = 3; step < top; step += 3.4) {
      paint('box', x, step, zFoot + (zTop - zFoot) * step / top, 8.35, 1.4, 2.35, colors.woodLight);
    }
  }

  function pitchedRoof(paint, x, y, z, span, depth, shades, framed = false) {
    for (const side of [-1, 1]) {
      const slope = side * -.53;
      paint('box', x + side * span * .235, y, z, span * .56, 1.6, depth, shades[0], 0, 0, slope);
      const bands = framed && side === 1 ? 2 : 4;
      for (let band = 0; band < bands; band += 1) {
        paint('box', x + side * span * .237, y + .8, z + (band - 1.5) * depth / 4,
          span * .55, 1.55, depth * .266, shades[(band % 2) + 1], 0, 0, slope);
      }
    }
    paint('box', x, y + span * .145, z, 2.1, 2.25, depth + 1.05, shades[2]);
  }

  function frontDoor(paint, x, y, z, width, height, trim) {
    paint('box', x, y + height / 2, z, width, height, .7, 0x473d34);
    for (const side of [-1, 1]) paint('box', x + side * width / 2, y + height / 2, z + .4, 1.2, height + 1.2, 1.1, trim);
    paint('box', x, y + height, z + .55, width + 1.55, 1.4, 1.35, trim);
  }

  function treehouse(paint, stage) {
    const building = stage === 'building';
    const canopies = [[-15.5, 43, -5, 9.25, 8, 9.5], [-6.4, 49, -8.4, 11, 9.8, 10.1],
      [-18, 35, -9.2, 7.25, 6.7, 8.5], [1, 44.4, -14, 8, 7.1, 6.5]];
    paint('post', -9.5, 23, -3.9, 12.7, 46, 10.2, 0x6f5940, -.025, 0, -.11);
    timber(paint, [-11, 30, -3.7], [-19, 44, -4.6], 5.5, 0x7c6444);
    timber(paint, [-9.5, 29, -4.5], [.6, 46, -9], 4.85, 0x806648);
    for (const [index, [x, y, z, rx, ry, rz]] of canopies.entries()) {
      paint('stone', x, y, z, rx, ry, rz, [0x66884f, 0x86a162, 0x57744a, 0x73965d][index], .15 + index * .18, index * .6, -.16);
    }
    for (const root of [[-17, 0, 6], [-20, .45, -7], [-3, .65, 5]]) {
      timber(paint, [-10.8, 5.2, -3.8], root, 3.9, 0x795f46);
    }
    const deck = 22;
    timber(paint, [-8, 9, -4], [16, deck - 1, 4.2], 3.5, colors.woodDark);
    timber(paint, [-10, 10.4, -7.6], [14, deck - 1, -8.4], 2.9, colors.woodDark);
    paint('box', 2.5, deck, -.7, 36, 2.8, 25.5, colors.woodDark);
    for (const z of [-11.1, -6.7, -2.25, 2.15, 6.55, 10.75]) {
      paint('box', 2.3, deck + 1.25, z, 35.5, 1.5, 4.12, z < 0 ? 0xa58158 : 0xb99564);
    }
    ladder(paint, 7.75, deck + 1, 11.4, 23);
    if (building) {
      for (const x of [-1.3, 13.8]) for (const z of [-8.4, 6.4]) {
        timber(paint, [x, deck + 1.4, z], [x, 37, z], 2.35, colors.woodLight);
      }
      timber(paint, [-1.3, 36, 6.4], [7, 43.5, 6.4], 2.05, colors.woodLight);
      timber(paint, [7, 43.5, 6.4], [13.8, 36, 6.4], 2.05, colors.woodLight);
      return;
    }
    paint('box', 6.7, 30.6, -.8, 18.6, 15.1, 17.7, 0xb58b56);
    paint('box', 6.7, 30.2, 8.45, 18.6, 12.8, 1.2, 0x997349);
    frontDoor(paint, 7.75, 23.5, 9.3, 8.9, 11.2, 0xc4a470);
    pitchedRoof(paint, 6.7, 38, -.45, 26.8, 23.3, [0x4a6557, 0x648471, 0x7d9a77], stage === 1 || stage === 'upgrading-2');
    raisedRailing(paint, -6.8, 30.3, 11.55, 17.7);
    if (stage !== 1) {
      raisedRailing(paint, 16.45, 30.3, 11.55, 8.15);
      for (const side of [-1, 1]) paint('box', 6.2 + side * 7.3, 33.4, 9.25, 3.05, 3.45, .8, 0xe7bd78);
    }
    if (stage === 3 || stage === 'upgrading-3') {
      const finished = stage === 3;
      paint('box', 17.65, 23.05, -6, 10.65, 1.9, 14.8, colors.woodLight);
      timber(paint, [7.3, 11, -7.6], [20.2, 22.35, -7], 2.9, colors.woodDark);
      if (finished) {
        raisedRailing(paint, 18.5, 30.3, -12.5, 8.8);
        paint('post', 19, 20.6, 6.1, 1.6, 3.8, 1.6, colors.woodDark);
        paint('box', 19, 18.25, 6.1, 2.8, 3.15, 2.85, 0xe3ae64);
      }
    }
  }

  function huntLodge(paint, stage) {
    paint('box', 0, .55, 0, 39, 1.6, 28, 0x8e775a);
    for (const z of [-9.6, 9.6]) {
      for (const side of [-1, 1]) timber(paint, [side * 17.5, .6, z], [0, 26.8, z], 3.6, colors.woodDark);
    }
    timber(paint, [0, 25.5, -13.5], [0, 25.5, 13.5], 3.1, colors.woodLight);
    if (stage === 'building') return;
    for (const side of [-1, 1]) {
      const angle = side * -.91;
      paint('box', side * 8.2, 14.1, -.65, 31.8, 1.5, 30, 0x7f4e3e, 0, 0, angle);
      for (const z of [-10.5, -3.2, 4.3, 11]) {
        paint('box', side * 8.5, 14.6, z, 31.6, 1.15, 7.8, z > 0 ? 0xad744e : 0x9b6345, 0, 0, angle);
      }
    }
    frontDoor(paint, 0, 1.3, 10.7, 10.4, 13.35, colors.woodLight);
    for (const x of [-14.25, 14.25]) paint('cone', x, 9.1, 13.9, 2.65, 11.2, 2.65, 0xdfceaa, .24, 0, x * .017);
    if (stage === 'upgrading-2') timber(paint, [-14.1, 1.3, 13.1], [-6.7, 10.85, 11.7], 2.55, colors.woodLight);
    else if (stage !== 1) paint('box', 0, 18.3, 12.7, 7, 5, 1.35, 0x9d4d40);
    if (stage === 3 || stage === 'upgrading-3') shelterFooting(paint, stage === 'upgrading-3');
  }

  function rootDen(paint, stage) {
    paint('soft', 0, 2.4, -1.7, 21.8, 6.45, 14.8, 0x7f7453, .06, .13);
    for (const side of [-1, 1]) {
      timber(paint, [side * 18.4, 1.75, 8], [side * 10.1, 11.5, 4.6], 5.25, 0x725c42);
      timber(paint, [side * 10.1, 11.5, 4.6], [0, 18.6, -6.3], 5.6, 0x8b744f);
    }
    if (stage === 'building') return;
    paint('soft', 0, 10.6, -3.2, 19.2, 10.95, 13.6, 0x7a925b, .03, .12);
    paint('stone', -12.2, 14.3, -6.1, 7, 5.4, 7.1, 0x92a664, .2, .68);
    paint('stone', 11.3, 13.8, -5, 8.25, 5.1, 7.7, 0x617d50, .21, -.35);
    frontDoor(paint, 0, 1.3, 10.75, 11.9, 10.8, 0x9c845b);
    timber(paint, [-7.7, 10.7, 11.05], [0, 14.3, 10.1], 3, 0x806a4a);
    timber(paint, [0, 14.3, 10.1], [7.75, 10.4, 11], 3, 0x806a4a);
    if (stage !== 1) {
      for (const x of stage === 'upgrading-2' ? [-15.2] : [-15.2, 12.9]) {
        paint('soft', x, 13, 4.6, 4.15, 4, 5.4, 0x91a66b, .12, x * .14);
      }
    }
    if (stage === 3 || stage === 'upgrading-3') {
      paint('stone', 0, 19, -7.2, 7.35, 4.3, 6.4, 0x9cad6d, .1, .25);
      paint('box', 0, 1.2, 12.6, 12.2, 2.4, 5.2, colors.paleStone);
      if (stage === 3) {
        for (const x of [-8, 8]) paint('stone', x, 1.9, 11.45, 2.75, 2.5, 2.9, colors.stone, .1, x * .23);
      }
    }
  }

  function mushroomHome(paint, stage) {
    const building = stage === 'building';
    paint('soft', 0, 1.25, 0, 17.75, 3.3, 13.65, 0x817350, .03, .11);
    paint('post', 0, building ? 8 : 10.2, 0, 21.7, building ? 16.3 : 20.5, 19.4, 0xc0ae89, -.015, 0, -.03);
    for (const [x, z, size] of [[-13.1, 7.3, 4.35], [13.25, -5.7, 4.5], [10.1, 8.75, 3.3]]) {
      paint('post', x, 2.55, z, size * .63, 5.6, size * .62, 0xdac6a3, .04, .08, -.13);
      paint('hat', x, 4.6, z, size, size * .64, size, 0x9b7255, .08, .23, -.11);
    }
    if (building) return;
    paint('soft', 0, 18.65, -.5, 18.25, 3.8, 16.25, 0xd0ad83, .02, .35);
    paint('hat', -.55, 19.2, -.35, 19.95, 13, 17, 0xa27054, -.09, .13, .08);
    for (const [x, y, z, size] of [[-11.7, 27.8, .2, 2.4], [5.6, 30.1, -5.2, 2.55], [8, 28, 5, 1.75], [-3.65, 28.9, 8.35, 2.15]]) {
      paint('stone', x, y, z, size, .74, size * .77, 0xe1c19b, .4, .12, -.15);
    }
    frontDoor(paint, 0, 1.35, 10.4, 7.95, 10.5, 0xa08058);
    if (stage !== 1) {
      for (const x of stage === 'upgrading-2' ? [-6.8] : [-6.8, 6.8]) {
        paint('stone', x, 12.2, 9.9, 2.05, 2.25, 1.25, 0xe1bd7a, .06, .31);
      }
    }
    if (stage === 3 || stage === 'upgrading-3') {
      paint('box', 0, 1.15, 13.7, 12.15, 2.45, 5.3, colors.paleStone);
      paint('post', -12.65, 7.5, 5.5, 1.55, 13.5, 1.55, colors.woodDark, -.1, .02, .08);
      if (stage === 3) paint('box', -12.7, 14, 5.8, 4.6, 3.3, 1.8, 0xc8a17e);
    }
  }

  function stiltHome(paint, stage) {
    for (const x of [-13.4, 13.4]) for (const z of [-9, 8.65]) {
      paint('post', x, 6.9, z, 4.05, 15.6, 4.05, 0x786143, .02, .05, x * .004);
      paint('stone', x, .35, z, 3.4, 1.85, 2.75, colors.stone, .14, x);
    }
    timber(paint, [-13.4, 3.7, 8.65], [13.4, 13, 8.65], 2.45, colors.woodDark);
    paint('box', 0, 13.75, 1.2, 36.8, 2.5, 25.3, colors.wood);
    ladder(paint, 0, 14.75, 11.85, 22.5);
    if (stage === 'building') {
      for (const x of [-10.85, 10.85]) for (const z of [-7.9, 6.65]) {
        paint('post', x, 22.25, z, 2.5, 15.6, 2.5, colors.woodLight);
      }
      return;
    }
    paint('box', 0, 21.9, -.6, 25, 15.7, 16.65, 0xad9062);
    frontDoor(paint, 0, 14.95, 8.2, 8.85, 9.5, 0xd6b682);
    pitchedRoof(paint, 0, 30.5, -.75, 33.6, 23.6, [0x4a6d64, 0x66877a, 0x84a08a], stage === 1 || stage === 'upgrading-2');
    if (stage !== 1) {
      for (const x of stage === 'upgrading-2' ? [-12.2] : [-12.2, 12.2]) raisedRailing(paint, x, 22.8, 12.9, 10.15);
    }
    if (stage === 3 || stage === 'upgrading-3') {
      paint('box', 15.6, 14.65, -2.5, 14.1, 1.65, 14, colors.woodLight);
      paint('post', 18.5, 8, -6.3, 3.3, 14.15, 3.3, colors.woodDark, -.03, .09, .05);
      if (stage === 3) raisedRailing(paint, 17.55, 22.2, -8.3, 9.15);
    }
  }

  function woodlandStorage(paint, level) {
    const deck = 7.75;
    const shelf = 16 + (level - 1) * 3.5;
    paint('soft', 0, .3, -.55, 19.2, 1.55, 13.7, 0x817358, .025, .13);
    for (const x of [-13.2, 14.4]) {
      timber(paint, [x, .4, 7.9], [x * .97, deck, 7.9], 3.65, colors.woodDark);
      timber(paint, [x, .3, -9.25], [x * .97, shelf, -9.2], 3.95, colors.woodDark);
    }
    paint('box', .85, deck, -.75, 33.5, 2.55, 22.4, 0xab8c61);
    paint('box', 1.1, (deck + shelf) / 2, -9.3, 28.45, shelf - deck, 1.85, 0x978462);
    if (level === 1) {
      for (const [x, y, z, width] of [[-6.95, 12.05, -1.6, 9], [4.1, 11.45, 2.5, 8], [12.6, 11.25, -1.5, 7]]) {
        paint('box', x, y, z, width, 5.35, 6.6, 0xb09265);
        paint('box', x, y + 2.75, z, width + .65, 1.1, 7.05, 0xc6ac7c);
        paint('box', x, y + .25, z + 3.46, width * .5, .8, .65, 0x6e5840);
      }
    } else {
      paint('box', 1.15, (shelf + deck) / 2, .2, 24, shelf - deck, 15.2, 0x967750);
      for (const x of [-4.4, 6.4]) {
        paint('box', x, (deck + shelf) / 2, 8.1, 10.35, shelf - deck - 1.15, 1.5, 0xb69769);
        paint('box', x, (deck + shelf) / 2, 9.04, 1.3, shelf - deck - 2.9, .95, 0xd5b279, 0, 0, x < 0 ? .48 : -.48);
      }
      paint('soft', -13.05, deck + 1.3, 7.25, 2.8, 3.35, 3, 0xd7b375, .04, .17);
    }
    pitchedRoof(paint, 2, shelf + 2.9, -.55, 34.85, 22.6, [0x4f6e59, 0x67896c, 0x81a16e], level === 1);
    timber(paint, [-13.6, 3.6, -3.8], [-16.65, shelf + 7.7, -4.9], 5.8, 0x775f43);
    for (const [x, y, z, color] of [[-17.25, shelf + 6.1, -3.9, 0x6b8956], [-13.55, shelf + 9.5, -7.1, 0x84a169],
      [-12.2, shelf + 6.65, -10.2, 0x58794f]]) {
      paint('stone', x, y, z, 5.65, 4.75, 5.9, color, .22, -.3, .18);
    }
    if (level === 3) {
      paint('box', -4.8, 5.65, 12.15, 17.2, 2.6, 7.55, colors.woodLight);
      paint('box', -4.8, 3.1, 15.25, 17.2, 2.6, 7.55, 0xa08f65);
      paint('stone', 10.35, shelf - 3.15, 9.12, 2.05, 2.15, .95, 0xdcc48a, .21, .3);
    }
  }

  const homes = Object.freeze({ shelter, treehouse, 'hunt-lodge': huntLodge, 'root-den': rootDen,
    'mushroom-home': mushroomHome, 'stilt-home': stiltHome });

  const recipes = Object.freeze({ fireBase, fireFlame, shelter, homes, woodlandStorage });
  if (typeof window !== 'undefined') window.IslandCampModels = recipes;
  if (typeof module !== 'undefined') module.exports = recipes;
})();
