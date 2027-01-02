(() => {
  'use strict';

  // 3D 纸艺立体书主岛渲染器（Three.js + 手绘水彩纸片立牌）：只读游戏状态适配器，不复制规则逻辑。
  const BASE_ORIGIN = { x: 270, y: 166.2, w: 460, h: 257.6 };
  const CELL_WORLD = 16;
  const ALTAR_SITE = { x: 365, y: 265 };
  const home = Object.freeze({ angle: 0.72, pitch: 0.44, zoom: 1, focus: null, pan: null });
  // 纸艺开关：默认 paper（纸片立体书），?art=old 回退到旧版贴图平面。
  const artParams = new URLSearchParams(location.search);
  const PAPER_MODE = artParams.get('art') !== 'old';

  const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
  const saveToGrid = (point) => ({
    u: ((point.x - BASE_ORIGIN.x) / BASE_ORIGIN.w) * 3,
    v: ((point.y - BASE_ORIGIN.y) / BASE_ORIGIN.h) * 3,
  });
  const gridToSave = (u, v) => ({
    x: BASE_ORIGIN.x + (u / 3) * BASE_ORIGIN.w,
    y: BASE_ORIGIN.y + (v / 3) * BASE_ORIGIN.h,
  });
  const saveToWorld = (point) => {
    const { u, v } = saveToGrid(point);
    return { wx: (u - 1.5) * CELL_WORLD, wz: (v - 1.5) * CELL_WORLD };
  };
  const worldToSave = (wx, wz) => gridToSave(wx / CELL_WORLD + 1.5, wz / CELL_WORLD + 1.5);

  // sRGB → 线性空间，供顶点色属性使用（three.js r150+ 顶点色按线性解释）。
  function srgbToLinear(value) {
    return value <= 0.04045 ? value / 12.92 : Math.pow((value + 0.055) / 1.055, 2.4);
  }

  // ─────────────────────────────────────────────────────────────────────────────
  // 纸艺模块（移植自 xikhar/papercraft, MIT）：把贴图立牌处理成"印在卡纸上裁下来的纸片"：
  //   ① 纤维纸纹 multiply 进画面；② 切口深线 + 受光侧浅边；③ 底部接触暗化；
  //   ④ 背面牛皮纸色。全部纯 canvas，可在 three r150 全局版下运行。
  // ─────────────────────────────────────────────────────────────────────────────
  const PAPER = Object.freeze({
    stock: '#f4ead6',       // 暖米色纸基底
    ink: '#4a3524',         // 切边深线（深暖褐，非黑）
    lit: '#fff0d8',         // 受光侧浅边（暖白，非纯白）
    kraft: '#e8d3ac',       // 背面牛皮纸
    contact: '#4a2f18',     // 接触暗化（暖褐）
    edgePx: 8,              // 切口线宽（贴图像素；立牌在屏上约 40–70px，8px 折合约 1–1.5 屏幕像素）
    lightDir: [-0.62, 0.78],// 主光方向（画面坐标，左上）
  });

  function paperRand(seed) {
    let s = seed >>> 0;
    return () => {
      s += 0x6d2b79f5;
      let t = s;
      t = Math.imul(t ^ (t >>> 15), 1 | t);
      t ^= t + Math.imul(t ^ (t >>> 7), 61 | t);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function paperRGB(hex) {
    const n = parseInt(hex.replace('#', ''), 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }
  function paperMix(a, b, t) {
    const x = paperRGB(a); const y = paperRGB(b);
    return `rgb(${Math.round(x[0] + (y[0] - x[0]) * t)},${Math.round(x[1] + (y[1] - x[1]) * t)},${Math.round(x[2] + (y[2] - x[2]) * t)})`;
  }

  // 纸纤维纹理：低频云斑 + 中频齿纹 + 高频颗粒 + 短纤维。平铺无接缝。
  function makePaperSheet(size = 256, seed = 7) {
    const c = document.createElement('canvas');
    c.width = c.height = size;
    const g = c.getContext('2d');
    const r = paperRand(seed);
    g.fillStyle = PAPER.stock;
    g.fillRect(0, 0, size, size);
    // 云斑 / 齿纹 / 颗粒：直接逐像素乘性调制
    const img = g.getImageData(0, 0, size, size);
    const d = img.data;
    const grid = (cells) => {
      const arr = new Float32Array(cells * cells);
      for (let i = 0; i < arr.length; i += 1) arr[i] = r();
      return (x, y) => {
        const fx = x / size * cells; const fy = y / size * cells;
        const x0 = Math.floor(fx); const y0 = Math.floor(fy);
        const tx = fx - x0; const ty = fy - y0;
        const sx = tx * tx * (3 - 2 * tx); const sy = ty * ty * (3 - 2 * ty);
        const a = arr[(y0 % cells) * cells + (x0 % cells)];
        const b = arr[(y0 % cells) * cells + ((x0 + 1) % cells)];
        const cc = arr[((y0 + 1) % cells) * cells + (x0 % cells)];
        const dd = arr[((y0 + 1) % cells) * cells + ((x0 + 1) % cells)];
        return (a * (1 - sx) + b * sx) * (1 - sy) + (cc * (1 - sx) + dd * sx) * sy;
      };
    };
    const lo = grid(6); const mid = grid(24);
    for (let y = 0; y < size; y += 1) {
      for (let x = 0; x < size; x += 1) {
        const i = (y * size + x) * 4;
        const m = 1 + 0.07 * ((lo(x, y) - 0.5) * 1.4 + (mid(x, y) - 0.5) * 0.6)
          + 0.05 * (r() - 0.5) * 2;
        d[i] *= m; d[i + 1] *= m; d[i + 2] *= m * 0.995;
      }
    }
    g.putImageData(img, 0, 0);
    // 短纤维（多为浅色，少量深色），三段 wrap 保证平铺
    g.lineCap = 'round';
    const lightF = `rgba(${paperRGB(paperMix(PAPER.stock, '#ffffff', 0.7)).join(',')},0.24)`;
    for (let i = 0; i < Math.round(size * size / 280); i += 1) {
      const x = r() * size; const y = r() * size;
      const a = r() < 0.35 ? (r() - 0.5) * 0.3 : r() * Math.PI * 2;
      const len = 3 + r() * r() * 26;
      const dx = Math.cos(a) * len; const dy = Math.sin(a) * len;
      g.strokeStyle = r() < 0.72 ? lightF : `rgba(${paperRGB(PAPER.ink).join(',')},0.12)`;
      g.lineWidth = 0.6 + r();
      for (const ox of [-size, 0, size]) for (const oy of [-size, 0, size]) {
        if (x + ox + len < 0 || x + ox - len > size || y + oy + len < 0 || y + oy - len > size) continue;
        g.beginPath();
        g.moveTo(x + ox, y + oy);
        g.quadraticCurveTo(x + ox + dx * 0.5, y + oy + dy * 0.5, x + ox + dx, y + oy + dy);
        g.stroke();
      }
    }
    return c;
  }

    // 祭坛顶盖：俯视的苔藓石顶纸片（鞋盒顶）。深苔绿底 + 苔藓斑 + 纸纹 multiply。
    // 不放石板格线——在等轴俯视下格线会读成悬空的玻璃板；纯苔藓面才像压在墙顶的纸盖。
    // 纯 canvas 生成，复用纸艺配色，和岛上其它纸片同一套语言；不依赖外部贴图/积分。
    function makeAltarRoofTexture(THREE) {
      const S = 256;
      const c = document.createElement('canvas');
      c.width = c.height = S;
      const g = c.getContext('2d');
      const r = paperRand(113);
      // 苔绿底（和纸艺地面 #7d8a5e 同族，稍暗一档压住墙顶）
      g.fillStyle = '#5d6b3f';
      g.fillRect(0, 0, S, S);
      // 苔藓斑：不规则椭圆团，深浅绿叠压，边缘更密（像长满苔的石盖）
      const moss = ['#4e5c36', '#5d6b3f', '#6d7a48', '#7d8a5e', '#8a9668'];
      for (let i = 0; i < 140; i += 1) {
        const edge = r() < 0.6;
        const x = edge ? (r() < 0.5 ? r() * S * 0.28 : S - r() * S * 0.28) : r() * S;
        const y = edge ? (r() < 0.5 ? r() * S * 0.28 : S - r() * S * 0.28) : r() * S;
        const rad = 6 + r() * 24;
        g.fillStyle = moss[Math.floor(r() * moss.length)];
        g.globalAlpha = 0.3 + r() * 0.5;
        g.beginPath();
        g.ellipse(x, y, rad, rad * (0.55 + r() * 0.5), r() * Math.PI, 0, Math.PI * 2);
        g.fill();
      }
      g.globalAlpha = 1;
      // 纸纹 multiply
      const sheet = makePaperSheet(256, 47);
      g.globalCompositeOperation = 'multiply';
      g.globalAlpha = 0.36;
      g.drawImage(sheet, 0, 0);
      g.globalCompositeOperation = 'source-over';
      g.globalAlpha = 1;
      // 裁边深线 + 受光浅边（暖褐，和纸片切口一致）
      g.strokeStyle = PAPER.ink;
      g.lineWidth = PAPER.edgePx * 0.6;
      g.strokeRect(3, 3, S - 6, S - 6);
      g.strokeStyle = PAPER.lit;
      g.lineWidth = 2;
      g.strokeRect(7, 7, S - 14, S - 14);
      const tex = new THREE.CanvasTexture(c);
      tex.colorSpace = THREE.SRGBColorSpace;
      return tex;
    }

    // 祭坛墙面：把带透明边的立牌插画合成到不透明纸艺石墙上。透明区露出石墙，
    // 于是四角实心、中央拱龛——贴在封闭盒体上角上无缝，成为一整座建筑而非散开的板子。
    function makeAltarWallTexture(THREE, src, seed) {
      const S = 512;
      const c = document.createElement('canvas');
      c.width = c.height = S;
      const g = c.getContext('2d');
      const r = paperRand(seed);

      // 不透明暖灰石墙底（纸艺石色）
      g.fillStyle = '#c5c3b2';
      g.fillRect(0, 0, S, S);
      // 错缝石砖线
      g.strokeStyle = 'rgba(93,86,70,0.28)';
      g.lineWidth = 3;
      const rows = 5;
      for (let ry = 1; ry < rows; ry += 1) {
        const y = (ry / rows) * S;
        g.beginPath(); g.moveTo(0, y); g.lineTo(S, y); g.stroke();
      }
      for (let ry = 0; ry < rows; ry += 1) {
        const y0 = (ry / rows) * S;
        const y1 = ((ry + 1) / rows) * S;
        const offset = (ry % 2) * (S / 4);
        for (let k = 0; k <= 4; k += 1) {
          const x = offset + (k / 4) * S;
          if (x <= 0 || x >= S) continue;
          g.beginPath(); g.moveTo(x, y0); g.lineTo(x, y1); g.stroke();
        }
      }
      // 石缝苔藓斑
      const moss = ['#7d8a5e', '#6d7a48', '#8a9668'];
      for (let i = 0; i < 40; i += 1) {
        g.fillStyle = moss[Math.floor(r() * moss.length)];
        g.globalAlpha = 0.18 + r() * 0.24;
        g.beginPath();
        g.ellipse(r() * S, r() * S, 4 + r() * 14, 3 + r() * 9, r() * Math.PI, 0, Math.PI * 2);
        g.fill();
      }
      g.globalAlpha = 1;

      // 立牌画面盖在石墙上（透明区露出石墙 → 角上实心、中央拱龛）。
      // 放大到超出画布、四周溢出被裁——让拱龛立面铺满整面成为建筑本体，
      // 而不是方盒上贴一张缩略画；原图顶部的草顶/底部草皮被顶盖与地基取代。
      if (src) {
        const iw = src.naturalWidth || src.width || S;
        const ih = src.naturalHeight || src.height || S;
        const fit = Math.min(S / iw, S / ih) * 1.5;
        const dw = iw * fit; const dh = ih * fit;
        g.drawImage(src, (S - dw) / 2, (S - dh) / 2, dw, dh);
      }

      // 纸纹 multiply + 暖褐裁边（和岛上其它纸片同一套语言）
      const sheet = makePaperSheet(256, seed + 11);
      g.globalCompositeOperation = 'multiply';
      g.globalAlpha = 0.28;
      g.drawImage(sheet, 0, 0, S, S);
      g.globalCompositeOperation = 'source-over';
      g.globalAlpha = 1;
      g.strokeStyle = PAPER.ink;
      g.lineWidth = PAPER.edgePx * 0.5;
      g.strokeRect(3, 3, S - 6, S - 6);
      g.strokeStyle = PAPER.lit;
      g.lineWidth = 2;
      g.strokeRect(7, 7, S - 14, S - 14);
      const tex = new THREE.CanvasTexture(c);
      tex.colorSpace = THREE.SRGBColorSpace;
      return tex;
    }

  // 把一张透明立牌贴图加工成纸片正/背两面 canvas：
  //   - 正面：纸纹 multiply（保留 alpha）+ 切口深线 + 受光侧浅边 + 底部接触暗化
  //   - 背面：牛皮纸色填充 + 纸纹，裁成同一个轮廓
  function makePaperCardFaces(src, sheet, grid = 1) {
    const w = src.naturalWidth || src.width || 1;
    const h = src.naturalHeight || src.height || 1;
    const front = document.createElement('canvas');
    front.width = w; front.height = h;
    const f = front.getContext('2d');
    f.drawImage(src, 0, 0, w, h);

    // 采样不透明区域平均色，切边与背面都从它派生（kit 的 edgeColorFor）
    const px = f.getImageData(0, 0, w, h).data;
    let sr = 0; let sg = 0; let sb = 0; let sn = 0;
    const step = Math.max(1, Math.floor((w * h) / 4096));
    for (let i = 0; i < w * h; i += step) {
      if (px[i * 4 + 3] > 128) { sr += px[i * 4]; sg += px[i * 4 + 1]; sb += px[i * 4 + 2]; sn += 1; }
    }
    const avg = sn ? [Math.round(sr / sn), Math.round(sg / sn), Math.round(sb / sn)] : [190, 180, 150];
    const lum = (0.2126 * avg[0] + 0.7152 * avg[1] + 0.0722 * avg[2]) / 255;
    const darkEdge = lum < 0.42
      ? `rgb(${avg.map((v) => Math.round(v * 0.5)).join(',')})`
      : PAPER.ink;

    // 纸纹 multiply（保留精确 alpha）
    const alphaSnap = document.createElement('canvas');
    alphaSnap.width = w; alphaSnap.height = h;
    alphaSnap.getContext('2d').drawImage(front, 0, 0);
    const pat = f.createPattern(sheet, 'repeat');
    if (pat) {
      f.globalCompositeOperation = 'multiply';
      f.globalAlpha = 0.42;
      f.fillStyle = pat;
      f.fillRect(0, 0, w, h);
      f.globalCompositeOperation = 'destination-in';
      f.globalAlpha = 1;
      f.drawImage(alphaSnap, 0, 0);
    }

    // 切口：silhouette 深线 + 受光侧浅边（kit 的 imageCard rim 逻辑）
    const dpx = PAPER.edgePx;
    const [lx, ly] = PAPER.lightDir;
    const ln = Math.hypot(lx, ly) || 1;
    const blank = () => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
    const sil = blank(); sil.getContext('2d').drawImage(front, 0, 0);
    const inner = blank(); const ix = inner.getContext('2d');
    ix.drawImage(sil, 0, 0);
    ix.globalCompositeOperation = 'destination-in';
    for (let i = 0; i < 12; i += 1) {
      ix.drawImage(sil, Math.cos(i / 12 * Math.PI * 2) * dpx, Math.sin(i / 12 * Math.PI * 2) * dpx);
    }
    const band = (cut, color) => {
      const c = blank(); const x = c.getContext('2d');
      cut(x);
      x.globalCompositeOperation = 'source-in';
      x.fillStyle = color;
      x.fillRect(0, 0, w, h);
      return c;
    };
    const litBand = band((x) => {
      x.drawImage(inner, 0, 0);
      x.globalCompositeOperation = 'destination-out';
      x.drawImage(inner, -lx / ln * dpx * 1.6, ly / ln * dpx * 1.6);
    }, PAPER.lit);
    const darkBand = band((x) => {
      x.drawImage(sil, 0, 0);
      x.globalCompositeOperation = 'destination-out';
      x.drawImage(inner, 0, 0);
    }, darkEdge);
    f.save();
    f.globalCompositeOperation = 'source-atop';
    f.globalAlpha = 0.42; f.drawImage(litBand, 0, 0);
    f.globalAlpha = 0.88; f.drawImage(darkBand, 0, 0);
    f.restore();

    // 底部接触暗化：纸片底边压进纸面。精灵表（grid=4）按每格底部各自处理。
    f.save();
    f.globalCompositeOperation = 'source-atop';
    const cellH = h / grid;
    for (let row = 0; row < grid; row += 1) {
      const y0 = row * cellH;
      const gr = f.createLinearGradient(0, y0 + cellH, 0, y0 + cellH * 0.78);
      gr.addColorStop(0, `rgba(${paperRGB(PAPER.contact).join(',')},0.30)`);
      gr.addColorStop(1, `rgba(${paperRGB(PAPER.contact).join(',')},0)`);
      f.fillStyle = gr;
      f.fillRect(0, y0 + cellH * 0.76, w, cellH * 0.24);
    }
    f.restore();

    // 背面：牛皮纸色 + 纸纹，裁成同一轮廓
    const back = blank(); const b = back.getContext('2d');
    b.fillStyle = PAPER.kraft;
    b.fillRect(0, 0, w, h);
    if (pat) {
      const bpat = b.createPattern(sheet, 'repeat');
      b.globalAlpha = 0.5; b.fillStyle = bpat; b.fillRect(0, 0, w, h); b.globalAlpha = 1;
    }
    b.globalCompositeOperation = 'destination-in';
    b.drawImage(front, 0, 0);
    b.globalCompositeOperation = 'source-over';
    // 背面也加切边深线（用 darkBand 的 silhouette 差集，方向无所谓）
    b.save();
    b.globalCompositeOperation = 'source-atop';
    b.globalAlpha = 0.7; b.drawImage(darkBand, 0, 0);
    b.restore();

    return { front, back, avg, darkEdge };
  }

  // 地形高度场：主岛顶面起伏的唯一真源。
  // 顶面网格、物件落位、影子、指示圈全部读同一个函数，因此物件永远不会悬空或陷地。
  //
  // 形态参考：
  //   - 缓丘：两处低幅隆起，让草面不再是绝对平面；
  //   - 边缘浅湾：贴岛缘的碗状凹陷，湾底低于地面，能从边缘看进内部结构。
  // 浅湾中心落在岛缘之外（x/z > 24），因此水面会被岸线裁开，从岛缘能看进湾内。
  // baseY：湾心湾底高度；waterY：静水面高度（低于地坪，能看出深度）。
  const BAY = Object.freeze({
    x: 8.3, z: 8.7, rx: 6.7, rz: 5.0, depth: 2.1, baseY: -1.55, waterY: -0.62,
  });
  const MOUND_A = Object.freeze({ x: -10.5, z: -8.0, r: 19, h: 3.8 });
  const MOUND_B = Object.freeze({ x: 11.5, z: -12.0, r: 14, h: 2.9 });
  // 小土包：在空地上再点几处微起伏（半径小、高度低），只做“稍微一点起伏”。
  const KNOLLS = Object.freeze([
    { x: -15.5, z: 7.5, r: 6.5, h: 1.2 },
    { x: 2.5, z: -15.5, r: 7.5, h: 1.1 },
    { x: -4.5, z: 13.5, r: 5.5, h: 0.9 },
    { x: -19.5, z: -3.5, r: 5.0, h: 1.0 },
    { x: 4.5, z: 11.5, r: 5.5, h: 0.8 },
    { x: 14.0, z: -4.0, r: 5.0, h: 0.7 },
  ]);

  function terrainHeight(wx, wz) {
    // 缓丘：钟形隆起。
    const mound = (m) => {
      const d = Math.hypot(wx - m.x, wz - m.z);
      if (d >= m.r) return 0;
      const t = 1 - d / m.r;
      return m.h * t * t * (3 - 2 * t);
    };
    let h = mound(MOUND_A) + mound(MOUND_B);
    // 小土包：只抬一点点，破掉大平面的死板，不做成台阶。
    for (const k of KNOLLS) {
      const d = Math.hypot(wx - k.x, wz - k.z);
      if (d < k.r) {
        const t = 1 - d / k.r;
        h += k.h * t * t * (3 - 2 * t);
      }
    }
    // 缓波：让草面整体有轻微起伏，而不是两块孤立的包。
    h += Math.sin(wx * 0.19 + 1.1) * Math.cos(wz * 0.16 - 0.4) * 0.9;
    // 岛缘浅湾：碗状凹陷，中心最低。
    const dx = (wx - BAY.x) / BAY.rx;
    const dz = (wz - BAY.z) / BAY.rz;
    const d = Math.hypot(dx, dz);
    if (d < 1) {
      const t = 1 - d;
      h -= BAY.depth * t * t * (3 - 2 * t);
    }
    return h;
  }

  // 浅湾在岛缘，被裁切出的开口半宽（用于让水体外缘与地形断开）。
  function bayMask(wx, wz) {
    const dx = (wx - BAY.x) / BAY.rx;
    const dz = (wz - BAY.z) / BAY.rz;
    return Math.hypot(dx, dz);
  }

  // 确定性伪随机：让草斑与草叶分布自然且每次构建一致。
  function mulberry32(seed) {
    let a = seed >>> 0;
    return () => {
      a += 0x6d2b79f5;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  // 平铺草贴图：扩地拼块与边缘用。取自原大陆「卡牌大陆」春季草色（meadowPalettes.spring）。
  function createGrassTexture(THREE) {
    const c = document.createElement('canvas');
    c.width = 512;
    c.height = 512;
    const g = c.getContext('2d');
    const rand = mulberry32(20260411);
    g.fillStyle = '#83854e';
    g.fillRect(0, 0, 512, 512);
    const palette = ['#8f9157', '#7c8049', '#969762', '#848a52', '#767a45'];
    for (let i = 0; i < 520; i += 1) {
      const x = rand() * 512;
      const y = rand() * 512;
      const r = 18 + rand() * 78;
      g.fillStyle = palette[i % palette.length];
      g.globalAlpha = 0.16 + rand() * 0.2;
      g.beginPath();
      g.ellipse(x, y, r, r * 0.62, rand() * 2.2, 0, Math.PI * 2);
      g.fill();
    }
    // 草叶 flecks，对应原大陆草面的短笔触。
    g.globalAlpha = 0.30;
    g.strokeStyle = '#6e865d';
    g.lineWidth = 1.5;
    g.lineCap = 'round';
    for (let i = 0; i < 620; i += 1) {
      const x = rand() * 512;
      const y = rand() * 512;
      const a = rand() * Math.PI * 2;
      g.beginPath();
      g.moveTo(x, y);
      g.lineTo(x + Math.cos(a) * 5.5, y + Math.sin(a) * 5.5);
      g.stroke();
    }
    g.globalAlpha = 0.16;
    g.strokeStyle = '#bec38b';
    for (let i = 0; i < 260; i += 1) {
      const x = rand() * 512;
      const y = rand() * 512;
      g.beginPath();
      g.moveTo(x, y);
      g.lineTo(x + 3.5, y - 1.5);
      g.stroke();
    }
    g.globalAlpha = 1;
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    return tex;
  }

  function createPaperGrassTexture(THREE) {
    const S = 512;
    const c = document.createElement('canvas');
    c.width = S;
    c.height = S;
    const g = c.getContext('2d');
    const pr = paperRand(20261217);
    g.fillStyle = '#7d8a5e';
    g.fillRect(0, 0, S, S);
    const palette = ['#6c7648', '#5c663c', '#737c50', '#86936b', '#7a875c'];
    for (let i = 0; i < 42; i += 1) {
      const cx = pr() * S;
      const cy = pr() * S;
      const rad = 14 + pr() * 26;
      const fill = palette[i % palette.length];
      const alpha = 0.14 + pr() * 0.18;
      const n = 8;
      const pts = [];
      for (let k = 0; k < n; k += 1) {
        const ang = (k / n) * Math.PI * 2;
        const rr = rad * (0.68 + pr() * 0.5);
        pts.push([Math.cos(ang) * rr, Math.sin(ang) * rr * 0.72]);
      }
      for (const ox of [-S, 0, S]) {
        for (const oy of [-S, 0, S]) {
          if (cx + ox < -rad * 2 || cx + ox > S + rad * 2 || cy + oy < -rad * 2 || cy + oy > S + rad * 2) continue;
          g.beginPath();
          g.moveTo(cx + ox + pts[0][0], cy + oy + pts[0][1]);
          for (let k = 1; k < n; k += 1) g.lineTo(cx + ox + pts[k][0], cy + oy + pts[k][1]);
          g.closePath();
          g.globalAlpha = alpha;
          g.fillStyle = fill;
          g.fill();
        }
      }
    }
    g.globalAlpha = 0.24;
    g.strokeStyle = '#5f6f46';
    g.lineWidth = 1.4;
    g.lineCap = 'round';
    for (let i = 0; i < 360; i += 1) {
      const x = pr() * S;
      const y = pr() * S;
      const a = pr() * Math.PI * 2;
      g.beginPath();
      g.moveTo(x, y);
      g.lineTo(x + Math.cos(a) * 5, y + Math.sin(a) * 5);
      g.stroke();
    }
    g.globalAlpha = 1;
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    return tex;
  }

  function applyAnalyticalNormals(geo, originX, originZ, skipAt = null) {
    const pos = geo.attributes.position;
    const norm = geo.attributes.normal;
    if (!pos || !norm) return;
    const eps = 0.25;
    for (let i = 0; i < pos.count; i += 1) {
      const lx = pos.getX(i);
      const lz = -pos.getY(i);
      if (skipAt && skipAt(lx, lz)) continue;
      const wx = originX + lx;
      const wz = originZ + lz;
      const hL = terrainHeight(wx - eps, wz);
      const hR = terrainHeight(wx + eps, wz);
      const hD = terrainHeight(wx, wz - eps);
      const hU = terrainHeight(wx, wz + eps);
      const nx = hL - hR;
      const ny = 2 * eps;
      const nz = hD - hU;
      const len = Math.hypot(nx, ny, nz) || 1;
      // PlaneGeometry rotated -PI/2 around X maps local (x, y, z) -> world (x, z, -y)
      norm.setXYZ(i, nx / len, -nz / len, ny / len);
    }
    norm.needsUpdate = true;
  }

  // 整岛顶面贴图：3×3 每格微色差 + 蜿蜒土路 + 角落浅滩。
  // 画布坐标与世界坐标一一对应：x_canvas = (worldX + 24) / 48 * W，y_canvas = (worldZ + 24) / 48 * H。
  function createIslandTopTexture(THREE) {
    const SIZE = 1024;
    const c = document.createElement('canvas');
    c.width = SIZE;
    c.height = SIZE;
    const g = c.getContext('2d');
    const rand = mulberry32(20260412);
    const toPx = (wx) => ((wx + 24) / 48) * SIZE;

    // 纸艺模式按目标锚点改深绿主色（暗调舞台 + 深绿纸面 + 米白纸边）；旧模式保持原大陆春绿。
    g.fillStyle = PAPER_MODE ? '#7d8a5e' : '#83854e';
    g.fillRect(0, 0, SIZE, SIZE);

    // 3×3 每格轻微色差，对应原大陆方格地块之间的印子。
    for (let iz = 0; iz < 3; iz += 1) {
      for (let ix = 0; ix < 3; ix += 1) {
        const tones = PAPER_MODE
          ? ['#86936b', '#7a875c', '#8e9b74', '#7d8a5e', '#707d54']
          : ['#8a8c55', '#7c8049', '#909363', '#858a52', '#777b46'];
        g.fillStyle = tones[(iz * 3 + ix) % tones.length];
        g.globalAlpha = 0.3;
        g.fillRect(
          toPx(-24 + ix * 16) - 1, toPx(-24 + iz * 16) - 1,
          (16 / 48) * SIZE + 2, (16 / 48) * SIZE + 2
        );
      }
    }
    g.globalAlpha = 1;

    // 大块柔和草斑：纸艺模式压深成苔绿，暗调下读得出层次；旧模式保持原色。
    const palette = PAPER_MODE
      ? ['#6c7648', '#5c663c', '#737c50', '#636d42']
      : ['#8f9157', '#767a45', '#969762', '#848a52'];
    if (PAPER_MODE) {
      // 纸片苔藓：剪成不规则硬边的纸片，右下压一道落影。
      // 参考图顶面是一张张剪好的纸拼贴，不是喷枪式的模糊色斑。
      const pr = paperRand(83);
      const chip = (cx, cz, rad, fill, alpha) => {
        const n = 9;
        const pts = [];
        for (let k = 0; k < n; k += 1) {
          const ang = (k / n) * Math.PI * 2;
          const rr = rad * (0.66 + pr() * 0.54);
          pts.push([cx + Math.cos(ang) * rr, cz + Math.sin(ang) * rr * 0.7]);
        }
        const path = (dx, dz) => {
          g.beginPath();
          g.moveTo(toPx(pts[0][0] + dx), toPx(pts[0][1] + dz));
          for (let k = 1; k < n; k += 1) g.lineTo(toPx(pts[k][0] + dx), toPx(pts[k][1] + dz));
          g.closePath();
        };
        g.globalAlpha = Math.min(0.55, alpha * 0.6);
        g.fillStyle = '#31381f';
        path(0.11, 0.17); g.fill();
        g.globalAlpha = alpha;
        g.fillStyle = fill;
        path(0, 0); g.fill();
        g.globalAlpha = alpha * 0.45;
        g.strokeStyle = '#cdd7a5';
        g.lineWidth = Math.max(1, (0.05 / 48) * SIZE);
        path(0, 0); g.stroke();
      };
      for (let i = 0; i < 80; i += 1) {
        chip(pr() * 48 - 24, pr() * 48 - 24, 0.5 + pr() * 1.4, palette[i % palette.length], 0.12 + pr() * 0.2);
      }
      g.globalAlpha = 1;
    } else {
      for (let i = 0; i < 460; i += 1) {
        const wx = rand() * 48 - 24;
        const wz = rand() * 48 - 24;
        const r = 1.4 + rand() * 6.4;
        g.fillStyle = palette[i % palette.length];
        g.globalAlpha = 0.14 + rand() * 0.2;
        g.beginPath();
        g.ellipse(toPx(wx), toPx(wz), (r / 48) * SIZE, (r * 0.62 / 48) * SIZE, rand() * 2.2, 0, Math.PI * 2);
        g.fill();
      }
    }

    // 草叶 flecks：用真随机打散，避免可见的重复人字纹。
    g.globalAlpha = 0.26;
    g.strokeStyle = '#6e865d';
    g.lineWidth = 2.2;
    g.lineCap = 'round';
    for (let i = 0; i < 1700; i += 1) {
      const wx = rand() * 48 - 24;
      const wz = rand() * 48 - 24;
      const a = rand() * Math.PI * 2;
      const len = 0.45 + rand() * 0.7;
      g.beginPath();
      g.moveTo(toPx(wx), toPx(wz));
      g.lineTo(toPx(wx + Math.cos(a) * len), toPx(wz + Math.sin(a) * len));
      g.stroke();
    }
    g.globalAlpha = 0.12;
    g.strokeStyle = '#bec38b';
    for (let i = 0; i < 700; i += 1) {
      const wx = rand() * 48 - 24;
      const wz = rand() * 48 - 24;
      g.beginPath();
      g.moveTo(toPx(wx), toPx(wz));
      g.lineTo(toPx(wx + 0.32), toPx(wz - 0.15));
      g.stroke();
    }
    g.globalAlpha = 1;

    // 蜿蜒土路，对应原大陆草面上那条 tan 色 trail。
    const trail = [
      [-23.5, -1.5], [-15.5, -5.5], [-6.5, -3.2], [2.5, 1.8],
      [9.5, 5.6], [16.5, 7.4], [23.5, 9.2],
    ];
    const drawTrail = (width, color, alpha) => {
      g.globalAlpha = alpha;
      g.strokeStyle = color;
      g.lineWidth = width;
      g.lineCap = 'round';
      g.lineJoin = 'round';
      g.beginPath();
      g.moveTo(toPx(trail[0][0]), toPx(trail[0][1]));
      for (let i = 1; i < trail.length - 1; i += 1) {
        const mx = (trail[i][0] + trail[i + 1][0]) / 2;
        const mz = (trail[i][1] + trail[i + 1][1]) / 2;
        g.quadraticCurveTo(toPx(trail[i][0]), toPx(trail[i][1]), toPx(mx), toPx(mz));
      }
      g.lineTo(toPx(trail[trail.length - 1][0]), toPx(trail[trail.length - 1][1]));
      g.stroke();
    };
    // 蜿蜒土路：纸艺模式下是一条裁好的奶油纸带（有落影、有纸口），不是画上去的色线。
    if (PAPER_MODE) {
      drawTrail(2.6, '#7c7048', 0.4);
      drawTrail(2.1, '#dcc9a0', 0.95);
      drawTrail(1.35, '#ecdcb6', 0.92);
    } else {
      drawTrail(2.0, '#b9a877', 0.55);
      drawTrail(1.35, '#d4c18e', 0.92);
    }

    // 纸沿：主岛外缘的奶油纸口改为由 baseCliffGroup 仅在暴露外缘绘制，避免与扩展大陆接壤时留下内侧白线。
    if (PAPER_MODE && false) {
      const rimW = (0.62 / 48) * SIZE;
      const rp = paperRand(61);
      g.globalAlpha = 0.92;
      g.strokeStyle = '#d9cdaf';
      g.lineWidth = rimW;
      g.strokeRect(rimW / 2, rimW / 2, SIZE - rimW, SIZE - rimW);
      g.fillStyle = '#d9cdaf';
      for (let i = 0; i < 900; i += 1) {
        const along = rp() * SIZE;
        const side = Math.floor(rp() * 4);
        const depth = rimW * (0.55 + rp() * 0.7);
        const x = side === 2 ? depth : side === 3 ? SIZE - depth : along;
        const y = side === 0 ? depth : side === 1 ? SIZE - depth : along;
        g.fillRect(x, y, 2 + rp() * 5, 2 + rp() * 5);
      }
      // 纸口内侧一道很淡的落影，纸才像贴在岛面上而不是印上去的。
      g.globalAlpha = 0.14;
      g.strokeStyle = '#5e5136';
      g.lineWidth = 2;
      g.strokeRect(rimW * 1.2, rimW * 1.2, SIZE - rimW * 2.4, SIZE - rimW * 2.4);
      g.globalAlpha = 1;
    }

    // 浅湾：参考图里那处被切开的坑 —— 坑壁是牛皮纸，坑口一圈奶油纸边 + 一道缝线。
    if (PAPER_MODE) {
      const cx = toPx(BAY.x);
      const cy = toPx(BAY.z);
      const rx = (BAY.rx / 48) * SIZE;
      const rz = (BAY.rz / 48) * SIZE;
      g.save();
      g.beginPath();
      g.ellipse(cx, cy, rx * 1.02, rz * 1.02, 0, 0, Math.PI * 2);
      g.clip();
      g.fillStyle = '#c7c0af';
      g.fillRect(0, 0, SIZE, SIZE);
      const br = paperRand(31);
      for (let i = 0; i < 1200; i += 1) {
        g.fillStyle = br() < 0.5 ? 'rgba(255,250,238,0.12)' : 'rgba(120,108,86,0.10)';
        g.fillRect(cx - rx + br() * rx * 2, cy - rz + br() * rz * 2, 1 + br() * 3, 1 + br() * 2);
      }
      const ig = g.createRadialGradient(cx, cy, rz * 0.2, cx, cy, rx);
      ig.addColorStop(0, 'rgba(60,52,38,0)');
      ig.addColorStop(0.72, 'rgba(60,52,38,0.06)');
      ig.addColorStop(1, 'rgba(60,52,38,0.3)');
      g.fillStyle = ig; g.fillRect(0, 0, SIZE, SIZE);
      g.restore();
      // 坑口：奶油纸边 + 缝线。
      g.strokeStyle = '#e2d7bd';
      g.lineWidth = (0.42 / 48) * SIZE;
      g.beginPath();
      g.ellipse(cx, cy, rx * 1.02, rz * 1.02, 0, 0, Math.PI * 2);
      g.stroke();
      g.strokeStyle = 'rgba(74,64,46,0.45)';
      g.lineWidth = (0.07 / 48) * SIZE;
      g.setLineDash([(0.18 / 48) * SIZE, (0.16 / 48) * SIZE]);
      g.beginPath();
      g.ellipse(cx, cy, rx * 1.08, rz * 1.08, 0, 0, Math.PI * 2);
      g.stroke();
      g.setLineDash([]);
    }

    // 高度场明暗：坡面高处提亮、低处压暗，让几何起伏在俯视下也能读出来。
    // 必须与顶面网格共用 terrainHeight，否则明暗与真实起伏错位。
    const STEP = 8;
    for (let gy = 0; gy < SIZE; gy += STEP) {
      for (let gx = 0; gx < SIZE; gx += STEP) {
        const wx = (gx / SIZE) * 48 - 24;
        const wz = (gy / SIZE) * 48 - 24;
        const h = terrainHeight(wx, wz);
        const hx = terrainHeight(wx + 0.6, wz) - terrainHeight(wx - 0.6, wz);
        const hz = terrainHeight(wx, wz + 0.6) - terrainHeight(wx, wz - 0.6);
        const shade = Math.max(-1, Math.min(1, (-hx * 0.7 - hz * 0.5) * 0.55));
        g.fillStyle = shade > 0 ? '#fff3c4' : '#303820';
        g.globalAlpha = Math.abs(shade) * 0.18 + Math.max(0, Math.min(0.06, h * 0.02));
        g.fillRect(gx, gy, STEP, STEP);
      }
    }
    g.globalAlpha = 1;

    // 浅湾沙岸：贴图坐标与 BAY 常量同源（顶面绕 X 轴 -90°，v 轴对应世界 -z，
    // 故画布 y 与世界 z 同步、画布 x 与世界 x 同步）。
    g.globalAlpha = 0.62;
    g.fillStyle = '#979268';
    g.beginPath();
    g.ellipse(toPx(BAY.x), toPx(BAY.z), (BAY.rx * 1.0 / 48) * SIZE, (BAY.rz * 1.0 / 48) * SIZE, 0.32, 0, Math.PI * 2);
    g.fill();
    g.globalAlpha = 1;

    // 纸艺：整张地面纸纤维 multiply 进去（保留不透明），让草面读起来是"印在纸上"而非 CG 平面。
    if (PAPER_MODE) {
      const sheet = makePaperSheet(256, 23);
      const pat = g.createPattern(sheet, 'repeat');
      if (pat) {
        g.globalCompositeOperation = 'multiply';
        g.globalAlpha = 0.24;
        g.fillStyle = pat;
        g.fillRect(0, 0, SIZE, SIZE);
        g.globalCompositeOperation = 'source-over';
        g.globalAlpha = 1;
      }
    }

    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = THREE.ClampToEdgeWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
    return tex;
  }

  // 断面层：对应原大陆 landscape.js 的 soilBands 结构 —— 半径逐层内收、竖直波浪层界。
  // 配色取自原大陆「卡牌大陆」实拍色值：草皮下一条深色根土带，其下是暖褐分层，最深为暗岩基。
  const CLIFF_LAYERS = [
    { radius: 1, drop: 0, color: 0x3f4224 },
    { radius: 0.998, drop: 0.07, color: 0x58432d },
    { radius: 0.99, drop: 0.24, color: 0x775d42 },
    { radius: 0.97, drop: 0.43, color: 0x765c46 },
    { radius: 0.94, drop: 0.62, color: 0x5a4c3a },
    { radius: 0.9, drop: 0.81, color: 0x5d503d },
    { radius: 0.836, drop: 1, color: 0x3b3a2e },
  ];

  // 断面几何：方形顶面向下逐层内收，层界带波浪起伏。
  // 参数严格对齐原大陆 landscape.js 的 squareDepthMarkup / soilBands：
  //   - 每层沿径向朝岛心内缩固定距离（inset = min(dist, K) * (1 - radius)），因此每层等宽内收；
  //   - 竖直位置 = -厚度 * drop + grain * sin(...) * drop，形成波浪层界；
  //   - 顶缘为草皮薄沿（radius 1、drop 0），底缘最深。
  function createCliffGeometry(THREE, bands, halfSize, depth) {
    const PER_SIDE = 26;
    const count = PER_SIDE * 4;
    const corners = [
      [-halfSize, -halfSize], [halfSize, -halfSize], [halfSize, halfSize], [-halfSize, halfSize],
    ];
    // 沿方形周长取点，并记录归一化周长参数用于波浪。
    const base = [];
    for (let side = 0; side < 4; side += 1) {
      const a = corners[side];
      const b = corners[(side + 1) % 4];
      for (let i = 0; i < PER_SIDE; i += 1) {
        const t = i / PER_SIDE;
        base.push({
          x: a[0] + (b[0] - a[0]) * t,
          z: a[1] + (b[1] - a[1]) * t,
          t: (side + t) / 4,
        });
      }
    }
    const K = 20;
    const rings = bands.map((band) => base.map((p) => {
      const dist = Math.hypot(p.x, p.z);
      // 内缩：与原大陆一致 —— 沿径向朝岛心缩 min(dist, K) * (1 - radius) 的固定距离。
      const inset = Math.min(dist, K) * (1 - band.radius);
      const x = p.x - (p.x / (dist || 1)) * inset;
      const z = p.z - (p.z / (dist || 1)) * inset;
      // 波浪层界：沿周长的多频正弦，幅度对齐原大陆 squareDepthMarkup 的 grain 量级。
      const grain = (
        Math.sin(p.t * Math.PI * 2 * 3 + 0.7) * 0.95
        + Math.sin(p.t * Math.PI * 2 * 7 + 2.1) * 0.55
        + Math.sin(p.t * Math.PI * 2 * 13 + 4.3) * 0.28
      ) * band.drop;
      // 顶缘贴合高度场：边缘地势起伏时，断面上沿随之抬落，避免与草面裂开。
      const base = band.drop === 0 ? terrainHeight(p.x, p.z) : 0;
      return { x, z, y: base - depth * band.drop + grain };
    }));

    const positions = [];
    const colors = [];
    const indices = [];
    // 顶点色属性按线性空间解释，需把 sRGB 色值转换后再写入，否则整体偏亮发白。
    const tint = (color, shade) => {
      const r = Math.max(0, Math.min(255, ((color >> 16) & 255) + shade)) / 255;
      const g = Math.max(0, Math.min(255, ((color >> 8) & 255) + shade)) / 255;
      const b = Math.max(0, Math.min(255, (color & 255) + shade)) / 255;
      return [srgbToLinear(r), srgbToLinear(g), srgbToLinear(b)];
    };
    // 每层独立成条带：条带内共享顶点（法线平滑，不碎成锡箔），
    // 条带之间顶点重复（层界色差保持清晰）。
    for (let band = 0; band < bands.length - 1; band += 1) {
      const upper = rings[band];
      const lower = rings[band + 1];
      const rgb = tint(bands[band].color, 0);
      const start = positions.length / 3;
      for (const v of upper) {
        positions.push(v.x, v.y, v.z);
        colors.push(rgb[0], rgb[1], rgb[2]);
      }
      for (const v of lower) {
        positions.push(v.x, v.y, v.z);
        colors.push(rgb[0], rgb[1], rgb[2]);
      }
      for (let i = 0; i < count; i += 1) {
        const j = (i + 1) % count;
        // 浅湾开口处不生成断面，否则土层会横穿水面挡住湾。
        if (bayMask(upper[i].x, upper[i].z) < 1.02 || bayMask(upper[j].x, upper[j].z) < 1.02) continue;
        const a = start + i;
        const b = start + j;
        const c = start + count + j;
        const d = start + count + i;
        indices.push(a, b, c, a, c, d);
      }
    }
    // 底面封口，避免从下方看穿。
    const bottom = rings[rings.length - 1];
    const capColor = tint(bands[bands.length - 1].color, -14);
    const capStart = positions.length / 3;
    for (const v of bottom) {
      positions.push(v.x, v.y, v.z);
      colors.push(capColor[0], capColor[1], capColor[2]);
    }
    positions.push(0, -depth - 1.0, 0);
    colors.push(capColor[0], capColor[1], capColor[2]);
    for (let i = 0; i < count; i += 1) {
      const j = (i + 1) % count;
      // 浅湾开口处不封底。
      if (bayMask(bottom[i].x, bottom[i].z) < 1.02 || bayMask(bottom[j].x, bottom[j].z) < 1.02) continue;
      indices.push(capStart + i, capStart + j, capStart + count);
    }

    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    geometry.setIndex(indices);
    geometry.computeVertexNormals();
    const material = new THREE.MeshStandardMaterial({
      vertexColors: true, roughness: 0.96, metalness: 0, side: THREE.DoubleSide,
    });
    const mesh = new THREE.Mesh(geometry, material);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    return mesh;
  }

  function createCliffTexture(THREE) {
    const c = document.createElement('canvas');
    c.width = 256;
    c.height = 256;
    const g = c.getContext('2d');
    const bands = [
      ['#c6aa86', 0, 0.18], ['#d9bb96', 0.18, 0.44],
      ['#bba183', 0.44, 0.72], ['#ab957c', 0.72, 1],
    ];
    for (const [color, from, to] of bands) {
      g.fillStyle = color;
      g.beginPath();
      g.moveTo(0, from * 256);
      for (let x = 0; x <= 256; x += 16) {
        g.lineTo(x, from * 256 + Math.sin(x * 0.035 + from * 13) * 3);
      }
      g.lineTo(256, to * 256 + Math.sin(256 * 0.035 + to * 13) * 3);
      for (let x = 256; x >= 0; x -= 16) {
        g.lineTo(x, to * 256 + Math.sin(x * 0.035 + to * 13) * 3);
      }
      g.closePath();
      g.fill();
    }
    g.globalAlpha = 0.12;
    for (let i = 0; i < 34; i += 1) {
      const x = (i * 61) % 256;
      const y = (i * 97) % 256;
      g.fillStyle = i % 2 ? '#fff4d8' : '#6f5338';
      g.beginPath();
      g.moveTo(x, y);
      g.lineTo(x + 18 + (i % 3) * 7, y + 4);
      g.lineTo(x + 11, y + 14 + (i % 4) * 4);
      g.closePath();
      g.fill();
    }
    g.globalAlpha = 1;
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
    return tex;
  }

  function createSoftShadowTexture(THREE) {
    const c = document.createElement('canvas');
    c.width = 256;
    c.height = 256;
    const g = c.getContext('2d');
    const grad = g.createRadialGradient(128, 128, 24, 128, 128, 124);
    grad.addColorStop(0, 'rgba(42, 34, 24, 0.36)');
    grad.addColorStop(0.65, 'rgba(42, 34, 24, 0.14)');
    grad.addColorStop(1, 'rgba(42, 34, 24, 0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, 256, 256);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  function setPlaneUV(geometry, u0, v0, u1, v1) {
    const uv = geometry.attributes.uv;
    uv.setXY(0, u0, v1);
    uv.setXY(1, u1, v1);
    uv.setXY(2, u0, v0);
    uv.setXY(3, u1, v0);
    uv.needsUpdate = true;
  }

  function extrudedIsland(THREE, shape, depth, materials, y) {
    const geometry = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false, curveSegments: 6 });
    geometry.rotateX(Math.PI / 2);
    const mesh = new THREE.Mesh(geometry, materials);
    mesh.position.y = y;
    mesh.receiveShadow = true;
    return mesh;
  }

  // ── 切片 2：纸艺画风（按深度拆四层，不动落位真源）────────────────
  // 参考图画风是「纸艺立体盒」：同一块地形沿深度被拆成几张不同的纸，每张纸有自己的
  // 印刷色与厚度，层与层之间错台、落影、裁切墨线清晰。所以主岛按深度拆成四层
  // （纯材质分层，不是可走的台阶）：
  //   草地表面（最上，贴地形）→ 土壤表面（赭褐纸，整体内收）→ 水源表面（湾内静水纸面）
  //   → 地质层（最下，暗岩纸，带地层条纹）。
  // terrainHeight() 仍是落位/拾取真源：草地表面顶面就是地形高度，玩法零变化；
  // ?art=old 仍走旧平滑断崖，四层只在 PAPER_MODE 生效。

  const PAPER_LAYERS = Object.freeze({
    half: 24,
    perSide: 26,
    print: 0.18,      // 草纸印面在断口露出的高度
    core: 0.52,       // 草纸 + 白芯叠边总高
    outset: 0.2,      // 下层纸比草纸外伸一圈（deckle 叠边）
    base: -13.5,      // 卡纸块底（厚度对齐参考图那种厚砖感，不是薄板）
  });

  // 沿真实海岸线（方形 48）取样；outset 向外扩，wobbleScale 控制手裁抖动的强度。
  // 顶沿用 wobbleScale=0，严格贴合顶面网格的 48 方边，避免露出一道缝；
  // 往下逐渐加抖动（手裁卡纸的底口不直）。
  function paperShoreRing(outset, wobbleScale = 1) {
    const half = PAPER_LAYERS.half;
    const corners = [[-half, -half], [half, -half], [half, half], [-half, half]];
    const pts = [];
    for (let side = 0; side < 4; side += 1) {
      const a = corners[side];
      const b = corners[(side + 1) % 4];
      for (let i = 0; i < PAPER_LAYERS.perSide; i += 1) {
        const t = i / PAPER_LAYERS.perSide;
        const x = a[0] + (b[0] - a[0]) * t;
        const z = a[1] + (b[1] - a[1]) * t;
        // 手裁抖动：沿外法线极轻微起伏，幅度远小于一格，不影响端格判定。
        const dist = Math.hypot(x, z) || 1;
        const wob = (Math.sin((side + t) * Math.PI * 2 * 5 + 0.8) * 0.085
          + Math.sin((side + t) * Math.PI * 2 * 11 + 2.4) * 0.05) * wobbleScale;
        const k = Math.max(0, dist + wob + outset) / dist;
        pts.push({ x: x * k, z: z * k, t: (side + t) / 4 });
      }
    }
    return pts;
  }

  // 浅湾是一处垂直切下去的坑（对标参考图）：坑口一线之内草面直接掉到水面以下，
  // 掉得够深，顶面在坑口就成了一道近乎竖直的牛皮纸壁，水面正好落在坑里。
  // 浅湾底比水面低多少：纸艺模式切得更深，断面才看得到水线；old 模式保持原浅坑。
  const BAY_PIT_DEPTH = PAPER_MODE ? 2.2 : 1.05;

  // 草地表面高度：与顶面网格同一条规则（浅湾范围内下挖到水面之下），保证层边齐平。
  function paperSurfaceY(x, z) {
    let h = terrainHeight(x, z);
    if (bayMask(x, z) < 1) h = Math.min(h, BAY.waterY - BAY_PIT_DEPTH);
    return h;
  }

  // 主岛断面（对标 docs/artifacts/target-terrain-03.png）：
  // 整座岛是一块厚牛皮卡纸，上面糊一张印绿的草纸卡；断口只露很薄一道草纸印面 + 白芯，
  // 其余全是牛皮纸，靠顶口下方一道压线/缝线读纸感。层数就是「草纸 / 白芯 / 牛皮纸块」三层，
  // 加上湾里的水纸卡，共四张纸。
  function makeKraftTexture(THREE, tone = {}, opts = {}) {
    const light = tone.light || '#d3bb98';
    const base = tone.base || '#bd9f78';
    const floor = tone.floor || '#a0835d';
    const W = 128, H = 256;
    const c = document.createElement('canvas');
    c.width = W; c.height = H;
    const g = c.getContext('2d');
    const grd = g.createLinearGradient(0, 0, 0, H);
    grd.addColorStop(0, light);
    grd.addColorStop(0.1, base);
    grd.addColorStop(0.72, base);
    grd.addColorStop(1, floor);
    g.fillStyle = grd; g.fillRect(0, 0, W, H);
    const sheet = makePaperSheet(256, 53);
    const pat = g.createPattern(sheet, 'repeat');
    if (pat) {
      g.globalCompositeOperation = 'multiply';
      g.globalAlpha = 0.7;
      g.fillStyle = pat; g.fillRect(0, 0, W, H);
      g.globalCompositeOperation = 'source-over';
      g.globalAlpha = 1;
    }
    // 顶口暗缝：上一层纸压在自己头上，缝里是暗的（层与层就是这样被读出来的）。
    const seam = g.createLinearGradient(0, 0, 0, H * 0.2);
    seam.addColorStop(0, 'rgba(44,32,18,0.74)');
    seam.addColorStop(0.35, 'rgba(44,32,18,0.26)');
    seam.addColorStop(1, 'rgba(44,32,18,0)');
    g.fillStyle = seam; g.fillRect(0, 0, W, H * 0.2);
    // 压线/缝线：参考图在卡纸顶口下方那道虚线，只给最上面那张纸。
    if (opts.stitch !== false) {
      g.strokeStyle = 'rgba(62,50,34,0.66)';
      g.lineWidth = 5;
      g.setLineDash([10, 7]);
      g.beginPath(); g.moveTo(0, H * 0.055); g.lineTo(W, H * 0.055); g.stroke();
      g.setLineDash([]);
    }
    // 纸层横纹（很淡）。
    for (let i = 1; i <= 6; i += 1) {
      g.strokeStyle = `rgba(86,64,40,${0.04 + (i % 2) * 0.035})`;
      g.lineWidth = 1.4;
      const y = H * (0.22 + i * 0.11);
      g.beginPath(); g.moveTo(0, y); g.lineTo(W, y); g.stroke();
    }
    // 竖向裁切丝纹：手裁纸断面的短纹，要短要淡，密了会读成毛皮。
    const r = paperRand(29);
    for (let i = 0; i < 58; i += 1) {
      const x = r() * W;
      const y0 = r() * H * 0.94;
      const len = H * (0.02 + r() * 0.11);
      g.strokeStyle = r() < 0.5 ? 'rgba(255,246,226,0.16)' : 'rgba(66,48,28,0.13)';
      g.lineWidth = 1 + r() * 1.6;
      g.beginPath(); g.moveTo(x, y0); g.lineTo(x, Math.min(H, y0 + len)); g.stroke();
    }
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
    return tex;
  }

  // 草纸断口：顶口一道绿印面，往下是奶油白芯（参考图里纸被裁开后露出的芯）。
  function makeCardEdgeTexture(THREE, print, core) {
    const W = 32, H = 128;
    const c = document.createElement('canvas');
    c.width = W; c.height = H;
    const g = c.getContext('2d');
    g.fillStyle = core; g.fillRect(0, 0, W, H);
    g.fillStyle = print; g.fillRect(0, 0, W, Math.max(2, H * 0.45));
    const sheet = makePaperSheet(256, 41);
    const pat = g.createPattern(sheet, 'repeat');
    if (pat) {
      g.globalCompositeOperation = 'multiply';
      g.globalAlpha = 0.3;
      g.fillStyle = pat; g.fillRect(0, 0, W, H);
      g.globalCompositeOperation = 'source-over';
      g.globalAlpha = 1;
    }
    const shadeGrd = g.createLinearGradient(0, H * 0.8, 0, H);
    shadeGrd.addColorStop(0, 'rgba(90,78,58,0)');
    shadeGrd.addColorStop(1, 'rgba(90,78,58,0.18)');
    g.fillStyle = shadeGrd; g.fillRect(0, H * 0.8, W, H * 0.2);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
    return tex;
  }

  function buildPaperTerrain(THREE, group, tones, paper = null, isCovered = null) {
    const PK = window.PaperKit || null;
    const paperMat = (map) => (PK
      ? PK.paperMaterial({
        map, normalMap: paper?.normalMap || null, normalScale: 0.5, side: THREE.DoubleSide,
      })
      : new THREE.MeshStandardMaterial({ map, roughness: 0.94, metalness: 0, side: THREE.DoubleSide }));
    const edgeMat = paperMat(makeCardEdgeTexture(THREE, tones.grass, tones.cream));

    const surf = (p) => paperSurfaceY(p.x, p.z) + 0.012;
    const coreBot = (p) => surf(p) - PAPER_LAYERS.core;
    // 底口轻微起伏：手裁卡纸不会是一条直线。
    const baseAt = (p) => PAPER_LAYERS.base + Math.sin(p.t * Math.PI * 2 * 6 + 1.1) * 0.34;

    // 层界：一圈纸上手裁的起伏，读作一张张纸裁开后叠起来，而不是一块整料。
    const handCut = (y, amp, phase) => (p) => y
      + (Math.sin(p.t * Math.PI * 2 * 3 + phase) * 0.62
        + Math.sin(p.t * Math.PI * 2 * 7 + phase * 1.9) * 0.38) * amp;
    const cutA = handCut(-3.6, 0.4, 1.7);
    const cutB = handCut(-7.6, 0.45, 3.9);

    // 三层牛皮卡纸：上层与草纸断口齐平，中层、底层依次外伸一圈（错台 + 落影）。
    const strata = [
      { ring: paperShoreRing(0, 0), top: coreBot, bottom: cutA, tone: tones.kraft.a, stitch: true },
      { ring: paperShoreRing(0.26, 1.1), top: cutA, bottom: cutB, tone: tones.kraft.b, stitch: false },
      { ring: paperShoreRing(0.52, 1.6), top: cutB, bottom: baseAt, tone: tones.kraft.c, stitch: false },
    ];

    // 一层纸的侧壁（纸厚断面）。
    // opts.bay：'clip' 把这一层顶口切到水面（露出水线切口），'skip' 在这段完全不生成纸墙。
    const addWall = (ring, topFn, botFn, material, opts = {}) => {
      const N = ring.length;
      const pos = [], uv = [], idx = [];
      const bay = new Array(N);
      for (let i = 0; i < N; i += 1) {
        const p = ring[i];
        bay[i] = bayMask(p.x, p.z) < 1.05;
        let top = topFn(p);
        if (opts.bay === 'clip' && bay[i]) top = Math.max(top, BAY.waterY - 0.02);
        pos.push(p.x, top, p.z, p.x, botFn(p), p.z);
        // 横向沿周长重复纸纹；纵向 V=1 上沿纸口、V=0 下沿压暗。
        uv.push(p.t * 64, 1, p.t * 64, 0);
      }
      for (let i = 0; i < N; i += 1) {
        const j = (i + 1) % N;
        if (opts.bay === 'skip' && bay[i] && bay[j]) continue;
        if (isCovered && isCovered(ring[i].x, ring[i].z) && isCovered(ring[j].x, ring[j].z)) continue;
        const a = i * 2, b = j * 2, c = j * 2 + 1, d = i * 2 + 1;
        idx.push(a, d, c, a, c, b);
      }
      if (!idx.length) return;
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
      geo.setIndex(idx);
      geo.computeVertexNormals();
      const mesh = new THREE.Mesh(geo, material);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      group.add(mesh);
    };

    // 错台的裁口面：下面那张纸探出来的顶面，被光打亮的一线纸厚。
    const shelfMat = PK
      ? PK.paperMaterial({
        color: tones.kraft.lip, normalMap: paper?.normalMap || null, normalScale: 0.3, side: THREE.DoubleSide,
      })
      : new THREE.MeshStandardMaterial({ color: tones.kraft.lip, roughness: 0.95, metalness: 0, side: THREE.DoubleSide });
    const addShelf = (innerRing, outerRing, yFn) => {
      const N = innerRing.length;
      const pos = [], idx = [];
      for (let i = 0; i < N; i += 1) {
        const a = innerRing[i];
        const b = outerRing[i];
        pos.push(a.x, yFn(a), a.z, b.x, yFn(b), b.z);
      }
      for (let i = 0; i < N; i += 1) {
        const j = (i + 1) % N;
        if (isCovered && isCovered(innerRing[i].x, innerRing[i].z) && isCovered(innerRing[j].x, innerRing[j].z)) continue;
        const a = i * 2, b = j * 2, c = j * 2 + 1, d = i * 2 + 1;
        idx.push(a, b, c, a, c, d);
      }
      if (!idx.length) return;
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      geo.setIndex(idx);
      geo.computeVertexNormals();
      const mesh = new THREE.Mesh(geo, shelfMat);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      group.add(mesh);
    };

    const addExposedTopRim = (ring) => {
      if (!isCovered) {
        // 全岛无扩展时，给外圈补一道贴地奶油纸沿（与原纸沿一致）。
      }
      const N = ring.length;
      const pos = [], idx = [];
      for (let i = 0; i < N; i += 1) {
        const p = ring[i];
        const d = Math.hypot(p.x, p.z) || 1;
        const inX = p.x - (p.x / d) * 0.56;
        const inZ = p.z - (p.z / d) * 0.56;
        pos.push(p.x, surf(p) + 0.024, p.z, inX, paperSurfaceY(inX, inZ) + 0.024, inZ);
      }
      for (let i = 0; i < N; i += 1) {
        const j = (i + 1) % N;
        if (bayMask(ring[i].x, ring[i].z) < 1.05 && bayMask(ring[j].x, ring[j].z) < 1.05) continue;
        if (isCovered && isCovered(ring[i].x, ring[i].z) && isCovered(ring[j].x, ring[j].z)) continue;
        const a = i * 2, b = j * 2, c = j * 2 + 1, d = i * 2 + 1;
        idx.push(a, b, c, a, c, d);
      }
      if (!idx.length) return;
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      geo.setIndex(idx);
      geo.computeVertexNormals();
      const rimMesh = new THREE.Mesh(geo, PK
        ? PK.paperMaterial({ color: 0xd9cdaf, normalMap: paper?.normalMap || null, normalScale: 0.2, side: THREE.DoubleSide })
        : new THREE.MeshStandardMaterial({ color: 0xd9cdaf, roughness: 0.94, metalness: 0, side: THREE.DoubleSide }));
      rimMesh.receiveShadow = true;
      group.add(rimMesh);
    };

    // 草纸断口（绿印面 + 白芯），接着三层牛皮卡纸，暴露外缘补奶油纸沿。
    const baseRing = paperShoreRing(0, 0);
    addWall(baseRing, surf, coreBot, edgeMat, { bay: 'skip' });
    addExposedTopRim(baseRing);
    strata.forEach((s, i) => {
      addWall(s.ring, s.top, s.bottom, paperMat(makeKraftTexture(THREE, s.tone, { stitch: s.stitch })), { bay: i === 0 ? 'clip' : 'none' });
    });
    for (let i = 0; i < strata.length - 1; i += 1) {
      addShelf(strata[i].ring, strata[i + 1].ring, strata[i].bottom);
    }

    // 底面封口：从下方看不穿。
    {
      const ring = strata[strata.length - 1].ring;
      const N = ring.length;
      const capPos = [], capIdx = [];
      for (const p of ring) capPos.push(p.x, baseAt(p), p.z);
      capPos.push(0, PAPER_LAYERS.base, 0);
      for (let i = 0; i < N; i += 1) {
        capIdx.push(i, (i + 1) % N, N);
      }
      const capGeo = new THREE.BufferGeometry();
      capGeo.setAttribute('position', new THREE.Float32BufferAttribute(capPos, 3));
      capGeo.setIndex(capIdx);
      capGeo.computeVertexNormals();
      const cap = new THREE.Mesh(capGeo, PK
        ? PK.paperMaterial({ color: tones.kraft.c.floor, side: THREE.DoubleSide })
        : new THREE.MeshStandardMaterial({ color: tones.kraft.c.floor, side: THREE.DoubleSide }));
      cap.receiveShadow = true;
      group.add(cap);
    }
  }

  // 顶面纸艺叠层：纸纤维 + 沿真实海岸线的裁口墨线 + 纸沿内阴影（读作一张印刷草纸）。
  // 与 topFace 同形（同一高度场位移），只叠一层透明印刷层，不改草地本体。
  function buildPaperTopOverlay(THREE, group) {
    const SIZE = 48, SEG = 96;
    const geo = new THREE.PlaneGeometry(SIZE, SIZE, SEG, SEG);
    const pos = geo.attributes.position;
    for (let i = 0; i < pos.count; i += 1) {
      const wx = pos.getX(i);
      const wz = -pos.getY(i);
      let h = terrainHeight(wx, wz);
      if (bayMask(wx, wz) < 1) h = Math.min(h, BAY.waterY - BAY_PIT_DEPTH);
      pos.setZ(i, h + 0.03);
    }
    pos.needsUpdate = true;
    geo.computeVertexNormals();

    const S = 512;
    const c = document.createElement('canvas');
    c.width = S; c.height = S;
    const g = c.getContext('2d');
    // 纸纤维 + 草簇笔画：只做质感，不改变草地本体颜色。
    const r = paperRand(17);
    for (let i = 0; i < 3200; i += 1) {
      g.fillStyle = r() < 0.5 ? 'rgba(255,248,232,0.05)' : 'rgba(70,58,38,0.045)';
      g.fillRect(r() * S, r() * S, 1 + r() * 2, 1);
    }
    // 纸剪草簇：三两根硬边短笔画，像剪下来贴在纸面上的草，而不是模糊斑点。
    g.lineCap = 'round';
    for (let i = 0; i < 120; i += 1) {
      const cx = r() * S;
      const cy = r() * S;
      const dark = r() < 0.5;
      g.strokeStyle = dark ? 'rgba(74,92,52,0.4)' : 'rgba(188,202,142,0.3)';
      g.lineWidth = 1.6 + r() * 1.4;
      for (let k = 0; k < 3; k += 1) {
        const a = -Math.PI / 2 + (r() - 0.5) * 1.5;
        const len = 6 + r() * 12;
        g.beginPath();
        g.moveTo(cx + (k - 1) * 2.2, cy);
        g.lineTo(cx + (k - 1) * 2.2 + Math.cos(a) * len, cy + Math.sin(a) * len);
        g.stroke();
      }
    }
    // 纸沿不画暗边：纸厚与灯光已经给出落影，压暗会读成描边。

    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    const PK = window.PaperKit || null;
    const paperMat = PK
      ? (() => { const m = PK.paperMaterial({ map: tex }); m.transparent = true; m.depthWrite = false; return m; })()
      : null;
    const mesh = new THREE.Mesh(geo, paperMat || new THREE.MeshStandardMaterial({
      map: tex, transparent: true, roughness: 0.96, metalness: 0, depthWrite: false,
    }));
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.y = 0.012;
    mesh.receiveShadow = true;
    group.add(mesh);
  }

  // ---- 纸片植被（对标参考图）----
  // 松、阔叶、灌木、石块都是一张裁出来的纸：两种纸绿 + 卡纸棕，边口一道浅纸口，
  // 立在岛面上、带落影。和建筑/动物共用同一套立牌语言。
  const FLORA = Object.freeze({
    pineDark: '#2f4227', pineMid: '#51663c', pineLit: '#758a58',
    leafDark: '#5b7446', leafMid: '#748d57', leafLit: '#97ad72',
    goldDark: '#a67c26', goldMid: '#c9a03a', goldLit: '#e8c96a',
    mapleDark: '#b4652c', mapleMid: '#cf8437', mapleLit: '#e3a85a',
    trunk: '#6b4a31', trunkDark: '#4c3320',
    birchBark: '#e4dbc2', birchDark: '#6a5a44',
    stone: '#9c9480', stoneDark: '#78705e', stoneLit: '#bbb39c',
    moss: '#6b7f45', berry: '#b0453a', fungusRed: '#b4523f', fungusCream: '#e9dcc0',
    sedge: '#8a9a56', sedgeLit: '#a8b76d',
    edge: '#e3d8ba',
  });

  function makeFloraTexture(THREE, kind) {
    const S = 256;
    const c = document.createElement('canvas');
    c.width = S; c.height = S;
    const g = c.getContext('2d');
    const rand = paperRand(kind.charCodeAt(0) * 37 + kind.length * 11);
    const cx = S * 0.5;

    const clipFill = (path, stops) => {
      g.save();
      path(); g.clip();
      const grd = g.createLinearGradient(S * 0.12, 0, S * 0.9, S);
      stops.forEach(([at, color]) => grd.addColorStop(at, color));
      g.fillStyle = grd;
      g.fillRect(0, 0, S, S);
      g.restore();
    };
    const paperEdge = (path, alpha = 0.45) => {
      g.strokeStyle = `rgba(227,216,186,${alpha})`;
      g.lineWidth = 2.2;
      path(); g.stroke();
    };

    if (kind === 'pine' || kind === 'fir') {
      const wide = kind === 'pine' ? 0.44 : 0.34;
      const tiers = kind === 'pine' ? 4 : 5;
      const teeth = 5;
      // 树干（下半截露在枝层外）
      g.fillStyle = FLORA.trunk;
      g.beginPath();
      g.moveTo(cx - S * 0.036, S * 0.95);
      g.lineTo(cx - S * 0.018, S * 0.55);
      g.lineTo(cx + S * 0.02, S * 0.55);
      g.lineTo(cx + S * 0.04, S * 0.95);
      g.closePath(); g.fill();
      g.fillStyle = FLORA.trunkDark;
      g.fillRect(cx + S * 0.004, S * 0.56, S * 0.016, S * 0.39);
      // 枝层：自下而上叠，底边剪成锯齿
      for (let i = 0; i < tiers; i += 1) {
        const bottom = S * (0.8 - i * 0.145);
        const half = S * wide * (1 - i * 0.16);
        const top = bottom - S * 0.32;
        const path = () => {
          g.beginPath();
          g.moveTo(cx, top);
          for (let k = 0; k <= teeth; k += 1) {
            const x = cx + half - (2 * half * k) / teeth;
            const y = bottom + (k % 2 === 0 ? 0 : S * 0.055);
            g.lineTo(x, y);
          }
          g.closePath();
        };
        clipFill(path, [[0, FLORA.pineLit], [0.42, FLORA.pineMid], [1, FLORA.pineDark]]);
        paperEdge(path, 0.7);
      }
    } else if (kind === 'oak' || kind === 'oakGold' || kind === 'maple') {
      // 树干 + 分叉
      g.fillStyle = FLORA.trunk;
      g.beginPath();
      g.moveTo(cx - S * 0.05, S * 0.95);
      g.lineTo(cx - S * 0.022, S * 0.6);
      g.lineTo(cx + S * 0.026, S * 0.6);
      g.lineTo(cx + S * 0.055, S * 0.95);
      g.closePath(); g.fill();
      g.fillStyle = FLORA.trunkDark;
      g.fillRect(cx + S * 0.008, S * 0.6, S * 0.02, S * 0.35);
      // 树冠：一堆圆形纸片叠成一块，先铺一层奶油纸口再压绿色
      const blobs = [
        [-0.27, -0.1, 0.2], [0.27, -0.12, 0.19], [-0.1, -0.26, 0.21],
        [0.12, -0.28, 0.2], [0, -0.13, 0.24], [-0.33, 0.04, 0.13], [0.33, 0.02, 0.12],
      ];
      const blobPath = (grow) => {
        g.beginPath();
        for (const [dx, dy, r] of blobs) {
          g.moveTo(cx + dx * S + (r * S + grow), S * 0.46 + dy * S);
          g.arc(cx + dx * S, S * 0.46 + dy * S, r * S + grow, 0, Math.PI * 2);
        }
      };
      g.fillStyle = FLORA.edge;
      blobPath(3.5); g.fill();
      const leaf = kind === 'oakGold'
        ? [FLORA.goldLit, FLORA.goldMid, FLORA.goldDark]
        : kind === 'maple'
          ? [FLORA.mapleLit, FLORA.mapleMid, FLORA.mapleDark]
          : [FLORA.leafLit, FLORA.leafMid, FLORA.leafDark];
      clipFill(() => blobPath(0), [[0, leaf[0]], [0.4, leaf[1]], [1, leaf[2]]]);
    } else if (kind === 'bush') {
      const blobs = [
        [-0.2, 0.06, 0.16], [0.19, 0.07, 0.15], [0, -0.03, 0.2],
        [0.36, 0.14, 0.1], [-0.37, 0.13, 0.1],
      ];
      const blobPath = (grow) => {
        g.beginPath();
        for (const [dx, dy, r] of blobs) {
          g.moveTo(cx + dx * S + (r * S + grow), S * 0.62 + dy * S);
          g.arc(cx + dx * S, S * 0.62 + dy * S, r * S + grow, 0, Math.PI * 2);
        }
      };
      g.fillStyle = FLORA.edge;
      blobPath(3); g.fill();
      clipFill(() => blobPath(0), [[0, FLORA.leafLit], [0.45, FLORA.leafMid], [1, FLORA.leafDark]]);
    } else if (kind === 'birch') {
      // 白桦：浅色纸树干 + 稀疏小冠，形状比阔叶竖长、透气。
      g.fillStyle = FLORA.birchBark;
      g.beginPath();
      g.moveTo(cx - S * 0.028, S * 0.94);
      g.lineTo(cx - S * 0.016, S * 0.42);
      g.lineTo(cx + S * 0.02, S * 0.42);
      g.lineTo(cx + S * 0.036, S * 0.94);
      g.closePath(); g.fill();
      for (let i = 0; i < 7; i += 1) {
        g.fillStyle = FLORA.birchDark;
        g.fillRect(cx - S * 0.024 + rand() * S * 0.02, S * (0.46 + rand() * 0.42), S * 0.026, S * 0.012);
      }
      const blobs = [
        [-0.16, -0.16, 0.15], [0.15, -0.2, 0.14], [0, -0.29, 0.16],
        [-0.2, 0.0, 0.12], [0.19, -0.02, 0.11], [0.02, -0.08, 0.17],
      ];
      const blobPath = (grow) => {
        g.beginPath();
        for (const [dx, dy, r] of blobs) {
          g.moveTo(cx + dx * S + (r * S + grow), S * 0.5 + dy * S);
          g.arc(cx + dx * S, S * 0.5 + dy * S, r * S + grow, 0, Math.PI * 2);
        }
      };
      g.fillStyle = FLORA.edge;
      blobPath(3); g.fill();
      clipFill(() => blobPath(0), [[0, '#a9bd83'], [0.45, '#88a063'], [1, '#637a49']]);
    } else if (kind === 'berry') {
      // 浆果灌木：矮冠 + 几粒红纸点。
      const blobs = [
        [-0.18, 0.02, 0.15], [0.17, 0.03, 0.14], [0, -0.07, 0.17], [0.3, 0.1, 0.09],
      ];
      const blobPath = (grow) => {
        g.beginPath();
        for (const [dx, dy, r] of blobs) {
          g.moveTo(cx + dx * S + (r * S + grow), S * 0.66 + dy * S);
          g.arc(cx + dx * S, S * 0.66 + dy * S, r * S + grow, 0, Math.PI * 2);
        }
      };
      g.fillStyle = FLORA.edge;
      blobPath(3); g.fill();
      clipFill(() => blobPath(0), [[0, FLORA.leafLit], [0.45, FLORA.leafMid], [1, FLORA.leafDark]]);
      for (let i = 0; i < 7; i += 1) {
        g.fillStyle = FLORA.berry;
        g.beginPath();
        g.arc(cx + (rand() - 0.5) * S * 0.44, S * (0.5 + rand() * 0.2), S * 0.021, 0, Math.PI * 2);
        g.fill();
      }
    } else if (kind === 'fungus') {
      // 红伞菌：参考图里那几朵红纸蘑菇，菌盖亮、菌柄奶油纸。
      const caps = [[-0.12, 0.7, 0.15], [0.13, 0.76, 0.12], [0.0, 0.62, 0.1]];
      for (const [dx, y, r] of caps) {
        g.fillStyle = FLORA.fungusCream;
        g.fillRect(cx + dx * S - S * 0.02, S * y, S * 0.04, S * 0.12);
        g.fillStyle = FLORA.fungusRed;
        g.beginPath();
        g.ellipse(cx + dx * S, S * y, r * S * 1.45, r * S * 0.8, 0, Math.PI, 0);
        g.fill();
        g.fillStyle = 'rgba(240,228,200,0.75)';
        for (let k = 0; k < 3; k += 1) {
          g.beginPath();
          g.arc(cx + dx * S + (rand() - 0.5) * r * S * 1.6, S * (y - r * 0.35), S * 0.012, 0, Math.PI * 2);
          g.fill();
        }
      }
    } else if (kind === 'sedge') {
      // 簇草：几根硬边草叶，插在土路边当小草垛。
      g.lineCap = 'round';
      for (let i = 0; i < 9; i += 1) {
        const lean = (rand() - 0.5) * 0.9;
        g.strokeStyle = i % 3 === 0 ? FLORA.sedgeLit : FLORA.sedge;
        g.lineWidth = S * (0.012 + rand() * 0.012);
        g.beginPath();
        g.moveTo(cx + (rand() - 0.5) * S * 0.16, S * 0.92);
        g.quadraticCurveTo(
          cx + lean * S * 0.3, S * 0.72,
          cx + lean * S * 0.55, S * (0.5 + rand() * 0.16),
        );
        g.stroke();
      }
    } else {
      // 石块：一块裁出来的厚纸片，顶面亮、底边暗。
      const pts = [];
      const n = 7;
      for (let k = 0; k < n; k += 1) {
        const a = Math.PI + (k / (n - 1)) * Math.PI;
        pts.push([cx + Math.cos(a) * S * (0.3 + rand() * 0.06), S * 0.72 + Math.sin(a) * S * (0.24 + rand() * 0.05)]);
      }
      pts.push([cx + S * 0.3, S * 0.86], [cx - S * 0.3, S * 0.86]);
      const outline = () => {
        g.beginPath();
        g.moveTo(cx, S * 0.5);
        for (const p of pts) g.lineTo(p[0], p[1]);
        g.closePath();
      };
      // 奶油纸口（比石块本体大一圈）
      g.save();
      g.translate(cx, S * 0.72);
      g.scale(1.05, 1.05);
      g.translate(-cx, -S * 0.72);
      g.fillStyle = FLORA.edge;
      outline(); g.fill();
      g.restore();
      clipFill(outline, [[0, FLORA.stoneLit], [0.55, FLORA.stone], [1, FLORA.stoneDark]]);
      g.strokeStyle = 'rgba(227,216,186,0.4)';
      g.lineWidth = 2;
      outline(); g.stroke();
      // 顶面受光的一条棱
      g.strokeStyle = 'rgba(255,248,226,0.5)';
      g.lineWidth = 2.4;
      g.beginPath();
      g.moveTo(pts[1][0], pts[1][1] + 2);
      g.lineTo(pts[3][0], pts[3][1] + 2);
      g.stroke();
    }

    // 纸纤维：整张裁片压一层纸纹
    const sheet = makePaperSheet(256, 47);
    const pat = g.createPattern(sheet, 'repeat');
    if (pat) {
      g.globalCompositeOperation = 'source-atop';
      g.globalAlpha = 0.42;
      g.fillStyle = pat;
      g.fillRect(0, 0, S, S);
      g.globalCompositeOperation = 'source-over';
      g.globalAlpha = 1;
    }

    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = THREE.ClampToEdgeWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
    return tex;
  }

  // 把纸片植被按确定性位置种在岛的外圈，避开土路、浅湾、祭坛与营地中心。
  // 大型树的叠片冠：树冠拆成 3 张纸片，前后错开、逐层收窄，
  // 侧面能看到层与层之间的间隙和奶油纸口——参考图那种"卡纸叠出来的树"。
  const TREE_KINDS = new Set(['pine', 'fir', 'oak', 'oakGold', 'maple', 'birch']);
  const LEAF_SETS = {
    oak: [FLORA.leafLit, FLORA.leafMid, FLORA.leafDark],
    oakGold: [FLORA.goldLit, FLORA.goldMid, FLORA.goldDark],
    maple: [FLORA.mapleLit, FLORA.mapleMid, FLORA.mapleDark],
    birch: ['#adc187', '#8ba466', '#647c4a'],
  };

  function makeCrownTexture(THREE, kind, slim) {
    const S = 192;
    const c = document.createElement('canvas');
    c.width = S; c.height = S;
    const g = c.getContext('2d');
    const cx = S * 0.5;
    const pine = kind === 'pine' || kind === 'fir';
    const path = () => {
      g.beginPath();
      if (pine) {
        // 松枝片不是三角，而是一层"横枝帘"：上沿是缓弧、下沿十几束下垂针叶。
        // 6 层叠起来才有参考图那种层间有缝、边缘毛糙的松。
        const teeth = slim ? 11 : 15;
        const half = S * 0.47;
        const edgeTop = S * 0.32;
        const centerTop = S * 0.19;
        const base = S * 0.5;
        const droop = S * 0.26;
        // 上沿中间高、两端低：枝帘是往下垂的"裙边"，不是一块平板。
        g.moveTo(cx - half, edgeTop);
        g.quadraticCurveTo(cx, centerTop - S * 0.02, cx + half, edgeTop);
        g.lineTo(cx + half, base);
        for (let k = 1; k <= teeth; k += 1) {
          const t = k / teeth;
          const x = cx + half - 2 * half * t;
          const dist = Math.abs(x - cx) / half;
          const tip = k % 2 === 1;
          g.lineTo(x, base + (tip ? droop * (0.45 + 0.75 * dist) : droop * 0.26));
        }
        g.lineTo(cx - half, base);
      } else {
        // 阔叶冠：压扁的椭圆纸片叠成，两侧外探、底缘再挂几片小叶团，
        // 读作参考图那种"宽扁、边缘有缺口"的树冠。
        const blobs = slim
          ? [
            [-0.08, 0.0, 0.23, 0.2], [0.11, 0.04, 0.2, 0.17],
            [0.01, -0.13, 0.21, 0.18], [-0.02, 0.15, 0.17, 0.13],
          ]
          : [
            [-0.17, 0.02, 0.25, 0.21], [0.16, 0.0, 0.24, 0.2],
            [0, -0.12, 0.27, 0.23], [0.02, 0.13, 0.23, 0.18],
            [-0.29, 0.13, 0.13, 0.1], [0.3, 0.11, 0.12, 0.09],
            [-0.04, 0.25, 0.15, 0.1], [0.16, 0.23, 0.13, 0.09],
          ];
        for (const [dx, dy, rx, ry] of blobs) {
          g.moveTo(cx + dx * S + rx * S, S * 0.5 + dy * S);
          g.ellipse(cx + dx * S, S * 0.5 + dy * S, rx * S, ry * S, 0, 0, Math.PI * 2);
        }
      }
      g.closePath();
    };
    const leaf = pine
      ? [FLORA.pineLit, FLORA.pineMid, FLORA.pineDark]
      : (LEAF_SETS[kind] || LEAF_SETS.oak);
    if (pine) {
      // 针叶枝帘：上亮下暗的硬渐变，底下压深，层与层之间才看得出缝。
      const grd = g.createLinearGradient(cx, S * 0.16, cx, S * 0.96);
      grd.addColorStop(0, leaf[0]);
      grd.addColorStop(0.42, leaf[1]);
      grd.addColorStop(1, '#2f4128');
      g.fillStyle = grd;
      path(); g.fill();
      // 只在枝帘顶沿描一道受光纸口，不勾整圈（勾圈会变成贴纸）。
      g.strokeStyle = 'rgba(236,226,196,0.55)';
      g.lineWidth = 2.4;
      g.beginPath();
      g.moveTo(cx - S * 0.47, S * 0.34);
      g.quadraticCurveTo(cx, S * 0.18, cx + S * 0.47, S * 0.34);
      g.stroke();
    } else {
      g.strokeStyle = 'rgba(231,220,190,0.5)';
      g.lineWidth = 4;
      path(); g.stroke();
      const grd = g.createLinearGradient(cx - S * 0.3, 0, cx + S * 0.35, S);
      grd.addColorStop(0, leaf[0]);
      grd.addColorStop(0.45, leaf[1]);
      grd.addColorStop(1, leaf[2]);
      g.fillStyle = grd;
      path(); g.fill();
    }
    // 纸纤维：几笔短纹，别让冠面读成塑料。
    const rand = paperRand(kind.charCodeAt(0) * 71 + (slim ? 13 : 29));
    for (let i = 0; i < 90; i += 1) {
      g.fillStyle = rand() < 0.5 ? 'rgba(255,248,232,0.07)' : 'rgba(48,40,26,0.07)';
      g.fillRect(cx + (rand() - 0.5) * S * 0.7, S * 0.2 + rand() * S * 0.7, 1 + rand() * 2.4, 1);
    }
    if (pine) {
      // 枝帘内的明暗：顶沿一道受光带、底下压一层暗，层与层之间才有厚度。
      g.save(); path(); g.clip();
      const lit = g.createLinearGradient(0, S * 0.16, 0, S * 0.36);
      lit.addColorStop(0, 'rgba(208,218,164,0.4)');
      lit.addColorStop(1, 'rgba(208,218,164,0)');
      g.fillStyle = lit; g.fillRect(0, S * 0.1, S, S * 0.3);
      const shade = g.createLinearGradient(0, S * 0.44, 0, S * 0.9);
      shade.addColorStop(0, 'rgba(16,26,14,0)');
      shade.addColorStop(1, 'rgba(16,26,14,0.6)');
      g.fillStyle = shade; g.fillRect(0, S * 0.42, S, S * 0.55);
      g.restore();
      // 枝针：下沿补一圈长短不一的细针，边缘才不呆板。
      for (let i = 0; i < 70; i += 1) {
        const x = cx + (rand() - 0.5) * S * 0.94;
        const d = Math.abs(x - cx) / (S * 0.47);
        const y0 = S * (0.48 + 0.05 * d);
        const len = S * (0.05 + 0.11 * rand());
        g.strokeStyle = rand() < 0.38 ? 'rgba(158,178,116,0.5)' : 'rgba(30,42,24,0.55)';
        g.lineWidth = 0.9 + rand() * 1.1;
        g.beginPath();
        g.moveTo(x, y0);
        g.lineTo(x + (rand() - 0.5) * S * 0.04, y0 + len);
        g.stroke();
      }
    } else {
      // 冠内明暗：左上受光、右下压暗，再撒一层小叶片和两笔枝杈。
      g.save(); path(); g.clip();
      const lg = g.createLinearGradient(cx - S * 0.34, S * 0.18, cx + S * 0.3, S * 0.86);
      lg.addColorStop(0, 'rgba(236,240,196,0.3)');
      lg.addColorStop(0.45, 'rgba(0,0,0,0)');
      lg.addColorStop(1, 'rgba(20,28,14,0.45)');
      g.fillStyle = lg; g.fillRect(0, 0, S, S);
      for (let i = 0; i < 18; i += 1) {
        const x = cx + (rand() - 0.5) * S * 0.72;
        const y = S * 0.26 + rand() * S * 0.52;
        const r = S * (0.028 + rand() * 0.042);
        g.fillStyle = rand() < 0.5 ? 'rgba(158,180,118,0.35)' : 'rgba(44,58,32,0.32)';
        g.beginPath();
        g.ellipse(x, y, r, r * 0.68, rand() * Math.PI, 0, Math.PI * 2);
        g.fill();
      }
      g.restore();
      g.strokeStyle = 'rgba(56,38,22,0.45)';
      g.lineWidth = S * 0.018;
      g.beginPath();
      g.moveTo(cx, S * 0.86);
      g.lineTo(cx - S * 0.13, S * 0.5);
      g.moveTo(cx + S * 0.01, S * 0.8);
      g.lineTo(cx + S * 0.15, S * 0.52);
      g.stroke();
    }
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  function makeTrunkTexture(THREE, kind) {
    const W = 96, H = 192;
    const c = document.createElement('canvas');
    c.width = W; c.height = H;
    const g = c.getContext('2d');
    const birch = kind === 'birch';
    g.fillStyle = birch ? FLORA.birchBark : FLORA.trunk;
    g.beginPath();
    g.moveTo(W * 0.3, H);
    g.lineTo(W * 0.42, H * 0.06);
    g.lineTo(W * 0.58, H * 0.06);
    g.lineTo(W * 0.7, H);
    g.closePath();
    g.fill();
    if (birch) {
      for (let i = 0; i < 9; i += 1) {
        g.fillStyle = FLORA.birchDark;
        g.fillRect(W * (0.36 + (i % 3) * 0.1), H * (0.12 + i * 0.09), W * 0.12, H * 0.018);
      }
    } else {
      g.fillStyle = FLORA.trunkDark;
      g.beginPath();
      g.moveTo(W * 0.58, H * 0.06);
      g.lineTo(W * 0.58, H);
      g.lineTo(W * 0.7, H);
      g.lineTo(W * 0.58, H * 0.06);
      g.closePath();
      g.fill();
      for (let i = 0; i < 6; i += 1) {
        g.fillStyle = 'rgba(40,26,14,0.35)';
        g.fillRect(W * 0.40, H * (0.14 + i * 0.13), W * 0.1, H * 0.02);
      }
    }
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  function buildTreeParts(THREE, kind) {
    const crown = makeCrownTexture(THREE, kind, false);
    const slim = makeCrownTexture(THREE, kind, true);
    const pine = kind === 'pine' || kind === 'fir';
    const layers = pine
      ? [
        { t: crown, w: 0.62, h: 0.26, x: 0, y: 0.2, z: 0.05, tint: 0xffffff },
        { t: slim, w: 0.58, h: 0.26, x: 0.02, y: 0.29, z: -0.03, tint: 0xefe8d7 },
        { t: crown, w: 0.53, h: 0.25, x: -0.02, y: 0.38, z: 0.04, tint: 0xffffff },
        { t: slim, w: 0.47, h: 0.25, x: 0.01, y: 0.47, z: -0.03, tint: 0xefe8d7 },
        { t: crown, w: 0.41, h: 0.24, x: -0.01, y: 0.56, z: 0.03, tint: 0xffffff },
        { t: slim, w: 0.34, h: 0.23, x: 0.01, y: 0.65, z: -0.03, tint: 0xefe8d7 },
        { t: crown, w: 0.27, h: 0.22, x: 0, y: 0.74, z: 0.03, tint: 0xffffff },
        { t: slim, w: 0.2, h: 0.2, x: 0, y: 0.82, z: -0.02, tint: 0xf7f1e2 },
      ]
      : [
        { t: crown, w: 0.98, h: 0.52, x: 0, y: 0.5, z: 0.04, tint: 0xffffff },
        { t: slim, w: 0.7, h: 0.46, x: 0.07, y: 0.7, z: -0.04, tint: 0xefe8d7 },
        { t: slim, w: 0.42, h: 0.34, x: -0.09, y: 0.82, z: 0.02, tint: 0xf7f1e2 },
      ];
    return { trunk: makeTrunkTexture(THREE, kind), layers };
  }

  // 十字插片：两片纸互相垂直插在一起，是参考图那套"2.5D 立牌"的真实结构。
  // 环绕观察时任何角度都能看到一片正面，而不会有面片随镜头翻转的穿帮。
  function makeCrossGeometry(THREE) {
    const g = new THREE.BufferGeometry();
    const verts = [
      -0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0,
      0, -0.5, -0.5, 0, -0.5, 0.5, 0, 0.5, 0.5, 0, 0.5, -0.5,
    ];
    const uv = [0, 0, 1, 0, 1, 1, 0, 1, 0, 0, 1, 0, 1, 1, 0, 1];
    const idx = [0, 1, 2, 0, 2, 3, 4, 5, 6, 4, 6, 7];
    g.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx);
    g.computeVertexNormals();
    return g;
  }

  function buildPaperFlora(THREE, group) {
    const textures = {
      bush: makeFloraTexture(THREE, 'bush'),
      berry: makeFloraTexture(THREE, 'berry'),
      fungus: makeFloraTexture(THREE, 'fungus'),
      sedge: makeFloraTexture(THREE, 'sedge'),
      stone: makeFloraTexture(THREE, 'stone'),
    };
    const treeParts = {};
    for (const kind of TREE_KINDS) treeParts[kind] = buildTreeParts(THREE, kind);
    const partMats = new Map();
    const partMat = (tex, tint) => {
      const key = `${tex.uuid}:${tint}`;
      if (!partMats.has(key)) {
        partMats.set(key, new THREE.MeshLambertMaterial({
          map: tex, color: tint, transparent: true, alphaTest: 0.3, side: THREE.DoubleSide,
        }));
      }
      return partMats.get(key);
    };
    const rand = paperRand(20261212);
    const TRAIL = [
      [-23.5, -1.5], [-15.5, -5.5], [-6.5, -3.2], [2.5, 1.8],
      [9.5, 5.6], [16.5, 7.4], [23.5, 9.2],
    ];
    const segDist = (x, z, a, b) => {
      const vx = b[0] - a[0];
      const vz = b[1] - a[1];
      const t = Math.max(0, Math.min(1, ((x - a[0]) * vx + (z - a[1]) * vz) / (vx * vx + vz * vz || 1)));
      return Math.hypot(x - (a[0] + vx * t), z - (a[1] + vz * t));
    };
    const trailDist = (x, z) => {
      let d = Infinity;
      for (let i = 0; i < TRAIL.length - 1; i += 1) d = Math.min(d, segDist(x, z, TRAIL[i], TRAIL[i + 1]));
      return d;
    };
    const ALTAR = { x: -14.1, z: -5.6 };
    const placed = [];
    const free = (x, z, gap) => placed.every((p) => Math.hypot(p.x - x, p.z - z) > gap);
    const HOME_WORLD = saveToWorld({ x: 589, y: 233 });
    const ok = (x, z, gap, minR) => {
      const r = Math.hypot(x, z);
      if (r < minR || r > 21.4) return false;
      if (bayMask(x, z) < 1.3) return false;
      if (trailDist(x, z) < 2.4) return false;
      if (Math.hypot(x - ALTAR.x, z - ALTAR.z) < 5.2) return false;
      if (Math.hypot(x - HOME_WORLD.wx, z - HOME_WORLD.wz) < 4.8) return false;
      return free(x, z, gap);
    };
    const wants = [
      ['pine', 9.8], ['pine', 9.8], ['pine', 9.8], ['pine', 9.6], ['pine', 9.6],
      ['pine', 9.6], ['pine', 9.4], ['pine', 9.4], ['pine', 9.2], ['pine', 9.2],
      ['pine', 9.0], ['pine', 8.8], ['pine', 8.8],
      ['fir', 8.8], ['fir', 8.6], ['fir', 8.6], ['fir', 8.4], ['fir', 8.2],
      ['oak', 7.2], ['oak', 7.0], ['oak', 7.0], ['oak', 6.8], ['oak', 6.8],
      ['oakGold', 7.0], ['oakGold', 6.8], ['oakGold', 6.6],
      ['maple', 7.0], ['maple', 6.8], ['maple', 6.6], ['maple', 6.4],
      ['birch', 8.2], ['birch', 8.0], ['birch', 8.0], ['birch', 7.8],
      ['bush', 3.8], ['bush', 3.6], ['bush', 3.6], ['bush', 3.4], ['bush', 3.4],
      ['bush', 3.2], ['bush', 3.2],
      ['berry', 3.4], ['berry', 3.2], ['berry', 3.2], ['berry', 3.0], ['berry', 3.0],
      ['sedge', 2.8], ['sedge', 2.6], ['sedge', 2.6], ['sedge', 2.4], ['sedge', 2.4],
      ['sedge', 2.4], ['sedge', 2.2], ['sedge', 2.2],
      ['fungus', 3.4], ['fungus', 3.2], ['fungus', 3.2], ['fungus', 3.0],
      ['fungus', 3.0], ['fungus', 2.8],
      ['stone', 3.2], ['stone', 3.0], ['stone', 2.8], ['stone', 2.6], ['stone', 2.4],
    ];
    for (const [kind, size] of wants) {
      const tall = kind === 'pine' || kind === 'fir' || kind === 'oak'
        || kind === 'oakGold' || kind === 'maple' || kind === 'birch';
      const gap = tall ? 2.4 : 1.5;
      const minR = tall ? 13.0 : 9.5;
      for (let attempt = 0; attempt < 150; attempt += 1) {
        const a = rand() * Math.PI * 2;
        const r = minR + rand() * (21.4 - minR);
        const x = Math.cos(a) * r;
        const z = Math.sin(a) * r;
        if (!ok(x, z, gap, minR)) continue;
        placed.push({ kind, size: size * (0.68 + rand() * 0.62), x, z });
        break;
      }
    }

    const geo = makeCrossGeometry(THREE);
    const shadowGeo = new THREE.CircleGeometry(1, 16);
    const shadowMat = new THREE.MeshBasicMaterial({
      color: 0x2a241c, transparent: true, opacity: 0.3, depthWrite: false,
    });
    const out = [];
    for (const it of placed) {
      const g = new THREE.Group();
      g.position.set(it.x, terrainHeight(it.x, it.z), it.z);
      const shadow = new THREE.Mesh(shadowGeo, shadowMat);
      shadow.rotation.x = -Math.PI / 2;
      shadow.position.y = 0.045;
      shadow.scale.set(it.size * 0.46, it.size * 0.3, 1);
      const parts = [];
      const treeMeshes = [];
      let visualGroup = null;
      let stump = null;
      const isTree = TREE_KINDS.has(it.kind);
      // 纸件插进地面时不会完全正：带一点点歪，才像手插的纸件。
      const lean = (rand() - 0.5) * 0.09;
      if (isTree) {
        visualGroup = new THREE.Group();
        const kit = treeParts[it.kind];
        const trunk = new THREE.Mesh(geo, partMat(kit.trunk, 0xffffff));
        trunk.scale.set(it.size * 0.5, it.size * 0.95, it.size * 0.2);
        trunk.position.set(0, it.size * 0.4, 0);
        trunk.rotation.z = lean * 0.4;
        trunk.castShadow = true;
        visualGroup.add(trunk);
        treeMeshes.push(trunk);
        for (const L of kit.layers) {
          const m = new THREE.Mesh(geo, partMat(L.t, L.tint));
          m.scale.set(it.size * L.w, it.size * L.h, it.size * L.w);
          m.position.set(it.size * L.x, it.size * L.y, it.size * L.z);
          m.rotation.z = lean * (0.5 + L.y);
          m.castShadow = true;
          visualGroup.add(m);
          treeMeshes.push(m);
        }
        g.add(visualGroup);
        // 真实砍伐后的 3D 纸艺树桩（默认隐藏，被砍倒时显露）
        stump = new THREE.Group();
        const bark = new THREE.Mesh(
          new THREE.CylinderGeometry(0.32, 0.42, 0.55, 8),
          new THREE.MeshLambertMaterial({ color: 0x9b7a52 }),
        );
        bark.position.y = 0.27;
        bark.castShadow = true;
        const cutTop = new THREE.Mesh(
          new THREE.CircleGeometry(0.31, 8),
          new THREE.MeshLambertMaterial({ color: 0xeedec0 }),
        );
        cutTop.rotation.x = -Math.PI / 2;
        cutTop.position.y = 0.552;
        stump.add(bark, cutTop);
        stump.visible = false;
        g.add(stump);
      } else {
        const mat = new THREE.MeshLambertMaterial({
          map: textures[it.kind], transparent: true, alphaTest: 0.3, side: THREE.DoubleSide,
        });
        const mesh = new THREE.Mesh(geo, mat);
        mesh.scale.set(it.size, it.size, it.size * 0.8);
        mesh.position.set(0, it.size * 0.38, 0);
        mesh.rotation.z = lean;
        mesh.castShadow = true;
        g.add(mesh);
      }
      g.add(shadow);
      group.add(g);
      out.push({
        isTree,
        x: it.x,
        z: it.z,
        savePt: worldToSave(it.x, it.z),
        shadow,
        baseShadowScale: [it.size * 0.46, it.size * 0.3],
        visualGroup,
        treeMeshes,
        stump,
        parts,
      });
    }
    return out;
  }

  // 湾口纸切面：浅湾的岸壁不再露草皮坡，而是罩一圈裁开的牛皮纸"衬里"。
  // 上口贴着湾外草地，向内下斜到湾底，把原来的草地斜坡整个盖住。
  function buildBayCut(THREE, group, tones, paper) {
    const PK = window.PaperKit || null;
    const SEG = 72;
    const floor = BAY.waterY - BAY_PIT_DEPTH;
    const pos = [], uv = [], idx = [];
    for (let s = 0; s < SEG; s += 1) {
      const a = (s / SEG) * Math.PI * 2;
      const ox0 = BAY.x + Math.cos(a) * BAY.rx * 1.03;
      const oz0 = BAY.z + Math.sin(a) * BAY.rz * 1.03;
      // 越过岛缘的弧段钳到岛内，让衬里一路盖到切口边缘，不在湾口露出草坡。
      const ox = Math.max(-23.7, Math.min(23.7, ox0));
      const oz = Math.max(-23.7, Math.min(23.7, oz0));
      const top = terrainHeight(ox + Math.cos(a) * 0.5, oz + Math.sin(a) * 0.5) + 0.03;
      const ix = BAY.x + Math.cos(a) * BAY.rx * 0.58;
      const iz = BAY.z + Math.sin(a) * BAY.rz * 0.58;
      pos.push(ox, top, oz, ix, floor + 0.05, iz);
      uv.push((s / SEG) * 18, 1, (s / SEG) * 18, 0);
    }
    for (let s = 0; s < SEG; s += 1) {
      const t = (s + 1) % SEG;
      const a = s * 2, b = t * 2, c = t * 2 + 1, d = s * 2 + 1;
      idx.push(a, c, b, a, d, c);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    geo.setIndex(idx);
    geo.computeVertexNormals();
    const mat = PK
      ? PK.paperMaterial({
        map: makeKraftTexture(THREE, tones.kraft.b, { stitch: false }),
        normalMap: paper?.normalMap || null,
        normalScale: 0.4,
        side: THREE.DoubleSide,
      })
      : new THREE.MeshStandardMaterial({
        map: makeKraftTexture(THREE, tones.kraft.b, { stitch: false }),
        roughness: 0.94,
        metalness: 0,
        side: THREE.DoubleSide,
      });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
  }

  function create({ scene: host, layer, onFrame, onLoss }) {
    const THREE = typeof window !== 'undefined' ? window.THREE : null;
    if (!host || !layer || !THREE) {
      onLoss?.('three unavailable');
      return null;
    }

    let renderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' });
    } catch (err) {
      onLoss?.(err);
      return null;
    }

    const canvas = renderer.domElement;
    canvas.className = 'frontier-iso-canvas';
    canvas.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;display:block;pointer-events:none;';
    layer.replaceChildren(canvas);
    host.dataset.renderer = 'iso';
    host.dataset.art = PAPER_MODE ? 'paper' : 'old';

    // 轻柔大气光晕：不再压暗边缘，保留明亮晴空与昼夜云海的通透感。

    renderer.setClearColor(0x000000, 0);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));

    const threeScene = new THREE.Scene();

    // 开源 papercraft（vendor/papercraft/paperkit-classic.js）的画风方法：
    // 纸张 albedo + 法线、Lambert 纸 BRDF（wrap 光照 / 暖色阴影渗漏 / 薄纸背透）、
    // 以及「卡片侧面 = 印刷色的压暗副本」的裁边规则。几何与玩法不变。
    const PK = (PAPER_MODE && window.PaperKit) ? window.PaperKit : null;
    const paper = PK ? PK.paperTextures(renderer, { color: '#f2e8d4', seed: 9, unitsPerTile: 10 }) : null;
    // 对标参考图的纸材：草纸印绿 / 断口白芯 / 牛皮卡纸块（三张纸 + 湾里的水纸）。
    const layerTones = {
      grass: '#7f9670',
      cream: '#e7dcc4',
      kraft: {
        a: { light: '#bda778', base: '#a6895a', floor: '#8b6f45' },
        b: { light: '#a98f61', base: '#8f7247', floor: '#765b34' },
        c: { light: '#93794f', base: '#7c6239', floor: '#654c28' },
        lip: '#d9c495',
      },
    };

    const camera = new THREE.PerspectiveCamera(34, 1, 1, 500);
    // 纸艺光照（目标锚点「暗调舞台聚光」）：环境半球压低让画面沉下去，
    // 暖 key 从左上打亮主岛形成聚光，正面 fill 只补到 key 的 1/4 左右防死黑，
    // 光比越大舞台感越强——对应 papercraft 的 key/fill 与暖褐 leak。
    const hemiLight = new THREE.HemisphereLight(
      PAPER_MODE ? 0xfff4e4 : 0xfffaf0,
      PAPER_MODE ? 0x9a8a6e : 0x9e8868,
      PAPER_MODE ? 0.55 : 1.2
    );
    threeScene.add(hemiLight);

    const dirLight = new THREE.DirectionalLight(
      PAPER_MODE ? 0xffe6c4 : 0xfff6e2,
      PAPER_MODE ? 2.3 : 1.35
    );
    dirLight.position.set(PAPER_MODE ? -42 : 42, 68, PAPER_MODE ? 30 : 36);
    dirLight.castShadow = true;
    dirLight.shadow.mapSize.set(1024, 1024);
    dirLight.shadow.camera.near = 10;
    dirLight.shadow.camera.far = 200;
    dirLight.shadow.camera.left = -52;
    dirLight.shadow.camera.right = 52;
    dirLight.shadow.camera.top = 52;
    dirLight.shadow.camera.bottom = -52;
    dirLight.shadow.bias = -0.0008;
    threeScene.add(dirLight);

    // 正面暖 fill：只补到 key 的 ~1/4，保住暗调舞台的光比（papercraft frontal fill）。
    if (PAPER_MODE && !PK) {
      const fillLight = new THREE.DirectionalLight(0xf2dcc2, 0.5);
      fillLight.position.set(10, 20, 70);
      threeScene.add(fillLight);
    }

    // 纸艺灯组：严格走开源 papercraft 的 key / fill / sky 三灯（暖 key + 弱 fill + 天空地面半球）。
    let paperLightRig = null;
    if (PK) {
      hemiLight.intensity = 0;
      dirLight.intensity = 0;
      paperLightRig = PK.paperLights(threeScene, {
        key: '#ffe6c4', keyIntensity: 2.7, keyDir: [-0.85, 0.95, 0.5],
        fill: '#f2dcc2', fillIntensity: 0.7, fillDir: [0.45, 0.5, 1.0],
        sky: '#fff4e4', ground: '#8a7a5e', skyIntensity: 0.34,
        shadowExtent: 40, mapSize: 2048, distance: 120,
      });
    }

    const grassTex = createGrassTexture(THREE);
    const islandTopTex = createIslandTopTexture(THREE);
    const cliffTex = createCliffTexture(THREE);
    const softShadowTex = createSoftShadowTexture(THREE);

    // 3D 纸艺主岛底座（3×3 = 48×48）
    const islandGroup = new THREE.Group();
    threeScene.add(islandGroup);

    const baseTopMat = PK
      ? PK.paperMaterial({ map: islandTopTex, normalMap: paper.normalMap, normalScale: 0.22 })
      : new THREE.MeshStandardMaterial({ map: islandTopTex, roughness: 0.94, metalness: 0 });
    const grassTopMat = new THREE.MeshStandardMaterial({ map: grassTex, roughness: 0.94, metalness: 0 });
    const lipMat = new THREE.MeshStandardMaterial({ map: cliffTex, color: 0xf3e3c9, roughness: 0.92, metalness: 0 });
    const midCliffMat = new THREE.MeshStandardMaterial({ map: cliffTex, color: 0xdcc4a4, roughness: 0.94, metalness: 0 });
    const lowCliffMat = new THREE.MeshStandardMaterial({ map: cliffTex, color: 0xbda487, roughness: 0.95, metalness: 0 });
    const mistTopMat = new THREE.MeshStandardMaterial({ color: 0xb9c7cb, roughness: 0.9, metalness: 0 });

    // 顶面：细分平面，逐顶点抬到高度场上；含 3×3 每格色差、蜿蜒土路与角落浅滩。
    const TOP_SEGMENTS = 96;
    const topGeo = new THREE.PlaneGeometry(48, 48, TOP_SEGMENTS, TOP_SEGMENTS);
    {
      const pos = topGeo.attributes.position;
      for (let i = 0; i < pos.count; i += 1) {
        const px = pos.getX(i);
        const py = pos.getY(i);
        // PlaneGeometry 绕 X 轴 -90° 后：局部 x → 世界 x，局部 y → 世界 -z。
        const wx = px;
        const wz = -py;
        let h = terrainHeight(wx, wz);
        // 浅湾范围内，草面直接掉到水面以下，坑口因此是一道近乎竖直的壁。
        if (bayMask(wx, wz) < 1) h = Math.min(h, BAY.waterY - BAY_PIT_DEPTH);
        pos.setZ(i, h);
      }
      pos.needsUpdate = true;
      topGeo.computeVertexNormals();
      applyAnalyticalNormals(topGeo, 0, 0, (wx, wz) => bayMask(wx, wz) < 1.05);
    }
    const topFace = new THREE.Mesh(topGeo, baseTopMat);
    topFace.rotation.x = -Math.PI / 2;
    topFace.position.y = 0.012;
    topFace.receiveShadow = true;
    islandGroup.add(topFace);

    // 断面：PAPER_MODE 把主岛按深度拆成四层纸（草地/土壤/水源/地质）；old 模式保留原平滑断崖。
    let floraSprites = [];
    const baseCliffGroup = new THREE.Group();
    let lastBaseCliffKey = '';
    if (PAPER_MODE) {
      islandGroup.add(baseCliffGroup);
      buildPaperTerrain(THREE, baseCliffGroup, layerTones, paper);
      buildBayCut(THREE, islandGroup, layerTones, paper);
      buildPaperTopOverlay(THREE, islandGroup);
      floraSprites = buildPaperFlora(THREE, islandGroup);
    } else {
    // 断面：逐层内收 + 波浪层界，对齐原大陆 soilBands。
    const cliffMesh = createCliffGeometry(THREE, CLIFF_LAYERS, 24, 6.4);
    islandGroup.add(cliffMesh);

    // 草皮薄沿：覆盖在土层之上的一圈深色根土，对应原大陆草与岩之间的暗色交界。
    const rimMat = new THREE.MeshStandardMaterial({ color: 0x3f4224, roughness: 0.95, metalness: 0 });
    const rimGeo = new THREE.BufferGeometry();
    {
      const PER_SIDE = 26;
      const pts = [];
      const corners = [[-24, -24], [24, -24], [24, 24], [-24, 24]];
      for (let side = 0; side < 4; side += 1) {
        const a = corners[side];
        const b = corners[(side + 1) % 4];
        for (let i = 0; i < PER_SIDE; i += 1) {
          const t = i / PER_SIDE;
          const x = a[0] + (b[0] - a[0]) * t;
          const z = a[1] + (b[1] - a[1]) * t;
          const dist = Math.hypot(x, z);
          const inset = Math.min(dist, 20) * 0.02;
          pts.push({
            x: x - (x / dist) * inset,
            z: z - (z / dist) * inset,
            t: (side + t) / 4,
          });
        }
      }
      const pos = [];
      const idx = [];
      const N = pts.length;
      for (const p of pts) {
        const wobble = (Math.sin(p.t * Math.PI * 2 * 3 + 0.7) * 0.42 + Math.sin(p.t * Math.PI * 2 * 7 + 2.1) * 0.2) * 0.07;
        // 浅湾处的草皮沿要断开，否则会横穿水面。
        if (bayMask(p.x, p.z) < 1.02) {
          pos.push(p.x, 0, p.z);
          pos.push(p.x, 0, p.z);
          continue;
        }
        // 上沿贴合高度场，下沿随之上落，草皮始终压在土层上。
        const top = terrainHeight(p.x, p.z) + 0.1;
        pos.push(p.x, top, p.z);
        pos.push(p.x, top - 0.85 + wobble, p.z);
      }
      for (let i = 0; i < N; i += 1) {
        const j = (i + 1) % N;
        const a = i * 2;
        const b = j * 2;
        const c = j * 2 + 1;
        const d = i * 2 + 1;
        // 断开的段落（浅湾处）不生成三角形。
        const degenerate = pos[a * 3 + 1] === 0 && pos[d * 3 + 1] === 0
          && pos[b * 3 + 1] === 0 && pos[c * 3 + 1] === 0;
        if (degenerate) continue;
        idx.push(a, c, b, a, d, c);
      }
      rimGeo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      rimGeo.setIndex(idx);
      rimGeo.computeVertexNormals();
    }
    const rim = new THREE.Mesh(rimGeo, rimMat);
    rim.castShadow = true;
    rim.receiveShadow = true;
    islandGroup.add(rim);
    }

    // 边缘浅湾：仿原大陆「卡牌大陆」的角落水湾 —— 分沙岸 / 浅水 / 深水三层。
    // 水面被岛缘裁开，从边缘能看进湾内的深度层次。
    const bayGroup = new THREE.Group();
    islandGroup.add(bayGroup);

    // 湾底沙地：只铺外圈浅滩（内圈留空给深水），随地形高度下沉。
    // 沙岸也是一张印刷纸（肯纸 BRDF + 顶点色），不再用不受光的平涂色。
    const sandMat = PK
      ? PK.paperMaterial({ color: 0xa89b7f, side: THREE.DoubleSide })
      : new THREE.MeshBasicMaterial({ color: 0x8b8563, side: THREE.DoubleSide });
    const sandBed = (() => {
      const RINGS = 4;
      const SEG = 44;
      // 浅滩只留很窄一圈湿沙（参考图里水几乎直接贴到牛皮纸坑壁）。
      const INNER = 0.93;
      const pos = [];
      const col = [];
      const idx = [];
      const inside = [];
      const rgb = [
        srgbToLinear(0x9a9570 / 255), srgbToLinear(0x8f8a68 / 255), srgbToLinear(0x827d5e / 255),
      ];
      for (let r = 0; r <= RINGS; r += 1) {
        const rr = INNER + (1 - INNER) * (r / RINGS);
        for (let s = 0; s < SEG; s += 1) {
          const a = (s / SEG) * Math.PI * 2;
          const rawX = BAY.x + Math.cos(a) * BAY.rx * rr;
          const rawZ = BAY.z + Math.sin(a) * BAY.rz * rr;
          // 越界顶点钳到岛缘，沙底贴合岸线形成平顺边界，避免跳格造成锯齿。
          const px = Math.max(-24, Math.min(24, rawX));
          const pz = Math.max(-24, Math.min(24, rawZ));
          inside.push(1);
          pos.push(px, terrainHeight(px, pz) + 0.03, pz);
          const shade = 0.86 + (1 - rr) * 0.14;
          col.push(rgb[0] * shade, rgb[1] * shade, rgb[2] * shade);
        }
      }
      for (let r = 0; r < RINGS; r += 1) {
        for (let s = 0; s < SEG; s += 1) {
          const s2 = (s + 1) % SEG;
          const a = r * SEG + s;
          const b = r * SEG + s2;
          const c = (r + 1) * SEG + s2;
          const d = (r + 1) * SEG + s;
          idx.push(a, b, c, a, c, d);
        }
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
      geo.setIndex(idx);
      geo.computeVertexNormals();
      return new THREE.Mesh(geo, sandMat);
    })();
    sandBed.renderOrder = 0;
    bayGroup.add(sandBed);

    // 水体（水源表面）：两层静水纸面，包在 bayWaterPivot（原点在湾心）内以便旋转时整体轻微晃荡。
    // 超出岛缘（|x| 或 |z| > 24）的顶点不生成，水面因此被岸线裁开。
    const bayWaterPivot = new THREE.Group();
    bayWaterPivot.position.set(BAY.x, BAY.waterY, BAY.z);
    bayGroup.add(bayWaterPivot);

    const waterLayer = (scaleX, scaleZ, color, opacity, y, order) => {
      const RINGS = 5;
      const SEG = 44;
      const pos = [];
      const uvs = [];
      const idx = [];
      const rings = [];
      for (let r = 0; r <= RINGS; r += 1) {
        const rr = r / RINGS;
        const row = [];
        for (let s = 0; s < SEG; s += 1) {
          const a = (s / SEG) * Math.PI * 2;
          const rawX = BAY.x + Math.cos(a) * BAY.rx * scaleX * rr;
          const rawZ = BAY.z + Math.sin(a) * BAY.rz * scaleZ * rr;
          // 越界顶点钳到岛缘内侧，水面贴住岸壁，不与断面的纸边抢深度。
          const px = Math.max(-23.9, Math.min(23.9, rawX));
          const pz = Math.max(-23.9, Math.min(23.9, rawZ));
          row.push(pos.length / 3);
          pos.push(px - BAY.x, y - BAY.waterY, pz - BAY.z);
          uvs.push(px / 10, pz / 10);
        }
        rings.push(row);
      }
      for (let r = 0; r < RINGS; r += 1) {
        for (let s = 0; s < SEG; s += 1) {
          const s2 = (s + 1) % SEG;
          const a = rings[r][s];
          const b = rings[r][s2];
          const c = rings[r + 1][s2];
          const d = rings[r + 1][s];
          idx.push(a, b, c, a, c, d);
        }
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
      geo.setIndex(idx);
      geo.computeVertexNormals();
      // 水源表面也是一张印刷纸：共用纸纤维 map + 法线，只靠 color/opacity 区分深浅水。
      const waterMat = PK
        ? (() => {
            const m = PK.paperMaterial({
              color, map: paper.map, normalMap: paper.normalMap, normalScale: 0.35, side: THREE.DoubleSide,
            });
            m.transparent = true;
            m.opacity = opacity;
            m.depthWrite = false;
            return m;
          })()
        : new THREE.MeshStandardMaterial({
            color, transparent: true, opacity, roughness: 0.2, metalness: 0, depthWrite: false, side: THREE.DoubleSide,
          });
      const mesh = new THREE.Mesh(geo, waterMat);
      mesh.renderOrder = order;
      bayWaterPivot.add(mesh);
      return mesh;
    };

    // 深水：湾心更深、更饱和。
    waterLayer(0.7, 0.66, 0x35727f, 0.95, BAY.waterY, 2);
    // 浅水：一直铺到坑壁里侧，水面与坑壁相交，不留悬空边。
    waterLayer(PAPER_MODE ? 1.1 : 1.04, PAPER_MODE ? 1.08 : 1.02, 0x6fa9b8, 0.5, BAY.waterY + 0.05, 3);

    // 水面波纹：短促的横向亮线，贴在静水面上（不能跟着坑底下沉）。
    const waveMat = new THREE.MeshBasicMaterial({
      color: 0xcfe3e2, transparent: true, opacity: 0.34, depthWrite: false,
    });
    let bayWaves = null;
    {
      const rand = mulberry32(20260413);
      const wpos = [];
      const widx = [];
      for (let i = 0; i < 16; i += 1) {
        const a = rand() * Math.PI * 2;
        const rr = 0.2 + Math.sqrt(rand()) * 0.6;
        const px = BAY.x + Math.cos(a) * BAY.rx * rr;
        const pz = BAY.z + Math.sin(a) * BAY.rz * rr;
        const len = 0.9 + rand() * 1.2;
        // 波纹方向沿水面横向（垂直于从湾心向外的方向），与原大陆一致。
        const rot = a + Math.PI / 2 + (rand() - 0.5) * 0.5;
        const dx = Math.cos(rot) * len;
        const dz = Math.sin(rot) * len;
        const y = BAY.waterY + 0.06;
        const w = 0.13;
        const nx = -Math.sin(rot) * w;
        const nz = Math.cos(rot) * w;
        const base = wpos.length / 3;
        wpos.push(px - dx / 2 + nx - BAY.x, y - BAY.waterY, pz - dz / 2 + nz - BAY.z);
        wpos.push(px + dx / 2 + nx - BAY.x, y - BAY.waterY, pz + dz / 2 + nz - BAY.z);
        wpos.push(px + dx / 2 - nx - BAY.x, y - BAY.waterY, pz + dz / 2 - nz - BAY.z);
        wpos.push(px - dx / 2 - nx - BAY.x, y - BAY.waterY, pz - dz / 2 - nz - BAY.z);
        widx.push(base, base + 1, base + 2, base, base + 2, base + 3);
      }
      const waveGeo = new THREE.BufferGeometry();
      waveGeo.setAttribute('position', new THREE.Float32BufferAttribute(wpos, 3));
      waveGeo.setIndex(widx);
      waveGeo.computeVertexNormals();
      bayWaves = new THREE.Mesh(waveGeo, waveMat);
      bayWaves.renderOrder = 4;
      bayWaterPivot.add(bayWaves);
    }

    const baseShadow = new THREE.Mesh(
      new THREE.PlaneGeometry(66, 66),
      new THREE.MeshBasicMaterial({ map: softShadowTex, transparent: true, depthWrite: false })
    );
    baseShadow.rotation.x = -Math.PI / 2;
    baseShadow.position.set(0, -6.7, 0);
    islandGroup.add(baseShadow);

    const expansionGroup = new THREE.Group();
    threeScene.add(expansionGroup);
    const expansionMeshes = new Map();

    const standeeGroup = new THREE.Group();
    threeScene.add(standeeGroup);

    const effectsGroup = new THREE.Group();
    threeScene.add(effectsGroup);

    const hoverGeo = new THREE.RingGeometry(1.4, 2.0, 28);
    const hoverMat = new THREE.MeshBasicMaterial({ color: 0xa4e8c4, side: THREE.DoubleSide, transparent: true, opacity: 0.85, depthWrite: false });
    const hoverMesh = new THREE.Mesh(hoverGeo, hoverMat);
    hoverMesh.rotation.x = -Math.PI / 2;
    hoverMesh.position.y = 0.06;
    hoverMesh.visible = false;
    threeScene.add(hoverMesh);

    const altarRingGeo = new THREE.RingGeometry(2.1, 2.65, 32);
    const altarRingMat = new THREE.MeshBasicMaterial({ color: 0xffe49c, side: THREE.DoubleSide, transparent: true, opacity: 0.7, depthWrite: false });
    const altarRingMesh = new THREE.Mesh(altarRingGeo, altarRingMat);
    altarRingMesh.rotation.x = -Math.PI / 2;
    altarRingMesh.position.y = 0.05;
    altarRingMesh.visible = false;
    threeScene.add(altarRingMesh);

    let disposed = false;
    let lost = false;
    let paused = false;
    let raf = 0;
    let view = { ...home };
    let rect = { left: 0, top: 0, width: 390, height: 448 };
    let lightMode = 'day';
    let weatherState = { id: 'clear', wind: 24 };
    let sceneModel = {
      patches: [], nodes: [], camp: null, animals: {},
      ritualReady: false, guidePlace: false, altarPlaced: false, altarBroken: false,
    };
    const poses = new Map();
    const effects = [];
    let hoverTarget = null;
    // 纸艺铰链弹起：每个立牌首次出现时记时，0.6s 内带 overshoot 立起来。
    const standeeBorn = new Map();

    const CREATURE_STAGE_SHEETS = new Set([
      'deer_young', 'deer_old',
      'ibex_young', 'ibex_old',
      'fox_young', 'fox_old',
      'pheasant_young', 'pheasant_old',
      'marten_young', 'marten_old',
      'egret_young', 'egret_old',
      'frog_young', 'frog_old',
      'hedgehog_young', 'hedgehog_old',
    ]);
    const LANDMARK_IDS = ['altar', 'workshop', 'granary', 'shelter'];
    const LEADER_CLANS = ['orc', 'elf', 'human', 'dryad', 'fungi', 'river', 'moth'];
    const BUILT_PLANTS = new Set(['sapling', 'berry_growing', 'berry_ripe', 'grove', 'grass', 'sedge', 'fungus']);
    const BUILT_BUILDINGS = new Set([
      'shelter_1', 'shelter_2', 'shelter_3',
      'workshop_1', 'workshop_2', 'workshop_3',
      'granary_1', 'granary_2', 'granary_3',
      'campfire_lit', 'campfire_unlit',
    ]);
    const BUILT_PEOPLE = new Set([
      'young_resident', 'young_smith', 'young_warrior',
      'adult_resident', 'adult_smith', 'adult_warrior',
      'old_resident', 'old_smith', 'old_warrior',
    ]);
    const CREATURE_SPECS = {
      deer: { size: 4.8, speed: 0.46, rx: 30, ry: 16 },
      ibex: { size: 4.2, speed: 0.48, rx: 28, ry: 15 },
      fox: { size: 3.6, speed: 0.62, rx: 24, ry: 13 },
      pheasant: { size: 3.2, speed: 0.58, rx: 20, ry: 11 },
      marten: { size: 3.2, speed: 0.64, rx: 20, ry: 11 },
      egret: { size: 3.8, speed: 0.38, rx: 18, ry: 10 },
      frog: { size: 2.6, speed: 0.44, rx: 14, ry: 8 },
      hedgehog: { size: 2.6, speed: 0.32, rx: 14, ry: 8 },
      beaver: { size: 3.8, speed: 0.42, rx: 20, ry: 12, single: true },
      bee: { size: 2.8, speed: 0.86, rx: 22, ry: 14, single: true },
      beetle: { size: 2.6, speed: 0.36, rx: 14, ry: 8, single: true },
      owl: { size: 3.6, speed: 0.56, rx: 24, ry: 14, single: true },
    };

    // 纸艺开关在模块顶层 PAPER_MODE 定义；局部别名保持下文可读。
    const paperMode = PAPER_MODE;
    let paperSheetCanvas = null;
    const getPaperSheet = () => {
      if (!paperSheetCanvas) paperSheetCanvas = makePaperSheet(256, 11);
      return paperSheetCanvas;
    };

    const textureLoader = new THREE.TextureLoader();
    const loadTex = (url, sheetGrid = 1) => new Promise((resolve) => {
      textureLoader.load(
        url,
        (tex) => {
          tex.colorSpace = THREE.SRGBColorSpace;
          tex.minFilter = THREE.LinearFilter;
          tex.magFilter = THREE.LinearFilter;
          if (paperMode && tex.image) {
            try {
              // 纸片化处理：纸纹 + 切边 + 接触暗化 + 牛皮纸背。
              // sheetGrid=4 的动物序列帧：整张处理，切边按每帧 alpha 生效；接触暗化按每格做。
              const faces = makePaperCardFaces(tex.image, getPaperSheet(), sheetGrid);
              const front = new THREE.CanvasTexture(faces.front);
              front.colorSpace = THREE.SRGBColorSpace;
              front.minFilter = THREE.LinearFilter;
              front.magFilter = THREE.LinearFilter;
              const back = new THREE.CanvasTexture(faces.back);
              back.colorSpace = THREE.SRGBColorSpace;
              front.userData.paperBack = back;
              front.userData.paperColor = faces.avg;
              resolve(front);
            } catch (err) {
              resolve(tex); // 纸片化失败则退回原贴图，不让画面崩
            }
          } else {
            resolve(tex);
          }
        },
        undefined,
        () => resolve(null)
      );
    });

    const creatureTextures = new Map();
    const creaturePanicTextures = new Map();
    const CREATURE_PANIC_IDS = ['ibex', 'deer', 'pheasant', 'frog', 'fox', 'egret', 'marten', 'hedgehog', 'beaver', 'bee', 'beetle', 'owl'];
    const sheepTextures = new Map();
    const landmarkTextures = new Map();
    const leaderTextures = new Map();
    const leaderPanicTextures = new Map();
    const plantTextures = new Map();
    const buildingTextures = new Map();
    const peopleTextures = new Map();

    // 贴图用相对路径（相对页面 base 解析）：本地 dev 页面在 /dist/index.html、
    // 线上部署根目录即 dist 内容，绝对路径 /dist/assets/... 线上会 404（立牌静默消失）。
    // 相对 assets/... 在两种 base 下都能命中。
    Promise.all([
      ...Object.keys(CREATURE_SPECS).map((sid) =>
        loadTex(`assets/iso/creatures/${sid}.png`, CREATURE_SPECS[sid].single ? 1 : 4).then((t) => t && creatureTextures.set(sid, t))),
      ...CREATURE_PANIC_IDS.map((sid) =>
        loadTex(`assets/iso/creatures/${sid}_panic.png?v=1`, 1).then((t) => t && creaturePanicTextures.set(sid, t))),
      ...[...CREATURE_STAGE_SHEETS].map((key) =>
        loadTex(`assets/iso/creatures/${key}.png`, 4).then((t) => t && creatureTextures.set(key, t))),
      ...LANDMARK_IDS.map((lid) =>
        loadTex(`assets/iso/landmarks/${lid}.png?v=10`).then((t) => t && landmarkTextures.set(lid, t))),
      // 祭坛断面片：十字插片的第二片纸（剖面），只给 altar 用，不进 LANDMARK_IDS。
      loadTex('assets/iso/landmarks/altar_side.png?v=10')
        .then((t) => t && landmarkTextures.set('altar_side', t)),
      ...LEADER_CLANS.map((cid) =>
        loadTex(`assets/iso/leaders/${cid}.png?v=6`).then((t) => t && leaderTextures.set(cid, t))),
      loadTex('assets/iso/leaders/moth_panic.png?v=1').then((t) => t && leaderPanicTextures.set('moth', t)),
      ...[...BUILT_PLANTS].map((id) =>
        loadTex(`assets/iso/plants/${id}.png?v=6`).then((t) => t && plantTextures.set(id, t))),
      ...[...BUILT_BUILDINGS].map((id) =>
        loadTex(`assets/iso/buildings/${id}.png?v=6`).then((t) => t && buildingTextures.set(id, t))),
      ...[...BUILT_PEOPLE].map((id) =>
        loadTex(`assets/iso/people/${id}.png?v=6`).then((t) => t && peopleTextures.set(id, t))),
      (window.FrontierPuppet ? window.FrontierPuppet.preload('assets/iso/puppets').then(() => {
        puppetTextures.forEach((t) => t.dispose());
        puppetTextures.clear();
      }) : Promise.resolve()),
    ]);

    const puppetTextures = new Map();
    function getPuppetTexture(clan, entry, panic = false) {
      if (!window.FrontierPuppet || !THREE) return null;
      const stage = 'adult';
      const appKey = entry.appearance ? `${entry.appearance.outfitHue}_${entry.appearance.widthScale ?? 1}_${entry.appearance.heightScale ?? 1}` : 'def';
      const key = `${clan}:${entry.uid ?? 'l'}:${stage}:${appKey}:${panic ? 'panic' : 'idle'}`;
      let tex = puppetTextures.get(key);
      if (tex) return tex;
      const canvas = window.FrontierPuppet.buildPuppetCanvas({
        race: clan,
        stage,
        appearance: entry.appearance,
        uid: entry.uid ?? -1,
        panic,
        outline: true,
      });
      if (!canvas) return null;
      tex = new THREE.CanvasTexture(canvas);
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.minFilter = THREE.LinearFilter;
      tex.magFilter = THREE.LinearFilter;
      tex.userData.walkFrames = 1;
      tex.needsUpdate = true;
      puppetTextures.set(key, tex);
      return tex;
    }

    const makePaperStickerTex = (size, drawFn) => {
      const c = document.createElement('canvas');
      c.width = size;
      c.height = size;
      const g = c.getContext('2d');
      if (g) drawFn(g, size);
      const t = new THREE.CanvasTexture(c);
      t.colorSpace = THREE.SRGBColorSpace;
      t.minFilter = THREE.LinearFilter;
      t.magFilter = THREE.LinearFilter;
      return t;
    };

    // 旋转失衡表情贴片（手绘纸艺白边风格）：惊呼冒汗 / >_< 慌张 / 晕乎星星
    const panicExprTextures = [
      makePaperStickerTex(128, (g) => {
        g.fillStyle = '#fff9eb';
        g.strokeStyle = '#3b3326';
        g.lineWidth = 6;
        g.beginPath();
        g.roundRect(14, 18, 100, 86, 28);
        g.fill();
        g.stroke();
        // 感叹号
        g.fillStyle = '#d95b38';
        g.beginPath();
        g.roundRect(40, 32, 13, 34, 6);
        g.fill();
        g.beginPath();
        g.arc(46.5, 79, 7, 0, Math.PI * 2);
        g.fill();
        // 蓝色冷汗滴
        g.fillStyle = '#5bb5e8';
        g.strokeStyle = '#2d5c7a';
        g.lineWidth = 3.5;
        g.beginPath();
        g.moveTo(82, 34);
        g.quadraticCurveTo(99, 60, 96, 73);
        g.arc(82, 73, 14, 0, Math.PI);
        g.quadraticCurveTo(65, 60, 82, 34);
        g.closePath();
        g.fill();
        g.stroke();
      }),
      makePaperStickerTex(128, (g) => {
        g.fillStyle = '#fff9eb';
        g.strokeStyle = '#3b3326';
        g.lineWidth = 6;
        g.beginPath();
        g.roundRect(12, 20, 104, 84, 28);
        g.fill();
        g.stroke();
        // > < 惊慌眼
        g.strokeStyle = '#3b3326';
        g.lineWidth = 7;
        g.lineCap = 'round';
        g.lineJoin = 'round';
        g.beginPath();
        g.moveTo(31, 44); g.lineTo(48, 54); g.lineTo(31, 64);
        g.moveTo(97, 44); g.lineTo(80, 54); g.lineTo(97, 64);
        g.stroke();
        // 波浪惊呼小嘴
        g.fillStyle = '#d95b38';
        g.beginPath();
        g.ellipse(64, 81, 11, 8, 0, 0, Math.PI * 2);
        g.fill();
        g.strokeStyle = '#3b3326';
        g.lineWidth = 3.5;
        g.stroke();
      }),
      makePaperStickerTex(128, (g) => {
        g.fillStyle = '#fff9eb';
        g.strokeStyle = '#3b3326';
        g.lineWidth = 6;
        g.beginPath();
        g.roundRect(14, 18, 100, 86, 28);
        g.fill();
        g.stroke();
        // 晕眩螺旋 + 小星星
        g.strokeStyle = '#c9852b';
        g.lineWidth = 5.5;
        g.lineCap = 'round';
        g.beginPath();
        for (let a = 0; a < Math.PI * 4.5; a += 0.25) {
          const r = a * 2.1;
          const x = 64 + Math.cos(a) * r;
          const y = 62 + Math.sin(a) * r * 0.72;
          if (a === 0) g.moveTo(x, y); else g.lineTo(x, y);
        }
        g.stroke();
        g.fillStyle = '#f2be42';
        for (const [sx, sy] of [[32, 38], [95, 42]]) {
          g.beginPath();
          g.arc(sx, sy, 6, 0, Math.PI * 2);
          g.fill();
        }
      }),
    ];

    // 防倒辅助纸片贴图：人物挥舞手臂 / 飞禽扑腾翅膀 / 四足急刹防滑尘印
    const antiFallTextures = {
      arm: makePaperStickerTex(64, (g) => {
        g.lineCap = 'round';
        g.strokeStyle = '#fff9ee';
        g.lineWidth = 18;
        g.beginPath(); g.moveTo(12, 42); g.quadraticCurveTo(32, 26, 48, 20); g.stroke();
        g.strokeStyle = '#3b3326';
        g.lineWidth = 12;
        g.beginPath(); g.moveTo(12, 42); g.quadraticCurveTo(32, 26, 48, 20); g.stroke();
        g.strokeStyle = '#e8c49b';
        g.lineWidth = 7;
        g.beginPath(); g.moveTo(12, 42); g.quadraticCurveTo(32, 26, 48, 20); g.stroke();
        g.fillStyle = '#f3d4b2';
        g.strokeStyle = '#3b3326';
        g.lineWidth = 2.5;
        g.beginPath(); g.arc(49, 19, 7.5, 0, Math.PI * 2); g.fill(); g.stroke();
      }),
      wing: makePaperStickerTex(64, (g) => {
        g.fillStyle = '#f7f1e1';
        g.strokeStyle = '#3b3326';
        g.lineWidth = 3.5;
        g.beginPath();
        g.moveTo(8, 38);
        g.quadraticCurveTo(22, 12, 54, 16);
        g.quadraticCurveTo(46, 36, 28, 44);
        g.quadraticCurveTo(18, 46, 8, 38);
        g.closePath();
        g.fill();
        g.stroke();
        g.strokeStyle = '#c5b89a';
        g.lineWidth = 2.5;
        g.beginPath();
        g.moveTo(18, 36); g.lineTo(42, 24);
        g.moveTo(22, 40); g.lineTo(38, 32);
        g.stroke();
      }),
      skid: makePaperStickerTex(64, (g) => {
        g.fillStyle = '#f5eedc';
        g.strokeStyle = '#7c6b51';
        g.lineWidth = 3;
        for (const [cx, cy, r] of [[20, 44, 10], [34, 38, 12], [48, 45, 8]]) {
          g.beginPath(); g.arc(cx, cy, r, 0, Math.PI * 2); g.fill(); g.stroke();
        }
      }),
      hammer: makePaperStickerTex(64, (g) => {
        // 纸艺白边木锤
        g.lineCap = 'round';
        g.strokeStyle = '#fff9ee';
        g.lineWidth = 14;
        g.beginPath(); g.moveTo(14, 50); g.lineTo(40, 22); g.stroke();
        g.strokeStyle = '#5a412a';
        g.lineWidth = 8;
        g.beginPath(); g.moveTo(14, 50); g.lineTo(40, 22); g.stroke();
        g.strokeStyle = '#b58450';
        g.lineWidth = 4.5;
        g.beginPath(); g.moveTo(14, 50); g.lineTo(40, 22); g.stroke();
        g.save();
        g.translate(42, 20);
        g.rotate(-0.68);
        g.fillStyle = '#8b6844';
        g.strokeStyle = '#fff9ee';
        g.lineWidth = 5;
        g.beginPath(); g.roundRect(-13, -8, 26, 16, 4); g.stroke();
        g.fill();
        g.strokeStyle = '#3b3326';
        g.lineWidth = 2.5;
        g.stroke();
        g.restore();
      }),
    };

    const standeePool = [];
    const STANDEE_THICK = 0.12;
    const shadowDiscGeo = new THREE.CircleGeometry(1, 16);
    const shadowDiscMat = new THREE.MeshBasicMaterial({ color: 0x2a241c, transparent: true, opacity: 0.24, depthWrite: false });

    function acquireStandee(index) {
      if (index < standeePool.length) {
        const entry = standeePool[index];
        entry.group.visible = true;
        return entry;
      }
      const group = new THREE.Group();
      const pivot = new THREE.Group();
      const shadow = new THREE.Mesh(shadowDiscGeo, shadowDiscMat);
      shadow.rotation.x = -Math.PI / 2;
      shadow.position.y = 0.04;
      const THICK = STANDEE_THICK;
      const geo = new THREE.PlaneGeometry(1, 1);
      const mat = new THREE.MeshLambertMaterial({
        alphaTest: 0.12,
        transparent: true,
        side: THREE.DoubleSide,
      });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.castShadow = true;
      mesh.receiveShadow = false;
      let backMesh = null;
      if (paperMode) {
        const backMat = new THREE.MeshLambertMaterial({ transparent: true, alphaTest: 0.12, side: THREE.FrontSide });
        backMesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), backMat);
        backMesh.rotation.y = Math.PI;
        backMesh.position.z = -THICK * 0.6;
        backMesh.castShadow = false;
        mesh.position.z = THICK * 0.4;
        mesh.userData.backMesh = backMesh;
      }
      const flapGeo = new THREE.PlaneGeometry(1, 1);
      const flapMatL = new THREE.MeshBasicMaterial({ map: antiFallTextures.arm, transparent: true, alphaTest: 0.1, side: THREE.DoubleSide, depthWrite: false });
      const flapMatR = new THREE.MeshBasicMaterial({ map: antiFallTextures.arm, transparent: true, alphaTest: 0.1, side: THREE.DoubleSide, depthWrite: false });
      const flapL = new THREE.Mesh(flapGeo, flapMatL);
      const flapR = new THREE.Mesh(flapGeo, flapMatR);
      flapL.visible = false;
      flapR.visible = false;
      const panicMat = new THREE.MeshBasicMaterial({ map: panicExprTextures[0], transparent: true, alphaTest: 0.1, side: THREE.DoubleSide, depthWrite: false });
      const panicBadge = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), panicMat);
      panicBadge.visible = false;
      panicBadge.renderOrder = 14;
      pivot.add(mesh, flapL, flapR, panicBadge);
      if (backMesh) pivot.add(backMesh);
      group.add(shadow, pivot);
      standeeGroup.add(group);
      const entry = { group, pivot, shadow, mesh, geo, mat, backMesh, flapL, flapR, flapMatL, flapMatR, panicBadge, panicMat };
      standeePool.push(entry);
      return entry;
    }

    // 祭坛：CC0 风化石台浮雕本体（FreeGameAssets/Surge）+ 程序化纸艺装饰。
    // 石台几何来自 altar-stone-geo.js（离线导出的 GLB，480 面），不引入 GLTFLoader。
    // 装饰严格用 PAPER 色板：三级纸台阶、发光水晶簇、烛台、苔藓与垂落藤蔓。
    let altarModel = null;

    // 三角面 / 四边形面（带 UV + 法线），拼山墙与坡屋顶用。
    function triGeo(a, b, c) {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute([...a, ...b, ...c], 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 0.5, 1], 2));
      g.computeVertexNormals();
      return g;
    }
    function quadGeo(a, b, c, d) {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute([...a, ...b, ...c, ...a, ...c, ...d], 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 1, 1, 0, 0, 1, 1, 0, 1], 2));
      g.computeVertexNormals();
      return g;
    }

    // ---- 祭坛纸艺装饰构件（配色取 PAPER 色板）----
    const ALTAR_PAL = Object.freeze({
      stock: 0xf4ead6, ink: 0x4a3524, lit: 0xfff0d8, kraft: 0xe8d3ac,
      step1: 0xe0cca6, step2: 0xeadab9, moss: 0x7d8a5e, mossDk: 0x5f6b45,
      crystal: 0x8fd6cf, flame: 0xffd97a,
      // 状态灯：蓝=完成可抽牌（ritualReady），红=准备中（能量未满/今日已领）
      lampReady: 0x7cc4f5, lampReadyEm: 0x2f7fd8,
      lampWait: 0xf58b7a, lampWaitEm: 0xc4362a,
    });
    const altarPaperMat = (hex, extra) => new THREE.MeshLambertMaterial({
      color: hex, side: THREE.DoubleSide, ...(extra || {}),
    });
    // 纸艺台阶：暖牛皮纸侧面 + 一条 ink 切边 + 浅色顶面（不是整块黑边）
    function paperSlab(w, h, d, topHex) {
      const g = new THREE.Group();
      const edge = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), altarPaperMat(ALTAR_PAL.kraft));
      edge.castShadow = true; edge.receiveShadow = true; g.add(edge);
      const rim = new THREE.Mesh(new THREE.BoxGeometry(w + 0.004, h * 0.10, d + 0.004), altarPaperMat(ALTAR_PAL.ink));
      rim.position.y = h / 2 - h * 0.055; g.add(rim);
      const top = new THREE.Mesh(new THREE.BoxGeometry(w - 0.07, h * 0.06, d - 0.07), altarPaperMat(topHex));
      top.position.y = h / 2 - h * 0.01; top.receiveShadow = true; g.add(top);
      return g;
    }
    // 苔藓纸片簇：不规则多边形散片，带随机种子保证可复现
    function mossTuft(rng, count, spread, y) {
      const g = new THREE.Group();
      for (let i = 0; i < count; i++) {
        const s = 0.08 + rng() * 0.12;
        const shape = new THREE.Shape();
        const pts = 5 + Math.floor(rng() * 3);
        for (let k = 0; k < pts; k++) {
          const a = k / pts * Math.PI * 2; const rr = s * (0.7 + rng() * 0.6);
          const x = Math.cos(a) * rr, z = Math.sin(a) * rr;
          if (k === 0) shape.moveTo(x, z); else shape.lineTo(x, z);
        }
        shape.closePath();
        const m = new THREE.Mesh(new THREE.ShapeGeometry(shape), altarPaperMat(rng() > 0.5 ? ALTAR_PAL.moss : ALTAR_PAL.mossDk));
        m.rotation.x = -Math.PI / 2 + (rng() - 0.5) * 0.5;
        m.rotation.z = rng() * Math.PI;
        m.position.set((rng() - 0.5) * spread, y + (rng() - 0.5) * 0.05, (rng() - 0.5) * spread);
        m.castShadow = true; g.add(m);
      }
      return g;
    }
    // 发光水晶簇 · 祭坛状态灯：蓝=可抽牌、红=准备中。
    // 每颗晶体 = 半透外壳 + 通灵内芯；顶上一颗悬浮灯珠脉动；底座刻符文环。
    // setLamp(ready) 统一切 color+emissive，跟 sceneModel.ritualReady 联动；不进 tintMats，破败染色不碰发光件。
    function crystalCluster() {
      const g = new THREE.Group();
      const shellMats = [];   // 外壳（随状态变色）
      const coreMats = [];    // 内芯（随状态变色，更亮）
      const specs = [[0, 0, 0.28, 0], [0.15, 0.02, 0.18, 0.4], [-0.14, -0.03, 0.16, -0.5], [0.02, 0.13, 0.13, 0.9]];
      for (const [x, z, hh, rot] of specs) {
        const shell = new THREE.MeshLambertMaterial({
          color: ALTAR_PAL.lampReady, emissive: ALTAR_PAL.lampReadyEm,
          transparent: true, opacity: 0.82, side: THREE.DoubleSide,
        });
        const m = new THREE.Mesh(new THREE.OctahedronGeometry(1, 0), shell);
        m.scale.set(hh * 0.5, hh, hh * 0.5);
        m.rotation.z = rot * 0.4; m.rotation.y = rot;
        m.position.set(x, hh * 0.85, z); m.castShadow = true; g.add(m);
        shellMats.push(shell);
        // 通灵内芯：小一号八面体，暖白提亮，让晶体有"点亮"的层次
        const core = new THREE.MeshLambertMaterial({
          color: ALTAR_PAL.lit, emissive: ALTAR_PAL.lampReadyEm, side: THREE.DoubleSide,
        });
        const inner = new THREE.Mesh(new THREE.OctahedronGeometry(1, 0), core);
        inner.scale.set(hh * 0.24, hh * 0.52, hh * 0.24);
        inner.rotation.copy(m.rotation);
        inner.position.copy(m.position);
        g.add(inner); coreMats.push(core);
      }
      // 悬浮灯珠：主晶体正上方一颗小球，脉动——远距离也能读出颜色状态
      const orbMat = new THREE.MeshLambertMaterial({
        color: ALTAR_PAL.lampReady, emissive: ALTAR_PAL.lampReadyEm, side: THREE.DoubleSide,
      });
      const orb = new THREE.Mesh(new THREE.SphereGeometry(0.075, 10, 8), orbMat);
      orb.position.set(0, 0.52, 0); g.add(orb);
      // 符文底座：一圈细刻线，随状态微亮
      const runeMat = new THREE.MeshLambertMaterial({
        color: ALTAR_PAL.lampReady, emissive: ALTAR_PAL.lampReadyEm, side: THREE.DoubleSide,
      });
      const runes = new THREE.Group();
      for (let i = 0; i < 8; i++) {
        const a = i / 8 * Math.PI * 2;
        const tick = new THREE.Mesh(new THREE.PlaneGeometry(0.06, 0.02), runeMat);
        tick.position.set(Math.cos(a) * 0.30, 0, Math.sin(a) * 0.30);
        tick.rotation.x = -Math.PI / 2; tick.rotation.z = -a;
        runes.add(tick);
      }
      g.add(runes);

      const apply = (ready) => {
        const c = ready ? ALTAR_PAL.lampReady : ALTAR_PAL.lampWait;
        const e = ready ? ALTAR_PAL.lampReadyEm : ALTAR_PAL.lampWaitEm;
        for (const m of shellMats) { m.color.setHex(c); m.emissive.setHex(e); }
        for (const m of coreMats) m.emissive.setHex(e);
        orbMat.color.setHex(c); orbMat.emissive.setHex(e);
        runeMat.color.setHex(c); runeMat.emissive.setHex(e);
      };
      return { group: g, orb, setLamp: apply };
    }
    // 烛台：石座 + 奶白蜡烛 + 暖黄火焰
    function altarCandle() {
      const g = new THREE.Group();
      const base = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.11, 0.05, 8), altarPaperMat(ALTAR_PAL.kraft));
      base.position.y = 0.025; g.add(base);
      const body = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.05, 0.22, 8), altarPaperMat(ALTAR_PAL.lit));
      body.position.y = 0.16; body.castShadow = true; g.add(body);
      const flame = new THREE.Mesh(new THREE.ConeGeometry(0.03, 0.09, 6),
        new THREE.MeshLambertMaterial({ color: ALTAR_PAL.flame, emissive: 0xffa62b }));
      flame.position.y = 0.32; g.add(flame);
      return g;
    }
    // 石台浮雕几何：从离线导出的 GLB 数据构造 BufferGeometry
    function altarStoneGeo() {
      const d = window.ALTAR_STONE_GEO;
      if (!d) return null;
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(d.position, 3));
      if (d.normal) g.setAttribute('normal', new THREE.Float32BufferAttribute(d.normal, 3));
      if (d.uv) g.setAttribute('uv', new THREE.Float32BufferAttribute(d.uv, 2));
      if (d.index) g.setIndex(d.index); else if (!d.normal) g.computeVertexNormals();
      return g;
    }

    function acquireAltarModel(tex, sideTex) {
      if (altarModel) return altarModel;
      const group = new THREE.Group();
      group.rotation.y = home.angle - 0.62;
      const shadow = new THREE.Mesh(shadowDiscGeo, shadowDiscMat);
      shadow.rotation.x = -Math.PI / 2;
      shadow.position.y = 0.04;
      group.add(shadow);

      // 单位祭坛（约 2.35 宽 × 1.6 高，pose 时按 size 整体缩放）。
      const model = new THREE.Group();
      const tintMats = [];   // 破败染色时才改色的材质（石台/台阶）；发光件不染，保留点亮感
      const rng = paperRand(20261213);

      // 1) 三级暖牛皮纸台阶底座
      const s1 = paperSlab(2.35, 0.16, 1.55, ALTAR_PAL.step1); s1.position.y = 0.08; model.add(s1);
      const s2 = paperSlab(2.05, 0.16, 1.30, ALTAR_PAL.step2); s2.position.y = 0.23; model.add(s2);
      const s3 = paperSlab(1.78, 0.15, 1.08, ALTAR_PAL.stock);  s3.position.y = 0.38; model.add(s3);
      s1.traverse(o => { if (o.material) tintMats.push(o.material); });
      s2.traverse(o => { if (o.material) tintMats.push(o.material); });
      s3.traverse(o => { if (o.material) tintMats.push(o.material); });

      // 2) 浮雕石台本体（离线 GLB 几何）：居中落在顶层台阶上
      const stoneGeo = altarStoneGeo();
      let stoneTopY = 0.46;
      if (stoneGeo) {
        // 深暖褐石台：场景暖光很强，浅米色会跟台阶撞色、浮雕被冲没；深褐保留雕花对比
        const stoneMat = new THREE.MeshLambertMaterial({ color: 0xa8916d, side: THREE.DoubleSide });
        const stone = new THREE.Mesh(stoneGeo, stoneMat);
        stone.castShadow = true; stone.receiveShadow = true;
        // GLB 石台原始宽 1.505、高 0.752、深 0.71；保持在单位模型的 1.5 宽
        const bb = new THREE.Box3().setFromBufferAttribute(stoneGeo.getAttribute('position'));
        const c = bb.getCenter(new THREE.Vector3());
        stone.position.set(-c.x, 0.46 - bb.min.y, -c.z);
        stone.castShadow = true;
        model.add(stone);
        tintMats.push(stoneMat);
        stoneTopY = 0.46 + (bb.max.y - bb.min.y);
      }

      // 3) 中央水晶簇 + 石圆盘底座
      const disc = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.36, 0.05, 16), altarPaperMat(ALTAR_PAL.kraft));
      disc.position.y = stoneTopY + 0.025; disc.castShadow = true; model.add(disc);
      tintMats.push(disc.material);
      const cry = crystalCluster(); cry.group.position.y = stoneTopY + 0.04; model.add(cry.group);

      // 4) 两侧烛台
      const cL = altarCandle(); cL.position.set(-0.52, stoneTopY, 0.16); model.add(cL);
      const cR = altarCandle(); cR.position.set(0.52, stoneTopY, 0.16); model.add(cR);

      // 5) 苔藓纸片：台阶缝 + 石台顶边缘
      const m1 = mossTuft(rng, 26, 2.1, 0.16); model.add(m1);
      const m2 = mossTuft(rng, 18, 1.6, 0.31); model.add(m2);
      const m3 = mossTuft(rng, 20, 1.35, stoneTopY + 0.02); model.add(m3);
      [m1, m2, m3].forEach(g => g.traverse(o => { if (o.material) tintMats.push(o.material); }));

      // 6) 垂落藤蔓（细纸带）
      for (let i = 0; i < 7; i++) {
        const len = 0.18 + rng() * 0.30;
        const vine = new THREE.Mesh(new THREE.PlaneGeometry(0.045, len),
          altarPaperMat(rng() > 0.5 ? ALTAR_PAL.moss : ALTAR_PAL.mossDk));
        vine.position.set((rng() - 0.5) * 1.4, stoneTopY - len / 2 + 0.03, 0.55 + (rng() - 0.5) * 0.1);
        vine.rotation.y = rng() * 0.5 - 0.25; vine.castShadow = true; model.add(vine);
        tintMats.push(vine.material);
      }

      group.add(model);
      standeeGroup.add(group);
      altarModel = { group, shadow, model, tintMats, cry };
      return altarModel;
    }

    // 每帧给祭坛落位：贴地高度读地形、弹起、破败染色、阴影缩放。
    function poseAltar(now) {
      const asset = sceneModel.altarPlaced
        ? (landmarkTextures.get('altar') ? resolveStandeeAsset({ kind: 'altar', id: 'altar' }) : null)
        : null;
      if (!asset) {
        if (altarModel) altarModel.group.visible = false;
        return;
      }
      const model = acquireAltarModel(asset.tex, landmarkTextures.get('altar_side'));
      const { wx, wz } = saveToWorld(ALTAR_SITE);
      const size = asset.size;
      model.group.visible = true;
      model.group.position.set(wx, terrainHeight(wx, wz), wz);
      let born = standeeBorn.get('altar:altar');
      if (born === undefined) { born = now; standeeBorn.set('altar:altar', born); }
      let flap = 1;
      if (paperMode && !paused) {
        const age = Math.min(1, (now - born) / 600);
        flap = 1 - Math.exp(-6.5 * age) * Math.cos(age * Math.PI * 2.2);
      }
      // 单位模型 2.35 宽，映射到 size=7.4 → 缩放 ≈ 3.15；弹起时轻微起伏
      const unitScale = size / 2.35;
      const s = unitScale * (paperMode ? 0.94 + flap * 0.06 : 1);
      model.model.scale.setScalar(s);
      model.model.position.y = 0;
      // 破败染色：只染石台/台阶/苔藓，发光水晶与烛火保持点亮
      for (const m of model.tintMats) {
        if (!m.userData.baseColor) m.userData.baseColor = m.color.getHex();
        const base = new THREE.Color(m.userData.baseColor);
        base.multiply(new THREE.Color(asset.tint));
        m.color.copy(base);
      }
      // 状态灯：可抽牌(ritualReady)=蓝，准备中=红。悬浮灯珠缓慢脉动。
      const ready = Boolean(sceneModel.ritualReady);
      if (model.cry) {
        model.cry.setLamp(ready);
        const bob = Math.sin(now * 0.0035) * 0.035;
        model.cry.orb.position.y = 0.52 + bob;
        const s = 1 + Math.sin(now * 0.005) * 0.16;
        model.cry.orb.scale.setScalar(s);
      }
      model.shadow.scale.set(size * 0.42, size * 0.32, 1);
    }

    const effectPool = [];
    const effectGeo = new THREE.RingGeometry(0.7, 1.0, 24);
    function acquireEffectMesh(index) {
      if (index < effectPool.length) {
        const mesh = effectPool[index];
        mesh.visible = true;
        return mesh;
      }
      const mat = new THREE.MeshBasicMaterial({ color: 0xa4e8c4, side: THREE.DoubleSide, transparent: true, opacity: 0.7, depthWrite: false });
      const mesh = new THREE.Mesh(effectGeo, mat);
      mesh.rotation.x = -Math.PI / 2;
      mesh.position.y = 0.08;
      effectsGroup.add(mesh);
      effectPool.push(mesh);
      return mesh;
    }

    const raycaster = new THREE.Raycaster();
    const groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
    const ndcVec = new THREE.Vector2();
    const hitVec = new THREE.Vector3();

    let viewTween = null;

    function updateCamera() {
      const angle = view.angle ?? home.angle;
      const pitch = clamp(view.pitch ?? home.pitch, 0.35, 1.25);
      const zoom = clamp(view.zoom ?? 1, 0.32, 2.5);
      const tx = (view.pan?.x ?? 0) * 0.08;
      const tz = (view.pan?.z ?? 0) * 0.08;
      const d = 112 / zoom;
      camera.position.set(
        tx + d * Math.cos(pitch) * Math.sin(angle),
        d * Math.sin(pitch),
        tz + d * Math.cos(pitch) * Math.cos(angle)
      );
      camera.lookAt(tx, 0, tz);
      camera.updateMatrixWorld();
    }

    function resize() {
      const bounds = host.getBoundingClientRect();
      rect = {
        left: bounds.left,
        top: bounds.top,
        width: Math.max(1, bounds.width),
        height: Math.max(1, bounds.height),
      };
      camera.aspect = rect.width / rect.height;
      camera.updateProjectionMatrix();
      renderer.setSize(rect.width, rect.height, false);
      updateCamera();
    }

    function clientToWorld(client) {
      const nx = ((client.x - rect.left) / rect.width) * 2 - 1;
      const ny = -((client.y - rect.top) / rect.height) * 2 + 1;
      ndcVec.set(nx, ny);
      raycaster.setFromCamera(ndcVec, camera);
      // 地面有起伏，不能再与 y=0 平面求交；改为沿射线步进求与高度场的交点。
      const origin = raycaster.ray.origin;
      const dir = raycaster.ray.direction;
      let prevT = 0;
      let prevDiff = origin.y - terrainHeight(origin.x, origin.z);
      const maxT = 600;
      const step = 0.6;
      for (let t = step; t <= maxT; t += step) {
        const x = origin.x + dir.x * t;
        const y = origin.y + dir.y * t;
        const z = origin.z + dir.z * t;
        const diff = y - terrainHeight(x, z);
        if (diff <= 0 && prevDiff > 0) {
          // 线性插值细化交点。
          const k = prevDiff / (prevDiff - diff);
          const hit = prevT + (t - prevT) * k;
          hitVec.set(origin.x + dir.x * hit, origin.y + dir.y * hit, origin.z + dir.z * hit);
          return { wx: hitVec.x, wz: hitVec.z };
        }
        prevT = t;
        prevDiff = diff;
      }
      if (raycaster.ray.intersectPlane(groundPlane, hitVec)) {
        return { wx: hitVec.x, wz: hitVec.z };
      }
      return { wx: 0, wz: 0 };
    }

    function projectLocal(point, lift = 0) {
      updateCamera();
      const { wx, wz } = saveToWorld(point);
      const groundY = terrainHeight(wx, wz);
      const v = new THREE.Vector3(wx, groundY + (lift || 0) * 0.14, wz);
      v.project(camera);
      const x = (v.x * 0.5 + 0.5) * rect.width;
      const y = (-v.y * 0.5 + 0.5) * rect.height;
      return {
        x, y, depth: wx + wz,
        visible: v.z < 1 && x >= -24 && x <= rect.width + 24 && y >= -24 && y <= rect.height + 24,
      };
    }

    function project(point, lift = 0) {
      const local = projectLocal(point, lift);
      const bounds = host.getBoundingClientRect();
      return { ...local, x: local.x + bounds.left, y: local.y + bounds.top };
    }

    function projectGround(point, local = false) {
      return local ? projectLocal(point, 0) : project(point, 0);
    }

    function pick(client, expanding = false) {
      updateCamera();
      const { wx, wz } = clientToWorld(client);
      const point = worldToSave(wx, wz);
      const now = performance.now();
      if (expanding === 'square') {
        hoverTarget = { point, valid: true, at: now };
        return { point, surface: 'edge', issue: '' };
      }
      const inside = sceneModel.patches.some(({ x, y, rx, ry }) =>
        Math.abs(point.x - x) <= rx + 1 && Math.abs(point.y - y) <= ry + 1);
      if (inside) {
        hoverTarget = { point, valid: true, at: now };
        return { point, surface: 'land', issue: '' };
      }
      if (expanding) {
        hoverTarget = { point, valid: true, at: now };
        return { point, surface: 'edge', issue: '' };
      }
      hoverTarget = { point, valid: false, at: now };
      return { point: null, surface: 'sky', issue: '这里是云海，请放到岛面。' };
    }

    function planeTransform() {
      const a = gridToSave(0, 0);
      const b = gridToSave(3, 0);
      const c = gridToSave(0, 3);
      const pa = projectLocal(a, 0);
      const pb = projectLocal(b, 0);
      const pc = projectLocal(c, 0);
      const dx1 = b.x - a.x;
      const dy2 = c.y - a.y;
      return {
        a: (pb.x - pa.x) / dx1,
        b: (pb.y - pa.y) / dx1,
        c: (pc.x - pa.x) / dy2,
        d: (pc.y - pa.y) / dy2,
        e: pa.x - ((pb.x - pa.x) / dx1) * a.x - ((pc.x - pa.x) / dy2) * a.y,
        f: pa.y - ((pb.y - pa.y) / dx1) * a.x - ((pc.y - pa.y) / dy2) * a.y,
      };
    }

    const expPaperMat = (opts) => (PK
      ? PK.paperMaterial({ ...opts, normalMap: paper?.normalMap || null })
      : new THREE.MeshStandardMaterial({ roughness: 0.94, metalness: 0, ...opts }));
    const expGrassTex = PAPER_MODE ? createPaperGrassTexture(THREE) : grassTex;
    expGrassTex.wrapS = THREE.RepeatWrapping;
    expGrassTex.wrapT = THREE.RepeatWrapping;
    const expGrassMat = expPaperMat({ map: expGrassTex, vertexColors: true, normalScale: 0.22 });
    const subtypePoolLookup = {
      'reed-marsh': { dx: 64, dy: 28, rx: 74, rz: 52, deep: 0x35727f, top: 0x6fa9b8, rim: 'shore' },
      'lotus-pond': { dx: 42, dy: 18, rx: 78, rz: 58, deep: 0x2c6e62, top: 0x5ca68e, rim: 'shore', lotus: true },
      'warm-spring': { dx: 56, dy: 22, rx: 64, rz: 48, deep: 0x58a2b2, top: 0xbde2ea, rim: 'stone', steam: true },
      'tidal-cove': { dx: 68, dy: 30, rx: 80, rz: 54, deep: 0x2f768c, top: 0x73b7ca, rim: 'sand' },
      'jade-lagoon': { dx: 48, dy: 24, rx: 68, rz: 54, deep: 0x225a52, top: 0x4b9380, rim: 'stone' },
      'silver-creek': { dx: 50, dy: 16, rx: 88, rz: 40, deep: 0x448394, top: 0x95c5d1, rim: 'shore' },
      'sun-temple': { dx: 68, dy: 24, rx: 52, rz: 38, deep: 0x35727f, top: 0x6fa9b8, rim: 'stone' },
      'moon-altar': { dx: 52, dy: 22, rx: 58, rz: 44, deep: 0x284e6e, top: 0x6c96bd, rim: 'stone' },
      'moss-arch': { dx: 64, dy: 26, rx: 48, rz: 36, deep: 0x306b61, top: 0x68a394, rim: 'stone' },
      'ember-shrine': { dx: 68, dy: 24, rx: 52, rz: 38, deep: 0x3c7682, top: 0x80b5bf, rim: 'stone' },
    };
    const poolMatsCache = new Map();
    const poolMat = (color, opacity) => {
      const k = `${color}:${opacity}`;
      if (!poolMatsCache.has(k)) {
        poolMatsCache.set(k, new THREE.MeshStandardMaterial({ color, roughness: 0.24, metalness: 0.06, transparent: true, opacity }));
      }
      return poolMatsCache.get(k);
    };
    const expTints = {
      shoal: new THREE.Color(0xd6ebcf),
      terrace: new THREE.Color(0xc9d7bc),
      meadowland: new THREE.Color(0xfbe394),
      ruinland: new THREE.Color(0xcad4cb),
      'lotus-pond': new THREE.Color(0xcbe8c8),
      'warm-spring': new THREE.Color(0xddecd9),
      'tidal-cove': new THREE.Color(0xe6e8c3),
      'jade-lagoon': new THREE.Color(0xc0dfc0),
      'silver-creek': new THREE.Color(0xd5ebdc),
      'rose-glade': new THREE.Color(0xf4d5ca),
      'clover-pasture': new THREE.Color(0xd9efb8),
      'sunlit-orchard': new THREE.Color(0xfbe7a2),
      'moon-altar': new THREE.Color(0xbecbd1),
      'moss-arch': new THREE.Color(0xc6d9c2),
      default: new THREE.Color(0xffffff),
    };
    const expTreeKits = {
      pine: buildTreeParts(THREE, 'pine'),
      fir: buildTreeParts(THREE, 'fir'),
      oak: buildTreeParts(THREE, 'oak'),
      oakGold: buildTreeParts(THREE, 'oakGold'),
      maple: buildTreeParts(THREE, 'maple'),
      birch: buildTreeParts(THREE, 'birch'),
    };
    const expPartMats = new Map();
    const expPartMat = (tex, tint) => {
      const k = `${tex.uuid}:${tint}`;
      if (!expPartMats.has(k)) {
        expPartMats.set(k, new THREE.MeshLambertMaterial({
          map: tex, color: tint, transparent: true, alphaTest: 0.3, side: THREE.DoubleSide,
        }));
      }
      return expPartMats.get(k);
    };
    const addPaperTree = (parent, kind, x, y, z, size, lean = 0) => {
      const kit = expTreeKits[kind];
      if (!kit) return;
      const tg = new THREE.Group();
      tg.position.set(x, y, z);
      const trunk = new THREE.Mesh(expAssets.crossGeo, expPartMat(kit.trunk, 0xffffff));
      trunk.scale.set(size * 0.5, size * 0.95, size * 0.2);
      trunk.position.set(0, size * 0.4, 0);
      trunk.rotation.z = lean * 0.4;
      trunk.castShadow = true;
      tg.add(trunk);
      for (const L of kit.layers) {
        const m = new THREE.Mesh(expAssets.crossGeo, expPartMat(L.t, L.tint));
        m.scale.set(size * L.w, size * L.h, size * L.w);
        m.position.set(size * L.x, size * L.y, size * L.z);
        m.rotation.z = lean * (0.5 + L.y);
        m.castShadow = true;
        tg.add(m);
      }
      tg.userData.swaySeed = x * 0.7 + z * 1.1;
      if (!parent.userData.swayTrees) parent.userData.swayTrees = [];
      parent.userData.swayTrees.push(tg);
      parent.add(tg);
    };
    const expAssets = {
      edgeMat: expPaperMat({ map: makeCardEdgeTexture(THREE, layerTones.grass, layerTones.cream), normalScale: 0.5, side: THREE.DoubleSide }),
      kraftMats: [layerTones.kraft.a, layerTones.kraft.b, layerTones.kraft.c].map((tone, idx) =>
        expPaperMat({ map: makeKraftTexture(THREE, tone, { stitch: idx === 0 }), normalScale: 0.5, side: THREE.DoubleSide })),
      shelfMat: expPaperMat({ color: layerTones.kraft.lip, normalScale: 0.3, side: THREE.DoubleSide }),
      bottomCapMat: expPaperMat({ color: layerTones.kraft.c.floor, normalScale: 0.3, side: THREE.DoubleSide }),
      grassMat: expGrassMat,
      shoreRimMat: expPaperMat({ color: 0xe2d2b0, normalScale: 0.2, side: THREE.DoubleSide }),
      stoneRimMat: expPaperMat({ color: 0xbcb39c, normalScale: 0.25, side: THREE.DoubleSide }),
      waterDeepMat: new THREE.MeshStandardMaterial({ color: 0x35727f, roughness: 0.26, metalness: 0.08, transparent: true, opacity: 0.94 }),
      waterTopMat: new THREE.MeshStandardMaterial({ color: 0x6fa9b8, roughness: 0.2, metalness: 0.05, transparent: true, opacity: 0.5 }),
      crossGeo: makeCrossGeometry(THREE),
      decoMats: {
        bush: new THREE.MeshLambertMaterial({ map: makeFloraTexture(THREE, 'bush'), transparent: true, alphaTest: 0.3, side: THREE.DoubleSide }),
        sedge: new THREE.MeshLambertMaterial({ map: makeFloraTexture(THREE, 'sedge'), transparent: true, alphaTest: 0.3, side: THREE.DoubleSide }),
        stone: new THREE.MeshLambertMaterial({ map: makeFloraTexture(THREE, 'stone'), transparent: true, alphaTest: 0.3, side: THREE.DoubleSide }),
      },
    };

    function patchNeighbors(patch, allPatches) {
      const tol = 14;
      let north = false, east = false, south = false, west = false;
      for (const other of allPatches) {
        if (other === patch) continue;
        const overlapX = Math.min(patch.x + patch.rx, other.x + other.rx) - Math.max(patch.x - patch.rx, other.x - other.rx);
        const overlapY = Math.min(patch.y + patch.ry, other.y + other.ry) - Math.max(patch.y - patch.ry, other.y - other.ry);
        if (overlapX > 20) {
          if (Math.abs((patch.y - patch.ry) - (other.y + other.ry)) < tol) north = true;
          if (Math.abs((other.y - other.ry) - (patch.y + patch.ry)) < tol) south = true;
        }
        if (overlapY > 20) {
          if (Math.abs((patch.x - patch.rx) - (other.x + other.rx)) < tol) west = true;
          if (Math.abs((other.x - other.rx) - (patch.x + patch.rx)) < tol) east = true;
        }
      }
      return { north, east, south, west };
    }

    function buildExpansionPatch(patch, adj) {
      const { wx, wz } = saveToWorld(patch);
      const w = Math.max(8, (patch.rx * 2 / BASE_ORIGIN.w) * 48);
      const h = Math.max(8, (patch.ry * 2 / BASE_ORIGIN.h) * 48);
      const g = new THREE.Group();
      g.position.set(wx, 0, wz);
      const pr = paperRand(Math.abs(Math.round(patch.x * 13 + patch.y * 31)) + patch.id.length * 97);

      const subtype = patch.subtype || '';
      const isMist = typeof patch.id === 'string' && patch.id.startsWith('mist-') && patch.phase !== 'joined';
      const poolCfg = !isMist && (subtypePoolLookup[subtype]
        || (patch.id === 'shoal' ? subtypePoolLookup['reed-marsh'] : patch.id === 'ruinland' ? subtypePoolLookup['sun-temple'] : null));
      const px = poolCfg ? (poolCfg.dx / (patch.rx * 2)) * w + (pr() - 0.5) * 1.8 : 0;
      const pz = poolCfg ? (poolCfg.dy / (patch.ry * 2)) * h + (pr() - 0.5) * 1.6 : 0;
      const prx = poolCfg ? Math.max(3.6, (poolCfg.rx / (patch.rx * 2)) * w * 0.94) : 1;
      const prz = poolCfg ? Math.max(2.8, (poolCfg.rz * 0.56 / (patch.ry * 2)) * h * 0.94) : 1;
      const waterY = BAY.waterY;
      const patchHeight = (lx, lz) => {
        let y = terrainHeight(wx + lx, wz + lz);
        if (!isMist && patch.id === 'terrace') {
          const u = lx / (w * 0.45), v = lz / (h * 0.45);
          const r2 = u * u + v * v;
          if (r2 < 1) {
            const mound = 0.5 * (1 + Math.cos(Math.PI * Math.sqrt(r2)));
            y += mound * (subtype === 'wind-meadow' ? 2.1 : subtype === 'moss-crag' ? 3.5 : 3.1);
          }
        }
        return y;
      };

      // 1. 细分顶面：主岛已去除内侧白边，扩展地块严丝合缝对接；风台做高台隆起、湿地/古墟下凹水盆。
      const SEG = 20;
      const topGeo = new THREE.PlaneGeometry(w, h, SEG, SEG);
      const pos = topGeo.attributes.position;
      const uv = topGeo.attributes.uv;
      const colors = new Float32Array(pos.count * 3);
      const biomeTint = expTints[subtype] ?? expTints[patch.id] ?? expTints.default;
      const baseColor = new THREE.Color(0xffffff);
      const rimColor = new THREE.Color(0xe6dec8);
      const tmpColor = new THREE.Color();
      const cornerRound = (lx, lz) => {
        const hw = w / 2, hh = h / 2, r = 1.2;
        const roundNW = !adj.north && !adj.west && lx < -hw + r && lz < -hh + r;
        const roundNE = !adj.north && !adj.east && lx > hw - r && lz < -hh + r;
        const roundSW = !adj.south && !adj.west && lx < -hw + r && lz > hh - r;
        const roundSE = !adj.south && !adj.east && lx > hw - r && lz > hh - r;
        if (!roundNW && !roundNE && !roundSW && !roundSE) return [lx, lz];
        const cx = lx < 0 ? -hw + r : hw - r;
        const cz = lz < 0 ? -hh + r : hh - r;
        const dx = lx - cx, dz = lz - cz;
        const dist = Math.hypot(dx, dz);
        if (dist > r && dist > 1e-4) return [cx + (dx / dist) * r, cz + (dz / dist) * r];
        return [lx, lz];
      };
      for (let i = 0; i < pos.count; i += 1) {
        const rawX = pos.getX(i);
        const rawZ = -pos.getY(i);
        const [lx, lz] = cornerRound(rawX, rawZ);
        pos.setX(i, lx);
        pos.setY(i, -lz);
        uv.setXY(i, (wx + lx) / 24, (wz + lz) / 24);
        let y = patchHeight(lx, lz);
        if (poolCfg) {
          const d = Math.hypot((lx - px) / prx, (lz - pz) / prz);
          if (d < 1.0) y = Math.min(y, waterY - 1.15);
          else if (d < 1.18) {
            const t = (d - 1.0) / 0.18;
            y = (waterY - 0.18) * (1 - t) + y * t;
          }
        }
        pos.setZ(i, y);
        const dShared = Math.min(
          adj.north ? Math.max(0, lz + h / 2) : Infinity,
          adj.south ? Math.max(0, h / 2 - lz) : Infinity,
          adj.west ? Math.max(0, lx + w / 2) : Infinity,
          adj.east ? Math.max(0, w / 2 - lx) : Infinity
        );
        const dOuter = Math.min(
          !adj.north ? Math.max(0, lz + h / 2) : Infinity,
          !adj.south ? Math.max(0, h / 2 - lz) : Infinity,
          !adj.west ? Math.max(0, lx + w / 2) : Infinity,
          !adj.east ? Math.max(0, w / 2 - lx) : Infinity
        );
        const warp = Math.sin((wx + lx) * 0.42 + (wz + lz) * 0.31) * 1.35
          + Math.cos((wx + lx) * 0.85 - (wz + lz) * 0.72) * 0.65;
        const blend = Math.max(0, Math.min(1, (dShared + warp) / 4.2));
        const smooth = blend * blend * (3 - 2 * blend);
        tmpColor.copy(baseColor).lerp(biomeTint, smooth);
        if (dOuter < 0.65) {
          const rimMix = 1 - dOuter / 0.65;
          tmpColor.lerp(rimColor, rimMix * 0.72);
        }
        colors[i * 3] = tmpColor.r;
        colors[i * 3 + 1] = tmpColor.g;
        colors[i * 3 + 2] = tmpColor.b;
      }
      pos.needsUpdate = true;
      uv.needsUpdate = true;
      topGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
      topGeo.computeVertexNormals();
      if (isMist || patch.id !== 'terrace') {
        applyAnalyticalNormals(topGeo, wx, wz, poolCfg
          ? (lx, lz) => Math.hypot((lx - px) / prx, (lz - pz) / prz) < 1.22
          : null);
      }
      const topMat = isMist ? mistTopMat : expAssets.grassMat;
      const topMesh = new THREE.Mesh(topGeo, topMat);
      topMesh.rotation.x = -Math.PI / 2;
      topMesh.position.y = 0.012;
      topMesh.receiveShadow = true;
      g.add(topMesh);

      // 2. 凹陷水盆：按子类型切换岸沿、水色及荷叶/温泉雾气装饰。
      if (poolCfg) {
        const rimGeo = new THREE.RingGeometry(0.92, poolCfg.rim === 'sand' ? 1.28 : 1.16, 28);
        const rim = new THREE.Mesh(rimGeo, poolCfg.rim === 'stone' ? expAssets.stoneRimMat : expAssets.shoreRimMat);
        rim.rotation.x = -Math.PI / 2;
        rim.scale.set(prx, prz, 1);
        rim.position.set(px, waterY + 0.12, pz);
        rim.receiveShadow = true;
        g.add(rim);
        const wDeep = new THREE.Mesh(new THREE.CircleGeometry(1.02, 24), poolMat(poolCfg.deep, 0.94));
        wDeep.rotation.x = -Math.PI / 2;
        wDeep.scale.set(prx, prz, 1);
        wDeep.position.set(px, waterY, pz);
        const wTop = new THREE.Mesh(new THREE.CircleGeometry(0.94, 24), poolMat(poolCfg.top, 0.52));
        wTop.rotation.x = -Math.PI / 2;
        wTop.scale.set(prx, prz, 1);
        wTop.position.set(px, waterY + 0.05, pz);
        g.add(wDeep, wTop);
        g.userData.waterPool = { top: wTop, deep: wDeep, baseY: waterY };
        if (poolCfg.lotus) {
          const padMat = new THREE.MeshStandardMaterial({ color: 0x5c9658, roughness: 0.85, side: THREE.DoubleSide });
          const bloomMat = new THREE.MeshStandardMaterial({ color: 0xf4a8b8, roughness: 0.7 });
          for (let li = 0; li < 6; li += 1) {
            const ang = (li / 6) * Math.PI * 2 + pr() * 0.5;
            const lx = px + Math.cos(ang) * prx * (0.28 + pr() * 0.42);
            const lz = pz + Math.sin(ang) * prz * (0.28 + pr() * 0.42);
            const pad = new THREE.Mesh(new THREE.CircleGeometry(0.55 + pr() * 0.28, 12), padMat);
            pad.rotation.x = -Math.PI / 2;
            pad.position.set(lx, waterY + 0.08, lz);
            g.add(pad);
            if (li % 2 === 0) {
              const fl = new THREE.Mesh(new THREE.DodecahedronGeometry(0.24, 0), bloomMat);
              fl.position.set(lx, waterY + 0.22, lz);
              g.add(fl);
            }
          }
        }
        if (poolCfg.steam) {
          const steamMat = new THREE.MeshStandardMaterial({ color: 0xf5f9fa, transparent: true, opacity: 0.42, roughness: 1 });
          for (let si = 0; si < 4; si += 1) {
            const puff = new THREE.Mesh(new THREE.DodecahedronGeometry(0.65 + pr() * 0.45, 0), steamMat);
            puff.position.set(px + (pr() - 0.5) * prx * 0.9, waterY + 0.55 + pr() * 0.5, pz + (pr() - 0.5) * prz * 0.8);
            g.add(puff);
          }
        }
      }

      // 3. 纸艺三层牛皮纸断崖（仅在没有相邻地块的暴露外缘生成，邻接面隐藏以实现无缝拼合）。
      const PER_SIDE = 6;
      const ring = [];
      const sides = [
        { name: 'north', exposed: !adj.north, pts: (t) => [-w / 2 + t * w, -h / 2] },
        { name: 'east', exposed: !adj.east, pts: (t) => [w / 2, -h / 2 + t * h] },
        { name: 'south', exposed: !adj.south, pts: (t) => [w / 2 - t * w, h / 2] },
        { name: 'west', exposed: !adj.west, pts: (t) => [-w / 2, h / 2 - t * h] },
      ];
      const totalSegs = sides.length * PER_SIDE;
      for (let sIdx = 0; sIdx < sides.length; sIdx += 1) {
        const side = sides[sIdx];
        for (let k = 0; k < PER_SIDE; k += 1) {
          const t = k / PER_SIDE;
          const [rawX, rawZ] = side.pts(t);
          const [lx, lz] = cornerRound(rawX, rawZ);
          const len = Math.hypot(lx, lz) || 1;
          ring.push({ x: lx, z: lz, nx: lx / len, nz: lz / len, exposed: side.exposed, u: (sIdx * PER_SIDE + k) / totalSegs });
        }
      }
      const expandRing = (out) => ring.map((p) => ({ ...p, x: p.x + p.nx * out, z: p.z + p.nz * out }));
      const surfY = (p) => terrainHeight(wx + p.x, wz + p.z) + 0.012;
      const coreBot = (p) => surfY(p) - PAPER_LAYERS.core;
      const handCut = (y, amp, phase) => (p) => y
        + (Math.sin(p.u * Math.PI * 2 * 3 + phase) * 0.58 + Math.sin(p.u * Math.PI * 2 * 7 + phase * 1.7) * 0.36) * amp;
      const cutA = handCut(-3.6, 0.4, 1.7);
      const cutB = handCut(-7.6, 0.45, 3.9);
      const baseAt = (p) => PAPER_LAYERS.base + Math.sin(p.u * Math.PI * 2 * 6 + 1.1) * 0.34;

      const addExposedWall = (rPts, topFn, botFn, mat) => {
        const N = rPts.length;
        const vPos = [], vUv = [], vIdx = [];
        for (let i = 0; i < N; i += 1) {
          const p = rPts[i];
          vPos.push(p.x, topFn(p), p.z, p.x, botFn(p), p.z);
          vUv.push(p.u * 28, 1, p.u * 28, 0);
        }
        for (let i = 0; i < N; i += 1) {
          if (!rPts[i].exposed) continue;
          const j = (i + 1) % N;
          const a = i * 2, b = j * 2, c = j * 2 + 1, d = i * 2 + 1;
          vIdx.push(a, d, c, a, c, b);
        }
        if (!vIdx.length) return;
        const geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.Float32BufferAttribute(vPos, 3));
        geo.setAttribute('uv', new THREE.Float32BufferAttribute(vUv, 2));
        geo.setIndex(vIdx);
        geo.computeVertexNormals();
        const mesh = new THREE.Mesh(geo, mat);
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        g.add(mesh);
      };

      const addExposedShelf = (innerR, outerR, yFn) => {
        const N = innerR.length;
        const sPos = [], sIdx = [];
        for (let i = 0; i < N; i += 1) {
          sPos.push(innerR[i].x, yFn(innerR[i]), innerR[i].z, outerR[i].x, yFn(outerR[i]), outerR[i].z);
        }
        for (let i = 0; i < N; i += 1) {
          if (!innerR[i].exposed) continue;
          const j = (i + 1) % N;
          const a = i * 2, b = j * 2, c = j * 2 + 1, d = i * 2 + 1;
          sIdx.push(a, b, c, a, c, d);
        }
        if (!sIdx.length) return;
        const geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.Float32BufferAttribute(sPos, 3));
        geo.setIndex(sIdx);
        geo.computeVertexNormals();
        const mesh = new THREE.Mesh(geo, expAssets.shelfMat);
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        g.add(mesh);
      };

      const r0 = expandRing(0);
      const r1 = expandRing(0.26);
      const r2 = expandRing(0.52);
      addExposedWall(r0, surfY, coreBot, expAssets.edgeMat);
      addExposedWall(r0, coreBot, cutA, expAssets.kraftMats[0]);
      addExposedWall(r1, cutA, cutB, expAssets.kraftMats[1]);
      addExposedWall(r2, cutB, baseAt, expAssets.kraftMats[2]);
      addExposedShelf(r0, r1, cutA);
      addExposedShelf(r1, r2, cutB);

      // 底面封口
      {
        const N = r2.length;
        const capPos = [], capIdx = [];
        for (const p of r2) capPos.push(p.x, baseAt(p), p.z);
        capPos.push(0, PAPER_LAYERS.base, 0);
        for (let i = 0; i < N; i += 1) capIdx.push(i, (i + 1) % N, N);
        const capGeo = new THREE.BufferGeometry();
        capGeo.setAttribute('position', new THREE.Float32BufferAttribute(capPos, 3));
        capGeo.setIndex(capIdx);
        capGeo.computeVertexNormals();
        const cap = new THREE.Mesh(capGeo, expAssets.bottomCapMat);
        cap.receiveShadow = true;
        g.add(cap);
      }

      // 4. 各地貌标志性 3D 景观 + 随机化点缀 + 跨接壤树林
      if (!isMist) {
        if (adj.north) addPaperTree(g, patch.id === 'terrace' ? 'pine' : 'birch', -w * 0.25 + (pr() - 0.5) * 4, patchHeight(-w * 0.25, -h * 0.44), -h * 0.44, 6.2 + pr() * 1.4, (pr() - 0.5) * 0.08);
        if (adj.west) addPaperTree(g, patch.id === 'meadowland' ? 'oakGold' : 'fir', -w * 0.44, patchHeight(-w * 0.44, h * 0.12), h * 0.12 + (pr() - 0.5) * 4, 5.8 + pr() * 1.4, (pr() - 0.5) * 0.08);
        if (adj.south) addPaperTree(g, patch.id === 'terrace' ? 'fir' : 'birch', w * 0.22 + (pr() - 0.5) * 4, patchHeight(w * 0.22, h * 0.44), h * 0.44, 5.8 + pr() * 1.4, (pr() - 0.5) * 0.08);
        if (adj.east) addPaperTree(g, patch.id === 'meadowland' ? 'maple' : 'pine', w * 0.44, patchHeight(w * 0.44, -h * 0.16), -h * 0.16 + (pr() - 0.5) * 4, 6.0 + pr() * 1.4, (pr() - 0.5) * 0.08);

        if (patch.id === 'terrace') {
          const treeCount = 5 + Math.floor(pr() * 3);
          for (let ti = 0; ti < treeCount; ti += 1) {
            const tx = (pr() - 0.5) * w * 0.72;
            const tz = (pr() - 0.5) * h * 0.72;
            const kind = pr() < 0.55 ? 'pine' : 'fir';
            addPaperTree(g, kind, tx, patchHeight(tx, tz), tz, 6.2 + pr() * 2.2, (pr() - 0.5) * 0.07);
          }
          for (let si = 0; si < 5; si += 1) {
            const sx = (pr() - 0.5) * w * 0.72;
            const sz = (pr() - 0.5) * h * 0.72;
            const szScale = 2.0 + pr() * 1.2;
            const sprite = new THREE.Mesh(expAssets.crossGeo, expAssets.decoMats.stone);
            sprite.scale.set(szScale, szScale, szScale);
            sprite.position.set(sx, patchHeight(sx, sz) + szScale * 0.42, sz);
            sprite.rotation.y = pr() * Math.PI;
            sprite.castShadow = true;
            g.add(sprite);
          }
        } else if (patch.id === 'meadowland') {
          for (let ti = 0; ti < 3; ti += 1) {
            const tx = (pr() - 0.5) * w * 0.72;
            const tz = (pr() - 0.5) * h * 0.72;
            addPaperTree(g, ti % 2 === 0 ? 'oakGold' : 'maple', tx, patchHeight(tx, tz), tz, 6.4 + pr() * 1.8, (pr() - 0.5) * 0.07);
          }
          const flowerColors = [0xf4d35e, 0xe88b7d, 0xf7f1dc, 0xeeb15d, 0xd88fd8];
          const stemMat = new THREE.MeshStandardMaterial({ color: 0x5c7c46, roughness: 0.9 });
          for (let fi = 0; fi < 26; fi += 1) {
            const fx = (pr() - 0.5) * w * 0.78;
            const fz = (pr() - 0.5) * h * 0.76;
            const fy = patchHeight(fx, fz);
            const fl = new THREE.Group();
            fl.position.set(fx, fy, fz);
            const head = new THREE.Mesh(
              new THREE.DodecahedronGeometry(0.32 + pr() * 0.14, 0),
              new THREE.MeshStandardMaterial({ color: flowerColors[fi % flowerColors.length], roughness: 0.75 })
            );
            head.position.y = 0.28;
            const base = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.13, 0.25, 6), stemMat);
            base.position.y = 0.12;
            fl.add(base, head);
            g.add(fl);
          }
        } else if (patch.id === 'ruinland') {
          const stoneMat = expPaperMat({ color: 0xcbc2aa, normalScale: 0.35 });
          const capMat = expPaperMat({ color: 0x768b58, normalScale: 0.25 });
          const pillarCount = 4 + Math.floor(pr() * 2);
          for (let pi = 0; pi < pillarCount; pi += 1) {
            const ang = (pi / pillarCount) * Math.PI * 1.35 + pr() * 0.4;
            const rad = 5.5 + pr() * 5.0;
            const rx = -w * 0.12 + Math.cos(ang) * rad;
            const rz = -h * 0.12 + Math.sin(ang) * rad;
            const rh = 2.0 + pr() * 2.4;
            const tilt = (pr() - 0.5) * 0.14;
            const ry = patchHeight(rx, rz);
            const pil = new THREE.Mesh(new THREE.BoxGeometry(1.05, rh, 1.05), stoneMat);
            pil.position.set(rx, ry + rh / 2, rz);
            pil.rotation.z = tilt;
            pil.castShadow = true;
            const moss = new THREE.Mesh(new THREE.BoxGeometry(1.12, 0.26, 1.12), capMat);
            moss.position.set(rx, ry + rh + 0.06, rz);
            moss.rotation.z = tilt;
            g.add(pil, moss);
          }
          const lx = -w * 0.18 + (pr() - 0.5) * 3;
          const lz = -h * 0.18 + (pr() - 0.5) * 3;
          const lintel = new THREE.Mesh(new THREE.BoxGeometry(3.8, 0.68, 0.9), stoneMat);
          lintel.position.set(lx, patchHeight(lx, lz) + 2.8, lz);
          lintel.rotation.set(0.06, pr() * 0.8, -0.14);
          lintel.castShadow = true;
          g.add(lintel);
        } else if (patch.id === 'shoal') {
          for (let si = 0; si < 7; si += 1) {
            const ang = (si / 7) * Math.PI * 2 + pr() * 0.4;
            const rx = px + Math.cos(ang) * prx * (1.02 + pr() * 0.25);
            const rz = pz + Math.sin(ang) * prz * (1.02 + pr() * 0.25);
            const sz = 1.8 + pr() * 1.0;
            const kind = si % 3 === 0 ? 'stone' : 'sedge';
            const sprite = new THREE.Mesh(expAssets.crossGeo, expAssets.decoMats[kind]);
            sprite.scale.set(sz, sz, sz);
            sprite.position.set(rx, patchHeight(rx, rz) + sz * 0.42, rz);
            sprite.rotation.y = pr() * Math.PI;
            sprite.castShadow = true;
            g.add(sprite);
          }
        }

        const edgeDecos = [
          !adj.north && !adj.west ? [-w * 0.4, -h * 0.4, 'bush', 1.9] : null,
          !adj.north && !adj.east ? [w * 0.38, -h * 0.38, patch.id === 'ruinland' ? 'stone' : 'bush', 1.8] : null,
          !adj.south && !adj.west ? [-w * 0.38, h * 0.38, patch.id === 'terrace' ? 'stone' : 'bush', 1.9] : null,
          !adj.south && !adj.east ? [w * 0.38, h * 0.38, poolCfg ? 'sedge' : 'bush', 1.8] : null,
        ].filter(Boolean);
        for (const [dx, dz, kind, size] of edgeDecos) {
          const sprite = new THREE.Mesh(expAssets.crossGeo, expAssets.decoMats[kind]);
          const sy = patchHeight(dx, dz);
          sprite.scale.set(size, size, size);
          sprite.position.set(dx, sy + size * 0.42, dz);
          sprite.rotation.y = (dx * 0.7 + dz * 0.4);
          sprite.castShadow = true;
          g.add(sprite);
        }
      }
      return g;
    }

    const camp3dGroup = new THREE.Group();
    threeScene.add(camp3dGroup);
    const previewGroup = new THREE.Group();
    threeScene.add(previewGroup);
    let previewKey = '';
    const camp3dMeshes = new Map();
    const campGeoCache = {
      box: new THREE.BoxGeometry(1, 1, 1),
      post: new THREE.BoxGeometry(1, 1, 1),
      stone: new THREE.IcosahedronGeometry(0.55, 0),
      soft: new THREE.IcosahedronGeometry(0.58, 1),
      cone: new THREE.ConeGeometry(0.55, 1, 7),
    };
    const campMatCache = new Map();
    const getCampMat = (colorHex) => {
      if (!campMatCache.has(colorHex)) {
        campMatCache.set(colorHex, expPaperMat({ color: colorHex, normalScale: 0.25 }));
      }
      return campMatCache.get(colorHex);
    };
    const CAMP_GLB_SPECS = {
      shelter: { url: 'assets/models/house.glb', targetSpan: 9.2, ry: 0.25 },
      granary: { url: 'assets/models/storage-hut.glb', targetSpan: 8.6, ry: -0.35 },
      workshop: { url: 'assets/models/storage-shed.glb', targetSpan: 8.4, ry: 0.15 },
    };
    const campGlbCache = new Map();
    const loadCampGlb = (url) => {
      if (campGlbCache.has(url)) return campGlbCache.get(url);
      if (typeof THREE.GLTFLoader !== 'function') return Promise.reject(new Error('GLTFLoader missing'));
      const p = new Promise((resolve, reject) => {
        const loader = new THREE.GLTFLoader();
        loader.load(url, (gltf) => {
          const root = gltf.scene || gltf.scenes?.[0];
          if (!root) {
            reject(new Error('Empty glTF scene'));
            return;
          }
          root.traverse((child) => {
            if (!child.isMesh) return;
            child.castShadow = true;
            child.receiveShadow = true;
            const mats = Array.isArray(child.material) ? child.material : [child.material];
            for (const mat of mats) {
              if (!mat) continue;
              if (mat.alphaTest > 0 || mat.transparent) child.receiveShadow = false;
              if (typeof mat.roughness === 'number') mat.roughness = Math.max(mat.roughness, 0.82);
              if (typeof mat.metalness === 'number') mat.metalness = Math.min(mat.metalness, 0.08);
            }
          });
          root.updateMatrixWorld(true);
          const box = new THREE.Box3().setFromObject(root);
          const center = box.getCenter(new THREE.Vector3());
          const size = box.getSize(new THREE.Vector3());
          const holder = new THREE.Group();
          root.position.set(-center.x, -box.min.y, -center.z);
          holder.add(root);
          holder.userData.rawSpan = Math.max(size.x, size.z) || 1;
          resolve(holder);
        }, undefined, reject);
      });
      campGlbCache.set(url, p);
      return p;
    };
    const CLAN_HOUSE_STYLES = {
      human: { postColor: 0x8c663e, plankColor: 0xc79e67 },
      orc: { postColor: 0x4f3a2a, plankColor: 0x7a624b },
      elf: { postColor: 0x6f8c5e, plankColor: 0xd9cfa8 },
      dryad: { postColor: 0x5e452e, plankColor: 0x7ca158 },
      fungi: { postColor: 0xd9c3a5, plankColor: 0xd94b4b },
      river: { postColor: 0x63442b, plankColor: 0xb38b59 },
    };

    // 5 大非人类种族专属 3D 建筑几何体（人类保留 house.glb 经典瓦房，其余 5 族拥有完全独立的建筑轮廓）
    function buildProceduralClanHouse(clan, level = 1) {
      const root = new THREE.Group();
      const lvlScale = level >= 3 ? 1.14 : level === 2 ? 1.07 : 1.0;
      root.scale.setScalar(lvlScale);
      root.rotation.y = 0.25;

      const matCache = new Map();
      const getMat = (color, opts = {}) => {
        const key = `${color}_${opts.basic ? 'b' : 's'}_${opts.flat ? 'f' : 'n'}`;
        if (matCache.has(key)) return matCache.get(key);
        const m = opts.basic
          ? new THREE.MeshBasicMaterial({ color })
          : new THREE.MeshStandardMaterial({
              color,
              roughness: opts.roughness ?? 0.88,
              metalness: 0.04,
              flatShading: Boolean(opts.flat),
            });
        matCache.set(key, m);
        return m;
      };

      const addMesh = (geo, color, pos = [0, 0, 0], scl = [1, 1, 1], rot = [0, 0, 0], opts = {}) => {
        const m = new THREE.Mesh(geo, getMat(color, opts));
        m.position.set(pos[0], pos[1], pos[2]);
        m.scale.set(scl[0], scl[1], scl[2]);
        m.rotation.set(rot[0], rot[1], rot[2]);
        if (!opts.basic) {
          m.castShadow = true;
          m.receiveShadow = true;
        }
        root.add(m);
        return m;
      };

      if (clan === 'fungi') {
        // 菌灵：精细双层蘑菇屋（石块地基 + 奶白菌柄墙体 + 菌褶环 + 红白斑点伞盖 + 孢子烟囱 + 门框窗框 + 成簇小蘑菇）
        addMesh(new THREE.CylinderGeometry(2.85, 3.05, 0.45, 16), 0x8a8376, [0, 0.22, 0], [1, 1, 1], [0, 0, 0], { flat: true });
        addMesh(new THREE.CylinderGeometry(2.08, 2.58, 3.0, 18), 0xf7efe0, [0, 1.82, 0]);
        addMesh(new THREE.TorusGeometry(2.55, 0.14, 8, 20), 0xd4c3a8, [0, 0.48, 0], [1, 1, 1], [Math.PI / 2, 0, 0]);
        // 菌褶与伞盖
        addMesh(new THREE.CylinderGeometry(3.75, 2.15, 0.48, 22), 0xebd8b7, [0, 3.25, 0]);
        addMesh(new THREE.SphereGeometry(3.95, 22, 14, 0, Math.PI * 2, 0, Math.PI * 0.54), 0xd4383a, [0, 3.3, 0], [1, 0.62, 1]);
        addMesh(new THREE.CylinderGeometry(0.32, 0.42, 0.85, 10), 0xc45e4a, [1.35, 5.25, -0.85]);
        addMesh(new THREE.TorusGeometry(0.34, 0.08, 6, 12), 0xf5ebd6, [1.35, 5.66, -0.85], [1, 1, 1], [Math.PI / 2, 0, 0]);
        for (const [ang, r, y, sc] of [
          [0.3, 2.3, 4.98, 0.62], [1.6, 2.55, 4.76, 0.52], [2.9, 2.2, 5.02, 0.64],
          [4.2, 2.6, 4.68, 0.54], [5.4, 2.1, 5.08, 0.48], [0.95, 3.3, 4.06, 0.46],
          [2.3, 3.35, 4.02, 0.36], [3.55, 3.25, 4.1, 0.48], [5.0, 3.2, 4.14, 0.42],
        ]) {
          addMesh(new THREE.SphereGeometry(sc, 10, 8), 0xfff8eb, [Math.cos(ang) * r, y, Math.sin(ang) * r], [1, 0.45, 1]);
        }
        // 木门框、门槛石与发光圆窗框
        addMesh(new THREE.BoxGeometry(1.55, 0.2, 0.75), 0x8f887b, [0, 0.42, 2.48]);
        addMesh(new THREE.BoxGeometry(1.42, 1.98, 0.32), 0x5c3622, [0, 1.32, 2.28]);
        addMesh(new THREE.BoxGeometry(1.18, 1.82, 0.38), 0x7d4c32, [0, 1.28, 2.32]);
        addMesh(new THREE.CylinderGeometry(0.62, 0.62, 0.38, 12), 0x7d4c32, [0, 2.18, 2.32], [1, 1, 1], [Math.PI / 2, 0, 0]);
        addMesh(new THREE.SphereGeometry(0.1, 6, 6), 0xf2cd5c, [0.36, 1.28, 2.54], [1, 1, 1], [0, 0, 0], { basic: true });
        for (const wx of [-1.48, 1.48]) {
          addMesh(new THREE.CylinderGeometry(0.46, 0.46, 0.28, 12), 0x6b422b, [wx, 2.02, 1.96], [1, 1, 1], [Math.PI / 2, 0, wx > 0 ? -0.55 : 0.55]);
          addMesh(new THREE.SphereGeometry(0.35, 10, 8), 0xffe484, [wx, 2.02, 2.02], [1, 1, 0.45], [0, 0, 0], { basic: true });
        }
        for (const [mx, mz, mh, capR] of [[-2.95, 1.75, 1.1, 0.85], [2.9, 1.45, 0.86, 0.68], [-2.55, 2.45, 0.58, 0.46]]) {
          addMesh(new THREE.CylinderGeometry(0.22, 0.28, mh, 10), 0xf5ebd6, [mx, mh * 0.5, mz]);
          addMesh(new THREE.SphereGeometry(capR, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.55), 0xd4383a, [mx, mh, mz], [1, 0.6, 1]);
          addMesh(new THREE.SphereGeometry(capR * 0.26, 8, 6), 0xfff8eb, [mx + 0.16, mh + capR * 0.45, mz + 0.14], [1, 0.5, 1]);
        }
      } else if (clan === 'river') {
        // 河族：精细依水高脚水屋（水洼芦苇荷叶 + 4 根深桩斜撑 + 围栏栈台 + 逐级木梯 + 船篷拱顶 + 挂灯木桨）
        const lift = 1.65;
        addMesh(new THREE.CylinderGeometry(4.25, 4.45, 0.14, 20), 0x8d7654, [0, 0.04, 0.4]);
        addMesh(new THREE.CylinderGeometry(3.8, 3.8, 0.16, 20), 0x4ea3ad, [0, 0.08, 0.4]);
        for (const [lx, lz, lr] of [[-2.5, 2.2, 0.65], [2.6, 1.9, 0.52], [-1.9, 3.1, 0.45]]) {
          addMesh(new THREE.CylinderGeometry(lr, lr, 0.18, 12), 0x6db062, [lx, 0.11, lz]);
        }
        // 水边芦苇
        for (const [rx, rz] of [[-3.3, 1.1], [-3.1, 1.5], [3.2, 1.2]]) {
          addMesh(new THREE.CylinderGeometry(0.05, 0.07, 1.45, 6), 0x638f48, [rx, 0.72, rz]);
          addMesh(new THREE.CylinderGeometry(0.09, 0.09, 0.35, 6), 0x6b472c, [rx, 1.38, rz]);
        }
        for (const [px, pz] of [[-2.5, -2.0], [2.5, -2.0], [-2.5, 2.0], [2.5, 2.0]]) {
          addMesh(new THREE.CylinderGeometry(0.28, 0.34, lift + 0.4, 10), 0x5c3e26, [px, (lift - 0.1) * 0.5, pz]);
        }
        // 桩间斜撑
        addMesh(new THREE.BoxGeometry(4.8, 0.14, 0.16), 0x6b4b2e, [0, lift * 0.55, 2.0], [1, 1, 1], [0, 0, 0.28]);
        addMesh(new THREE.BoxGeometry(4.8, 0.14, 0.16), 0x6b4b2e, [0, lift * 0.55, 2.0], [1, 1, 1], [0, 0, -0.28]);
        // 木栈平台与护栏
        addMesh(new THREE.BoxGeometry(5.6, 0.28, 4.7), 0x9e7448, [0, lift, 0]);
        addMesh(new THREE.BoxGeometry(5.5, 0.24, 1.6), 0xb38756, [0, lift, 2.65]);
        for (const [rx, rz] of [[-2.6, 3.3], [-1.0, 3.3], [1.0, 3.3], [2.6, 3.3]]) {
          addMesh(new THREE.CylinderGeometry(0.09, 0.09, 0.85, 6), 0x6b4b2e, [rx, lift + 0.45, rz]);
        }
        addMesh(new THREE.BoxGeometry(1.7, 0.1, 0.12), 0x7a5735, [-1.8, lift + 0.82, 3.3]);
        addMesh(new THREE.BoxGeometry(1.7, 0.1, 0.12), 0x7a5735, [1.8, lift + 0.82, 3.3]);
        // 逐级木台阶
        for (let step = 0; step < 5; step++) {
          const sy = lift * (1 - (step + 0.5) / 5);
          const sz = 3.45 + step * 0.42;
          addMesh(new THREE.BoxGeometry(1.35, 0.16, 0.42), 0x946b42, [0, sy, sz]);
        }
        // 竹编墙体 + 框柱 + 发光小窗
        addMesh(new THREE.BoxGeometry(4.4, 2.35, 3.6), 0xe6cfa4, [0, lift + 1.25, -0.2]);
        addMesh(new THREE.BoxGeometry(4.52, 0.18, 3.72), 0x8a643d, [0, lift + 2.32, -0.2]);
        for (const px of [-2.2, 2.2]) {
          for (const pz of [-2.0, 1.6]) {
            addMesh(new THREE.CylinderGeometry(0.16, 0.16, 2.5, 8), 0x6b4b2e, [px, lift + 1.3, pz]);
          }
        }
        // 船篷拱顶 + 木脊 + 垂吊渔灯 + 木桨
        addMesh(new THREE.CylinderGeometry(2.38, 2.38, 5.0, 16, 1, false, 0, Math.PI), 0x2c6e85, [0, lift + 2.38, -0.2], [1.0, 1.0, 0.72], [0, 0, Math.PI / 2], { flat: true });
        addMesh(new THREE.BoxGeometry(5.2, 0.24, 0.3), 0xd4b27a, [0, lift + 4.08, -0.2]);
        addMesh(new THREE.BoxGeometry(1.25, 1.85, 0.22), 0x5c3e26, [0, lift + 1.02, 1.6]);
        addMesh(new THREE.BoxGeometry(1.05, 1.7, 0.28), 0x4b7e8f, [0, lift + 0.98, 1.64]);
        addMesh(new THREE.SphereGeometry(0.24, 8, 6), 0xffe484, [1.25, lift + 1.65, 1.72], [1, 1.2, 0.5], [0, 0, 0], { basic: true });
        addMesh(new THREE.CylinderGeometry(0.22, 0.22, 1.8, 8), 0x735235, [-2.15, lift + 0.34, 2.5], [1, 1, 1], [0, 0.2, Math.PI / 2]);
        addMesh(new THREE.BoxGeometry(0.12, 2.2, 0.35), 0xb88954, [2.15, lift + 1.1, 1.85], [1, 1, 1], [0.25, 0, -0.2]);
      } else if (clan === 'orc') {
        // 兽人：精细石基兽皮战帐（八角块石底座 + 放射木骨架 + 兽皮大帐 + 双节巨角 + 兽皮门棚 + 尖刺木栅 + 部落战旗）
        addMesh(new THREE.CylinderGeometry(3.35, 3.65, 0.95, 8), 0x6e685f, [0, 0.48, 0], [1, 1, 1], [0, Math.PI / 8, 0], { flat: true });
        addMesh(new THREE.CylinderGeometry(2.95, 3.3, 1.45, 8), 0x5c4433, [0, 1.55, 0], [1, 1, 1], [0, Math.PI / 8, 0], { flat: true });
        addMesh(new THREE.ConeGeometry(3.85, 3.55, 8), 0x3f342d, [0, 3.92, 0], [1, 1, 1], [0, Math.PI / 8, 0], { flat: true });
        // 帐顶木肋骨
        for (let i = 0; i < 4; i++) {
          addMesh(new THREE.BoxGeometry(0.16, 4.1, 7.2), 0x59402c, [0, 3.85, 0], [0.2, 0.08, 1], [0, (i * Math.PI) / 4, 0]);
        }
        addMesh(new THREE.CylinderGeometry(0.78, 0.98, 0.55, 8), 0x6b4b32, [0, 5.45, 0]);
        for (const s of [-1, 1]) {
          addMesh(new THREE.ConeGeometry(0.38, 1.95, 8), 0xf2e6cf, [s * 0.95, 5.95, 0], [1, 1, 1], [0, 0, -s * 0.65], { flat: true });
        }
        // 门棚与铁钉木框
        addMesh(new THREE.BoxGeometry(1.85, 2.15, 0.65), 0x4f3927, [0, 1.35, 2.9]);
        addMesh(new THREE.BoxGeometry(1.45, 1.88, 0.72), 0x261d19, [0, 1.25, 2.92]);
        addMesh(new THREE.BoxGeometry(2.15, 0.34, 0.9), 0x735235, [0, 2.38, 2.95]);
        for (const [sx, sz, tilt] of [[-3.0, 2.35, 0.18], [-2.15, 2.95, 0.08], [2.15, 2.95, -0.08], [3.0, 2.35, -0.18]]) {
          addMesh(new THREE.ConeGeometry(0.25, 2.45, 6), 0x4f3927, [sx, 1.2, sz], [1, 1, 1], [0.1, 0, tilt], { flat: true });
        }
        addMesh(new THREE.CylinderGeometry(0.11, 0.14, 5.4, 8), 0x4a3423, [-3.45, 2.7, 0.6]);
        addMesh(new THREE.BoxGeometry(1.25, 1.6, 0.1), 0xb8352e, [-2.82, 4.45, 0.6]);
        addMesh(new THREE.BoxGeometry(0.35, 1.2, 0.14), 0x2b221e, [-2.82, 4.45, 0.6]);
      } else if (clan === 'elf') {
        // 精灵：银白树干 + 青翠层叠林冠 + 六角精雕架空平台 + 逐级木梯 + 尖顶精灵阁楼 + 悬挑金提灯
        const deckY = 2.45;
        // 优雅银白桦木树干 + 分层青翠树冠（与树精古橡树明显区分）
        addMesh(new THREE.CylinderGeometry(0.45, 0.68, 7.8, 12), 0xd8d0c0, [0, 3.9, 0], [1, 1, 1], [0, 0, 0], { flat: true });
        addMesh(new THREE.CylinderGeometry(0.54, 0.56, 0.28, 12), 0x6b5f52, [0, 1.4, 0]);
        addMesh(new THREE.CylinderGeometry(0.48, 0.5, 0.24, 12), 0x6b5f52, [0, 3.9, 0]);
        for (const [cy, cr, col] of [[6.2, 2.7, 0x2e7d63], [7.35, 2.2, 0x3b9476], [8.35, 1.55, 0x4ca888]]) {
          addMesh(new THREE.ConeGeometry(cr, 1.85, 8), col, [0.1, cy, -0.05], [1, 1, 1], [0, Math.PI / 8, 0], { flat: true });
        }
        for (const [sx, sz, rx, rz] of [[-1.6, 1.6, 0.35, 0.35], [1.6, 1.6, 0.35, -0.35], [-1.6, -1.6, -0.35, 0.35], [1.6, -1.6, -0.35, -0.35]]) {
          addMesh(new THREE.CylinderGeometry(0.14, 0.18, 2.9, 8), 0x7d6245, [sx * 0.68, deckY * 0.5, sz * 0.68], [1, 1, 1], [rx, 0, rz]);
        }
        // 环形精雕木栈台 + 护栏横杆
        addMesh(new THREE.BoxGeometry(5.6, 0.24, 1.65), 0xc7a36d, [0, deckY, 1.85]);
        addMesh(new THREE.BoxGeometry(5.6, 0.24, 1.65), 0xc7a36d, [0, deckY, -1.85]);
        addMesh(new THREE.BoxGeometry(1.7, 0.24, 2.3), 0xc7a36d, [-1.95, deckY, 0]);
        addMesh(new THREE.BoxGeometry(1.7, 0.24, 2.3), 0xc7a36d, [1.95, deckY, 0]);
        for (const [px, pz] of [[-2.55, 2.45], [2.55, 2.45], [-2.55, -2.45], [2.55, -2.45]]) {
          addMesh(new THREE.CylinderGeometry(0.09, 0.09, 1.0, 6), 0x7d6245, [px, deckY + 0.5, pz]);
        }
        addMesh(new THREE.BoxGeometry(5.1, 0.09, 0.1), 0x9e7d54, [0, deckY + 0.9, -2.45]);
        addMesh(new THREE.BoxGeometry(0.1, 0.09, 4.9), 0x9e7d54, [-2.55, deckY + 0.9, 0]);
        // 逐级木梯
        for (let step = 0; step < 6; step++) {
          const sy = deckY * (1 - (step + 0.5) / 6);
          const sz = 2.65 + step * 0.34;
          addMesh(new THREE.BoxGeometry(1.05, 0.14, 0.36), 0xb08754, [1.45, sy, sz]);
        }
        // 象牙白精灵阁楼 + 双层翠绿尖顶 + 金色塔尖 + 发光拱窗
        addMesh(new THREE.BoxGeometry(2.65, 2.1, 2.45), 0xf8f3e3, [-1.35, deckY + 1.12, -0.35]);
        addMesh(new THREE.ConeGeometry(2.25, 1.55, 6), 0x2b7a68, [-1.35, deckY + 2.85, -0.35], [1, 1, 1], [0, 0, 0], { flat: true });
        addMesh(new THREE.ConeGeometry(1.45, 1.45, 6), 0x39947c, [-1.35, deckY + 3.85, -0.35], [1, 1, 1], [0, 0, 0], { flat: true });
        addMesh(new THREE.SphereGeometry(0.22, 8, 6), 0xf5cf54, [-1.35, deckY + 4.65, -0.35]);
        addMesh(new THREE.BoxGeometry(0.9, 1.5, 0.25), 0x6b583e, [-1.35, deckY + 0.85, 0.92]);
        addMesh(new THREE.SphereGeometry(0.26, 8, 6), 0xffe484, [-1.35, deckY + 1.55, 0.98], [0.9, 1.1, 0.35], [0, 0, 0], { basic: true });
        for (const lx of [-2.45, 2.45]) {
          addMesh(new THREE.CylinderGeometry(0.08, 0.1, 1.4, 6), 0x6b583e, [lx, deckY + 0.95, 2.4]);
          addMesh(new THREE.SphereGeometry(0.32, 10, 8), 0xffe484, [lx, deckY + 1.75, 2.4], [1, 1.25, 1], [0, 0, 0], { basic: true });
        }
      } else if (clan === 'dryad') {
        // 树精：零人工木板！纯自然古橡树洞圣所（4 条粗壮盘根 + 树干内部雕刻树洞暖光门窗 + 青苔石阶 + 垂藤花朵大树冠）
        addMesh(new THREE.CylinderGeometry(1.55, 2.25, 4.4, 12), 0x614228, [0, 2.2, 0], [1, 1, 1], [0, 0, 0], { flat: true });
        addMesh(new THREE.CylinderGeometry(1.05, 1.5, 3.2, 10), 0x614228, [0, 5.4, 0], [1, 1, 1], [0, 0, 0], { flat: true });
        // 4 条外伸粗壮盘根
        for (const [rx, rz, ang] of [[-2.4, 1.8, -0.65], [2.4, 1.8, 0.65], [-2.2, -1.9, -2.4], [2.2, -1.9, 2.4]]) {
          addMesh(new THREE.BoxGeometry(0.85, 0.95, 2.15), 0x543820, [rx * 0.72, 0.42, rz * 0.72], [1, 1, 1], [0.22, ang, 0]);
        }
        // 树身下方天然树洞门与青苔石阶（无任何方形木栈台）
        addMesh(new THREE.CylinderGeometry(1.15, 1.35, 0.28, 10), 0x7a8a62, [0, 0.14, 2.35], [1, 1, 1], [0, 0, 0], { flat: true });
        addMesh(new THREE.CylinderGeometry(0.82, 0.95, 2.1, 10), 0x3b2616, [0, 1.05, 1.85]);
        addMesh(new THREE.SphereGeometry(0.62, 10, 8), 0xffe082, [0, 1.2, 2.15], [0.85, 1.35, 0.3], [0, 0, 0], { basic: true });
        // 树腰侧方树瘤树洞圆窗
        addMesh(new THREE.SphereGeometry(0.95, 10, 8), 0x593c23, [1.55, 2.75, 0.65], [1.1, 0.9, 1.0]);
        addMesh(new THREE.SphereGeometry(0.36, 8, 6), 0xffe082, [1.85, 2.75, 1.48], [1, 1, 0.35], [0, 0, 0], { basic: true });
        // 树干发光青翠灵纹苔斑
        addMesh(new THREE.SphereGeometry(0.38, 8, 6), 0x8ae68a, [-1.55, 2.1, 1.1], [0.9, 1.3, 0.35], [0, -0.7, 0], { basic: true });
        // 繁茂花朵古树冠 + 垂落藤蔓
        for (const [cx, cy, cz, cr, col] of [
          [0, 5.85, 0, 3.05, 0x4a8238], [-1.9, 5.15, 0.85, 2.15, 0x5c9944],
          [1.95, 5.25, -0.55, 2.2, 0x437834], [0.35, 7.1, 0.25, 2.25, 0x6aa850], [-1.05, 6.45, -1.3, 1.85, 0x558f40],
        ]) {
          addMesh(new THREE.DodecahedronGeometry(cr, 1), col, [cx, cy, cz], [1.18, 0.78, 1.15], [0, 0, 0], { flat: true });
        }
        // 垂挂藤蔓与粉金大花朵
        for (const [vx, vz, vh] of [[-2.4, 1.8, 1.9], [2.3, 1.5, 1.65], [-1.5, -2.1, 1.8]]) {
          addMesh(new THREE.CylinderGeometry(0.08, 0.05, vh, 6), 0x6aa850, [vx, 4.4 - vh * 0.5, vz]);
        }
        for (const [fx, fy, fz, col] of [
          [-1.5, 5.75, 2.35, 0xf7d354], [1.65, 5.45, 1.65, 0xf59eb8],
          [0.25, 7.85, 1.6, 0xf7d354], [-2.55, 4.95, 1.65, 0xf59eb8], [1.1, 6.95, -1.5, 0xf7d354],
        ]) {
          addMesh(new THREE.SphereGeometry(0.42, 8, 6), col, [fx, fy, fz], [1, 1, 1], [0, 0, 0], { basic: true });
        }
      }
      return root;
    }

    function enhanceHumanHouse(clone, targetGroup) {
      clone.traverse((ch) => {
        if (!ch.isMesh || !ch.material?.color) return;
        ch.material = ch.material.clone();
        const c = ch.material.color;
        const isRoof = c.r > c.b * 1.25 && c.r > 0.35;
        const isWall = !isRoof && c.r > 0.35 && c.g > 0.35 && Math.abs(c.r - c.b) < 0.14;
        if (isRoof) c.lerp(new THREE.Color(0xb35634), 0.72);
        else if (isWall) c.setHex(0xeae0c8);
      });
      clone.updateMatrixWorld(true);
      const box = new THREE.Box3().setFromObject(clone);
      const s = box.getSize(new THREE.Vector3());
      const c = box.getCenter(new THREE.Vector3());
      const host = targetGroup || clone;
      const glowMat = new THREE.MeshBasicMaterial({ color: 0xffd073 });
      const stoneMat = getCampMat(0x8e8677);
      const capStoneMat = getCampMat(0x766e60);
      const woodMat = getCampMat(0x5a3b24);
      const leafMat = getCampMat(0x6e8745);
      const add = (geo, mat, pos, scl) => {
        const m = new THREE.Mesh(geo, mat);
        m.position.set(pos[0], pos[1], pos[2]);
        m.scale.set(scl[0], scl[1], scl[2]);
        m.castShadow = mat !== glowMat;
        host.add(m);
        return m;
      };
      // 左侧河石壁炉烟囱 + 顶部石帽檐 + 袅袅白烟
      const cx = c.x - s.x * 0.28, cz = c.z - s.z * 0.05;
      add(campGeoCache.box, stoneMat, [cx, box.min.y + s.y * 0.68, cz], [s.x * 0.13, s.y * 0.52, s.z * 0.13]);
      add(campGeoCache.box, capStoneMat, [cx, box.min.y + s.y * 0.95, cz], [s.x * 0.16, s.y * 0.045, s.z * 0.16]);
      add(campGeoCache.stone, getCampMat(0xf5efe2), [cx, box.min.y + s.y * 1.03, cz], [s.x * 0.04, s.y * 0.04, s.z * 0.04]);
      add(campGeoCache.stone, getCampMat(0xf5efe2), [cx + s.x * 0.025, box.min.y + s.y * 1.09, cz - s.z * 0.015], [s.x * 0.032, s.y * 0.032, s.z * 0.032]);
      // 门前石台阶
      add(campGeoCache.box, stoneMat, [c.x - s.x * 0.02, box.min.y + s.y * 0.025, box.max.z - s.z * 0.06], [s.x * 0.22, s.y * 0.05, s.z * 0.14]);
      // 右侧壁面暖光小窗（侧墙）
      const swx = box.max.x - s.x * 0.06, swy = box.min.y + s.y * 0.34, swz = c.z + s.z * 0.04;
      add(campGeoCache.box, woodMat, [swx, swy, swz], [s.x * 0.04, s.y * 0.1, s.z * 0.1]);
      add(campGeoCache.box, glowMat, [swx + s.x * 0.012, swy, swz], [s.x * 0.026, s.y * 0.078, s.z * 0.078]);
      // 右侧带深胡桃木框与十字窗棂的暖光小窗
      const wx = c.x + s.x * 0.18, wy = box.min.y + s.y * 0.34, wz = box.max.z - s.z * 0.1;
      add(campGeoCache.box, woodMat, [wx, wy, wz], [s.x * 0.105, s.y * 0.105, s.z * 0.045]);
      add(campGeoCache.box, glowMat, [wx, wy, wz + s.z * 0.014], [s.x * 0.082, s.y * 0.082, s.z * 0.032]);
      add(campGeoCache.box, woodMat, [wx, wy, wz + s.z * 0.025], [s.x * 0.088, s.y * 0.012, s.z * 0.016]);
      add(campGeoCache.box, woodMat, [wx, wy, wz + s.z * 0.025], [s.x * 0.012, s.y * 0.088, s.z * 0.016]);
      // 窗台下方木花槽 + 绿叶花朵
      add(campGeoCache.box, woodMat, [wx, wy - s.y * 0.068, wz + s.z * 0.028], [s.x * 0.115, s.y * 0.032, s.z * 0.045]);
      for (const dx of [-0.032, 0, 0.032]) {
        add(campGeoCache.stone, leafMat, [wx + s.x * dx, wy - s.y * 0.046, wz + s.z * 0.032], [s.x * 0.022, s.y * 0.018, s.z * 0.022]);
      }
      add(campGeoCache.stone, getCampMat(0xe59843), [wx - s.x * 0.024, wy - s.y * 0.035, wz + s.z * 0.038], [s.x * 0.012, s.y * 0.012, s.z * 0.012]);
      add(campGeoCache.stone, getCampMat(0xd96857), [wx + s.x * 0.02, wy - s.y * 0.034, wz + s.z * 0.038], [s.x * 0.012, s.y * 0.012, s.z * 0.012]);
      // 门侧带铁艺支架与顶盖的精致小提灯
      const lx = c.x - s.x * 0.11, ly = box.min.y + s.y * 0.33, lz = box.max.z - s.z * 0.07;
      add(campGeoCache.box, woodMat, [lx, ly + s.y * 0.032, lz - s.z * 0.01], [s.x * 0.014, s.y * 0.014, s.z * 0.04]);
      add(campGeoCache.stone, woodMat, [lx, ly + s.y * 0.022, lz + s.z * 0.006], [s.x * 0.024, s.y * 0.012, s.z * 0.024]);
      add(campGeoCache.stone, glowMat, [lx, ly, lz + s.z * 0.006], [s.x * 0.018, s.y * 0.024, s.z * 0.018]);
    }

    const CLAN_SHELTER_GLBS = {
      human: [{ url: 'assets/models/house.glb', span: 13.2, pos: [0, 0, 0], ry: 0.38, enhanceHuman: true }],
      river: [{ url: 'assets/models/clans/river.glb', span: 13.6, pos: [0, 0, 0], ry: 0.25 }],
      orc: [{ url: 'assets/models/clans/orc.glb', span: 13.6, pos: [0, 0, 0], ry: 0.25 }],
      elf: [{ url: 'assets/models/clans/elf.glb', span: 13.0, pos: [0, 0, 0], ry: 0.42 }],
      dryad: [{ url: 'assets/models/clans/dryad.glb', span: 13.6, pos: [0, 0, 0], ry: 0.25 }],
      fungi: [{ url: 'assets/models/clans/fungi.glb', span: 12.8, pos: [0, 0, 0], ry: 0.32 }],
    };
    const CLAN_GRANARY_GLBS = {
      human: [{ url: 'assets/models/clans/human-storage.glb', span: 11.4, pos: [0, 0, 0], ry: -0.2 }],
      river: [{ url: 'assets/models/clans/river-storage.glb', span: 11.8, pos: [0, 0, 0], ry: -0.2 }],
      orc: [{ url: 'assets/models/clans/orc-storage.glb', span: 11.6, pos: [0, 0, 0], ry: -0.2 }],
      elf: [{ url: 'assets/models/clans/elf-storage.glb', span: 11.2, pos: [0, 0, 0], ry: -0.2 }],
      dryad: [{ url: 'assets/models/clans/dryad-storage.glb', span: 11.8, pos: [0, 0, 0], ry: -0.2 }],
      fungi: [{ url: 'assets/models/clans/fungi-storage.glb', span: 11.4, pos: [0, 0, 0], ry: -0.2 }],
    };
    const CLAN_WORKSHOP_GLBS = {
      human: [{ url: 'assets/models/clans/human-workshop.glb', span: 11.2, pos: [0, 0, 0], ry: 0.2 }],
      river: [{ url: 'assets/models/clans/river-workshop.glb', span: 11.8, pos: [0, 0, 0], ry: 0.2 }],
      orc: [{ url: 'assets/models/clans/orc-workshop.glb', span: 11.8, pos: [0, 0, 0], ry: 0.2 }],
      elf: [{ url: 'assets/models/clans/elf-workshop.glb', span: 11.4, pos: [0, 0, 0], ry: 0.2 }],
      dryad: [{ url: 'assets/models/clans/dryad-workshop.glb', span: 11.8, pos: [0, 0, 0], ry: 0.2 }],
      fungi: [{ url: 'assets/models/clans/fungi-workshop.glb', span: 11.4, pos: [0, 0, 0], ry: 0.2 }],
    };
    const CLAN_CAMPFIRE_GLBS = {
      human: [{ url: 'assets/models/clans/human-campfire.glb', span: 5.8, pos: [0, 0, 0], ry: 0.2 }],
      river: [{ url: 'assets/models/clans/river-campfire.glb', span: 6.0, pos: [0, 0, 0], ry: 0.2 }],
      orc: [{ url: 'assets/models/clans/orc-campfire.glb', span: 5.8, pos: [0, 0, 0], ry: 0.2 }],
      elf: [{ url: 'assets/models/clans/elf-campfire.glb', span: 5.6, pos: [0, 0, 0], ry: 0.2 }],
      dryad: [{ url: 'assets/models/clans/dryad-campfire.glb', span: 5.8, pos: [0, 0, 0], ry: 0.2 }],
      fungi: [{ url: 'assets/models/clans/fungi-campfire.glb', span: 5.8, pos: [0, 0, 0], ry: 0.2 }],
    };
    const CLAN_GLB_BY_KIND = {
      shelter: CLAN_SHELTER_GLBS,
      granary: CLAN_GRANARY_GLBS,
      workshop: CLAN_WORKSHOP_GLBS,
      campfire: CLAN_CAMPFIRE_GLBS,
    };

    const CLAN_SHELTER_BY_LEVEL = {
      human: {
        1: [{ url: 'assets/models/clans/human-lv1.glb', span: 11.4, pos: [0, 0, 0], ry: 0.38 }],
        2: [{ url: 'assets/models/house.glb', span: 13.2, pos: [0, 0, 0], ry: 0.38, enhanceHuman: true }],
        3: [{ url: 'assets/models/clans/human-lv3.glb', span: 14.4, pos: [0, 0, 0], ry: 0.38 }],
      },
      fungi: {
        1: [{ url: 'assets/models/clans/fungi-lv1.glb', span: 11.2, pos: [0, 0, 0], ry: 0.32 }],
        2: [{ url: 'assets/models/clans/fungi.glb', span: 12.8, pos: [0, 0, 0], ry: 0.32 }],
        3: [{ url: 'assets/models/clans/fungi-lv3.glb', span: 14.2, pos: [0, 0, 0], ry: 0.32 }],
      },
      river: {
        1: [{ url: 'assets/models/clans/river-lv1.glb', span: 11.6, pos: [0, 0, 0], ry: 0.25 }],
        2: [{ url: 'assets/models/clans/river.glb', span: 13.6, pos: [0, 0, 0], ry: 0.25 }],
        3: [{ url: 'assets/models/clans/river-lv3.glb', span: 14.4, pos: [0, 0, 0], ry: 0.25 }],
      },
      orc: {
        1: [{ url: 'assets/models/clans/orc-lv1.glb', span: 11.6, pos: [0, 0, 0], ry: 0.25 }],
        2: [{ url: 'assets/models/clans/orc.glb', span: 13.6, pos: [0, 0, 0], ry: 0.25 }],
        3: [{ url: 'assets/models/clans/orc-lv3.glb', span: 14.4, pos: [0, 0, 0], ry: 0.25 }],
      },
      elf: {
        1: [{ url: 'assets/models/clans/elf-lv1.glb', span: 11.2, pos: [0, 0, 0], ry: 0.42 }],
        2: [{ url: 'assets/models/clans/elf.glb', span: 13.0, pos: [0, 0, 0], ry: 0.42 }],
        3: [{ url: 'assets/models/clans/elf-lv3.glb', span: 14.2, pos: [0, 0, 0], ry: 0.42 }],
      },
      dryad: {
        1: [{ url: 'assets/models/clans/dryad-lv1.glb', span: 11.6, pos: [0, 0, 0], ry: 0.25 }],
        2: [{ url: 'assets/models/clans/dryad.glb', span: 13.6, pos: [0, 0, 0], ry: 0.25 }],
        3: [{ url: 'assets/models/clans/dryad-lv3.glb', span: 14.4, pos: [0, 0, 0], ry: 0.25 }],
      },
    };

    const buildCamp3dModel = (kind, opts = {}) => {
      const models = window.IslandCampModels;
      const g = new THREE.Group();
      const glbSpec = CAMP_GLB_SPECS[kind];
      const activeClan = opts.variant || opts.clan || sceneModel.camp?.clan || 'human';
      const clanTable = CLAN_GLB_BY_KIND[kind];
      if (clanTable && typeof THREE.GLTFLoader === 'function') {
        const lvl = opts.level ?? 1;
        const tieredTable = kind === 'shelter' ? (CLAN_SHELTER_BY_LEVEL[activeClan] || CLAN_SHELTER_BY_LEVEL.human) : null;
        const parts = tieredTable
          ? (tieredTable[Math.max(1, Math.min(3, lvl))] || tieredTable[1])
          : (clanTable[activeClan] || clanTable.human);
        const lvlScale = tieredTable ? 1.0 : (lvl >= 3 ? 1.06 : lvl === 2 ? 1.03 : 1.0);
        g.userData.loadingGlb = true;
        Promise.all(parts.map((p) => loadCampGlb(p.url).then((tpl) => ({ p, tpl })))).then((loaded) => {
          while (g.children.length) g.remove(g.children[0]);
          const holder = new THREE.Group();
          holder.scale.setScalar(lvlScale);
          let maxSpan = 12.0;
          for (const { p, tpl } of loaded) {
            const clone = tpl.clone(true);
            const s = p.span / (tpl.userData.rawSpan || 1);
            maxSpan = Math.max(maxSpan, p.span || 12.0);
            clone.scale.setScalar(s);
            clone.position.set(p.pos[0], p.pos[1], p.pos[2]);
            clone.rotation.y = p.ry || 0;
            holder.add(clone);
            if (p.enhanceHuman) enhanceHumanHouse(clone, holder);
          }
          if (!tieredTable && kind !== 'campfire' && window.ClanBuildingUpgrades?.attach) {
            window.ClanBuildingUpgrades.attach(holder, kind, activeClan, lvl, maxSpan);
          }
          g.add(holder);
          g.userData.loadingGlb = false;
        }).catch(() => {
          while (g.children.length) g.remove(g.children[0]);
          if (activeClan !== 'human') g.add(buildProceduralClanHouse(activeClan, lvl));
          g.userData.loadingGlb = false;
        });
        return g;
      }
      if (glbSpec && typeof THREE.GLTFLoader === 'function') {
        g.userData.loadingGlb = true;
        loadCampGlb(glbSpec.url).then((tpl) => {
          while (g.children.length) g.remove(g.children[0]);
          const clone = tpl.clone(true);
          const s = glbSpec.targetSpan / (tpl.userData.rawSpan || 1);
          clone.scale.setScalar(s);
          clone.rotation.y = glbSpec.ry || 0;
          if (kind === 'shelter') {
            const lvl = opts.level ?? 1;
            clone.scale.multiplyScalar(lvl >= 3 ? 1.14 : lvl === 2 ? 1.07 : 1.0);
          }
          g.add(clone);
          g.userData.loadingGlb = false;
        }).catch(() => {
          g.userData.loadingGlb = false;
        });
        return g;
      }
      if (!models) return g;
      const scale = kind === 'campfire' ? 0.18 : kind === 'shelter' ? 0.24 : 0.22;
      const paint = (shape, x, y, z, sx, sy, sz, color, rx = 0, ry = 0, rz = 0) => {
        const geo = campGeoCache[shape] ?? campGeoCache.box;
        const m = new THREE.Mesh(geo, getCampMat(color));
        m.scale.set(sx * scale, sy * scale, sz * scale);
        m.position.set(x * scale, y * scale, z * scale);
        m.rotation.set(rx, ry, rz);
        m.castShadow = true;
        m.receiveShadow = true;
        g.add(m);
      };
      if (kind === 'campfire') {
        models.fireBase(paint, opts.lit ? 'ready' : 'spent');
        if (opts.lit) models.fireFlame(paint);
      } else if (kind === 'granary') {
        models.woodlandStorage(paint, opts.level ?? 1);
      } else if (kind === 'workshop') {
        models.shelter(paint, opts.level ?? 1);
      } else if (kind === 'shelter') {
        const homeFn = models.homes?.[opts.homeKind] ?? models.shelter;
        homeFn(paint, opts.level ?? 1);
      }
      return g;
    };

    let activityState = { jobs: [], elapsedMs: 0 };
    const BUILD_JOB_KINDS = new Set(['build', 'shelter-upgrade', 'auto-build', 'auto-upgrade', 'fire-build']);
    const buildPopTimes = new Map();
    const prevActiveBuildSites = new Map();
    const prevNodeLevels = new Map();
    const manualUpgradeAnims = new Map();
    const chipParticles = [];
    const chipGeo = new THREE.BoxGeometry(0.24, 0.14, 0.14);
    const chipMats = [
      new THREE.MeshLambertMaterial({ color: 0xd9b37c }),
      new THREE.MeshLambertMaterial({ color: 0xb6864f }),
      new THREE.MeshLambertMaterial({ color: 0xf1e2c5 }),
    ];
    const chipPool = [];
    function spawnBuildChips(wx, gy, wz, count = 3) {
      for (let i = 0; i < count; i += 1) {
        const ang = Math.random() * Math.PI * 2;
        const spd = 1.8 + Math.random() * 2.2;
        chipParticles.push({
          x: wx + (Math.random() - 0.5) * 1.4,
          y: gy + 1.1 + Math.random() * 0.8,
          z: wz + (Math.random() - 0.5) * 1.4,
          vx: Math.cos(ang) * spd,
          vy: 3.2 + Math.random() * 2.4,
          vz: Math.sin(ang) * spd,
          rot: Math.random() * Math.PI,
          at: performance.now(),
          matIdx: i % chipMats.length,
        });
      }
      if (chipParticles.length > 36) chipParticles.splice(0, chipParticles.length - 36);
    }

    function buildScaffoldModel(stage, isUpgrade, clan = 'human') {
      const style = CLAN_HOUSE_STYLES[clan] || CLAN_HOUSE_STYLES.human;
      const g = new THREE.Group();
      const earthMat = getCampMat(0x9a8460);
      const woodMat = getCampMat(style.postColor);
      const plankMat = getCampMat(style.plankColor);
      const ropeMat = getCampMat(0xd9c79e);

      if (!isUpgrade) {
        const pad = new THREE.Mesh(campGeoCache.stone, earthMat);
        pad.scale.set(5.4, 0.16, 4.8);
        pad.position.set(0, 0.06, 0);
        pad.receiveShadow = true;
        g.add(pad);
      }
      const r = isUpgrade ? 3.8 : 2.9;
      const postH = stage === 1 ? 1.35 : stage === 2 ? 3.3 : 4.6;
      for (const [px, pz] of [[-r, -r * 0.85], [r, -r * 0.85], [-r, r * 0.85], [r, r * 0.85]]) {
        const post = new THREE.Mesh(campGeoCache.box, woodMat);
        post.scale.set(0.28, postH, 0.28);
        post.position.set(px, postH * 0.5, pz);
        post.castShadow = true;
        g.add(post);
      }
      if (stage === 1) {
        // 地基木桩围栏 + 地上堆放原木
        for (const [rx, rz, rw, rd] of [[0, -r * 0.85, r * 2, 0.1], [0, r * 0.85, r * 2, 0.1], [-r, 0, 0.1, r * 1.7], [r, 0, 0.1, r * 1.7]]) {
          const rail = new THREE.Mesh(campGeoCache.box, ropeMat);
          rail.scale.set(rw, 0.12, rd);
          rail.position.set(rx, 0.72, rz);
          g.add(rail);
        }
        if (!isUpgrade) {
          for (const [lx, ly, lz, ry] of [[-0.5, 0.28, 0.3, 0.2], [0.4, 0.28, -0.2, -0.15], [0, 0.55, 0.05, 0.05]]) {
            const log = new THREE.Mesh(campGeoCache.box, plankMat);
            log.scale.set(2.1, 0.32, 0.36);
            log.position.set(lx, ly, lz);
            log.rotation.y = ry;
            log.castShadow = true;
            g.add(log);
          }
        }
        return g;
      }
      // Stage 2 & 3: 脚手架横梁 + 斜梯
      const shelfY = stage === 2 ? 2.1 : 3.2;
      for (const pz of [-r * 0.85, r * 0.85]) {
        const beam = new THREE.Mesh(campGeoCache.box, plankMat);
        beam.scale.set(r * 2.15, 0.18, 0.42);
        beam.position.set(0, shelfY, pz);
        beam.castShadow = true;
        g.add(beam);
      }
      for (const lx of [-0.45, 0.45]) {
        const side = new THREE.Mesh(campGeoCache.box, woodMat);
        side.scale.set(0.14, shelfY + 0.9, 0.14);
        side.position.set(lx - r * 0.45, (shelfY + 0.9) * 0.48, r * 0.95);
        side.rotation.x = -0.28;
        g.add(side);
      }
      if (!isUpgrade) {
        const coreH = stage === 2 ? 1.85 : 3.1;
        const core = new THREE.Mesh(campGeoCache.box, getCampMat(0xe5d6b8));
        core.scale.set(3.4, coreH, 2.9);
        core.position.set(0, coreH * 0.5 + 0.12, 0);
        core.castShadow = true;
        core.receiveShadow = true;
        g.add(core);
        if (stage === 3) {
          const roofMat = getCampMat(0xc46b4b);
          const roofL = new THREE.Mesh(campGeoCache.box, roofMat);
          roofL.scale.set(4.0, 0.22, 2.1);
          roofL.position.set(0, coreH + 0.75, -0.82);
          roofL.rotation.x = 0.58;
          roofL.castShadow = true;
          const roofR = new THREE.Mesh(campGeoCache.box, roofMat);
          roofR.scale.set(4.0, 0.22, 2.1);
          roofR.position.set(0, coreH + 0.75, 0.82);
          roofR.rotation.x = -0.58;
          roofR.castShadow = true;
          g.add(roofL, roofR);
        }
      }
      return g;
    }

    function syncCampAndTrees() {
      const wanted = new Map();
      const s = sceneModel.camp?.shelter;
      const activeClan = sceneModel.camp?.clan || 'human';
      if (s && !s.hidden) {
        const k = `shelter:${activeClan}:${s.level ?? 1}:${s.kind ?? 'shelter'}:${s.x}:${s.y}`;
        wanted.set(k, { type: 'building', kind: 'shelter', clan: activeClan, pos: s, level: s.level ?? 1, homeKind: s.kind ?? 'shelter', popKey: `shelter:${s.level ?? 1}` });
      }
      for (const node of sceneModel.nodes) {
        if (node.id === 'workshop' || node.id === 'granary' || node.id === 'campfire') {
          const nodeClan = node.variant || activeClan;
          const k = `${node.id}:${node.uid}:${nodeClan}:${node.level ?? 1}:${node.lit ? 1 : 0}:${node.x}:${node.y}`;
          wanted.set(k, { type: 'building', kind: node.id, clan: nodeClan, variant: nodeClan, pos: node, level: node.level ?? 1, lit: !!node.lit, popKey: `${node.id}:${node.uid}:${node.level ?? 1}` });
        } else if (node.id === 'sapling' || node.id === 'berry' || node.id === 'grove') {
          const k = `${node.id}:${node.uid}:${node.fruitStage ?? ''}:${node.x}:${node.y}`;
          wanted.set(k, { type: 'tree', kind: node.id, pos: node, fruitStage: node.fruitStage });
        }
      }
      // 施工脚手架（新建地基/框架/封顶，或升级外围脚手架）
      const activeJobs = activityState.jobs || [];
      const curBuildMap = new Map();
      const autoUpgradeUids = new Set();
      for (const job of activeJobs) {
        if (!BUILD_JOB_KINDS.has(job.kind) || job.kind === 'fire-build') continue;
        if (job.kind === 'auto-upgrade' && job.targetUid != null) autoUpgradeUids.add(job.targetUid);
        const span = Math.max(1, (job.end ?? 1) - (job.start ?? 0));
        const pct = Math.max(0, Math.min(0.99, (activityState.elapsedMs - (job.start ?? 0)) / span));
        const stage = pct < 0.35 ? 1 : pct < 0.75 ? 2 : 3;
        const isUpgrade = job.kind === 'shelter-upgrade' || job.kind === 'auto-upgrade';
        const siteKey = `${job.kind}:${job.targetUid ?? 'shelter'}`;
        curBuildMap.set(siteKey, { x: job.x, y: job.y, targetId: job.targetId, targetUid: job.targetUid, targetLevel: job.targetLevel });
        const sk = `scaffold:${activeClan}:${siteKey}:${stage}:${Math.round(job.x)}:${Math.round(job.y)}`;
        wanted.set(sk, { type: 'scaffold', stage, isUpgrade, clan: activeClan, pos: { x: job.x, y: job.y } });
      }
      // 手动点击「升级」仓储/工坊时，在 3D 场景播放 3.6 秒三阶段脚手架施工动画再落成
      const nowPerf = performance.now();
      for (const node of sceneModel.nodes) {
        if (node.id !== 'granary' && node.id !== 'workshop') continue;
        const curLvl = node.level ?? 1;
        const prevLvl = prevNodeLevels.get(node.uid);
        prevNodeLevels.set(node.uid, curLvl);
        if (prevLvl != null && curLvl > prevLvl && !autoUpgradeUids.has(node.uid) && !prevActiveBuildSites.has(`auto-upgrade:${node.uid}`)) {
          manualUpgradeAnims.set(node.uid, {
            startMs: nowPerf,
            durationMs: 3600,
            fromLevel: prevLvl,
            targetLevel: curLvl,
            id: node.id,
            clan: node.variant || activeClan,
            x: node.x,
            y: node.y,
          });
        }
      }
      for (const [uid, anim] of manualUpgradeAnims) {
        const pct = (nowPerf - anim.startMs) / anim.durationMs;
        if (pct >= 1) {
          manualUpgradeAnims.delete(uid);
          const pKey = `${anim.id}:${uid}:${anim.targetLevel}`;
          buildPopTimes.set(pKey, nowPerf);
          effects.push({ type: 'build', point: { x: anim.x, y: anim.y }, tone: 'warm', at: nowPerf });
          const { wx, wz } = saveToWorld(anim);
          spawnBuildChips(wx, terrainHeight(wx, wz) + 0.8, wz, 7);
          window.FrontierAudio?.play('buildComplete');
        } else {
          const stage = pct < 0.35 ? 1 : pct < 0.75 ? 2 : 3;
          const sk = `scaffold:${anim.clan}:manual-upgrade:${uid}:${stage}:${Math.round(anim.x)}:${Math.round(anim.y)}`;
          wanted.set(sk, { type: 'scaffold', stage, isUpgrade: true, clan: anim.clan, pos: { x: anim.x, y: anim.y } });
          for (const [wk, wv] of wanted) {
            if (wv.type === 'building' && wv.pos?.uid === uid && wv.level === anim.targetLevel) {
              wanted.delete(wk);
              const holdKey = `${wv.kind}:${uid}:${wv.clan}:${anim.fromLevel}:${wv.lit ? 1 : 0}:${wv.pos.x}:${wv.pos.y}`;
              wanted.set(holdKey, { ...wv, level: anim.fromLevel, popKey: `${wv.kind}:${uid}:${anim.fromLevel}` });
              break;
            }
          }
        }
      }
      for (const [siteKey, info] of prevActiveBuildSites) {
        if (!curBuildMap.has(siteKey)) {
          const nowT = performance.now();
          const pKey = info.targetId === 'shelter' || siteKey.startsWith('build:') || siteKey.startsWith('shelter-upgrade:')
            ? `shelter:${info.targetLevel ?? 1}`
            : `${info.targetId}:${info.targetUid}:${info.targetLevel ?? 1}`;
          buildPopTimes.set(pKey, nowT);
          effects.push({ type: 'build', point: { x: info.x, y: info.y }, tone: 'warm', at: nowT });
          const { wx, wz } = saveToWorld(info);
          spawnBuildChips(wx, terrainHeight(wx, wz) + 0.8, wz, 7);
          window.FrontierAudio?.play('buildComplete');
        }
      }
      prevActiveBuildSites.clear();
      for (const [k, v] of curBuildMap) prevActiveBuildSites.set(k, v);
      for (const c of (sceneModel.ecology?.constructions ?? [])) {
        if (c.id === 'camp-stash' || c.id === 'compost-mound' || c.id === 'river-dam' || c.id === 'bee-hive') {
          const posMap = {
            'camp-stash': { x: 545, y: 245 },
            'compost-mound': { x: 488, y: 298 },
            'river-dam': { x: 422, y: 318 },
            'bee-hive': { x: 522, y: 274 },
          };
          wanted.set(`eco:${c.id}`, { type: 'eco-prop', kind: c.id, pos: posMap[c.id], nutrients: sceneModel.ecology?.nutrients ?? 0 });
        }
      }
      for (const [k, mesh] of camp3dMeshes) {
        if (!wanted.has(k)) {
          camp3dGroup.remove(mesh);
          camp3dMeshes.delete(k);
        }
      }
      const nativeTrees = (floraSprites || []).filter((sprite) => sprite.isTree);
      if (nativeTrees.length) {
        const felledMap = new Map();
        const felledList = Array.isArray(sceneModel.felledTrees) ? sceneModel.felledTrees : [];
        for (const felled of felledList) {
          let best = null;
          let bestDist = Infinity;
          for (const tree of nativeTrees) {
            if (felledMap.has(tree)) continue;
            const d = Math.hypot(tree.savePt.x - felled.x, tree.savePt.y - felled.y);
            if (d < bestDist) { bestDist = d; best = tree; }
          }
          if (best) felledMap.set(best, felled);
        }
        const activeClan = sceneModel.camp?.clan || 'human';
        const buildingsForStump = [
          ...(sceneModel.camp?.shelter && activeClan !== 'elf' && activeClan !== 'dryad' ? [sceneModel.camp.shelter] : []),
          ...sceneModel.nodes.filter((n) => n.id === 'workshop' || n.id === 'granary' || n.id === 'campfire'),
        ];
        for (const tree of nativeTrees) {
          const felledInfo = felledMap.get(tree);
          const hasBuilding = buildingsForStump.some((b) => Math.hypot(b.x - tree.savePt.x, b.y - tree.savePt.y) < 32);
          const stage = hasBuilding ? 'cleared' : (felledInfo?.stage ?? (felledInfo ? 'stump' : 'standing'));
          if (stage === 'cleared' || stage === 'stump') {
            for (const m of tree.treeMeshes) m.visible = false;
            if (tree.stump) tree.stump.visible = stage === 'stump';
          } else {
            for (const m of tree.treeMeshes) m.visible = true;
            if (tree.stump) tree.stump.visible = false;
            if (tree.visualGroup) tree.visualGroup.scale.setScalar(stage === 'sapling' ? 0.42 : 1);
          }
          if (tree.shadow && tree.baseShadowScale) {
            const k = (stage === 'cleared' || stage === 'stump') ? 0.42 : stage === 'sapling' ? 0.58 : 1;
            tree.shadow.scale.set(tree.baseShadowScale[0] * k, tree.baseShadowScale[1] * k, 1);
          }
        }
      }
      for (const [k, item] of wanted) {
        if (camp3dMeshes.has(k)) continue;
        const { wx, wz } = saveToWorld(item.pos);
        const gy = terrainHeight(wx, wz);
        let obj;
        if (item.type === 'scaffold') {
          obj = buildScaffoldModel(item.stage, item.isUpgrade, item.clan);
          obj.position.set(wx, gy, wz);
        } else if (item.type === 'building') {
          obj = buildCamp3dModel(item.kind, item);
          obj.position.set(wx, gy, wz);
          if (item.kind === 'shelter' && (item.clan || sceneModel.camp?.clan || 'human') === 'river') {
            obj.rotation.y = Math.atan2(BAY.x - wx, BAY.z - wz) - 0.25;
          }
          if (item.popKey) obj.userData.popKey = item.popKey;
        } else if (item.type === 'eco-prop') {
          obj = new THREE.Group();
          obj.position.set(wx, gy, wz);
          if (item.kind === 'camp-stash') {
            const woodMat = getCampMat(0x946d45);
            const roofMat = getCampMat(0x6d8759);
            const berryMat = getCampMat(0xc4483a);
            for (const [px, pz] of [[-0.9, -0.5], [0.9, -0.5], [-0.9, 0.5], [0.9, 0.5]]) {
              const post = new THREE.Mesh(campGeoCache.box, woodMat);
              post.scale.set(0.24, 1.5, 0.24);
              post.position.set(px, 0.75, pz);
              post.castShadow = true;
              obj.add(post);
            }
            const shelf = new THREE.Mesh(campGeoCache.box, woodMat);
            shelf.scale.set(2.2, 0.18, 1.3);
            shelf.position.set(0, 0.9, 0);
            shelf.castShadow = true;
            obj.add(shelf);
            const awning = new THREE.Mesh(campGeoCache.box, roofMat);
            awning.scale.set(2.4, 0.14, 1.5);
            awning.position.set(0, 1.6, 0);
            awning.rotation.x = 0.18;
            awning.castShadow = true;
            obj.add(awning);
            for (const [bx, bz] of [[-0.5, 0.1], [0.1, -0.2], [0.55, 0.15]]) {
              const b = new THREE.Mesh(campGeoCache.stone, berryMat);
              b.scale.set(0.28, 0.28, 0.28);
              b.position.set(bx, 1.12, bz);
              obj.add(b);
            }
          } else if (item.kind === 'river-dam') {
            const logMat = getCampMat(0x7c5a3c);
            const waterMat = getCampMat(0x6d9fa6);
            for (const [lx, ly, lz, ry] of [[0, 0.32, 0, 0.12], [-0.2, 0.62, 0.22, -0.18], [0.25, 0.58, -0.2, 0.25]]) {
              const log = new THREE.Mesh(campGeoCache.box, logMat);
              log.scale.set(2.4, 0.34, 0.38);
              log.position.set(lx, ly, lz);
              log.rotation.y = ry;
              log.castShadow = true;
              obj.add(log);
            }
            const pool = new THREE.Mesh(campGeoCache.stone, waterMat);
            pool.scale.set(2.6, 0.08, 1.6);
            pool.position.set(0, 0.06, 0.9);
            obj.add(pool);
          } else if (item.kind === 'bee-hive') {
            const postMat = getCampMat(0x7c5a3c);
            const hiveMat = getCampMat(0xdca842);
            const roofMat = getCampMat(0x8e6c42);
            const post = new THREE.Mesh(campGeoCache.box, postMat);
            post.scale.set(0.28, 1.3, 0.28);
            post.position.set(0, 0.65, 0);
            const hive = new THREE.Mesh(campGeoCache.box, hiveMat);
            hive.scale.set(0.95, 0.9, 0.85);
            hive.position.set(0, 1.55, 0);
            hive.castShadow = true;
            const lid = new THREE.Mesh(campGeoCache.box, roofMat);
            lid.scale.set(1.15, 0.16, 1.05);
            lid.position.set(0, 2.08, 0);
            obj.add(post, hive, lid);
          } else {
            const soilMat = getCampMat(0x6f583f);
            const capMat = getCampMat(0xc99c62);
            const stemMat = getCampMat(0xeadcc5);
            const mound = new THREE.Mesh(campGeoCache.stone, soilMat);
            mound.scale.set(1.9, 0.7, 1.7);
            mound.position.set(0, 0.3, 0);
            mound.castShadow = true;
            mound.receiveShadow = true;
            obj.add(mound);
            for (const [mx, mz, mh] of [[-0.5, 0.3, 0.55], [0.45, -0.25, 0.45], [0.15, 0.5, 0.38]]) {
              const stem = new THREE.Mesh(campGeoCache.box, stemMat);
              stem.scale.set(0.14, mh, 0.14);
              stem.position.set(mx, 0.55 + mh * 0.5, mz);
              const cap = new THREE.Mesh(campGeoCache.stone, capMat);
              cap.scale.set(0.32, 0.16, 0.32);
              cap.position.set(mx, 0.55 + mh + 0.05, mz);
              obj.add(stem, cap);
            }
          }
        } else {
          obj = new THREE.Group();
          obj.position.set(wx, gy, wz);
          const treeKind = item.kind === 'sapling' ? 'birch' : 'oak';
          const sz = item.kind === 'sapling' ? 6.2 : 8.4;
          addPaperTree(obj, treeKind, 0, 0, 0, sz, 0.02);
          if (item.kind === 'berry' && item.fruitStage === 'ripe') {
            const berryMat = getCampMat(0xc4483a);
            for (const [bx, by, bz] of [[-1.1, 4.3, 0.7], [1.0, 4.7, -0.6], [0.2, 5.4, 1.0]]) {
              const b = new THREE.Mesh(campGeoCache.stone, berryMat);
              b.scale.set(0.45, 0.45, 0.45);
              b.position.set(bx, by, bz);
              obj.add(b);
            }
          }
        }
        camp3dGroup.add(obj);
        camp3dMeshes.set(k, obj);
      }
    }

    function syncExpansions() {
      const wanted = new Map();
      const expBoxes = [];
      for (const patch of sceneModel.patches) {
        if (patch.id === 'base') continue;
        const { wx, wz } = saveToWorld(patch);
        const w = Math.max(8, (patch.rx * 2 / BASE_ORIGIN.w) * 48);
        const h = Math.max(8, (patch.ry * 2 / BASE_ORIGIN.h) * 48);
        expBoxes.push({ wx, wz, hw: w / 2, hh: h / 2 });
        const adj = patchNeighbors(patch, sceneModel.patches);
        const mask = `${adj.north ? 1 : 0}${adj.east ? 1 : 0}${adj.south ? 1 : 0}${adj.west ? 1 : 0}`;
        const key = `${patch.id}:${patch.subtype ?? ''}:${patch.x}:${patch.y}:${patch.rx}:${patch.ry}:${patch.phase ?? ''}:${mask}`;
        wanted.set(key, { patch, adj });
      }
      if (PAPER_MODE) {
        const baseKey = [...wanted.keys()].join('|');
        if (baseKey !== lastBaseCliffKey) {
          lastBaseCliffKey = baseKey;
          baseCliffGroup.clear();
          const isCovered = expBoxes.length
            ? (x, z) => expBoxes.some((b) => Math.abs(x - b.wx) <= b.hw + 1.2 && Math.abs(z - b.wz) <= b.hh + 1.2)
            : null;
          buildPaperTerrain(THREE, baseCliffGroup, layerTones, paper, isCovered);
        }
      }
      for (const [key, mesh] of expansionMeshes) {
        if (!wanted.has(key)) {
          expansionGroup.remove(mesh);
          expansionMeshes.delete(key);
        }
      }
      for (const [key, { patch, adj }] of wanted) {
        if (expansionMeshes.has(key)) continue;
        const g = buildExpansionPatch(patch, adj);
        expansionGroup.add(g);
        expansionMeshes.set(key, g);
      }
    }

    const workerBuildState = new Map();
    let lastPoseNow = 0;

    function updateAnimalPoses(now) {
      const t = now * 0.001;
      const dt = lastPoseNow ? Math.min(0.08, Math.max(0.001, (now - lastPoseNow) / 1000)) : 0.016;
      lastPoseNow = now;
      const activeJobs = activityState.jobs || [];
      const jobByActor = new Map();
      for (const job of activeJobs) {
        if (job?.actorUid != null && !jobByActor.has(job.actorUid)) jobByActor.set(job.actorUid, job);
      }

      const moveResident = (uid, baseX, baseY, wander) => {
        const job = jobByActor.get(uid);
        const prev = poses.get(uid);
        const curX = prev ? prev.x : baseX;
        const curY = prev ? prev.y : baseY;
        if (job && Number.isFinite(job.x) && Number.isFinite(job.y)) {
          const tx = job.x - 16;
          const ty = job.y + 8;
          const ddx = tx - curX;
          const ddy = ty - curY;
          const dist = Math.hypot(ddx, ddy);
          const isBuild = BUILD_JOB_KINDS.has(job.kind);
          if (dist > 2.2) {
            const step = Math.min(dist, 68 * dt);
            const nx = curX + (ddx / dist) * step;
            const ny = curY + (ddy / dist) * step;
            poses.set(uid, { x: nx, y: ny, dx: nx - curX, dy: ny - curY });
            workerBuildState.set(uid, { active: false, job });
          } else {
            poses.set(uid, { x: tx, y: ty, dx: 0, dy: 0 });
            workerBuildState.set(uid, { active: isBuild, job, arrivedAt: now });
          }
          return;
        }
        workerBuildState.delete(uid);
        if (wander) {
          const wx = baseX + Math.cos(t * 0.36) * 16;
          const wy = baseY + Math.sin(t * 0.28) * 12;
          const ddx = wx - curX;
          const ddy = wy - curY;
          const dist = Math.hypot(ddx, ddy);
          if (dist > 18) {
            const step = Math.min(dist, 56 * dt);
            const nx = curX + (ddx / dist) * step;
            const ny = curY + (ddy / dist) * step;
            poses.set(uid, { x: nx, y: ny, dx: nx - curX, dy: ny - curY });
          } else {
            poses.set(uid, { x: wx, y: wy, dx: wx - curX, dy: wy - curY });
          }
        } else {
          poses.set(uid, { x: baseX, y: baseY, dx: 0, dy: 0 });
        }
      };

      if (sceneModel.camp?.leader) {
        const l = sceneModel.camp.leader;
        moveResident(-1, l.x, l.y, true);
      }
      for (const node of sceneModel.nodes) {
        if (node.id?.startsWith('settler-')) {
          moveResident(node.uid, node.x, node.y, false);
          continue;
        }
        const spec = node.id === 'sheep'
          ? { speed: node.stage === 'old' ? 0.35 : node.stage === 'young' ? 0.68 : 0.52, rx: 26, ry: 14 }
          : CREATURE_SPECS[node.id];
        if (!spec) continue;
        const seed = (node.uid ?? 1) * 1.7;
        const nx = node.x + Math.cos(t * spec.speed + seed) * spec.rx;
        const ny = node.y + Math.sin(t * (spec.speed * 0.78) + seed) * spec.ry;
        const prev = poses.get(node.uid);
        let dx = 0;
        let dy = 0;
        if (prev) {
          dx = nx - prev.x;
          dy = ny - prev.y;
        }
        poses.set(node.uid, { x: nx, y: ny, dx, dy });
      }
    }

    function resolveStandeeAsset(entry, panic = false) {
      if (entry.id === 'sheep') {
        const tex = sheepTextures.get(entry.stage ?? 'adult') ?? sheepTextures.get('adult');
        const mul = entry.stage === 'young' ? 0.76 : entry.stage === 'old' ? 1.04 : 1;
        return tex ? { tex, size: 4.3 * mul, sheet: true } : null;
      }
      const cSpec = CREATURE_SPECS[entry.id];
      if (cSpec) {
        const mul = entry.stage === 'young' ? 0.82 : entry.stage === 'old' ? 1.06 : 1;
        if (panic && creaturePanicTextures.has(entry.id)) {
          return { tex: creaturePanicTextures.get(entry.id), size: cSpec.size * mul, sheet: false, isPanicArt: true };
        }
        const stageKey = entry.stage && entry.stage !== 'adult' ? `${entry.id}_${entry.stage}` : entry.id;
        const tex = creatureTextures.get(stageKey) ?? creatureTextures.get(entry.id);
        return tex ? { tex, size: cSpec.size * mul, sheet: !cSpec.single } : null;
      }
      if (entry.kind === 'altar') {
        const tex = landmarkTextures.get('altar');
        const tint = sceneModel.altarBroken ? 0xc4ccb8 : 0xffffff;
        return tex ? { tex, size: 7.4, sheet: false, tint } : null;
      }
      if (entry.kind === 'camp') {
        const shelter = sceneModel.camp?.shelter;
        const lvl = Math.min(3, Math.max(1, shelter?.level ?? 1));
        const tex = buildingTextures.get(`shelter_${lvl}`) ?? landmarkTextures.get('shelter');
        return tex ? { tex, size: 9.2, sheet: false } : null;
      }
      if (entry.id === 'campfire') {
        const tex = buildingTextures.get(entry.lit ? 'campfire_lit' : 'campfire_unlit');
        return tex ? { tex, size: 6.2, sheet: false } : null;
      }
      if (entry.id === 'workshop' || entry.id === 'granary') {
        const lvl = Math.min(3, Math.max(1, entry.level ?? 1));
        const tex = buildingTextures.get(`${entry.id}_${lvl}`) ?? landmarkTextures.get(entry.id);
        return tex ? { tex, size: 8.0, sheet: false } : null;
      }
      if (entry.id === 'berry' || entry.id === 'sapling' || entry.id === 'grove') {
        const plantKey = entry.id === 'berry' ? (entry.fruitStage === 'ripe' ? 'berry_ripe' : 'berry_growing') : entry.id;
        const tex = plantTextures.get(plantKey);
        return tex ? { tex, size: entry.id === 'sapling' ? 6.0 : 8.2, sheet: false } : null;
      }
      if (entry.id === 'grass' || entry.id === 'sedge' || entry.id === 'fungus') {
        const tex = plantTextures.get(entry.id);
        return tex ? { tex, size: 4.8, sheet: false } : null;
      }
      if (entry.kind === 'leader' || entry.id?.startsWith('settler-')) {
        const clan = entry.kind === 'leader' ? sceneModel.camp?.clan : entry.id.slice('settler-'.length);
        const personKey = `adult_${entry.career ?? 'resident'}`;
        const tex = getPuppetTexture(clan, entry, panic)
          ?? (panic ? leaderPanicTextures.get(clan) : null)
          ?? leaderTextures.get(clan)
          ?? peopleTextures.get(personKey);
        return tex ? { tex, size: 5.6, sheet: false, walkFrames: tex.userData?.walkFrames || 1 } : null;
      }
      return null;
    }

    const BALANCE_PROFILES = {
      biped: { tiltMul: 0.72, pitchAmp: 0.03, wobbleAmp: 0.09, wobbleFreq: 1.9, slipAmp: 0.08, hopAmp: 0.05, hopFreq: 2.8, squashAmp: 0.04, crouchBias: 0, flapBoost: false, jumpCurve: false },
      winged: { tiltMul: 0.55, pitchAmp: 0.06, wobbleAmp: 0.11, wobbleFreq: 3.4, slipAmp: 0.06, hopAmp: 0.14, hopFreq: 4.5, squashAmp: 0.05, crouchBias: 0, flapBoost: true, jumpCurve: false },
      hopper: { tiltMul: 0.50, pitchAmp: 0.05, wobbleAmp: 0.08, wobbleFreq: 2.2, slipAmp: 0.07, hopAmp: 0.12, hopFreq: 2.5, squashAmp: 0.08, crouchBias: 0.02, flapBoost: false, jumpCurve: true },
      tallQuad: { tiltMul: 0.78, pitchAmp: 0.05, wobbleAmp: 0.08, wobbleFreq: 1.7, slipAmp: 0.09, hopAmp: 0.04, hopFreq: 2.3, squashAmp: 0.03, crouchBias: 0, flapBoost: false, jumpCurve: false },
      agileQuad: { tiltMul: 0.60, pitchAmp: 0.04, wobbleAmp: 0.07, wobbleFreq: 2.5, slipAmp: 0.08, hopAmp: 0.04, hopFreq: 3.2, squashAmp: 0.05, crouchBias: 0.02, flapBoost: false, jumpCurve: false },
      tuck: { tiltMul: 0.35, pitchAmp: 0.02, wobbleAmp: 0.06, wobbleFreq: 3.6, slipAmp: 0.04, hopAmp: 0.02, hopFreq: 3.2, squashAmp: 0.06, crouchBias: 0.05, flapBoost: false, jumpCurve: false },
    };
    const SPECIES_BALANCE_MAP = {
      deer: 'tallQuad', ibex: 'tallQuad',
      fox: 'agileQuad', marten: 'agileQuad', beaver: 'agileQuad',
      pheasant: 'winged', egret: 'winged', owl: 'winged', bee: 'winged', 'settler-moth': 'winged',
      frog: 'hopper',
      hedgehog: 'tuck', beetle: 'tuck',
    };
    const balanceProfileFor = (entry, isPerson) => {
      if (entry.id === 'settler-moth') return BALANCE_PROFILES.winged;
      if (isPerson) return BALANCE_PROFILES.biped;
      return BALANCE_PROFILES[SPECIES_BALANCE_MAP[entry.id] ?? 'agileQuad'];
    };

    let spinPrevAngle = view.angle ?? home.angle;
    let spinLastAt = 0;
    let spinImpulse = 0;
    let spinTilt = 0;
    let spinTiltVel = 0;
    let spinEnergy = 0;
    let spinPhase = 0;

    function draw(now) {
      if (lost || disposed) return;
      const bounds = host.getBoundingClientRect();
      if (Math.round(bounds.width) !== Math.round(rect.width) || Math.round(bounds.height) !== Math.round(rect.height)) {
        resize();
      }
      updateCamera();
      syncExpansions();
      syncCampAndTrees();
      if (!paused) updateAnimalPoses(now);

      const dtSpin = spinLastAt ? Math.min(0.05, Math.max(0.001, (now - spinLastAt) / 1000)) : 0.016;
      spinLastAt = now;
      const curSpinAngle = view.angle ?? home.angle;
      let dAngle = curSpinAngle - spinPrevAngle;
      while (dAngle > Math.PI) dAngle -= Math.PI * 2;
      while (dAngle < -Math.PI) dAngle += Math.PI * 2;
      spinPrevAngle = curSpinAngle;
      if (!paused) {
        spinImpulse = Math.max(-0.20, Math.min(0.20, spinImpulse * Math.exp(-7.5 * dtSpin) + dAngle * 1.1));
        const springAccel = -42.0 * spinTilt - 9.5 * spinTiltVel + (dAngle / dtSpin) * 0.16;
        spinTiltVel += springAccel * dtSpin;
        spinTilt = Math.max(-0.15, Math.min(0.15, spinTilt + spinTiltVel * dtSpin));
        spinEnergy = Math.min(1, spinEnergy * Math.exp(-4.8 * dtSpin) + Math.abs(dAngle) * 4.8);
        spinPhase += dtSpin * (6.5 + spinEnergy * 7.5);
      } else {
        spinImpulse = 0;
        spinTilt = 0;
        spinTiltVel = 0;
        spinEnergy = 0;
      }

      // 旋转时树木随之顺势倾斜 + 弹性回弹摇曳
      const cosA = Math.cos(curSpinAngle);
      const sinA = Math.sin(curSpinAngle);
      const activeSpin = spinEnergy > 0.003;
      if (floraSprites) {
        for (const tree of floraSprites) {
          if (!tree.isTree || !tree.visualGroup) continue;
          if (activeSpin) {
            const seed = tree.x * 0.43 + tree.z * 0.67;
            const sway = spinImpulse * 0.085 + Math.sin(spinPhase * 0.92 + seed) * spinEnergy * 0.036;
            tree.visualGroup.rotation.z = sway * cosA;
            tree.visualGroup.rotation.x = sway * sinA;
          } else if (tree.visualGroup.rotation.z !== 0 || tree.visualGroup.rotation.x !== 0) {
            tree.visualGroup.rotation.z = 0;
            tree.visualGroup.rotation.x = 0;
          }
        }
      }
      for (const patchGroup of expansionMeshes.values()) {
        if (patchGroup.userData.swayTrees) {
          for (const tg of patchGroup.userData.swayTrees) {
            if (activeSpin) {
              const seed = tg.userData.swaySeed || 0;
              const sway = spinImpulse * 0.085 + Math.sin(spinPhase * 0.92 + seed) * spinEnergy * 0.036;
              tg.rotation.z = sway * cosA;
              tg.rotation.x = sway * sinA;
            } else if (tg.rotation.z !== 0 || tg.rotation.x !== 0) {
              tg.rotation.z = 0;
              tg.rotation.x = 0;
            }
          }
        }
        if (patchGroup.userData.waterPool) {
          const wp = patchGroup.userData.waterPool;
          if (activeSpin) {
            const slosh = spinImpulse * 0.012 + Math.sin(spinPhase * 0.85 + 1.2) * spinEnergy * 0.008;
            wp.top.rotation.z = slosh * cosA;
            wp.top.rotation.x = -Math.PI / 2 + slosh * sinA;
            wp.top.position.y = wp.baseY + 0.05 + Math.sin(spinPhase * 1.1) * spinEnergy * 0.014;
          } else {
            wp.top.rotation.set(-Math.PI / 2, 0, 0);
            wp.top.position.y = wp.baseY + 0.05;
          }
        }
      }

      // 旋转时海湾水体随之荡漾，波纹同步晃动提亮
      if (activeSpin) {
        const slosh = spinImpulse * 0.012 + Math.sin(spinPhase * 0.82) * spinEnergy * 0.008;
        bayWaterPivot.rotation.z = slosh * cosA;
        bayWaterPivot.rotation.x = slosh * sinA;
        bayWaterPivot.position.y = BAY.waterY + Math.sin(spinPhase * 1.05) * spinEnergy * 0.012;
        if (bayWaves) {
          bayWaves.position.x = Math.sin(spinPhase * 1.15) * spinEnergy * 0.12;
          bayWaves.position.z = Math.cos(spinPhase * 0.95) * spinEnergy * 0.09;
          waveMat.opacity = 0.34 + spinEnergy * 0.18;
        }
      } else if (bayWaterPivot.rotation.z !== 0 || bayWaterPivot.rotation.x !== 0) {
        bayWaterPivot.rotation.set(0, 0, 0);
        bayWaterPivot.position.y = BAY.waterY;
        if (bayWaves) {
          bayWaves.position.set(0, 0, 0);
          waveMat.opacity = 0.34;
        }
      }

      if (PAPER_MODE) {
        hemiLight.intensity = lightMode === 'night' ? 0.4 : lightMode === 'dusk' ? 0.58 : 0.78;
        dirLight.intensity = lightMode === 'night' ? 0.8 : lightMode === 'dusk' ? 1.3 : 2.0;
      } else {
        hemiLight.intensity = lightMode === 'night' ? 0.55 : lightMode === 'dusk' ? 0.90 : 1.2;
        dirLight.intensity = lightMode === 'night' ? 0.48 : lightMode === 'dusk' ? 0.95 : 1.35;
      }

      const dynamicItems = [];
      // 祭坛走 poseAltar，住居/建筑走 3D 模型，树走十字纸片树（syncCampAndTrees）；立牌池只服务会转向的生灵与居民。
      if (sceneModel.camp?.leader && !sceneModel.camp.leader.hidden) {
        dynamicItems.push({
          kind: 'leader', id: 'leader', uid: -1,
          stage: sceneModel.camp.leader.stage,
          career: sceneModel.camp.leader.career,
          pos: poses.get(-1) ?? sceneModel.camp.leader,
        });
      }
      const static3dIds = new Set(['workshop', 'granary', 'campfire', 'sapling', 'berry', 'grove']);
      for (const node of sceneModel.nodes) {
        if (static3dIds.has(node.id)) continue;
        const p = poses.get(node.uid);
        dynamicItems.push({
          kind: 'node',
          uid: node.uid,
          id: node.id,
          level: node.level,
          lit: node.lit,
          stage: node.stage,
          career: node.career,
          sick: Boolean(node.sick),
          morphed: Boolean(node.morphed),
          fruitStage: node.fruitStage,
          pos: p ?? node,
          dx: p?.dx ?? 0,
          dy: p?.dy ?? 0,
        });
      }

      const angle = view.angle ?? home.angle;
      let usedStandees = 0;
      const spinActiveAll = !paused && (spinEnergy > 0.006 || Math.abs(spinTilt) > 0.004);
      const showPanicAll = spinActiveAll && (spinEnergy > 0.16 || Math.abs(spinTilt) > 0.06);
      for (const entry of dynamicItems) {
        const asset = resolveStandeeAsset(entry, showPanicAll);
        if (!asset) continue;
        const st = acquireStandee(usedStandees++);
        const { wx, wz } = saveToWorld(entry.pos);
        // 落位高度读地形高度场：物件随地面起伏，不会悬空或陷进地里。
        const groundY = terrainHeight(wx, wz);
        st.group.position.set(wx, groundY, wz);
        st.pivot.rotation.y = angle;
        const footY = asset.size * 0.38;
        const bornKey = `${entry.kind}:${entry.id ?? ''}`;
        let born = standeeBorn.get(bornKey);
        if (born === undefined) { born = now; standeeBorn.set(bornKey, born); }
        let flap = 1;
        if (paperMode && !paused) {
          const age = Math.min(1, (now - born) / 600);
          flap = 1 - Math.exp(-6.5 * age) * Math.cos(age * Math.PI * 2.2);
        }
        const tilt = paperMode ? (1 - flap) * -0.56 : 0;
        const isPerson = entry.kind === 'leader' || entry.id?.startsWith('settler-');
        const buildWork = isPerson ? workerBuildState.get(entry.uid ?? -1) : null;
        const hammering = Boolean(buildWork?.active && !paused && !spinActiveAll);
        const vxPerson = isPerson ? ((entry.dx ?? 0) * Math.cos(angle) - (entry.dy ?? 0) * Math.sin(angle)) : 0;
        const movingPerson = isPerson && Math.hypot(entry.dx ?? 0, entry.dy ?? 0) > 0.05;
        const personPhase = now * (movingPerson ? 0.013 : hammering ? 0.0102 : 0.0045) + (entry.uid ?? 0) * 1.7;
        const hammerStrike = hammering ? Math.max(0, Math.sin(personPhase)) : 0;
        const personHop = isPerson && !paused
          ? (movingPerson ? Math.abs(Math.sin(personPhase)) * 0.14 : hammering ? hammerStrike * 0.08 : Math.sin(personPhase) * 0.025)
          : 0;
        const personSquash = isPerson && !paused
          ? (movingPerson ? 1 + Math.sin(personPhase * 2) * 0.035 : hammering ? 1 - hammerStrike * 0.07 : 1 + Math.sin(personPhase) * 0.018)
          : 1;
        if (hammering) {
          const prevCycle = buildWork.lastCycle ?? 0;
          const curCycle = Math.floor(personPhase / (Math.PI * 2));
          if (curCycle > prevCycle) {
            buildWork.lastCycle = curCycle;
            const { wx: bwx, wz: bwz } = saveToWorld(buildWork.job);
            spawnBuildChips(bwx, terrainHeight(bwx, bwz) + 0.5, bwz, 3);
            window.FrontierAudio?.play('buildTap');
          }
        }

        const bp = balanceProfileFor(entry, isPerson);
        const wobbleSeed = (entry.uid ?? usedStandees) * 2.13 + (isPerson ? 0.5 : 2.1);
        const spinActive = !paused && (spinEnergy > 0.004 || Math.abs(spinTilt) > 0.003);
        const wobbleWave = spinActive ? Math.sin(spinPhase * bp.wobbleFreq + wobbleSeed) : 0;
        const hopRaw = spinActive ? Math.abs(Math.sin(spinPhase * bp.hopFreq + wobbleSeed)) : 0;
        const hopShape = bp.jumpCurve ? Math.pow(hopRaw, 0.65) : hopRaw;
        const wobbleZ = spinActive
          ? (spinTilt * bp.tiltMul + wobbleWave * spinEnergy * bp.wobbleAmp)
          : 0;
        const wobbleX = spinActive
          ? (Math.cos(spinPhase * (bp.wobbleFreq * 0.72) + wobbleSeed) * spinEnergy * bp.pitchAmp)
          : 0;
        const slipX = spinActive
          ? ((-spinTilt * 0.55 + Math.sin(spinPhase * (bp.wobbleFreq * 1.35) + wobbleSeed * 1.3) * 0.75) * spinEnergy * bp.slipAmp)
          : 0;
        const spinHop = spinActive ? hopShape * spinEnergy * bp.hopAmp : 0;
        const spinSquashY = spinActive
          ? (1 - spinEnergy * bp.crouchBias + (hopShape - 0.55) * spinEnergy * bp.squashAmp)
          : 1;
        const spinSquashX = spinActive ? (1 + (1 - spinSquashY) * 0.55) : 1;

        const ecoScale = entry.morphed ? 1.14 : 1;
        const drawSize = asset.size * ecoScale;
        const drawFootY = drawSize * 0.38 * spinSquashY + personHop + spinHop;
        const ecoTint = entry.sick ? 0xb4ae96 : entry.morphed ? 0xfff3bf : (asset.tint ?? 0xffffff);
        const counterTwistY = spinActive ? Math.sin(spinPhase * (bp.wobbleFreq * 1.4) + wobbleSeed) * spinEnergy * 0.12 : 0;
        const hammerLean = hammering ? (0.14 - hammerStrike * 0.24) : 0;
        st.pivot.rotation.x = tilt + wobbleX;
        st.pivot.rotation.z = wobbleZ + hammerLean;
        st.mesh.rotation.set(0, counterTwistY, spinActive ? -wobbleZ * 0.35 : 0);
        st.mesh.scale.set(drawSize * spinSquashX, drawSize * (paperMode ? 0.92 + flap * 0.08 : 1) * personSquash * spinSquashY, 1);
        st.mesh.position.set(slipX, drawFootY, paperMode ? STANDEE_THICK * 0.4 : 0);
        if (st.backMesh) {
          st.backMesh.rotation.set(0, Math.PI + counterTwistY, spinActive ? wobbleZ * 0.35 : 0);
          st.backMesh.scale.set(drawSize * spinSquashX, drawSize * (0.92 + flap * 0.08) * personSquash * spinSquashY, 1);
          st.backMesh.position.set(slipX, drawFootY, -STANDEE_THICK * 0.6);
        }

        // 防倒动作附件：人物与已配备专属受惊差分图的生物直接切全身动作图，未出图的生物保留扑翼/防滑尘印 + 头顶表情贴片
        const showPanic = showPanicAll;
        if (showPanic) {
          const flapWave = Math.sin(spinPhase * (bp.flapBoost ? 4.8 : 3.6) + wobbleSeed);
          if ((!isPerson && !asset.isPanicArt) || entry.id === 'settler-moth') {
            const kindTex = bp.flapBoost ? antiFallTextures.wing : antiFallTextures.skid;
            if (st.flapMatL.map !== kindTex) {
              st.flapMatL.map = kindTex;
              st.flapMatR.map = kindTex;
              st.flapMatL.needsUpdate = true;
              st.flapMatR.needsUpdate = true;
            }
            const armScale = drawSize * (bp.flapBoost ? 0.42 : 0.30);
            const isSkid = kindTex === antiFallTextures.skid;
            const attachY = isSkid ? drawSize * 0.14 : drawFootY + drawSize * 0.06;
            const attachX = drawSize * (isSkid ? 0.36 : 0.28);
            st.flapL.visible = true;
            st.flapR.visible = true;
            st.flapL.position.set(slipX - attachX, attachY, STANDEE_THICK * 0.55);
            st.flapR.position.set(slipX + attachX, attachY, STANDEE_THICK * 0.55);
            st.flapL.scale.set(-armScale, armScale, 1);
            st.flapR.scale.set(armScale, armScale, 1);
            st.flapL.rotation.set(0, 0, isSkid ? -0.15 + flapWave * 0.25 : -0.35 + flapWave * 0.72);
            st.flapR.rotation.set(0, 0, isSkid ? 0.15 - flapWave * 0.25 : 0.35 - flapWave * 0.72);
          } else {
            st.flapL.visible = false;
            st.flapR.visible = false;
          }

          // 表情贴片：高速甩动时显示 !💦 / >_<，减速踉跄时切到 💫 晕眩
          const exprIdx = spinEnergy < 0.28
            ? 2
            : Math.floor((now / 280 + (entry.uid ?? usedStandees)) % 2);
          if (st.panicMat.map !== panicExprTextures[exprIdx]) {
            st.panicMat.map = panicExprTextures[exprIdx];
            st.panicMat.needsUpdate = true;
          }
          const badgeScale = drawSize * (0.26 + Math.min(0.06, spinEnergy * 0.08));
          st.panicBadge.visible = true;
          st.panicBadge.scale.set(badgeScale, badgeScale, 1);
          st.panicBadge.position.set(
            slipX + drawSize * 0.24,
            drawFootY + drawSize * 0.44 + Math.abs(flapWave) * 0.16,
            STANDEE_THICK * 0.75,
          );
          st.panicBadge.rotation.set(0, 0, -wobbleZ * 0.5 + flapWave * 0.14);
        } else if (hammering) {
          if (st.flapMatR.map !== antiFallTextures.hammer) {
            st.flapMatR.map = antiFallTextures.hammer;
            st.flapMatR.needsUpdate = true;
          }
          const hScale = drawSize * 0.44;
          st.flapL.visible = false;
          st.flapR.visible = true;
          st.flapR.position.set(drawSize * 0.26, drawFootY + drawSize * 0.06, STANDEE_THICK * 0.65);
          st.flapR.scale.set(hScale, hScale, 1);
          st.flapR.rotation.set(0, 0, 0.55 - hammerStrike * 1.35);
          st.panicBadge.visible = false;
        } else {
          st.flapL.visible = false;
          st.flapR.visible = false;
          st.panicBadge.visible = false;
        }
        const hopShadowScale = Math.max(0.62, 1 - spinHop * 0.45);
        st.shadow.scale.set(drawSize * 0.34 * spinSquashX * hopShadowScale, drawSize * 0.24 * hopShadowScale, 1);
        st.shadow.position.set(slipX * cosA, 0.04, -slipX * sinA);

        if (st.mat.map !== asset.tex) {
          st.mat.map = asset.tex;
          st.mat.needsUpdate = true;
          // 纸片背面：用纸片化时生成的牛皮纸背贴图；core 用纸芯色（已在构造时设定）。
          if (st.backMesh && asset.tex.userData?.paperBack) {
            st.backMesh.material.map = asset.tex.userData.paperBack;
            st.backMesh.material.needsUpdate = true;
          }
        }
        st.mat.color.setHex(ecoTint);
        if (st.backMesh) st.backMesh.material.color.setHex(ecoTint);

        let frontUV = null;
        if (asset.sheet) {
          const baseMs = entry.stage === 'old' ? 250 : 190;
          const frameMs = (!paused && spinEnergy > 0.12) ? Math.round(baseMs * (bp.flapBoost ? 0.48 : 0.62)) : baseMs;
          const frame = paused ? 0 : Math.floor(now / frameMs) % 4;
          const vx = (entry.dx ?? 0) * Math.cos(angle) - (entry.dy ?? 0) * Math.sin(angle);
          const vz = (entry.dx ?? 0) * Math.sin(angle) + (entry.dy ?? 0) * Math.cos(angle);
          let row = 2;
          if (Math.abs(vx) > Math.abs(vz) * 1.1) row = vx >= 0 ? 0 : 1;
          else if (vz < -0.01) row = 3;
          frontUV = [frame * 0.25, 1 - (row + 1) * 0.25, (frame + 1) * 0.25, 1 - row * 0.25];
        } else if (asset.walkFrames === 8) {
          const wf = (isPerson && movingPerson && !paused) ? (Math.floor((now + (entry.uid ?? 0) * 90) / 120) % 8) : 0;
          const u0 = wf / 8;
          const u1 = (wf + 1) / 8;
          frontUV = vxPerson < -0.002 ? [u1, 0, u0, 1] : [u0, 0, u1, 1];
        } else if (isPerson && vxPerson < -0.002) {
          frontUV = [1, 0, 0, 1];
        } else {
          frontUV = [0, 0, 1, 1];
        }
        setPlaneUV(st.geo, ...frontUV);
        // 背面镜像同步 UV（背面 rotation.y=PI，U 需镜像以对齐轮廓）。
        if (st.backMesh) setPlaneUV(st.backMesh.geometry, 1 - frontUV[2], frontUV[1], 1 - frontUV[0], frontUV[3]);
      }
      for (let i = usedStandees; i < standeePool.length; i += 1) {
        standeePool[i].group.visible = false;
      }
      // 祭坛不依赖 patches：建族前（教程 discover-altar）还没有任何土地卡落岛，
      // patches 为空也要立着，否则岛上只剩一个悬空的「祈愿」按钮。
      poseAltar(now);
      // 纸片植被是十字插片：结构本身有厚度，跟镜头无关，不用再转向。

      if (sceneModel.altarPlaced && (sceneModel.ritualReady || sceneModel.altarBroken)) {
        const { wx, wz } = saveToWorld(ALTAR_SITE);
        altarRingMesh.visible = true;
        altarRingMesh.position.set(wx, terrainHeight(wx, wz) + 0.05, wz);
        const pulse = 1 + Math.sin(now * 0.004) * 0.12;
        altarRingMesh.scale.set(pulse, pulse, 1);
        // 地面光环跟水晶状态灯同源：可抽牌=蓝、准备中=红（破败更深一点）
        altarRingMat.color.setHex(sceneModel.ritualReady ? 0x7cc4f5
          : (sceneModel.altarBroken ? 0xc4362a : 0xf58b7a));
        altarRingMat.opacity = 0.45 + Math.sin(now * 0.004) * 0.25;
      } else {
        altarRingMesh.visible = false;
      }

      if (hoverTarget && now - hoverTarget.at <= 180 && hoverTarget.point) {
        const { wx, wz } = saveToWorld(hoverTarget.point);
        hoverMesh.visible = true;
        hoverMesh.position.set(wx, terrainHeight(wx, wz) + 0.06, wz);
        hoverMat.color.setHex(hoverTarget.valid ? 0xa4e8c4 : 0xf29480);
      } else {
        hoverTarget = null;
        hoverMesh.visible = false;
      }

      let usedEffects = 0;
      // 建筑完工 Q 弹落位缩放动画 + 施工木屑飞溅粒子
      for (const obj of camp3dMeshes.values()) {
        const pk = obj.userData.popKey;
        if (!pk) continue;
        const popAt = buildPopTimes.get(pk);
        if (popAt) {
          const u = (now - popAt) / 720;
          if (u >= 1) {
            obj.scale.setScalar(1);
            buildPopTimes.delete(pk);
          } else {
            const sc = 1 - Math.exp(-6.5 * u) * Math.cos(u * Math.PI * 2.5) * 0.34;
            obj.scale.set(sc, sc * (1 + (1 - sc) * 0.35), sc);
          }
        }
      }
      for (let i = chipParticles.length - 1; i >= 0; i -= 1) {
        const p = chipParticles[i];
        const age = (now - p.at) / 560;
        if (age >= 1) {
          chipParticles.splice(i, 1);
          continue;
        }
        let cm = chipPool[i];
        if (!cm) {
          cm = new THREE.Mesh(chipGeo, chipMats[p.matIdx]);
          effectsGroup.add(cm);
          chipPool[i] = cm;
        }
        const sec = (now - p.at) / 1000;
        cm.visible = true;
        cm.position.set(p.x + p.vx * sec, Math.max(terrainHeight(p.x, p.z) + 0.08, p.y + p.vy * sec - 7.5 * sec * sec), p.z + p.vz * sec);
        cm.rotation.set(p.rot + sec * 7, p.rot * 0.5, sec * 9);
        const s = 1 - age * 0.55;
        cm.scale.setScalar(s);
      }
      for (let i = chipParticles.length; i < chipPool.length; i += 1) {
        if (chipPool[i]) chipPool[i].visible = false;
      }

      for (let i = effects.length - 1; i >= 0; i -= 1) {
        const fx = effects[i];
        const age = (now - fx.at) / 720;
        if (age >= 1) {
          effects.splice(i, 1);
          continue;
        }
        const mesh = acquireEffectMesh(usedEffects++);
        const { wx, wz } = saveToWorld(fx.point);
        mesh.position.set(wx, terrainHeight(wx, wz) + 0.08, wz);
        const r = 1.2 + age * 4.2;
        mesh.scale.set(r, r, 1);
        mesh.material.color.setHex(fx.tone === 'warm' ? 0xffe092 : 0xa4e8c4);
        mesh.material.opacity = (1 - age) * 0.7;
      }
      for (let i = usedEffects; i < effectPool.length; i += 1) {
        effectPool[i].visible = false;
      }

      if (viewTween) {
        const t = Math.min(1, (now - viewTween.startMs) / Math.max(1, viewTween.durationMs));
        const ease = 1 - Math.pow(1 - t, 3);
        const lerp = (a, b) => a + (b - a) * ease;
        view = {
          ...view,
          pitch: lerp(viewTween.from.pitch, viewTween.to.pitch),
          zoom: lerp(viewTween.from.zoom, viewTween.to.zoom),
          pan: {
            x: lerp(viewTween.from.pan.x, viewTween.to.pan.x),
            z: lerp(viewTween.from.pan.z, viewTween.to.pan.z),
          },
        };
        updateCamera();
        if (t >= 1) viewTween = null;
      }
      renderer.render(threeScene, camera);
      onFrame?.();
    }

    function frame(now) {
      if (disposed || lost) return;
      if (!paused) draw(now);
      raf = requestAnimationFrame(frame);
    }
    resize();
    raf = requestAnimationFrame(frame);

    return {
      project,
      projectLocal,
      projectGround,
      pick,
      planeTransform,
      sync({ patches: nextPatches, nodes, camp, animals, ecology, felledTrees, ritualReady, guidePlace, altarPlaced, altarBroken }) {
        const nextNodes = Array.isArray(nodes) ? nodes : [];
        sceneModel = {
          patches: Array.isArray(nextPatches) ? nextPatches : [],
          nodes: nextNodes,
          camp: camp ?? null,
          animals: animals ?? {},
          ecology: ecology ?? null,
          felledTrees: Array.isArray(felledTrees) ? felledTrees : [],
          ritualReady: Boolean(ritualReady),
          guidePlace: Boolean(guidePlace),
          altarPlaced: altarPlaced === undefined ? Boolean(camp || nextNodes.length > 0) : Boolean(altarPlaced),
          altarBroken: Boolean(altarBroken),
        };
      },
      setView(next = {}, context) {
        const prevAnchor = context?.anchor && context?.client ? clientToWorld(context.client) : null;
        const pan = next.pan === null
          ? null
          : next.pan && typeof next.pan === 'object'
            ? {
              x: clamp(Number(next.pan.x) || 0, -640, 640),
              z: clamp(Number(next.pan.z) || 0, -640, 640),
            }
            : view.pan;
        const targetView = {
          ...view,
          ...next,
          pitch: clamp(Number(next.pitch ?? view.pitch) || home.pitch, 0.35, 1.25),
          pan,
          zoom: clamp(Number(next.zoom) || view.zoom || 1, 0.32, 2.5),
        };
        if (context?.animate && !prevAnchor) {
          viewTween = {
            startMs: performance.now(),
            durationMs: Number(context.durationMs) || 280,
            from: {
              pitch: view.pitch ?? home.pitch,
              zoom: view.zoom ?? 1,
              pan: { x: view.pan?.x ?? 0, z: view.pan?.z ?? 0 },
            },
            to: {
              pitch: targetView.pitch,
              zoom: targetView.zoom,
              pan: { x: targetView.pan?.x ?? 0, z: targetView.pan?.z ?? 0 },
            },
          };
          return;
        }
        viewTween = null;
        view = targetView;
        if (prevAnchor && context?.client) {
          updateCamera();
          const after = clientToWorld(context.client);
          const curPan = view.pan ?? { x: 0, z: 0 };
          view.pan = {
            x: clamp(curPan.x + (prevAnchor.wx - after.wx) / 0.08, -640, 640),
            z: clamp(curPan.z + (prevAnchor.wz - after.wz) / 0.08, -640, 640),
          };
        }
        updateCamera();
      },
      getView: () => ({ ...view }),
      fitPoints(points = [], opts = {}) {
        if (!Array.isArray(points) || !points.length) return null;
        let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
        for (const pt of points) {
          if (!pt || !Number.isFinite(pt.x) || !Number.isFinite(pt.y)) continue;
          const { wx, wz } = saveToWorld(pt);
          if (wx < minX) minX = wx;
          if (wx > maxX) maxX = wx;
          if (wz < minZ) minZ = wz;
          if (wz > maxZ) maxZ = wz;
        }
        if (!Number.isFinite(minX)) return null;
        const pad = Number(opts.pad) || 1.34;
        const margin = Number(opts.marginWorld) || 14;
        const spanX = Math.max(24, (maxX - minX) + margin * 2);
        const spanZ = Math.max(24, (maxZ - minZ) + margin * 2);
        const cx = (minX + maxX) * 0.5;
        const cz = (minZ + maxZ) * 0.5;
        const tanHalf = Math.tan(((camera.fov || 34) * Math.PI) / 360);
        const aspect = Math.max(0.5, camera.aspect || 1.6);
        // 等距俯仰角下纵深投影有约 1.25x 展宽，取水平与纵深两者较大需求距离
        const dForH = (spanZ * 1.25 * pad) / (2 * tanHalf);
        const dForW = (spanX * 1.15 * pad) / (2 * tanHalf * aspect);
        const reqD = Math.max(dForH, dForW);
        const fitZoom = clamp(112 / Math.max(40, reqD), 0.32, Number(opts.maxZoom) || 0.85);
        return {
          zoom: fitZoom,
          pitch: Math.max(view.pitch ?? home.pitch, Number(opts.minPitch) || 0.70),
          pan: { x: clamp(cx / 0.08, -640, 640), z: clamp(cz / 0.08, -640, 640) },
        };
      },
      worldPanFor(point) {
        if (!point || !Number.isFinite(point.x) || !Number.isFinite(point.y)) return null;
        const { wx, wz } = saveToWorld(point);
        return { x: clamp(wx / 0.08, -640, 640), z: clamp(wz / 0.08, -640, 640) };
      },
      zoomAnchor(client) {
        if (!client || !Number.isFinite(client.x) || !Number.isFinite(client.y)) return null;
        const { wx, wz } = clientToWorld(client);
        const point = worldToSave(wx, wz);
        return { x: point.x, y: 0, z: point.y };
      },
      effect(type, point, tone) {
        if (point && Number.isFinite(point.x) && Number.isFinite(point.y)) {
          effects.push({ type, point, tone, at: performance.now() });
        }
      },
      pingStandee(kind, id) {
        standeeBorn.set(`${kind}:${id}`, performance.now());
      },
      setActivity(next = {}) {
        activityState = {
          jobs: Array.isArray(next?.jobs) ? next.jobs : [],
          elapsedMs: Number(next?.elapsedMs) || 0,
        };
      },
      setWeather(next = {}) {
        weatherState = { id: typeof next.id === 'string' ? next.id : 'clear', wind: Number(next.wind) || 24 };
      },
      getPose: (uid) => poses.get(uid),
      hitHeight: () => 18,
      clearPoses: () => poses.clear(),
      setPoses(next = []) {
        for (const pose of next) poses.set(pose.uid, pose);
      },
      setPaused(value) { paused = Boolean(value); },
      setLighting(next = {}) {
        const sky = Array.isArray(next.sky) && next.sky.length >= 3 ? next.sky : [0.96, 0.98, 1];
        const sun = Array.isArray(next.sun) && next.sun.length >= 3 ? next.sun : [1, 0.93, 0.77];
        const skyPower = Number.isFinite(next.skyPower) ? next.skyPower : 1.95;
        const sunPower = Number.isFinite(next.sunPower) ? next.sunPower : 2.35;
        if (paperLightRig) {
          if (paperLightRig.key) {
            paperLightRig.key.color.setRGB(sun[0], sun[1], sun[2]);
            paperLightRig.key.intensity = clamp(sunPower * 1.18, 1.05, 3.0);
          }
          if (paperLightRig.fill) {
            paperLightRig.fill.color.setRGB(
              sun[0] * 0.55 + sky[0] * 0.45,
              sun[1] * 0.55 + sky[1] * 0.45,
              sun[2] * 0.55 + sky[2] * 0.45,
            );
            paperLightRig.fill.intensity = clamp(skyPower * 0.42, 0.44, 0.95);
          }
          if (paperLightRig.sky) {
            paperLightRig.sky.color.setRGB(sky[0], sky[1], sky[2]);
            paperLightRig.sky.groundColor.setRGB(
              0.38 + sky[0] * 0.16,
              0.34 + sky[1] * 0.14,
              0.28 + sky[2] * 0.14,
            );
            paperLightRig.sky.intensity = clamp(skyPower * 0.22, 0.26, 0.48);
          }
        } else {
          hemiLight.color.setRGB(sky[0], sky[1], sky[2]);
          hemiLight.intensity = clamp(skyPower * 0.65, 0.6, 1.45);
          dirLight.color.setRGB(sun[0], sun[1], sun[2]);
          dirLight.intensity = clamp(sunPower, 0.75, 2.5);
        }
      },
      setLight(light) { lightMode = light || 'day'; },
      preview(spec) {
        if (!spec || !Number.isFinite(spec.x) || !Number.isFinite(spec.y)) {
          if (previewGroup.children.length) {
            previewGroup.clear();
            previewKey = '';
          }
          return;
        }
        const key = `${spec.id}|${Math.round(spec.x * 10)}|${Math.round(spec.y * 10)}|${spec.expanding ? 1 : 0}|${spec.issue ? 1 : 0}|${spec.level ?? 1}|${spec.variant ?? ''}`;
        if (key === previewKey) return;
        previewKey = key;
        previewGroup.clear();

        const isError = Boolean(spec.issue);
        const tintGhost = (root) => {
          root.traverse((child) => {
            if (!child.isMesh || !child.material) return;
            const mat = child.material.clone();
            mat.transparent = true;
            mat.opacity = isError ? 0.42 : 0.68;
            mat.depthWrite = false;
            if (mat.emissive) {
              mat.emissive.setHex(isError ? 0xb83828 : 0xffe28a);
              mat.emissiveIntensity = isError ? 0.35 : 0.14;
            }
            child.material = mat;
          });
        };

        if (spec.expanding) {
          const fakePatch = {
            id: spec.id,
            x: spec.x,
            y: spec.y,
            rx: spec.rx || 230,
            ry: spec.ry || 128.8,
            shape: 'square',
            phase: 'joined',
          };
          const adj = patchNeighbors(fakePatch, sceneModel.patches);
          const obj = buildExpansionPatch(fakePatch, adj);
          tintGhost(obj);
          previewGroup.add(obj);
          return;
        }

        const { wx, wz } = saveToWorld(spec);
        const gy = terrainHeight(wx, wz);
        if (spec.id === 'sapling' || spec.id === 'berry' || spec.id === 'grove') {
          const obj = new THREE.Group();
          obj.position.set(wx, gy, wz);
          const treeKind = spec.id === 'sapling' ? 'birch' : 'oak';
          const sz = spec.id === 'sapling' ? 6.2 : 8.4;
          addPaperTree(obj, treeKind, 0, 0, 0, sz, 0.02);
          if (spec.id === 'berry') {
            const berryMat = getCampMat(0xc4483a);
            for (const [bx, by, bz] of [[-1.1, 4.3, 0.7], [1.0, 4.7, -0.6], [0.2, 5.4, 1.0]]) {
              const b = new THREE.Mesh(campGeoCache.stone, berryMat);
              b.scale.set(0.45, 0.45, 0.45);
              b.position.set(bx, by, bz);
              obj.add(b);
            }
          }
          tintGhost(obj);
          previewGroup.add(obj);
          return;
        }

        if (spec.id === 'campfire' || spec.id === 'granary' || spec.id === 'workshop' || spec.id === 'shelter') {
          const obj = buildCamp3dModel(spec.id, {
            kind: spec.id,
            level: spec.level || 1,
            variant: spec.variant,
            lit: false,
          });
          if (obj) {
            obj.position.set(wx, gy, wz);
            tintGhost(obj);
            previewGroup.add(obj);
          }
        }
      },
      dispose() {
        disposed = true;
        cancelAnimationFrame(raf);
        renderer.dispose();
        if (canvas.parentNode === layer) canvas.remove();
      },
    };
  }

  const IslandIsoMain = { create, home };
  if (typeof window !== 'undefined') window.IslandIsoMain = IslandIsoMain;
  if (typeof module !== 'undefined' && module.exports) module.exports = IslandIsoMain;
})();
