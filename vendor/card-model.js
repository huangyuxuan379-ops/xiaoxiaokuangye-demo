/* 卡牌建模轮盘（从 founders 轮盘提炼，用于抽卡 revealed 态）
 *  · cardGeometry：圆角矩形 ExtrudeGeometry，带真实厚度 d，按法线分 3 组（边/背/正）
 *  · 卡面纹理：复用旧版紫色卡背与金色卡框，也支持程序绘制的 F 卡样式
 *  · 控制器：三张卡钉在球面圆环上，整环由一个角度驱动；卡背飞入后点击翻面
 * 用法：const carousel = CardModel.mount({ container, cards, back, frame, onPick })
 */
(function (global) {
  'use strict';

  // ── 卡体几何：圆角矩形带厚度，按法线分组 ────────────────────────
  function cardGeometry(THREE, w, h, d) {
    const shape = new THREE.Shape();
    const x = -w / 2;
    const y = -h / 2;
    const r = Math.min(w, h) * 0.045;
    shape.moveTo(x + r, y);
    shape.lineTo(x + w - r, y);
    shape.quadraticCurveTo(x + w, y, x + w, y + r);
    shape.lineTo(x + w, y + h - r);
    shape.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    shape.lineTo(x + r, y + h);
    shape.quadraticCurveTo(x, y + h, x, y + h - r);
    shape.lineTo(x, y + r);
    shape.quadraticCurveTo(x, y, x + r, y);
    const geo = new THREE.ExtrudeGeometry(shape, {
      depth: d, bevelEnabled: false, curveSegments: 8,
    });
    geo.translate(0, 0, -d / 2);
    geo.computeVertexNormals();
    const index = geo.getIndex();
    const normal = geo.getAttribute('normal');
    const triCount = index ? index.count / 3 : geo.getAttribute('position').count / 3;
    const vert = (tri, k) => (index ? index.getX(tri * 3 + k) : tri * 3 + k);
    const buckets = [[], [], []];
    for (let tri = 0; tri < triCount; tri += 1) {
      let nz = 0;
      for (let k = 0; k < 3; k += 1) nz += normal.getZ(vert(tri, k));
      const bucket = nz > 1.5 ? 1 : nz < -1.5 ? 2 : 0;
      for (let k = 0; k < 3; k += 1) buckets[bucket].push(vert(tri, k));
    }
    geo.setIndex(buckets.flat());
    geo.clearGroups();
    let offset = 0;
    buckets.forEach((bucket, materialIndex) => {
      geo.addGroup(offset, bucket.length, materialIndex);
      offset += bucket.length;
    });
    // 正面 UV 归一化到整张卡面
    const pos = geo.getAttribute('position');
    const uv = geo.getAttribute('uv');
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    for (let i = 0; i < pos.count; i++) {
      if (Math.abs(normal.getZ(i)) < 0.5) continue;
      minX = Math.min(minX, pos.getX(i)); maxX = Math.max(maxX, pos.getX(i));
      minY = Math.min(minY, pos.getY(i)); maxY = Math.max(maxY, pos.getY(i));
    }
    const spanX = maxX - minX || 1;
    const spanY = maxY - minY || 1;
    for (let i = 0; i < pos.count; i++) {
      const nz = normal.getZ(i);
      if (Math.abs(nz) < 0.5) continue;
      let u = (pos.getX(i) - minX) / spanX;
      const v = (pos.getY(i) - minY) / spanY;
      if (nz < 0) u = 1 - u;
      uv.setXY(i, u, v);
    }
    uv.needsUpdate = true;
    return geo;
  }

  // 圆角矩形（以原点为中心，可整体上移 cy）
  function roundRectShape(THREE, w, h, r, cy = 0) {
    const s = new THREE.Shape();
    const x = -w / 2, y = -h / 2 + cy;
    s.moveTo(x + r, y);
    s.lineTo(x + w - r, y);
    s.quadraticCurveTo(x + w, y, x + w, y + r);
    s.lineTo(x + w, y + h - r);
    s.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    s.lineTo(x + r, y + h);
    s.quadraticCurveTo(x, y + h, x, y + h - r);
    s.lineTo(x, y + r);
    s.quadraticCurveTo(x, y, x + r, y);
    return s;
  }

  function extrudedShape(THREE, shape, depth, bevel = 0.016) {
    const g = new THREE.ExtrudeGeometry(shape, {
      depth,
      bevelEnabled: true,
      bevelThickness: bevel,
      bevelSize: bevel,
      bevelSegments: 3,
      curveSegments: 10,
    });
    g.translate(0, 0, -depth);
    return g;
  }

  // 尖拱画窗：底部直角，顶部收成尖端（参考图那种哥特拱）
  function archShape(THREE, w, h, cy = 0) {
    const s = new THREE.Shape();
    const x = -w / 2, y = -h / 2 + cy;
    const r = w * 0.05;
    const shoulder = y + h * 0.54;
    s.moveTo(x, y + r);
    s.quadraticCurveTo(x, y, x + r, y);
    s.lineTo(x + w - r, y);
    s.quadraticCurveTo(x + w, y, x + w, y + r);
    s.lineTo(x + w, shoulder);
    s.quadraticCurveTo(x + w * 0.74, y + h, x + w / 2, y + h);
    s.quadraticCurveTo(x + w * 0.26, y + h, x, shoulder);
    s.closePath();
    return s;
  }
  function archPath(THREE, shape) {
    return new THREE.Path(shape.getPoints(36));
  }


  // ── 牌框：公共领域版画条带烘焙成浮雕贴图，按卡牌类型分发四种框 ──────
  // 纹样全部来自 tex/*.jpg|png（版画裁切 + 浮雕滤镜烘焙），这里只做骨架搭接。
  const FRAME_BY_TYPE = {
    beast: { band: 'beast', ov: 0.062, inset: 86, crest: 156, gem: false },
    plant: { band: 'plant', ov: 0.05, inset: 58, crest: 0, gem: false },
    build: { band: 'build', ov: 0.074, inset: 104, crest: 190, gem: true },
    land: { band: 'land', ov: 0.056, inset: 72, crest: 0, gem: false },
  };

  // 返回 [{ geo, kind, z, x, y, rz, tex, mirror, alpha }]，z 越大越靠外（远离卡面）。
  // kind: dark 深色底板 / gold 金线脚 / tex 浮雕条带 / gem 嵌宝
  function buildFrameParts(THREE, w, h, type) {
    const cfg = FRAME_BY_TYPE[type] || FRAME_BY_TYPE.land;
    const ov = cfg.ov;
    const pw = w + ov * 2;
    const ph = h + ov * 2;
    // inset 沿用 frame-v2 的 640×900 参考系，换算成世界尺寸
    const ix = (cfg.inset / 640) * w;
    const iy = (cfg.inset / 900) * h;
    const ringX = ov + ix;
    const ringY = ov + iy;
    const bandW = ringX * 0.82;
    const bandH = ringY * 0.7;
    const winW = w * 0.76;
    const winH = h * 0.565;
    const winY = h * 0.1275;
    // 铭牌区：卡名与描述合并成一个窗。画窗下沿的金唇伸到 0.71H，底部装饰浮雕
    // 条带从 0.906H 往上咬，中间只剩这一条竖缝；分成"信息窗＋铭牌窗"两个洞时，
    // 铭牌窗有 69% 高度被条带压住，侧卡视角一斜就把字切掉。
    const panelW = w * 0.67;
    const panelH = h * 0.166;
    const panelY = -h * 0.305;
    const parts = [];
    const add = (geo, kind, z, x = 0, y = 0, rz = 0, extra = null) =>
      parts.push(Object.assign({ geo, kind, z, x, y, rz }, extra || {}));

    // 深色底板：挖画窗、信息窗（放完整描述）与铭牌窗，纹样一律不靠几何雕
    const plate = roundRectShape(THREE, pw, ph, Math.min(w, h) * 0.05);
    plate.holes.push(archPath(THREE, archShape(THREE, winW, winH, winY)));
    plate.holes.push(new THREE.Path(roundRectShape(THREE, panelW, panelH, 0.03, panelY).getPoints(20)));
    add(extrudedShape(THREE, plate, 0.05, 0.018), 'dark', 0);

    // 画窗金边：第二层台阶，把插画压进框里
    const lip = archShape(THREE, winW + 0.11, winH + 0.11, winY);
    lip.holes.push(archPath(THREE, archShape(THREE, winW + 0.012, winH + 0.012, winY)));
    add(extrudedShape(THREE, lip, 0.03, 0.01), 'gold', 0.05);

    // 铭牌金框
    const bar = roundRectShape(THREE, panelW + w * 0.05, panelH + h * 0.026, 0.03, panelY);
    bar.holes.push(new THREE.Path(roundRectShape(THREE, panelW, panelH, 0.03, panelY).getPoints(20)));
    add(extrudedShape(THREE, bar, 0.03, 0.01), 'gold', 0.05);

    // 四边浮雕条带：上下横条、左右竖条，沿长轴镜像平铺两份＝天然左右/上下对称
    const texH = { tex: `${cfg.band}_band`, mirror: 'x' };
    const texV = { tex: `${cfg.band}_vband`, mirror: 'y' };
    const hGeo = new THREE.PlaneGeometry(pw, bandH);
    const vGeo = new THREE.PlaneGeometry(bandW, ph);
    const edgeY = ph / 2 - ringY * 0.5;
    const edgeX = pw / 2 - ringX * 0.5;
    add(hGeo, 'tex', 0.095, 0, edgeY, 0, texH);
    add(hGeo, 'tex', 0.095, 0, -edgeY, Math.PI, texH);
    add(vGeo, 'tex', 0.099, -edgeX, 0, 0, texV);
    add(vGeo, 'tex', 0.099, edgeX, 0, 0, texV);

    // 外沿金线脚：把条带外缘收成一条硬边
    const rimT = 0.018;
    const rimH = new THREE.BoxGeometry(pw, rimT, 0.02);
    const rimV = new THREE.BoxGeometry(rimT, ph, 0.02);
    add(rimH, 'gold', 0.105, 0, ph / 2 - rimT / 2);
    add(rimH, 'gold', 0.105, 0, -(ph / 2 - rimT / 2));
    add(rimV, 'gold', 0.105, -(pw / 2 - rimT / 2), 0);
    add(rimV, 'gold', 0.105, pw / 2 - rimT / 2, 0);

    // 顶冠：只有兽 / 筑有
    if (cfg.crest) {
      const cw = (cfg.crest / 640) * pw;
      const ch = cw / 1.71;
      add(new THREE.PlaneGeometry(cw, ch), 'tex', 0.112, 0, ph / 2 - ch * 0.67, 0,
        { tex: 'crest', alpha: true });
    }

    // 嵌宝：四边中点各一枚
    if (cfg.gem) {
      const gem = new THREE.OctahedronGeometry(0.036, 0);
      for (const [gx, gy] of [[0, 0.96], [0, -0.96], [-0.944, 0], [0.944, 0]]) {
        add(gem, 'gem', 0.1, gx * (w / 2), gy * (h / 2), 0);
      }
    }
    return parts;
  }

  // ── 卡面纹理：抽卡 F 卡设计（深底 + 金线 + 竖排名 + 描述条） ──────
  const GOLD = '#c9a86a';
  const GOLD_SOFT = 'rgba(201,168,106,.4)';
  const FONT = '"Songti SC","STSong","SimSun",serif';

  // 铭牌刻字：深底金字，外发光压出金属感
  function paintPlate(ctx, W, H, card) {
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const g = ctx.createLinearGradient(0, H * 0.08, 0, H * 0.64);
    g.addColorStop(0, '#fff3cc');
    g.addColorStop(0.55, '#dcb46a');
    g.addColorStop(1, '#9a6f2c');
    ctx.save();
    ctx.shadowColor = 'rgba(0,0,0,.65)';
    ctx.shadowBlur = H * 0.09;
    ctx.fillStyle = g;
    ctx.font = `700 ${Math.round(H * 0.38)}px ${FONT}`;
    ctx.fillText(card.name || '', W / 2, H * 0.36, W * 0.88);
    ctx.restore();
    if (card.desc) {
      ctx.fillStyle = 'rgba(226,198,146,.9)';
      ctx.font = `500 ${Math.round(H * 0.19)}px ${FONT}`;
      ctx.fillText(card.desc, W / 2, H * 0.76, W * 0.86);
    }
  }

  const JADE_THEMES = {
    companion: {
      jadeTop: '#fffdf7', jadeMid: '#f1e8d6', jadeBot: '#dfd0b4', edge: 0xd2c2a3,
      metal1: '#fff0b8', metal2: '#b88930', metal3: '#e8c670', metal4: '#6e4c14',
      svgBody: `
        <path d="M84 4 H19 Q4 4 4 19 V397 Q4 412 19 412 H233 Q248 412 248 397 V19 Q248 4 233 4 H168" stroke-width="2.4"/>
        <path d="M88 8.5 H21 Q8.5 8.5 8.5 21 V362 M243.5 362 V21 Q243.5 8.5 231 8.5 H164 M56 407.5 H196" stroke-opacity="0.82" stroke-width="1.35"/>
        <path d="M126 -14 C120 -5, 119 2, 126 6 C133 2, 132 -5, 126 -14 Z" fill="url(#gMetal)" stroke-width="1.5"/>
        <path d="M120 2 C113 -6, 108 -8, 104 -4 C109 -1, 113 3, 117 5 M132 2 C139 -6, 144 -8, 148 -4 C143 -1, 139 3, 135 5" fill="#f7eed8" stroke-width="1.6"/>
        <path d="M116 4 C105 4, 96 -2, 89 2 C85 4, 86 9, 91 8 M136 4 C147 4, 156 -2, 163 2 C167 4, 166 9, 161 8" stroke-width="1.7"/>
        <circle cx="126" cy="7" r="3" fill="#4f8b75" stroke="#fff2c4" stroke-width="1.1"/>
        <path d="M9 407 C14 395, 23 388, 31 386 C27 395, 21 403, 9 407 Z" fill="url(#gMetal)" fill-opacity="0.92" stroke-width="1.4"/>
        <path d="M9 393 C10 383, 15 377, 21 377 M22 407 C32 406, 39 402, 43 396" stroke-width="1.6"/>
        <g transform="translate(252,0) scale(-1,1)">
          <path d="M9 407 C14 395, 23 388, 31 386 C27 395, 21 403, 9 407 Z" fill="url(#gMetal)" fill-opacity="0.92" stroke-width="1.4"/>
          <path d="M9 393 C10 383, 15 377, 21 377 M22 407 C32 406, 39 402, 43 396" stroke-width="1.6"/>
        </g>`,
    },
    animal: {
      jadeTop: '#fcfffd', jadeMid: '#e8f1eb', jadeBot: '#d5e3da', edge: 0xc2d4c8,
      metal1: '#fff4cc', metal2: '#b88f42', metal3: '#e7cb82', metal4: '#735a2b',
      svgBody: `
        <path d="M82 4 H19 Q4 4 4 19 V397 Q4 412 19 412 H233 Q248 412 248 397 V19 Q248 4 233 4 H170" stroke-width="2.4"/>
        <path d="M86 8.5 H21 Q8.5 8.5 8.5 21 V364 M243.5 364 V21 Q243.5 8.5 231 8.5 H166 M52 407.5 H200" stroke-opacity="0.82" stroke-width="1.35"/>
        <path d="M126 -11 L131 0 L126 6 L121 0 Z" fill="#df9b38" stroke="#fff3c8" stroke-width="1.2"/>
        <path d="M121 2 C110 -8, 96 -10, 86 -3 C94 -1, 102 2, 114 4 M115 3 C106 -1, 98 0, 91 5" stroke-width="1.65"/>
        <path d="M131 2 C142 -8, 156 -10, 166 -3 C158 -1, 150 2, 138 4 M137 3 C146 -1, 154 0, 161 5" stroke-width="1.65"/>
        <path d="M10 406 C12 394, 21 386, 29 386 C23 394, 17 402, 10 406 Z M10 392 C11 382, 16 376, 21 376" stroke-width="1.55"/>
        <g transform="translate(252,0) scale(-1,1)">
          <path d="M10 406 C12 394, 21 386, 29 386 C23 394, 17 402, 10 406 Z M10 392 C11 382, 16 376, 21 376" stroke-width="1.55"/>
        </g>`,
    },
    plant: {
      jadeTop: '#fcfff8', jadeMid: '#ecf2e2', jadeBot: '#d9e4ca', edge: 0xc4d2b2,
      metal1: '#eaf2cf', metal2: '#7a8f4f', metal3: '#a6ba76', metal4: '#4c5f2d',
      svgBody: `
        <path d="M84 4 H19 Q4 4 4 19 V397 Q4 412 19 412 H233 Q248 412 248 397 V19 Q248 4 233 4 H168" stroke-width="2.4"/>
        <path d="M88 8.5 H21 Q8.5 8.5 8.5 21 V364 M243.5 364 V21 Q243.5 8.5 231 8.5 H164 M54 407.5 H198" stroke-opacity="0.82" stroke-width="1.35"/>
        <path d="M126 5 V-9 M126 -4 C118 -11, 108 -9, 105 -3 C112 -1, 120 -1, 126 -4 Z M126 -4 C134 -11, 144 -9, 147 -3 C140 -1, 132 -1, 126 -4 Z" fill="#82a853" stroke-width="1.5"/>
        <path d="M118 4 C104 4, 96 -1, 88 2 M134 4 C148 4, 156 -1, 164 2" stroke-width="1.6"/>
        <circle cx="126" cy="6" r="2.8" fill="#6b9e47" stroke="#f6fae8" stroke-width="1.1"/>
        <path d="M10 406 C15 396, 22 392, 29 394 C24 400, 17 404, 10 406 Z M14 396 C12 387, 16 380, 22 379" fill="#8da162" fill-opacity="0.65" stroke-width="1.55"/>
        <g transform="translate(252,0) scale(-1,1)">
          <path d="M10 406 C15 396, 22 392, 29 394 C24 400, 17 404, 10 406 Z M14 396 C12 387, 16 380, 22 379" fill="#8da162" fill-opacity="0.65" stroke-width="1.55"/>
        </g>`,
    },
    building: {
      jadeTop: '#fffaf5', jadeMid: '#f3e6d8', jadeBot: '#e4d0bc', edge: 0xd2bca5,
      metal1: '#f7ddc0', metal2: '#a66238', metal3: '#d18f60', metal4: '#64381e',
      svgBody: `
        <path d="M82 4 H19 Q4 4 4 19 V397 Q4 412 19 412 H233 Q248 412 248 397 V19 Q248 4 233 4 H170" stroke-width="2.4"/>
        <path d="M86 8.5 H21 Q8.5 8.5 8.5 21 V364 M243.5 364 V21 Q243.5 8.5 231 8.5 H166 M52 407.5 H200" stroke-opacity="0.82" stroke-width="1.35"/>
        <path d="M90 3 Q108 1 126 -9 Q144 1 162 3" stroke-width="1.9"/>
        <path d="M98 1 Q112 -2 126 -13 Q140 -2 154 1" stroke-width="1.4"/>
        <rect x="121.5" y="-3" width="9" height="9" transform="rotate(45 126 1.5)" fill="#c25641" stroke="#ffe8cc" stroke-width="1.1"/>
        <path d="M10 388 V406 H28 M14 393 V402 H23 M10 380 H16 V386" stroke-width="1.55"/>
        <g transform="translate(252,0) scale(-1,1)">
          <path d="M10 388 V406 H28 M14 393 V402 H23 M10 380 H16 V386" stroke-width="1.55"/>
        </g>`,
    },
    land: {
      jadeTop: '#fafdff', jadeMid: '#e7eff4', jadeBot: '#d2dfe8', edge: 0xbacbd6,
      metal1: '#eaf2f8', metal2: '#688498', metal3: '#9bb5c7', metal4: '#3e596b',
      svgBody: `
        <path d="M80 4 H19 Q4 4 4 19 V397 Q4 412 19 412 H233 Q248 412 248 397 V19 Q248 4 233 4 H172" stroke-width="2.4"/>
        <path d="M84 8.5 H21 Q8.5 8.5 8.5 21 V364 M243.5 364 V21 Q243.5 8.5 231 8.5 H168 M54 407.5 H198" stroke-opacity="0.82" stroke-width="1.35"/>
        <path d="M92 3 C102 3, 108 -5, 115 -2 C119 -11, 133 -11, 137 -2 C144 -5, 150 3, 160 3" fill="#eef5fa" fill-opacity="0.85" stroke-width="1.65"/>
        <path d="M104 3 C109 -2, 115 -2, 119 1 M148 3 C143 -2, 137 -2, 133 1" stroke-width="1.4"/>
        <circle cx="126" cy="4" r="2.9" fill="#467aa3" stroke="#eef6fc" stroke-width="1.1"/>
        <path d="M10 406 C17 405, 22 399, 28 399 C32 399, 34 403, 30 405 M10 395 C14 391, 18 386, 22 387" stroke-width="1.55"/>
        <g transform="translate(252,0) scale(-1,1)">
          <path d="M10 406 C17 405, 22 399, 28 399 C32 399, 34 403, 30 405 M10 395 C14 391, 18 386, 22 387" stroke-width="1.55"/>
        </g>`,
    },
  };

  function resolveJadeTheme(card) {
    const k = card?.kindLabel || '';
    if (k.includes('生灵')) return JADE_THEMES.animal;
    if (k.includes('草木')) return JADE_THEMES.plant;
    if (k.includes('建筑')) return JADE_THEMES.building;
    if (k.includes('扩地')) return JADE_THEMES.land;
    return JADE_THEMES[card?.type] || JADE_THEMES.companion;
  }

  function buildOrnamentSvgUrl(theme) {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 -18 252 434" fill="none">
      <defs>
        <linearGradient id="gMetal" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stop-color="${theme.metal1}"/>
          <stop offset="38%" stop-color="${theme.metal2}"/>
          <stop offset="72%" stop-color="${theme.metal3}"/>
          <stop offset="100%" stop-color="${theme.metal4}"/>
        </linearGradient>
        <filter id="dShadow" x="-20%" y="-20%" width="140%" height="140%">
          <feDropShadow dx="0" dy="1.4" stdDeviation="1.2" flood-color="#2c2416" flood-opacity="0.45"/>
        </filter>
      </defs>
      <g filter="url(#dShadow)" stroke="url(#gMetal)" stroke-linecap="round" stroke-linejoin="round">
        ${theme.svgBody}
      </g>
    </svg>`;
    return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  }

  function paintFace(ctx, W, H, card, art, frame, fullBleed) {
    if (fullBleed) {
      const theme = resolveJadeTheme(card);
      const bw = W * (9 / 214);
      const innerR = W * (10 / 214);
      const wx = bw;
      const wy = bw;
      const ww = W - bw * 2;
      const wh = H - bw * 2;

      // 1. 白玉厚卡底座（三段微色温渐变 + 顶部高光与右下暗边）
      const jadeGrad = ctx.createLinearGradient(0, 0, W * 0.45, H);
      jadeGrad.addColorStop(0, theme.jadeTop);
      jadeGrad.addColorStop(0.55, theme.jadeMid);
      jadeGrad.addColorStop(1, theme.jadeBot);
      ctx.fillStyle = jadeGrad;
      ctx.fillRect(0, 0, W, H);
      // 玉框顶部白色高光与底边倒角阴影
      ctx.fillStyle = 'rgba(255, 255, 255, 0.92)';
      ctx.fillRect(0, 0, W, Math.max(3, W * 0.008));
      ctx.fillStyle = 'rgba(170, 148, 114, 0.52)';
      ctx.fillRect(0, H - Math.max(4, W * 0.01), W, Math.max(4, W * 0.01));

      // 2. 内嵌凹槽画窗：裁切并绘制立绘
      ctx.save();
      ctx.beginPath();
      ctx.roundRect(wx, wy, ww, wh, innerR);
      ctx.clip();
      ctx.fillStyle = '#e8decb';
      ctx.fillRect(wx, wy, ww, wh);
      if (art) {
        const scale = Math.max(ww / art.naturalWidth, wh / art.naturalHeight);
        const dw = art.naturalWidth * scale;
        const dh = art.naturalHeight * scale;
        ctx.drawImage(art, wx + (ww - dw) / 2, wy + (wh - dh) * 0.14, dw, dh);
      }

      // 3. 底部一体化宣纸渐隐铭文区（与 demo caption-washi 一致）
      const fadeTop = wy + wh * 0.68;
      const washiGrad = ctx.createLinearGradient(0, fadeTop, 0, wy + wh);
      washiGrad.addColorStop(0, 'rgba(252, 248, 239, 0)');
      washiGrad.addColorStop(0.32, 'rgba(252, 248, 239, 0.82)');
      washiGrad.addColorStop(0.64, 'rgba(250, 245, 233, 0.96)');
      washiGrad.addColorStop(1, 'rgba(246, 239, 222, 0.99)');
      ctx.fillStyle = washiGrad;
      ctx.fillRect(wx, fadeTop, ww, wy + wh - fadeTop);

      // 凹槽顶部与左右压深内阴影，营造厚玉框压住画芯的立体凹陷感
      const topInset = ctx.createLinearGradient(0, wy, 0, wy + W * 0.065);
      topInset.addColorStop(0, 'rgba(32, 28, 20, 0.40)');
      topInset.addColorStop(1, 'rgba(32, 28, 20, 0)');
      ctx.fillStyle = topInset;
      ctx.fillRect(wx, wy, ww, W * 0.065);

      const leftInset = ctx.createLinearGradient(wx, 0, wx + W * 0.03, 0);
      leftInset.addColorStop(0, 'rgba(32, 28, 20, 0.22)');
      leftInset.addColorStop(1, 'rgba(32, 28, 20, 0)');
      ctx.fillStyle = leftInset;
      ctx.fillRect(wx, wy, W * 0.03, wh);

      const rightInset = ctx.createLinearGradient(wx + ww, 0, wx + ww - W * 0.03, 0);
      rightInset.addColorStop(0, 'rgba(32, 28, 20, 0.22)');
      rightInset.addColorStop(1, 'rgba(32, 28, 20, 0)');
      ctx.fillStyle = rightInset;
      ctx.fillRect(wx + ww - W * 0.03, wy, W * 0.03, wh);

      ctx.strokeStyle = 'rgba(138, 118, 84, 0.55)';
      ctx.lineWidth = Math.max(2, W * 0.0055);
      ctx.beginPath();
      ctx.roundRect(wx, wy, ww, wh, innerR);
      ctx.stroke();
      ctx.restore();

      // 4. 费用红印（若有）
      if (card.cost) {
        const badgeH = H * 0.042;
        ctx.font = `800 ${Math.round(W * 0.04)}px ${FONT}`;
        const cw = Math.max(badgeH * 1.1, ctx.measureText(String(card.cost)).width + W * 0.05);
        const cx = wx + ww - W * 0.03 - cw;
        const cy = wy + W * 0.03;
        ctx.beginPath();
        ctx.roundRect(cx, cy, cw, badgeH, badgeH / 2);
        ctx.fillStyle = 'rgba(194, 86, 65, 0.92)';
        ctx.fill();
        ctx.strokeStyle = 'rgba(255, 244, 220, 0.85)';
        ctx.lineWidth = Math.max(1.5, W * 0.004);
        ctx.stroke();
        ctx.fillStyle = '#fff9f2';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(String(card.cost), cx + cw / 2, cy + badgeH / 2);
      }

      // 5. 宣纸区卡名 + 类别小楷（字号与字距对齐 demo）
      const name = card.name || '';
      const kind = card.kindLabel || '';
      const titleY = wy + wh * 0.825;
      if (name) {
        ctx.save();
        ctx.textBaseline = 'middle';
        const nameSize = Math.round(W * (16.5 / 214));
        const tagSize = Math.round(W * (10 / 214));
        ctx.font = `900 ${nameSize}px "Songti SC", "STSong", "Noto Serif SC", ${FONT}`;
        const chars = Array.from(name);
        const tracking = nameSize * 0.12;
        const nw = chars.reduce((acc, ch, idx) => acc + ctx.measureText(ch).width + (idx < chars.length - 1 ? tracking : 0), 0);
        const tagText = kind ? ` · ${kind}` : '';
        ctx.font = `700 ${tagSize}px "PingFang SC", "Microsoft YaHei", ${FONT}`;
        const tw = tagText ? ctx.measureText(tagText).width + W * 0.01 : 0;
        let curX = W / 2 - (nw + tw) / 2;

        ctx.textAlign = 'left';
        ctx.font = `900 ${nameSize}px "Songti SC", "STSong", "Noto Serif SC", ${FONT}`;
        ctx.fillStyle = '#1f2e28';
        chars.forEach((ch, idx) => {
          ctx.fillText(ch, curX, titleY);
          curX += ctx.measureText(ch).width + (idx < chars.length - 1 ? tracking : 0);
        });
        if (tagText) {
          ctx.font = `700 ${tagSize}px "PingFang SC", "Microsoft YaHei", ${FONT}`;
          ctx.fillStyle = '#6e5a38';
          ctx.fillText(tagText, curX + W * 0.01, titleY + W * 0.004);
        }
        ctx.restore();
      }

      // 6. 宣纸区居中描述文字（对齐 demo 10.5px / 214px）
      const desc = card.note || card.desc || '';
      if (desc) {
        ctx.save();
        ctx.fillStyle = '#36423c';
        const descSize = Math.round(W * (10.5 / 214));
        ctx.font = `600 ${descSize}px "PingFang SC", "Microsoft YaHei", ${FONT}`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'top';
        const maxW = ww - W * (18 / 214);
        const lineH = Math.round(descSize * 1.38);
        const lines = [];
        let line = '';
        const chars = Array.from(desc);
        for (let idx = 0; idx < chars.length; idx++) {
          const ch = chars[idx];
          const isTrailPunct = (ch === '。' || ch === '，' || ch === '！') && idx === chars.length - 1;
          if (!isTrailPunct && ctx.measureText(line + ch).width > maxW && line) {
            lines.push(line);
            line = ch;
            if (lines.length === 2) break;
          } else {
            line += ch;
          }
        }
        if (line && lines.length < 2) lines.push(line);
        const startY = titleY + W * 0.056;
        lines.forEach((txt, idx) => {
          ctx.fillText(txt, W / 2, startY + idx * lineH);
        });
        ctx.restore();
      }
      return;
    }
    if (frame) {
      // 插画只画进尖拱画窗，再压一层内阴影让它沉进框里。
      ctx.fillStyle = '#33200f';
      ctx.fillRect(0, 0, W, H);

      const wx = W * 0.12, wy = H * 0.09;
      const ww = W * 0.76, wh = H * 0.565;
      const archPathCanvas = () => {
        const cx = wx + ww / 2;
        const shoulder = wy + wh * 0.46;
        ctx.moveTo(wx, wy + wh);
        ctx.lineTo(wx, shoulder);
        ctx.quadraticCurveTo(wx + ww * 0.24, wy, cx, wy);
        ctx.quadraticCurveTo(wx + ww * 0.76, wy, wx + ww, shoulder);
        ctx.lineTo(wx + ww, wy + wh);
        ctx.closePath();
      };
      ctx.save();
      ctx.beginPath();
      archPathCanvas();
      ctx.clip();
      if (art) {
        const scale = Math.max(ww / art.naturalWidth, wh / art.naturalHeight);
        const dw = art.naturalWidth * scale;
        const dh = art.naturalHeight * scale;
        ctx.drawImage(art, wx + (ww - dw) / 2, wy + (wh - dh) * 0.3, dw, dh);
      }
      const vShadow = ctx.createLinearGradient(0, wy, 0, wy + wh);
      vShadow.addColorStop(0, 'rgba(14,7,3,.72)');
      vShadow.addColorStop(.22, 'rgba(14,7,3,0)');
      vShadow.addColorStop(.74, 'rgba(14,7,3,0)');
      vShadow.addColorStop(1, 'rgba(14,7,3,.78)');
      ctx.fillStyle = vShadow;
      ctx.fillRect(wx, wy, ww, wh);
      const hShadow = ctx.createLinearGradient(wx, 0, wx + ww, 0);
      hShadow.addColorStop(0, 'rgba(14,7,3,.66)');
      hShadow.addColorStop(.16, 'rgba(14,7,3,0)');
      hShadow.addColorStop(.84, 'rgba(14,7,3,0)');
      hShadow.addColorStop(1, 'rgba(14,7,3,.66)');
      ctx.fillStyle = hShadow;
      ctx.fillRect(wx, wy, ww, wh);

      // 窗沿金线，和立体框压合
      ctx.strokeStyle = 'rgba(214,175,109,.8)';
      ctx.lineWidth = Math.max(1, W * 0.006);
      ctx.beginPath();
      archPathCanvas();
      ctx.stroke();
      ctx.restore();

      // ── 文字展示区：全部笔画落在浮雕框的镂空处（画窗 + 铭牌窄缝）才看得见 ──
      const name = card.name || '';
      const fullDesc = card.note || card.desc || '';
      const hasCost = Boolean(card.cost);

      // 类别徽记：画窗顶部内侧
      const kind = card.kindLabel || '';
      if (kind) {
        ctx.font = `600 ${Math.round(W * 0.055)}px ${FONT}`;
        const kw = ctx.measureText(kind).width;
        const padX = W * 0.026, bh = W * 0.088;
        const bx = W / 2 - (kw + padX * 2) / 2, by = wy + H * 0.012;
        ctx.beginPath();
        ctx.roundRect(bx, by, kw + padX * 2, bh, bh / 2);
        ctx.fillStyle = 'rgba(11,18,16,.82)';
        ctx.fill();
        ctx.strokeStyle = 'rgba(214,175,109,.85)';
        ctx.lineWidth = Math.max(1, W * 0.006);
        ctx.stroke();
        ctx.fillStyle = '#f0dca8';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(kind, W / 2, by + bh / 2);
      }

      // ── 铭牌区（合并窗）：卡名在上、完整描述在下 ──────────────
      // 几何侧 panelY=-0.305h、panelH=0.166h，换算到贴图即 t=0.5-(-0.305)=0.805 中心、
      // 高 0.166H；两侧各留一点余量给金框内沿。
      const panelTop = H * 0.727, panelBottom = H * 0.883;
      const panelLeft = W * 0.165, panelRight = W * 0.835;
      const panelPad = W * 0.03;

      // 卡名：横排、居中、字号给足
      ctx.save();
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = `700 ${Math.round(W * 0.075)}px ${FONT}`;
      ctx.fillStyle = '#f8ead0';
      ctx.shadowColor = 'rgba(0,0,0,.9)';
      ctx.shadowBlur = W * 0.014;
      ctx.fillText(name, W / 2, panelTop + (panelBottom - panelTop) * 0.2, W * 0.62);
      ctx.restore();

      // 完整描述：铭牌窗下半部，自动换行
      const descTop = panelTop + (panelBottom - panelTop) * 0.42;
      const descSize = Math.round(W * 0.05);
      const descMaxW = panelRight - panelLeft - panelPad * 2;
      ctx.font = `500 ${descSize}px ${FONT}`;
      const descLines = [];
      let cur = '';
      for (const ch of fullDesc) {
        if (ctx.measureText(cur + ch).width > descMaxW && cur) { descLines.push(cur); cur = ch; }
        else cur += ch;
      }
      if (cur) descLines.push(cur);
      const lineH = descSize * 1.32;
      const shown = descLines.slice(0, 3);
      const blockH = shown.length * lineH;
      const descStart = descTop + ((panelBottom - descTop) - blockH) / 2;
      ctx.fillStyle = '#e7d6b0';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
      shown.forEach((line, i) => ctx.fillText(line, panelLeft + panelPad, descStart + i * lineH));

      // 费用角标：画窗右上角内侧
      if (hasCost) {
        const cw = W * 0.11, chh = W * 0.08;
        const cx = wx + ww - cw - W * 0.025, cy = wy + H * 0.012;
        ctx.beginPath();
        ctx.roundRect(cx, cy, cw, chh, W * 0.014);
        ctx.fillStyle = 'rgba(11,18,16,.8)';
        ctx.fill();
        ctx.strokeStyle = 'rgba(214,175,109,.8)';
        ctx.lineWidth = 1;
        ctx.stroke();
        ctx.fillStyle = '#f0dca8';
        ctx.font = `500 ${Math.round(W * 0.05)}px ${FONT}`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(card.cost, cx + cw / 2, cy + chh / 2);
      }

      // 卡名已并入上方铭牌窗（横排大字＋描述），此处不再重复绘制。
      return;
    }
    // 底：深墨绿 + 斜纹
    ctx.fillStyle = '#1c2421';
    ctx.fillRect(0, 0, W, H);
    ctx.save();
    ctx.globalAlpha = .5;
    ctx.strokeStyle = '#2a3029';
    ctx.lineWidth = 1;
    for (let d = -H; d < W; d += 3) {
      ctx.beginPath();
      ctx.moveTo(d, 0);
      ctx.lineTo(d + H, H);
      ctx.stroke();
    }
    ctx.restore();
    // 顶部微光
    const top = ctx.createRadialGradient(W * .5, 0, 0, W * .5, 0, H * .55);
    top.addColorStop(0, 'rgba(57,64,54,.95)');
    top.addColorStop(1, 'rgba(57,64,54,0)');
    ctx.fillStyle = top;
    ctx.fillRect(0, 0, W, H);

    const inset = W * 0.043;
    // 插画窗口
    if (art) {
      const iw = W - inset * 2;
      const ih = H * 0.60;
      const iy = inset + H * 0.10;
      ctx.save();
      ctx.beginPath();
      ctx.roundRect(inset, iy, iw, ih, W * 0.022);
      ctx.clip();
      // cover 裁切
      const scale = Math.max(iw / art.naturalWidth, ih / art.naturalHeight);
      const dw = art.naturalWidth * scale;
      const dh = art.naturalHeight * scale;
      ctx.drawImage(art, inset + (iw - dw) / 2, iy + (ih - dh) * 0.34, dw, dh);
      ctx.restore();
      // 插画压暗渐层
      const veil = ctx.createLinearGradient(0, iy, 0, iy + ih);
      veil.addColorStop(0, 'rgba(11,18,16,.7)');
      veil.addColorStop(.16, 'rgba(11,18,16,0)');
      veil.addColorStop(.58, 'rgba(11,18,16,0)');
      veil.addColorStop(1, 'rgba(11,18,16,.77)');
      ctx.fillStyle = veil;
      ctx.fillRect(inset, iy, iw, ih);
      // 左侧竖向压暗（名字栏）
      const nameveil = ctx.createLinearGradient(inset, 0, inset + iw * .42, 0);
      nameveil.addColorStop(0, 'rgba(11,18,16,.82)');
      nameveil.addColorStop(.55, 'rgba(11,18,16,.4)');
      nameveil.addColorStop(1, 'rgba(11,18,16,0)');
      ctx.fillStyle = nameveil;
      ctx.fillRect(inset, iy, iw, ih);
      // 插画内金线
      ctx.strokeStyle = 'rgba(201,168,106,.25)';
      ctx.lineWidth = Math.max(1, W * .006);
      ctx.beginPath();
      ctx.roundRect(inset, iy, iw, ih, W * .022);
      ctx.stroke();
    }

    // 类别徽记（顶部）
    const kind = card.kindLabel || '';
    if (kind) {
      ctx.font = `600 ${Math.round(W * 0.062)}px ${FONT}`;
      const kw = ctx.measureText(kind).width;
      const padX = W * 0.026;
      const bh = W * 0.098;
      const bx = (W - kw - padX * 2) / 2;
      const by = W * 0.082;
      ctx.strokeStyle = card.accent || GOLD;
      ctx.lineWidth = Math.max(1, W * .006);
      ctx.beginPath();
      ctx.roundRect(bx, by, kw + padX * 2, bh, bh / 2);
      ctx.stroke();
      ctx.fillStyle = 'rgba(11,18,16,.72)';
      ctx.fill();
      ctx.fillStyle = '#d8c28c';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(kind, W / 2, by + bh / 2 + W * .004);
    }

    // 竖排名字
    ctx.save();
    ctx.fillStyle = '#fff8e6';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `600 ${Math.round(W * 0.135)}px ${FONT}`;
    ctx.shadowColor = 'rgba(0,0,0,.9)';
    ctx.shadowBlur = W * 0.035;
    const name = card.name || '';
    const nameX = W * 0.155;
    const nameY = H * 0.30;
    for (let i = 0; i < name.length; i++) {
      ctx.fillText(name[i], nameX, nameY + i * W * 0.155);
    }
    ctx.restore();

    // 底部描述条
    const bandTop = H - inset - H * 0.165;
    ctx.strokeStyle = GOLD_SOFT;
    ctx.lineWidth = Math.max(1, W * .006);
    ctx.beginPath();
    ctx.moveTo(inset, bandTop);
    ctx.lineTo(W - inset, bandTop);
    ctx.stroke();
    const band = ctx.createLinearGradient(0, bandTop, 0, H);
    band.addColorStop(0, 'rgba(11,18,16,.9)');
    band.addColorStop(1, 'rgba(8,13,11,.9)');
    ctx.fillStyle = band;
    ctx.fillRect(inset, bandTop, W - inset * 2, H - bandTop);
    // 描述
    ctx.fillStyle = '#c9bfa4';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.font = `400 ${Math.round(W * 0.058)}px ${FONT}`;
    const desc = card.desc || '';
    const maxChars = Math.max(6, Math.floor((W - inset * 2 - W * 0.2) / (W * 0.058)));
    let line = desc.slice(0, maxChars);
    let rest = desc.slice(maxChars);
    if (rest.length) line += '…';
    ctx.fillText(line, inset + W * 0.026, bandTop + (H - bandTop) * 0.36);
    // 代价
    ctx.fillStyle = 'rgba(201,168,106,.15)';
    ctx.strokeStyle = GOLD_SOFT;
    ctx.lineWidth = 1;
    const cw = W * 0.12, chh = W * 0.085;
    const cx = W - inset - cw - W * 0.026;
    const cy = bandTop + (H - bandTop) * 0.24;
    ctx.beginPath();
    ctx.roundRect(cx, cy, cw, chh, W * 0.014);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#d8c28c';
    ctx.font = `400 ${Math.round(W * 0.05)}px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.fillText(card.cost || '免', cx + cw / 2, cy + chh / 2);

    // 内金线框（叠在最后）
    ctx.strokeStyle = GOLD_SOFT;
    ctx.lineWidth = Math.max(1, W * .006);
    ctx.beginPath();
    ctx.roundRect(inset, inset, W - inset * 2, H - inset * 2, W * 0.022);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(255,255,255,.12)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.roundRect(inset + W * .012, inset + W * .012, W - inset * 2 - W * .024, H - inset * 2 - W * .024, W * 0.016);
    ctx.stroke();
  }

  function paintBack(ctx, W, H, backImage) {
    if (backImage) {
      ctx.drawImage(backImage, 0, 0, W, H);
      return;
    }
    const g = ctx.createLinearGradient(0, 0, W, H);
    g.addColorStop(0, '#20413f');
    g.addColorStop(.5, '#15302f');
    g.addColorStop(1, '#0f2226');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);
    // 同心方胜纹
    ctx.strokeStyle = 'rgba(201,168,106,.28)';
    ctx.lineWidth = Math.max(1, W * .008);
    for (let i = 0; i < 4; i++) {
      const s = W * (0.62 - i * 0.12);
      ctx.beginPath();
      ctx.roundRect((W - s) / 2, (H - s) / 2, s, s, W * 0.03);
      ctx.stroke();
    }
    // 中央纹章
    ctx.save();
    ctx.translate(W / 2, H / 2);
    ctx.strokeStyle = 'rgba(244,216,131,.72)';
    ctx.lineWidth = Math.max(1, W * .012);
    ctx.beginPath();
    const r = W * 0.17;
    for (let i = 0; i < 6; i++) {
      const a = -Math.PI / 2 + i * Math.PI / 3;
      const px = Math.cos(a) * r, py = Math.sin(a) * r;
      i ? ctx.lineTo(px, py) : ctx.moveTo(px, py);
    }
    ctx.closePath();
    ctx.stroke();
    ctx.restore();
    ctx.fillStyle = 'rgba(244,216,131,.62)';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `600 ${Math.round(W * 0.082)}px ${FONT}`;
    ctx.fillText('乾坤', W / 2, H * 0.735);
    ctx.font = `400 ${Math.round(W * 0.05)}px ${FONT}`;
    ctx.fillStyle = 'rgba(244,216,131,.42)';
    ctx.fillText('EXPLORATION', W / 2, H * 0.79);
  }

  function canvasTexture(THREE, canvas, crisp = false) {
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 8;
    if (crisp) {
      tex.minFilter = THREE.LinearFilter;
      tex.magFilter = THREE.LinearFilter;
      tex.generateMipmaps = false;
    }
    tex.needsUpdate = true;
    return tex;
  }

  const imageCache = new Map();

  function loadImage(src) {
    if (!src) return Promise.reject(new Error('empty src'));
    if (imageCache.has(src)) return imageCache.get(src);
    const pending = new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => {
        if (typeof img.decode === 'function') {
          img.decode().catch(() => {}).finally(() => resolve(img));
        } else {
          resolve(img);
        }
      };
      img.onerror = () => {
        imageCache.delete(src);
        reject(new Error(src));
      };
      img.src = src;
    });
    imageCache.set(src, pending);
    return pending;
  }

  function preload(urls = []) {
    return Promise.all((Array.isArray(urls) ? urls : []).filter(Boolean).map((u) => loadImage(u).catch(() => null)));
  }

  // ── 控制器 ──────────────────────────────────────────────────────
  function mount(options) {
    const { container, cards, onPick, onIndex, onReady } = options;
    const THREE = global.THREE;
    if (!THREE || !container) return null;

    const canvas = document.createElement('canvas');
    canvas.className = 'cm-stage';
    canvas.style.display = 'block';
    canvas.style.width = '100%';
    canvas.style.height = '100%';
    container.appendChild(canvas);

    const CARD_W = 1.62;
    const CARD_H = CARD_W * 1.65;
    const CARD_D = 0.12;
    // 球型环绕：三张卡等分钉在同一圆环上（各 120°），整环只由一个角度驱动。
    const STEP = (Math.PI * 2) / Math.max(1, cards.length);
    const RING_R = CARD_W * (options.spreadFactor ?? 0.96);
    // 三选一要能比较：侧卡不能侧到看不清，缩放与亮度都往上抬。
    // 侧卡是"看清每张卡是干什么的"的主战场，尺度/亮度/倾角都要让卡面文字可读。
    const BACK_SCALE = 0.87;
    const BACK_SHADE = 0.78;
    // 球环整体带一点俯角：卡绕到背面时会升到中间卡上方，而不是躲在后面消失。
    const TILT_SIN = Math.sin(17 * Math.PI / 180);
    const TILT_COS = Math.cos(17 * Math.PI / 180);
    const ENTER_YAW = 8 * Math.PI / 180;
    const ENTRY_TIME = 520;
    const ENTRY_STAGGER = 60;
    const FLIP_TIME = 480;
    const START_Y = 2.05;
    const REST_Y = -0.58;
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');

    let disposed = false;
    let raf = 0;
    let index = 0;
    let drag = 0;
    let dragTarget = 0;
    let entryClock = reduced.matches ? Infinity : 0;
    let interactionReady = reduced.matches;
    let pointerId = null;
    let startX = 0;
    let originDrag = 0;
    let moved = false;
    let release = null;
    let lastSignature = '';
    let last = performance.now();
    let viewW = 0, viewH = 0, viewDpr = 0;

    // +z cap 是卡背：flip = 0 时卡背朝前，flip = π 时卡面朝前。
    // faceUp：进场直接亮正面（founders 选人轮盘用）；抽卡揭晓则卡背入场、依次翻开。
    const faceUp = Boolean(options.faceUp);
    // 减少动态效果时直接进入正面，不做入场翻牌。
    const revealFaceUp = faceUp || (Boolean(options.autoFlip) && reduced.matches);
    const autoFlip = Boolean(options.autoFlip) && !faceUp && !reduced.matches;
    const models = cards.map((card) => ({
      ...card,
      open: revealFaceUp,
      flip: revealFaceUp ? Math.PI : 0,
      flipTo: revealFaceUp ? Math.PI : 0,
      flipAt: 0, // autoFlip：入场后逐张翻开的触发时刻（ms，基于 entry 时钟）
      enter: reduced.matches ? 0 : 1,
      mesh: null,
      pos: 0,
    }));

    const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
    renderer.setClearColor(0x000000, 0);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(28, 1, 0.05, 40);
    const geo = cardGeometry(THREE, CARD_W, CARD_H, CARD_D);
    const framePartsCache = new Map();
    const framePartsFor = (type) => {
      if (!framePartsCache.has(type)) framePartsCache.set(type, buildFrameParts(THREE, CARD_W, CARD_H, type));
      return framePartsCache.get(type);
    };
    const KIND_BY_LABEL = { 兽: 'beast', 植: 'plant', 筑: 'build', 地: 'land', 域: 'land' };
    const FRAME_Z = CARD_D / 2;
    // 浮雕框要真实光照；卡面本身是自发光贴图材质，不受这些灯影响。
    scene.add(new THREE.HemisphereLight(0xfff2d8, 0x120c06, 1.15));
    const keyLight = new THREE.DirectionalLight(0xffeec2, 3.0);
    keyLight.position.set(-2.4, 3.2, 4.6);
    scene.add(keyLight);
    const fillLight = new THREE.DirectionalLight(0x9ecbff, 0.7);
    fillLight.position.set(3.6, -1.4, 2.2);
    scene.add(fillLight);
    const edgeMat = new THREE.MeshBasicMaterial({ color: 0x5c4034 });
    let backMat = edgeMat;
    const abort = new AbortController();
    container.dataset.ready = String(interactionReady);

    function resize() {
      const w = container.clientWidth;
      const h = container.clientHeight;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      if (w < 2 || h < 2 || (w === viewW && h === viewH && dpr === viewDpr)) return;
      viewW = w; viewH = h; viewDpr = dpr;
      renderer.setPixelRatio(dpr);
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      const fov = camera.fov * Math.PI / 180;
      let dist = (CARD_H * 0.5) / Math.tan(fov / 2) / 0.72;
      // 保留足够横向与纵向余量，确保三张卡旋转过程永不触碰画布边界被裁切。
      const sideX = RING_R * Math.sin(STEP);
      const sideZ = RING_R * (1 - Math.cos(STEP));
      const needHalf = (sideX + CARD_W * 0.56) / 0.94;
      dist = Math.max(dist, needHalf / (Math.tan(fov / 2) * camera.aspect) - sideZ);
      camera.position.set(0, -CARD_H * 0.14, dist);
      camera.lookAt(0, -CARD_H * 0.14, 0);
      camera.updateProjectionMatrix();
    }

    // 拖过这么多像素＝转过一张卡（一个 STEP）。
    function spreadPx() {
      return Math.max(1, container.clientWidth * 0.46);
    }
    // 角度折回 (-π, π]：折返点正好在球体背面，屏幕上看不到跳变。
    function wrapPi(angle) {
      const twoPi = Math.PI * 2;
      let a = angle % twoPi;
      if (a > Math.PI) a -= twoPi;
      if (a < -Math.PI) a += twoPi;
      return a;
    }

    function place(dt, now) {
      if (pointerId != null) {
        // 指数跟随消除指针事件与渲染帧之间的跳变，不做速度外推 overshoot。
        const follow = reduced.matches ? 1 : 1 - Math.exp(-dt / 42);
        drag += (dragTarget - drag) * follow;
      } else if (release) {
        const u = Math.min(1, (now - release.t0) / release.dur);
        const eased = 1 - Math.pow(1 - u, 3);
        drag = release.from + (release.to - release.from) * eased;
        if (u >= 1) {
          const delta = release.delta;
          release = null;
          if (delta) index = (index + delta + models.length) % models.length;
          drag = 0; dragTarget = 0;
        }
      }
      entryClock = reduced.matches ? Infinity : entryClock + dt;

      // 拖动像素换算成环角度：横向拖满一屏宽度正好转过一张卡。
      const angle = (drag / spreadPx()) * STEP;

      models.forEach((card, i) => {
        if (Math.abs(card.flip - card.flipTo) > 0.001) {
          const dir = card.flipTo > card.flip ? 1 : -1;
          const step = reduced.matches ? Math.PI : (dt / FLIP_TIME) * Math.PI * dir;
          card.flip = card.flipTo > card.flip
            ? Math.min(card.flipTo, card.flip + step)
            : Math.max(card.flipTo, card.flip + step);
        }
        // autoFlip：入场落位后按 stagger 逐张把卡背翻成正面，翻到一半才算 open。
        if (autoFlip && card.flipAt && entryClock >= card.flipAt) {
          card.flipTo = Math.PI;
          if (card.flip >= Math.PI - 0.001) card.open = true;
        }
        const progress = reduced.matches ? 1 : Math.max(0, Math.min(1,
          (entryClock - i * ENTRY_STAGGER) / ENTRY_TIME));
        const eased = 1 - Math.pow(1 - progress, 3);
        const enter = 1 - eased;
        card.enter = enter;
        // 一张卡的全部位置都来自同一个环角度：横向 sin，前后与高度由 1-cos 决定。
        const rel = wrapPi((i - index) * STEP + angle);
        card.pos = rel / STEP;
        const flat = RING_R * (1 - Math.cos(rel));
        const depth = flat / (RING_R * 2);
        const yaw = Math.sin(rel) * 0.30 * (1 - enter) + ENTER_YAW * enter + card.flip;
        card.mesh.position.set(
          RING_R * Math.sin(rel) * (1 - enter * 0.7),
          REST_Y + flat * TILT_SIN + (START_Y - REST_Y) * enter,
          -flat * TILT_COS - enter * 0.5,
        );
        card.mesh.rotation.set(-0.05 + enter * 0.08, yaw, enter * (i - (models.length - 1) / 2) * 0.06);
        card.mesh.scale.setScalar((1 - (1 - BACK_SCALE) * depth) * (1 - enter * 0.45));
        card.mesh.renderOrder = 20 - Math.round(depth * 12);
        if (card.frame) {
          const order = card.mesh.renderOrder + 1;
          card.frame.children.forEach((child) => { child.renderOrder = order; });
        }
        if (card.ornMesh) card.ornMesh.renderOrder = card.mesh.renderOrder + 2;
        if (card.dropMesh) card.dropMesh.renderOrder = card.mesh.renderOrder - 1;
        // 偶数张卡时正后方那张会从对位卡上方露头，逼近背面就整张淡出。
        const rear = Math.min(1, Math.max(0, (depth - 0.86) / 0.14));
        const shade = (1 - (1 - BACK_SHADE) * depth) * (1 - rear * rear * (3 - 2 * rear));
        card.mats?.forEach((mat) => { mat.opacity = shade; });
      });
      // 入场落位后开放交互；抽卡揭晓在这里排定逐张翻牌，让「翻开」成为揭晓动作本身。
      if (!interactionReady && models.every((card) => card.enter <= 0.001)) {
        interactionReady = true;
        container.dataset.ready = 'true';
        if (autoFlip && !reduced.matches) {
          models.forEach((card, i) => { card.flipAt = entryClock + i * 180 + 120; });
        }
      }
      const current = models[index];
      const signature = `${index}|${current.open}|${interactionReady}`;
      if (signature !== lastSignature) {
        lastSignature = signature;
        onIndex?.(current, index);
      }
    }

    function frame(now) {
      if (disposed) return;
      const dt = Math.min(32, now - last);
      last = now;
      resize();
      if (models[0].mesh) place(dt, now);
      renderer.render(scene, camera);
      raf = requestAnimationFrame(frame);
    }

    const raycaster = new THREE.Raycaster();
    const hitPosition = new THREE.Vector2();
    let pressedCard = null;

    function cardAt(event) {
      const rect = container.getBoundingClientRect();
      hitPosition.set(
        ((event.clientX - rect.left) / rect.width) * 2 - 1,
        -((event.clientY - rect.top) / rect.height) * 2 + 1,
      );
      raycaster.setFromCamera(hitPosition, camera);
      const meshes = models.map((card) => card.mesh).filter(Boolean);
      const hit = raycaster.intersectObjects(meshes, false)[0];
      return hit ? models.find((card) => card.mesh === hit.object) : null;
    }

    function flip(card) {
      if (!interactionReady || !card?.mesh || card.open) return false;
      if (Math.abs(card.pos) > 0.45) return false;
      card.open = true;
      card.flipTo = Math.PI;
      if (reduced.matches) card.flip = card.flipTo;
      return true;
    }

    container.addEventListener('pointerdown', (event) => {
      if (!interactionReady || (event.button != null && event.button !== 0)) return;
      pointerId = event.pointerId;
      startX = event.clientX;
      originDrag = drag;
      dragTarget = drag;
      release = null;
      pressedCard = cardAt(event);
      moved = false;
      container.setPointerCapture?.(event.pointerId);
    }, { signal: abort.signal });

    container.addEventListener('pointermove', (event) => {
      if (event.pointerId !== pointerId) return;
      const dx = event.clientX - startX;
      if (Math.abs(dx) > 8) moved = true;
      dragTarget = originDrag + dx;
    }, { signal: abort.signal });

    const end = (event) => {
      if (event.pointerId !== pointerId) return;
      pointerId = null;
      const dx = event.clientX - startX;
      const clicked = !moved ? (cardAt(event) || pressedCard) : null;
      pressedCard = null;
      const threshold = Math.min(56, container.clientWidth * 0.14);
      let delta = 0;
      if (clicked && clicked !== models[index]) {
        // 侧卡只移到最前，不翻开；再次点击才执行单向翻牌。
        delta = clicked.pos > 0 ? 1 : -1;
      } else if (clicked && clicked.open) {
        // 已翻开且位于正前方：再次点击才选中该卡。
        onPick?.(clicked, index);
      } else if (clicked && flip(clicked)) {
        // 首次点击仅翻牌，不直接提交选中。
        onIndex?.(clicked, index);
      }
      if (moved) {
        if (dx <= -threshold) delta = 1;
        else if (dx >= threshold) delta = -1;
      }
      const to = -delta * spreadPx();
      const from = drag;
      const dist = Math.abs(to - from);
      release = {
        from, to, t0: performance.now(),
        dur: dist < 0.5 ? 1 : Math.max(320, Math.min(560, 340 + dist * 0.9)),
        delta,
      };
    };
    container.addEventListener('pointerup', end, { signal: abort.signal });
    container.addEventListener('pointercancel', (event) => {
      if (event.pointerId !== pointerId) return;
      pointerId = null;
      pressedCard = null;
    }, { signal: abort.signal });

    // 贴图：优先复用旧版紫色卡背与金色卡框，缺省时保留程序绘制样式。
    Promise.all([
      ...models.map((card) => loadImage(card.art).catch(() => null)),
      options.back ? loadImage(options.back).catch(() => null) : Promise.resolve(null),
      options.frame ? loadImage(options.frame).catch(() => null) : Promise.resolve(null),
      Promise.all(Object.entries(options.frameTex || {}).map(([key, src]) =>
        loadImage(src).then((img) => [key, img]).catch(() => null))),
      options.fullBleed
        ? Promise.all(models.map((card) => loadImage(buildOrnamentSvgUrl(resolveJadeTheme(card))).catch(() => null)))
        : Promise.resolve([]),
    ]).then((loaded) => {
      const arts = loaded.slice(0, models.length);
      const backImage = loaded[models.length];
      const frameImage = loaded[models.length + 1];
      const frameTex = new Map((loaded[models.length + 2] || []).filter(Boolean));
      const ornamentImgs = loaded[models.length + 3] || [];
      // 2 倍分辨率贴图，靠近镜头时框线与铭牌才不糊。
      const FW = 696, FH = 1148;
      const front = models.map((card, i) => {
        const c = document.createElement('canvas');
        c.width = FW; c.height = FH;
        const ctx = c.getContext('2d');
        paintFace(ctx, FW, FH, card, arts[i], frameImage, Boolean(options.fullBleed));
        return canvasTexture(THREE, c, Boolean(options.fullBleed));
      });
      const backCanvas = document.createElement('canvas');
      backCanvas.width = FW; backCanvas.height = FH;
      paintBack(backCanvas.getContext('2d'), FW, FH, backImage);
      backMat = new THREE.MeshBasicMaterial({ map: canvasTexture(THREE, backCanvas) });
      const shadowC = document.createElement('canvas');
      shadowC.width = 256; shadowC.height = 384;
      const sctx = shadowC.getContext('2d');
      const sgrad = sctx.createRadialGradient(128, 192, 24, 128, 192, 130);
      sgrad.addColorStop(0, 'rgba(28, 24, 16, 0.36)');
      sgrad.addColorStop(0.68, 'rgba(28, 24, 16, 0.16)');
      sgrad.addColorStop(1, 'rgba(28, 24, 16, 0)');
      sctx.fillStyle = sgrad;
      sctx.fillRect(0, 0, 256, 384);
      const shadowTex = canvasTexture(THREE, shadowC, true);

      models.forEach((card, i) => {
        // 每张卡用独立材质，才能按球面深度单独调透明度。
        const cardEdge = edgeMat.clone();
        if (options.fullBleed) cardEdge.color.setHex(resolveJadeTheme(card).edge);
        cardEdge.transparent = true;
        const cardBack = backMat.clone();
        cardBack.transparent = true;
        const frontMat = new THREE.MeshBasicMaterial({ map: front[i], transparent: true, alphaTest: 0.5 });
        card.mats = [cardEdge, cardBack, frontMat];
        card.mesh = new THREE.Mesh(geo, card.mats);
        if (options.fullBleed) {
          const dropMat = new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, depthWrite: false });
          const dropMesh = new THREE.Mesh(new THREE.PlaneGeometry(CARD_W * 1.24, CARD_H * 1.18), dropMat);
          dropMesh.position.set(0, -CARD_H * 0.035, CARD_D / 2 + 0.05);
          dropMesh.rotation.y = Math.PI;
          card.dropMesh = dropMesh;
          card.mats.push(dropMat);
          card.mesh.add(dropMesh);
        }
        if (options.fullBleed && ornamentImgs[i]) {
          const oc = document.createElement('canvas');
          oc.width = 756; oc.height = 1302;
          oc.getContext('2d').drawImage(ornamentImgs[i], 0, 0, oc.width, oc.height);
          const ornMat = new THREE.MeshBasicMaterial({
            map: canvasTexture(THREE, oc, true),
            transparent: true,
            depthWrite: false,
          });
          const ornMesh = new THREE.Mesh(new THREE.PlaneGeometry(CARD_W, CARD_H * (434 / 416)), ornMat);
          ornMesh.position.set(0, CARD_H * (9 / 416), -CARD_D / 2 - 0.006);
          ornMesh.rotation.y = Math.PI;
          card.ornMesh = ornMesh;
          card.mats.push(ornMat);
          card.mesh.add(ornMesh);
        }

        // 牌框：底板与金线脚是实体，四边纹样用烘焙好的版画浮雕贴图。
        const goldMat = new THREE.MeshStandardMaterial({
          color: 0xf6d492, metalness: 0.93, roughness: 0.18, emissive: 0x36240c, transparent: true,
        });
        const darkMat = new THREE.MeshStandardMaterial({
          color: 0x332619, metalness: 0.7, roughness: 0.45, emissive: 0x0e0904, transparent: true,
        });
        const gemMat = new THREE.MeshStandardMaterial({
          color: 0x8d2620, metalness: 0.55, roughness: 0.16, emissive: 0x2c0705,
          flatShading: true, transparent: true,
        });
        // 同一张贴图只建一次材质，但材质必须挂到本卡 mats 上才能跟着翻面一起淡出。
        const texMats = new Map();
        const texMaterial = (part) => {
          if (texMats.has(part.tex)) return texMats.get(part.tex);
          const img = frameTex.get(part.tex);
          let mat;
          if (img) {
            const tex = new THREE.Texture(img);
            tex.colorSpace = THREE.SRGBColorSpace;
            tex.anisotropy = 8;
            if (part.mirror === 'x') {
              tex.wrapS = THREE.MirroredRepeatWrapping;
              tex.repeat.x = 2;
            } else if (part.mirror === 'y') {
              tex.wrapT = THREE.MirroredRepeatWrapping;
              tex.repeat.y = 2;
            }
            tex.needsUpdate = true;
            mat = new THREE.MeshStandardMaterial({
              map: tex,
              // 浮雕明暗已经烘进贴图，金属度压到中等才能让这张金箔亮起来；
              // 场景里没有环境贴图，纯金属反而会糊成一片黑。
              metalness: 0.35,
              roughness: 0.5,
              emissive: 0x120c05,
              transparent: true,
              alphaTest: part.alpha ? 0.06 : 0,
              side: THREE.DoubleSide,
            });
            card.mats.push(mat);
          } else {
            mat = goldMat;
          }
          texMats.set(part.tex, mat);
          return mat;
        };
        const frame = new THREE.Group();
        if (!options.fullBleed) {
          frame.position.z = -FRAME_Z;
          const type = card.type || KIND_BY_LABEL[card.kindLabel] || 'land';
          for (const part of framePartsFor(type)) {
            const mat = part.kind === 'tex' ? texMaterial(part)
              : part.kind === 'gold' ? goldMat : part.kind === 'gem' ? gemMat : darkMat;
            const mesh = new THREE.Mesh(part.geo, mat);
            mesh.position.set(part.x, part.y, -part.z);
            mesh.rotation.z = part.rz || 0;
            frame.add(mesh);
          }
          card.frame = frame;
          card.mats.push(goldMat, darkMat, gemMat);
          card.mesh.add(frame);
        }

        scene.add(card.mesh);
      });
      // 贴图与网格就绪后再通知外层切视图，避免揭晓瞬间出现空画布。
      container.dataset.modelsReady = 'true';
      onReady?.();
    }).catch(() => {
      // 贴图失败时也要让外层知道，避免永远停在「等待」态。
      container.dataset.modelsReady = 'error';
      onReady?.(false);
    });

    resize();
    raf = requestAnimationFrame(frame);
    const observer = new ResizeObserver(() => resize());
    observer.observe(container);

    return {
      destroy() {
        disposed = true;
        cancelAnimationFrame(raf);
        observer.disconnect();
        abort.abort();
        renderer.dispose();
        canvas.remove();
      },
      focus(i) {
        index = (i + models.length) % models.length;
      },
      // 把某张卡的中心投影回屏幕坐标，供交互测试精确点中。
      projectCard(i) {
        const mesh = models[i]?.mesh;
        if (!mesh) return null;
        const v = new THREE.Vector3();
        mesh.getWorldPosition(v);
        v.project(camera);
        const rect = container.getBoundingClientRect();
        return {
          x: rect.left + (v.x * 0.5 + 0.5) * rect.width,
          y: rect.top + (-v.y * 0.5 + 0.5) * rect.height,
        };
      },
      getState() {
        return {
          ready: interactionReady,
          index,
          entryClock: Number.isFinite(entryClock) ? Math.round(entryClock) : null,
          cards: models.map((card) => ({
            id: card.id,
            type: card.type,
            open: card.open,
            flip: card.flip,
            flipTo: card.flipTo,
            enter: card.enter,
            pos: card.pos,
          })),
        };
      },
      get index() { return index; },
    };
  }

  global.CardModel = Object.freeze({ mount, preload, cardGeometry, paintFace, paintBack });
})(window);
