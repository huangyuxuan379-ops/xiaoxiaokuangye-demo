(() => {
  'use strict';

  // All dimensions are in the island renderer's world units. The caller batches
  // each recipe into a single mesh and owns placement, animation, and lighting.
  function segment(paint, start, end, width, color, shape = 'post') {
    const x = end[0] - start[0];
    const y = end[1] - start[1];
    const z = end[2] - start[2];
    const length = Math.hypot(x, y, z);
    paint(shape, start[0] + x / 2, start[1] + y / 2, start[2] + z / 2,
      width, length, width, color, Math.atan2(z, y), 0, -Math.asin(x / length));
  }

  const frogColors = {
    back: 0x788952, head: 0x9c9f5e, shade: 0x58633b, blotch: 0x3e432e,
    thigh: 0x798251, belly: 0xe3d1a2, lip: 0xf0ddb0, toes: 0xb4a779,
    eyeRim: 0x42442f, iris: 0xe4b958, pupil: 0x282620, glint: 0xf5e5af,
  };

  // Facing +X. Both poses keep the shoulders and eyes at the same height so
  // changing the legs leaves the face stable through the jump.
  function frog(paint, extended = false) {
    const c = frogColors;
    // The final optional argument is deliberately ignored by older renderers.
    // Newer life renderers can turn this narrow material hint into a subtle,
    // object-space flocking pass without changing this recipe's public API.
    const flock = (shape, x, y, z, sx, sy, sz, color, rx = 0, ry = 0, rz = 0) =>
      paint(shape, x, y, z, sx, sy, sz, color, rx, ry, rz, 'flock');
    flock('soft', -2.4, 5.1, 0, 9.9, 5.25, 6.9, c.back, .08, .09, .16);
    flock('soft', 1.7, 3.58, 0, 8.1, 3.05, 5.55, c.belly, 0, 0, .23);
    flock('soft', 6.1, 6.4, 0, 6.9, 4.15, 6.4, c.head, 0, .06, .13);
    paint('stone', 8.45, 4.42, 0, 5.5, 1.75, 5.65, c.belly, 0, 0, .18);
    paint('stone', -3.5, 9.65, .2, 4.1, .6, 3.55, c.shade, .08, .34);

    for (const side of [-1, 1]) {
      paint('soft', 5.45, 9.1, side * 4.1, 2.75, 3.0, 2.8, c.eyeRim);
      paint('soft', 6.42, 9.75, side * 5.58, 2.19, 2.19, 1.97, c.iris);
      paint('stone', 6.94, 10.0, side * 7.02, 1.56, .8, .72, c.pupil, .08, -.23 * side);
      paint('stone', 7.46, 10.5, side * 7.23, .45, .34, .24, c.glint);
      paint('stone', 11.25, 7.42, side * 1.7, .55, .26, .42, c.blotch);

      const mouth = [11.6, 5.0, side * 2.5];
      const cheek = [7.1, 4.35, side * 5.1];
      segment(paint, [12, 5.1, 0], mouth, .73, c.lip);
      segment(paint, mouth, cheek, .69, c.lip);
      for (const [x, y, z, size] of [[-5, 7.6, 5.25, 1.55], [-3.25, 6.3, 6.35, 1.32], [-1.2, 7.8, 5.55, 1.05]]) {
        paint('stone', x, y, z * side, size, size * .75, .54, c.blotch, .28 * side, .09);
      }

      const frontFoot = extended ? [13.3, 2.0, side * 5.5] : [8.1, .76, side * 5.8];
      const elbow = [4.6, 3.5, side * 5.0];
      segment(paint, [1.9, 5.2, side * 4.8], elbow, 2.32, c.thigh);
      segment(paint, elbow, frontFoot, 1.55, c.toes);
      paint('stone', ...frontFoot, 1.45, .65, 1.1, c.toes);
      for (const offset of [-1.1, -.36, .36, 1.1]) {
        segment(paint, frontFoot, [frontFoot[0] + 1.8 - Math.abs(offset) * .45,
          frontFoot[1] - .24, frontFoot[2] + offset], .48, c.toes);
      }

      const hip = [-6.2, 4.9, side * 4.8];
      const knee = extended ? [-12.1, 3.6, side * 6.25] : [-7.6, 4.4, side * 7.3];
      const rearFoot = extended ? [-18.5, 1.45, side * 6.7] : [-1.75, .9, side * 7.6];
      if (extended) {
        segment(paint, hip, knee, 4.25, c.thigh);
        flock('soft', ...knee, 2.75, 2.3, 2.4, c.thigh);
      } else {
        flock('soft', ...knee, 5.2, 3.25, 3.2, c.thigh, -.24 * side, 0, .44);
        paint('stone', -8.2, 6.1, side * 9.15, 2.8, 1.5, 1, c.shade, -.21 * side, .15, .29);
      }
      segment(paint, knee, rearFoot, 2.35, c.shade);
      paint('stone', ...rearFoot, 1.65, .62, 1.35, c.toes);
      for (const offset of [-1.0, -.33, .33, 1.0]) {
        segment(paint, rearFoot, [rearFoot[0] + (extended ? -1.85 : 2.1),
          rearFoot[1] - .28, rearFoot[2] + offset], .49, c.toes);
      }
    }
  }

  const treeColors = {
    bark: 0x745137, barkShade: 0x5d4632, barkLight: 0x997047, moss: 0x627344,
    shadow: 0x3d6251, leaf: 0x6c8951, light: 0x91a258, tip: 0xabb160,
  };

  // The same forked trunk and three leaf masses remain after harvesting.
  function berry(paint) {
    const c = treeColors;
    const flock = (shape, x, y, z, sx, sy, sz, color, rx = 0, ry = 0, rz = 0) =>
      paint(shape, x, y, z, sx, sy, sz, color, rx, ry, rz, 'flock');
    const root = [-3, 3.9, 1.2];
    const lowerFork = [-2.5, 16.5, .5];
    const middleFork = [3.4, 25.1, -.45];
    const highFork = [1.05, 35.5, -2.7];
    const bark = [
      [root, [-5.15, 10, .65], 10.3, c.barkShade],
      [[-5.15, 10, .65], lowerFork, 9.4, c.bark],
      [lowerFork, middleFork, 7.8, c.bark],
      [middleFork, highFork, 6.35, c.barkLight],
      [highFork, [-6.2, 44.4, -5.3], 4.4, c.bark],
      [highFork, [5.2, 46.4, -6], 3.3, c.barkLight],
      [lowerFork, [-12.4, 23.5, 5.1], 5.3, c.bark],
      [[-12.4, 23.5, 5.1], [-19, 23.4, 8.7], 4.2, c.barkLight],
      [[-19, 23.4, 8.7], [-25.7, 28.1, 8], 2.8, c.bark],
      [middleFork, [12.7, 28.7, 1.8], 5.55, c.barkShade],
      [[12.7, 28.7, 1.8], [21.6, 34.2, 3.1], 4.3, c.bark],
      [[21.6, 34.2, 3.1], [25.1, 39.6, 5.5], 2.65, c.barkLight],
    ];
    for (const [start, end, width, color] of bark) segment(paint, start, end, width, color);
    for (const [x, z, size] of [[-13, 5, 5.5], [-12, -6, 4], [7.7, 6.2, 4.7], [3.6, -8, 3.6]]) {
      segment(paint, root, [x, 1.9, z], size, c.barkShade);
      paint('stone', x * .68 - 2, 1.7, z * .67, size, 1.55, 2.25, c.moss, 0, x * .05);
    }
    segment(paint, [-6.4, 4.5, 3.85], [-5.8, 14.9, 4.05], 1.7, c.barkLight);
    segment(paint, [-3.4, 11.1, 4.5], [2.55, 23.7, 3.35], 1.1, c.barkShade);
    segment(paint, [2.5, 19.5, 2.9], [2.1, 33.8, 0], 1.24, c.barkLight);

    for (const [x, y, z, scale, angle] of [
      [-21, 28.1, 8, .8, -.3], [.3, 46.5, -5.2, 1, .3], [22.5, 37.9, 3.8, .92, -.22],
    ]) {
      flock('soft', x, y - 2.4, z - 1.1, 11.25 * scale, 5.5 * scale, 9.2 * scale, c.shadow, .24, angle);
      flock('soft', x - 5.1 * scale, y + 1.4 * scale, z + 1.6 * scale,
        8.5 * scale, 5.4 * scale, 7.2 * scale, c.leaf, .29, angle, -.27);
      flock('soft', x + 4.6 * scale, y + 1.8 * scale, z - 1.7 * scale,
        8.7 * scale, 6.2 * scale, 8.5 * scale, c.light, .16, angle, .23);
      paint('stone', x - 1.9 * scale, y + 5.45 * scale, z - 1.5 * scale,
        6.35 * scale, 3.7 * scale, 6.5 * scale, c.tip, .14, angle, -.4);
      paint('stone', x + 1.5 * scale, y + .3 * scale, z + 5.9 * scale,
        6.9 * scale, 3.5 * scale, 4.9 * scale, c.leaf, .33, angle);
      paint('stone', x - 2.4 * scale, y + 2.6 * scale, z - 6.6 * scale,
        5.9 * scale, 3.4 * scale, 4.8 * scale, c.leaf, -.36, angle);
    }
  }

  function berryFruit(paint, ripe = true) {
    const fruit = ripe ? [0xf1b663, 0xe0904c, 0xca6344] : [0xc1c76f, 0xa5b45e, 0x8d9f53];
    const scale = ripe ? 1 : .71;
    const drop = ripe ? 1.35 : 0;
    const stem = ripe ? 0xa66140 : 0x737d45;
    for (const [x, y, z, side] of [[-22.9, 26.3, 13.65, 1], [-2.7, 45, 2.6, 1], [24.2, 36.9, 10, 1],
      [1.4, 45.1, -12.65, -1], [24.5, 37.1, -3.05, -1], [-24.9, 27, 1.55, -1]]) {
      segment(paint, [x - .65, y + 1.7, z - side], [x, y - 2.4 - drop, z + .5 * side], .65, stem);
      for (const [dx, dy, dz, color] of [[-1.6, -.9, -.45, 0], [1.8, -1.3, 0, 1], [.1, -3.5, 1.5, 2]]) {
        paint('stone', x + dx * scale, y + dy * scale - drop, z + (dz * scale + .5) * side,
          1.97 * scale, 2.1 * scale, 1.95 * scale, fruit[color], .14, side * .2);
      }
    }
  }

  const mothColors = {
    coat: 0x665546, coatLight: 0x897460, hem: 0x554b41, wing: 0xa58e78,
    wingPale: 0xbda68d, wingBand: 0x776356, wingEye: 0x6a5245, wingInner: 0x947057,
    fur: 0xd9c8a9, dark: 0x4b3f39, amber: 0xd4a559, belt: 0x73764b, leather: 0x98704e,
  };

  // +Z faces forward, with the folded wings behind the shoulders. The caller
  // supplies the animated legs and right arm and attaches the lantern at the wrist.
  function mothBody(paint) {
    const c = mothColors;
    const flock = (shape, x, y, z, sx, sy, sz, color, rx = 0, ry = 0, rz = 0) =>
      paint(shape, x, y, z, sx, sy, sz, color, rx, ry, rz, 'flock');
    paint('post', 0, 12.5, 0, 12.3, 13.8, 9.05, c.coat, -.06);
    paint('post', 0, 9.1, .3, 11.2, 7.3, 8.65, c.hem, .06, 0, .07);
    paint('stone', -2.1, 12.8, 3.7, 4.25, 7.4, 1.55, c.coatLight, .07, 0, -.12);
    paint('post', 0, 10.2, .55, 11.65, 2.25, 9.0, c.belt);
    paint('stone', 1.1, 8.15, 5.25, 2.55, 3.65, .85, c.belt, .1, .05, -.22);
    segment(paint, [-3.8, 17.3, 3.95], [3.85, 9.8, 4.4], 1.08, c.leather);
    paint('box', 4.2, 9.7, 4.75, 4.6, 3.55, 2.55, c.leather, .12, .14, -.12);
    paint('stone', 4.2, 10.3, 6.15, 2.15, .86, .42, 0xa9815d, 0, .07, -.12);
    segment(paint, [-5.2, 16.6, .4], [-7.75, 9.65, 2.1], 4.35, c.coatLight);
    paint('stone', -7.8, 9.55, 2.25, 1.65, 1.65, 1.55, c.dark);

    for (const side of [-1, 1]) {
      flock('soft', side * 6.25, 13.35, -4.25, 4.65, 9.45, 2.9, c.wing, -.22, .1 * side, .48 * side);
      paint('stone', side * 8.35, 8.8, -4.8, 4.3, 5.4, 2.4, c.wingPale, -.12, .12 * side, .44 * side);
      paint('stone', side * 5.65, 16.0, -5.1, 4.1, 3.7, 2.5, c.wingPale, -.24, .12 * side, .44 * side);
      paint('stone', side * 6.9, 13.35, -6.6, 4.5, 1.6, 1.13, c.wingBand, -.12, .11 * side, .28 * side);
      paint('stone', side * 7.7, 12.9, -2.47, 3.7, 1.29, .83, c.wingBand, .09, -.1 * side, .29 * side);
      paint('stone', side * 7.45, 10.8, -6.9, 1.82, 1.65, .9, c.wingEye, .18, .13 * side, .13);
      paint('stone', side * 7.6, 10.77, -7.64, .91, .81, .34, c.wingInner, 0, .12 * side);
      paint('stone', side * 9.93, 8.32, -5.9, 1.56, 1.5, .83, c.wingEye, .09, .19 * side);
      paint('stone', side * 10.05, 8.34, -6.55, .75, .77, .34, c.wingInner, .1, .19 * side);
      paint('stone', side * 9.45, 9.5, -3.0, 1.63, 1.53, .7, c.wingEye, .15, -.16 * side);
      paint('stone', side * 7.95, 7.15, -2.86, 1.24, 1.36, .65, c.wingEye, -.08, -.07 * side);
    }

    flock('soft', 0, 19.2, .15, 7.1, 3.9, 5.85, c.fur, .16, .13);
    for (const [x, y, z, angle] of [
      [-5.8, 18.9, -.45, -.87], [-4.5, 18.4, 3.55, -.59], [-2.35, 17.2, 4.35, -.32],
      [.2, 16.85, 4.5, .15], [2.8, 17.6, 4.2, .52], [5.75, 18.65, .9, .9],
      [2.65, 19.1, -3.7, .56], [-2.95, 19.2, -4.3, -.5],
    ]) {
      paint('cone', x, y, z, 1.9, 4.9, 1.75, c.fur, z > 0 ? -.36 : .29, angle * .22, Math.PI + angle);
    }

    paint('soft', 0, 22.8, 1.25, 4.35, 4.3, 4.15, c.dark, -.15, .06);
    paint('stone', 0, 21.15, 4.4, 2.9, 1.45, 1.75, 0x655247, .08, .14);
    for (const side of [-1, 1]) {
      paint('stone', side * 1.9, 23.16, 4.42, .92, .72, .65, c.amber, .04, side * .16, side * .16);
      paint('stone', side * 1.85, 23.2, 4.95, .35, .49, .31, 0x352b27);
      const base = [side * 1.9, 25.55, 1.0];
      const root = [side * 2.5, 28.15, .5];
      const curve = [side * 4.4, 30.25, .34];
      const bend = [side * 5.65, 30.04, 1.2];
      const tip = [side * 6.1, 28.85, 2.05];
      segment(paint, base, root, 1.45, c.coatLight);
      segment(paint, root, curve, 1.24, c.coatLight);
      segment(paint, curve, bend, 1.08, 0x9e8266);
      segment(paint, bend, tip, .88, 0x9e8266);
    }
  }

  // Origin is the right hand. The amber center is at local Y -4.4.
  function mothLantern(paint) {
    const bronze = 0x846242;
    segment(paint, [-1.45, -2.3, 0], [-1.25, -.48, 0], .57, bronze);
    segment(paint, [-1.25, -.48, 0], [0, -.13, 0], .57, bronze);
    segment(paint, [0, -.13, 0], [1.25, -.48, 0], .57, bronze);
    segment(paint, [1.25, -.48, 0], [1.45, -2.3, 0], .57, bronze);
    paint('box', 0, -2.55, 0, 4.2, .82, 4.2, bronze);
    paint('box', 0, -6.9, 0, 4.3, .86, 4.3, bronze);
    paint('soft', 0, -4.4, 0, 1.7, 2.1, 1.7, 0xffcd73, .14, .3);
    for (const [x, z] of [[-1.76, -1.76], [1.76, -1.76], [-1.76, 1.76], [1.76, 1.76]]) {
      paint('box', x, -4.68, z, .47, 4.08, .47, bronze);
    }
  }

  const recipes = Object.freeze({ frog, berry, berryFruit, mothBody, mothLantern });
  if (typeof window !== 'undefined') window.IslandCreatureModels = recipes;
  if (typeof module !== 'undefined') module.exports = recipes;
})();
