(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.FrontierPuppet = factory();
  }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const RACES = ['human', 'orc', 'elf', 'dryad', 'fungi', 'river'];
  const STAGES = ['child', 'youth', 'adult', 'elder'];
  const HATS = ['none', 'none', 'feather_cap', 'beret', 'hood', 'straw_hat', 'leaf_crown'];
  const EYE_STYLES = ['steady', 'keen', 'gentle', 'scarred', 'goggles'];
  const ACCESSORIES = ['none', 'scarf', 'mantle', 'satchel', 'lantern_charm'];

  const OUTFIT_TINTS = [
    null,      // keep original palette
    '#3b73a8', // slate blue
    '#a83c36', // crimson rust
    '#4d8246', // forest moss
    '#7a4b94', // plum dusk
    '#c48a2c', // amber ochre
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

  function normalizeStage(stage) {
    const s = String(stage || 'adult').toLowerCase();
    return STAGES.indexOf(s) >= 0 ? s : 'adult';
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

  const stageImages = {};
  const dataUrlCache = new Map();
  let preloadPromise = null;

  function preload(basePath) {
    if (typeof Image === 'undefined') return Promise.resolve({});
    if (preloadPromise) return preloadPromise;
    const dir = (basePath || 'assets/chibi').replace(/\/$/, '');
    const jobs = [];
    for (const race of RACES) {
      for (const stage of STAGES) {
        const key = `${race}_${stage}`;
        jobs.push(new Promise((resolve) => {
          const img = new Image();
          img.crossOrigin = 'anonymous';
          img.onload = () => {
            stageImages[key] = img;
            dataUrlCache.clear();
            resolve(img);
          };
          img.onerror = () => resolve(null);
          img.src = `${dir}/stage_${race}_${stage}.png?v=1`;
        }));
      }
    }
    preloadPromise = Promise.all(jobs).then(() => stageImages);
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

    // Render onto crisp 192x192 (2x nearest-neighbor of 96x96) for sharp HD-2D standee edges
    const w = 192;
    const h = 192;
    const work = createCanvas(w, h);
    const wctx = work.getContext('2d');
    wctx.imageSmoothingEnabled = false;

    const img = stageImages[`${race}_${stage}`] || stageImages[`${race}_adult`];
    const sx = app.widthScale || 1.0;
    const sy = app.heightScale || 1.0;

    wctx.save();
    wctx.translate(w * 0.5, h - 8);
    wctx.scale(sx, sy);
    wctx.translate(-w * 0.5, -(h - 8));

    if (img) {
      wctx.drawImage(img, 0, 0, w, h);

      // Subtle cloak/outfit palette shift on torso/lower region (never muddies face)
      const tint = OUTFIT_TINTS[(app.outfitHue || 0) % OUTFIT_TINTS.length];
      if (tint) {
        wctx.save();
        wctx.globalCompositeOperation = 'source-atop';
        wctx.fillStyle = tint;
        wctx.globalAlpha = 0.22;
        wctx.fillRect(0, Math.floor(h * 0.42), w, Math.ceil(h * 0.58));
        wctx.restore();
      }
    } else {
      // Minimal pixel placeholder while sprites finish loading
      wctx.fillStyle = '#8b7355';
      wctx.fillRect(w * 0.38, h * 0.45, w * 0.24, h * 0.45);
      wctx.fillStyle = '#e8cfa8';
      wctx.fillRect(w * 0.36, h * 0.24, w * 0.28, h * 0.22);
    }
    wctx.restore();

    if (o.outline === false) return work;

    // Warm cream 2px pixel-cutout rim so standees pop against 3D island grass/trees
    const out = createCanvas(w, h);
    const octx = out.getContext('2d');
    octx.imageSmoothingEnabled = false;
    const sil = createCanvas(w, h);
    const sctx = sil.getContext('2d');
    sctx.imageSmoothingEnabled = false;
    sctx.drawImage(work, 0, 0);
    sctx.globalCompositeOperation = 'source-in';
    sctx.fillStyle = '#f5eedc';
    sctx.fillRect(0, 0, w, h);

    const r = 2;
    for (const [dx, dy] of [[-r, 0], [r, 0], [0, -r], [0, r]]) {
      octx.drawImage(sil, dx, dy);
    }
    octx.drawImage(work, 0, 0);
    return out;
  }

  function buildPuppetDataUrl(opts) {
    const o = opts || {};
    const race = normalizeRace(o.race);
    const stage = normalizeStage(o.stage);
    if (!stageImages[`${race}_${stage}`] && !stageImages[`${race}_adult`]) {
      preload('assets/chibi');
      return `assets/chibi/stage_${race}_${stage}.png?v=1`;
    }
    const app = o.appearance || generateAppearance(o.seed, o.uid, { race });
    const key = `${race}:${stage}:${o.uid ?? -1}:${o.outline !== false ? 1 : 0}:${app.outfitHue}_${app.widthScale}_${app.heightScale}`;
    if (dataUrlCache.has(key)) return dataUrlCache.get(key);
    const canvas = buildPuppetCanvas({ ...o, race, stage, appearance: app });
    if (!canvas) return `assets/chibi/stage_${race}_${stage}.png?v=1`;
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
