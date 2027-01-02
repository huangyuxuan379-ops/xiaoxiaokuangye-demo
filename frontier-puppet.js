(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.FrontierPuppet = factory();
  }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const RACES = ['human', 'orc', 'elf', 'dryad', 'fungi', 'river'];
  const STAGES = ['adult'];
  const HATS = ['none', 'none', 'feather_cap', 'beret', 'hood', 'straw_hat', 'leaf_crown'];
  const EYE_STYLES = ['steady', 'keen', 'gentle', 'scarred', 'goggles'];
  const ACCESSORIES = ['none', 'scarf', 'mantle', 'satchel', 'lantern_charm'];

  const OUTFIT_TINTS = [
    null,      // keep original gouache palette
    '#3b6b8c', // slate blue
    '#8c3d35', // crimson rust
    '#4d7348', // forest moss
    '#6b4c7a', // plum dusk
    '#b58338', // amber ochre
  ];

  function hashStr(str) {
    let h = 2166136261 >>> 0;
    const s = String(str || '0');
    for (let i = 0; i < s.length; i += 1) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return h >>> 0;
  }

  function mulberry32(seed) {
    let a = seed >>> 0;
    return function () {
      a |= 0;
      a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function normalizeRace(race) {
    const r = String(race || 'human').toLowerCase();
    return RACES.indexOf(r) >= 0 ? r : 'human';
  }

  function normalizeStage() {
    return 'adult';
  }

  function generateAppearance(seed, uid, opts) {
    const o = opts || {};
    const h = hashStr(`${seed || 1}:${uid || 'res'}`);
    const rng = mulberry32(h);
    const race = normalizeRace(o.race);
    const skinShift = Math.floor(rng() * 6);
    const outfitHue = Math.floor(rng() * OUTFIT_TINTS.length);
    const accentHue = Math.floor(rng() * 6);
    const hat = HATS[Math.floor(rng() * HATS.length)];
    const eyeStyle = EYE_STYLES[Math.floor(rng() * EYE_STYLES.length)];
    const accessory = ACCESSORIES[Math.floor(rng() * ACCESSORIES.length)];
    const heightScale = Number((0.94 + rng() * 0.12).toFixed(3));
    const widthScale = Number((0.92 + rng() * 0.16).toFixed(3));
    return {
      skinShift,
      outfitHue,
      accentHue,
      hat,
      eyeStyle,
      accessory,
      heightScale,
      widthScale,
    };
  }

  function inheritAppearance(seed, parentA, parentB, childUid) {
    const a = (parentA && parentA.appearance) ? parentA.appearance : generateAppearance(seed, (parentA && parentA.uid) || 'pA');
    const b = (parentB && parentB.appearance) ? parentB.appearance : generateAppearance(seed, (parentB && parentB.uid) || 'pB');
    const rng = mulberry32(hashStr(`${seed || 1}:child:${childUid || 'desc'}`));
    const pick = (va, vb, mutPool) => {
      const r = rng();
      if (mutPool && r < 0.14) return mutPool[Math.floor(rng() * mutPool.length)];
      return r < 0.57 ? va : vb;
    };
    return {
      skinShift: pick(a.skinShift, b.skinShift, [0, 1, 2, 3, 4, 5]),
      outfitHue: pick(a.outfitHue, b.outfitHue, [0, 1, 2, 3, 4, 5]),
      accentHue: pick(a.accentHue, b.accentHue, [0, 1, 2, 3, 4, 5]),
      hat: pick(a.hat, b.hat, HATS),
      eyeStyle: pick(a.eyeStyle, b.eyeStyle, EYE_STYLES),
      accessory: pick(a.accessory, b.accessory, ACCESSORIES),
      heightScale: Number((((a.heightScale || 1) + (b.heightScale || 1)) * 0.5 + (rng() - 0.5) * 0.04).toFixed(3)),
      widthScale: Number((((a.widthScale || 1) + (b.widthScale || 1)) * 0.5 + (rng() - 0.5) * 0.04).toFixed(3)),
    };
  }

  const baseImages = {};
  const panicImages = {};
  const dataUrlCache = new Map();
  let preloadPromise = null;

  function preload(basePath) {
    if (typeof Image === 'undefined') return Promise.resolve({});
    if (preloadPromise) return preloadPromise;
    const dir = (basePath || 'assets/iso/puppets').replace(/\/$/, '');
    const loadOne = (src, target, race) => new Promise((resolve) => {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => {
        target[race] = img;
        dataUrlCache.clear();
        resolve(img);
      };
      img.onerror = () => resolve(null);
      img.src = src;
    });
    preloadPromise = Promise.all([
      ...RACES.map((race) => loadOne(`${dir}/base_${race}.png?v=2`, baseImages, race)),
      ...RACES.map((race) => loadOne(`${dir}/base_${race}_panic.png?v=1`, panicImages, race)),
    ]).then(() => baseImages);
    return preloadPromise;
  }

  function createCanvas(w, h) {
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    return c;
  }

  function buildPuppetCanvas(opts) {
    if (typeof document === 'undefined') return null;
    const o = opts || {};
    const race = normalizeRace(o.race);
    const stage = normalizeStage(o.stage);
    const app = o.appearance || generateAppearance(o.seed, o.uid, { race });
    const w = 256;
    const h = 320;

    const work = createCanvas(w, h);
    const wctx = work.getContext('2d');
    const baseImg = (o.panic && panicImages[race]) ? panicImages[race] : baseImages[race];

    const sx = app.widthScale || 1.0;
    const sy = app.heightScale || 1.0;

    wctx.save();
    wctx.translate(w * 0.5, h - 10);
    wctx.scale(sx, sy);
    wctx.translate(-w * 0.5, -(h - 10));

    if (baseImg) {
      wctx.drawImage(baseImg, 0, 0, w, h);

      // Gentle cloak/outfit gouache hue shift while preserving ink linework
      const tint = OUTFIT_TINTS[(app.outfitHue || 0) % OUTFIT_TINTS.length];
      if (tint) {
        wctx.save();
        wctx.globalCompositeOperation = 'source-atop';
        wctx.fillStyle = tint;
        wctx.globalAlpha = 0.22;
        wctx.fillRect(0, 102, w, h - 102);
        wctx.restore();
      }
    } else {
      wctx.fillStyle = '#8b7355';
      wctx.beginPath();
      wctx.ellipse(w * 0.5, 190, 36, 82, 0, 0, Math.PI * 2);
      wctx.fill();
      wctx.fillStyle = '#e8cfa8';
      wctx.beginPath();
      wctx.arc(w * 0.5, 84, 26, 0, Math.PI * 2);
      wctx.fill();
    }
    wctx.restore();

    if (o.outline === false) return work;

    const out = createCanvas(w, h);
    const octx = out.getContext('2d');
    const sil = createCanvas(w, h);
    const sctx = sil.getContext('2d');
    sctx.drawImage(work, 0, 0);
    sctx.globalCompositeOperation = 'source-in';
    sctx.fillStyle = '#f7f0df';
    sctx.fillRect(0, 0, w, h);

    const r = 3;
    for (let a = 0; a < 8; a += 1) {
      const ang = (a * Math.PI) / 4;
      octx.drawImage(sil, Math.cos(ang) * r, Math.sin(ang) * r);
    }
    octx.drawImage(work, 0, 0);
    return out;
  }

  function buildPuppetDataUrl(opts) {
    const o = opts || {};
    const race = normalizeRace(o.race);
    const stage = normalizeStage(o.stage);
    const targetMap = o.panic ? panicImages : baseImages;
    if (!targetMap[race]) {
      preload('assets/iso/puppets');
      return o.panic ? `assets/iso/puppets/base_${race}_panic.png?v=1` : `assets/iso/puppets/base_${race}.png?v=2`;
    }
    const app = o.appearance || generateAppearance(o.seed, o.uid, { race });
    const key = `${race}:${stage}:${o.uid ?? -1}:${o.outline !== false ? 1 : 0}:${app.outfitHue}_${app.widthScale}_${app.heightScale}`;
    if (dataUrlCache.has(key)) return dataUrlCache.get(key);
    const canvas = buildPuppetCanvas({ ...o, race, stage, appearance: app });
    if (!canvas) return `assets/iso/puppets/base_${race}.png?v=2`;
    const url = canvas.toDataURL('image/png');
    dataUrlCache.set(key, url);
    return url;
  }

  return {
    RACES,
    STAGES,
    generateAppearance,
    inheritAppearance,
    preload,
    buildPuppetCanvas,
    buildPuppetDataUrl,
  };
});
