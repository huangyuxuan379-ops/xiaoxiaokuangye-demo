(() => {
  'use strict';

  const matCache = new Map();
  function getMat(color, opts = {}) {
    const key = `${color}:${opts.emissive || 0}:${opts.emissiveIntensity || 0}`;
    if (matCache.has(key)) return matCache.get(key);
    const mat = new THREE.MeshStandardMaterial({
      color,
      roughness: opts.roughness ?? 0.88,
      metalness: 0.0,
      emissive: opts.emissive ?? 0x000000,
      emissiveIntensity: opts.emissiveIntensity ?? 0,
    });
    matCache.set(key, mat);
    return mat;
  }

  let geoCache = null;
  function geos() {
    if (geoCache) return geoCache;
    geoCache = {
      box: new THREE.BoxGeometry(1, 1, 1),
      cyl: new THREE.CylinderGeometry(0.5, 0.5, 1, 10),
      taper: new THREE.CylinderGeometry(0.32, 0.54, 1, 10),
      cone: new THREE.ConeGeometry(0.65, 1, 8),
      dome: new THREE.SphereGeometry(0.55, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.6),
      orb: new THREE.DodecahedronGeometry(0.5, 0),
    };
    return geoCache;
  }

  function addPart(parent, u, shape, color, pos, scale, rot = [0, 0, 0], matOpts = {}) {
    const g = geos()[shape] || geos().box;
    const mesh = new THREE.Mesh(g, getMat(color, matOpts));
    mesh.position.set(pos[0] * u, pos[1] * u, pos[2] * u);
    mesh.scale.set(scale[0] * u, scale[1] * u, scale[2] * u);
    mesh.rotation.set(rot[0], rot[1], rot[2]);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    parent.add(mesh);
    return mesh;
  }

  function addLantern(parent, u, pos, glowColor = 0xffcf73, postColor = 0x5f422b) {
    addPart(parent, u, 'cyl', postColor, [pos[0], pos[1] * 0.5, pos[2]], [0.24, pos[1], 0.24]);
    addPart(parent, u, 'box', postColor, [pos[0] + 0.28, pos[1] - 0.15, pos[2]], [0.7, 0.18, 0.18]);
    addPart(parent, u, 'cone', postColor, [pos[0] + 0.56, pos[1] - 0.28, pos[2]], [0.46, 0.26, 0.46]);
    addPart(parent, u, 'orb', glowColor, [pos[0] + 0.56, pos[1] - 0.54, pos[2]], [0.4, 0.48, 0.4], [0, 0, 0], {
      emissive: glowColor,
      emissiveIntensity: 0.78,
    });
  }

  function attachHuman(grp, u, kind, level) {
    if (level >= 2) {
      // Lv2: 不靠放大！改造成「L 形侧翼偏房 + 前出木廊檐 + 破顶高烟囱」
      // 1) 左侧明显探出的 L 形木梁红瓦侧屋
      addPart(grp, u, 'box', 0x8b8275, [-5.1, 0.25, 0.3], [3.0, 0.5, 3.2]);
      addPart(grp, u, 'box', 0xe5dac2, [-5.1, 1.65, 0.3], [2.8, 2.5, 2.9]);
      addPart(grp, u, 'box', 0x6b4b32, [-5.1, 2.95, 0.3], [2.95, 0.22, 3.05]);
      addPart(grp, u, 'box', 0xb35634, [-5.25, 3.65, 0.3], [3.35, 0.32, 3.55], [0, 0, 0.34]);
      addPart(grp, u, 'orb', 0xffd275, [-5.1, 1.75, 1.8], [0.65, 0.85, 0.16], [0, 0, 0], {
        emissive: 0xffb84d,
        emissiveIntensity: 0.72,
      });
      // 2) 前出木柱门廊与红瓦雨棚（改变正面轮廓）
      addPart(grp, u, 'box', 0x999083, [0, 0.22, 4.35], [4.6, 0.44, 1.9]);
      addPart(grp, u, 'cyl', 0x6b4b32, [-1.95, 1.65, 4.95], [0.24, 2.6, 0.24]);
      addPart(grp, u, 'cyl', 0x6b4b32, [1.95, 1.65, 4.95], [0.24, 2.6, 0.24]);
      addPart(grp, u, 'box', 0xb35634, [0, 3.15, 4.35], [4.9, 0.28, 2.3], [0.28, 0, 0]);
      // 3) 破出屋顶的砖石烟囱
      addPart(grp, u, 'box', 0x8b8376, [2.7, 4.4, -1.4], [1.25, 8.8, 1.25]);
      addPart(grp, u, 'box', 0xb35634, [2.7, 8.95, -1.4], [1.55, 0.34, 1.55]);
      addLantern(grp, u, [2.6, 3.1, 4.9]);
    }
    if (level >= 3) {
      // Lv3: 屋脊上方建起「钟楼尖塔阁楼 + 红金领地旗 + 前庭石砌矮墙门坊」
      const topY = kind === 'shelter' ? 7.6 : 6.0;
      addPart(grp, u, 'box', 0x6b4b32, [0, topY + 0.1, 0], [2.9, 0.3, 2.9]);
      addPart(grp, u, 'box', 0xe5dac2, [0, topY + 1.25, 0], [2.5, 2.2, 2.5]);
      addPart(grp, u, 'box', 0x6b4b32, [0, topY + 2.35, 0], [2.75, 0.24, 2.75]);
      addPart(grp, u, 'cone', 0xb35634, [0, topY + 3.55, 0], [3.15, 2.4, 3.15]);
      addPart(grp, u, 'orb', 0xffd275, [0, topY + 1.35, 1.28], [0.75, 0.95, 0.16], [0, 0, 0], {
        emissive: 0xffbd4a,
        emissiveIntensity: 0.78,
      });
      // 钟楼旗杆与飘扬领地旗
      addPart(grp, u, 'cyl', 0x5c3e28, [0, topY + 5.15, 0], [0.22, 2.3, 0.22]);
      addPart(grp, u, 'box', 0xc94f3a, [0.95, topY + 5.85, 0], [1.9, 0.9, 0.12], [0, 0, -0.06]);
      addPart(grp, u, 'box', 0xe8b954, [0.95, topY + 5.85, 0.08], [1.4, 0.24, 0.06], [0, 0, -0.06]);
      // 前庭石砌矮墙 + 右侧木柴棚
      addPart(grp, u, 'box', 0x999083, [-3.6, 0.42, 4.95], [2.1, 0.84, 0.55]);
      addPart(grp, u, 'box', 0x999083, [3.6, 0.42, 4.95], [2.1, 0.84, 0.55]);
      addLantern(grp, u, [-2.7, 3.1, 4.9]);
    }
  }

  function attachFungi(grp, u, kind, level) {
    if (level >= 2) {
      // Lv2: 侧翼双子副菌伞偏房 + 伴生小菇群 + 孢子提灯
      addPart(grp, u, 'taper', 0xf2eadc, [-4.3, 1.35, 0.8], [1.85, 2.7, 1.85]);
      addPart(grp, u, 'dome', 0xbf4d43, [-4.3, 2.7, 0.8], [3.6, 2.2, 3.6]);
      addPart(grp, u, 'orb', 0xfbf6ea, [-4.8, 3.45, 1.4], [0.5, 0.32, 0.5]);
      addPart(grp, u, 'orb', 0xfbf6ea, [-3.7, 3.35, 1.5], [0.42, 0.28, 0.42]);
      addPart(grp, u, 'orb', 0xffe484, [-4.3, 1.35, 1.75], [0.55, 0.75, 0.2], [0, 0, 0], {
        emissive: 0xffd269,
        emissiveIntensity: 0.7,
      });
      // 右侧伴生小菇
      addPart(grp, u, 'taper', 0xf2eadc, [4.2, 0.75, 2.0], [0.95, 1.5, 0.95]);
      addPart(grp, u, 'dome', 0xd96c5a, [4.2, 1.5, 2.0], [2.0, 1.25, 2.0]);
      addLantern(grp, u, [3.9, 2.7, -2.2], 0xffe484, 0x8b6e56);
    }
    if (level >= 3) {
      // Lv3: 顶部叠层皇冠小菌伞 + 发光蓝晶簇
      const topY = kind === 'shelter' ? 6.2 : 5.4;
      addPart(grp, u, 'taper', 0xf2eadc, [0, topY + 0.85, 0], [1.4, 1.7, 1.4]);
      addPart(grp, u, 'dome', 0xbf4d43, [0, topY + 1.75, 0], [3.1, 1.85, 3.1]);
      addPart(grp, u, 'orb', 0xfbf6ea, [-0.65, topY + 2.35, 0.6], [0.42, 0.26, 0.42]);
      addPart(grp, u, 'orb', 0xfbf6ea, [0.6, topY + 2.3, -0.5], [0.38, 0.24, 0.38]);
      addPart(grp, u, 'orb', 0x7fe6d9, [0, topY + 2.95, 0], [0.95, 1.35, 0.95], [0.15, 0.4, 0.1], {
        emissive: 0x57d6c6,
        emissiveIntensity: 0.78,
      });
      const crystals = [[-4.9, 0.75, -1.8], [4.7, 0.8, -1.6], [0.3, 0.7, 4.4]];
      for (const c of crystals) {
        addPart(grp, u, 'orb', 0x85ecdf, c, [0.72, 1.35, 0.72], [0.15, 0.2, -0.15], {
          emissive: 0x57d6c6,
          emissiveIntensity: 0.7,
        });
      }
    }
  }

  function attachRiver(grp, u, kind, level) {
    if (level >= 2) {
      // Lv2: 侧翼高脚竹木水榭亭台 + 晒鱼网架 + 货桶
      addPart(grp, u, 'cyl', 0x6b4a2e, [-4.9, 1.1, 0.2], [0.32, 2.2, 0.32]);
      addPart(grp, u, 'cyl', 0x6b4a2e, [-4.9, 1.1, 2.4], [0.32, 2.2, 0.32]);
      addPart(grp, u, 'cyl', 0x6b4a2e, [-3.1, 1.1, 2.4], [0.32, 2.2, 0.32]);
      addPart(grp, u, 'box', 0x8c6744, [-4.0, 2.15, 1.3], [2.4, 0.25, 2.7]);
      addPart(grp, u, 'box', 0xd8cdb4, [-4.9, 3.15, 1.3], [0.14, 1.7, 1.9]);
      addPart(grp, u, 'box', 0xc8a35b, [-4.0, 4.15, 1.3], [2.7, 0.38, 3.0], [0, 0, 0.16]);
      addPart(grp, u, 'cyl', 0x6f8b8e, [4.2, 0.75, 2.6], [1.05, 1.5, 1.05]);
      addPart(grp, u, 'cyl', 0x9b7047, [4.2, 0.6, 3.7], [0.88, 1.2, 0.88]);
    }
    if (level >= 3) {
      // Lv3: 屋顶二层望江飞檐阁楼 + 红金河灯旗杆
      const topY = kind === 'shelter' ? 6.2 : 5.4;
      addPart(grp, u, 'box', 0x5c3d26, [0, topY + 0.95, 0], [2.5, 2.0, 2.2]);
      addPart(grp, u, 'orb', 0xffd269, [0, topY + 1.0, 1.14], [0.85, 0.85, 0.15], [0, 0, 0], {
        emissive: 0xffc64a,
        emissiveIntensity: 0.7,
      });
      addPart(grp, u, 'box', 0xc8a35b, [0, topY + 2.1, 0], [3.3, 0.45, 2.9]);
      addPart(grp, u, 'cyl', 0x5c3d26, [0, topY + 3.4, 0], [0.24, 2.4, 0.24]);
      addPart(grp, u, 'box', 0xd86246, [0.75, topY + 4.1, 0], [1.5, 0.75, 0.14]);
      addLantern(grp, u, [4.5, 4.3, 2.0], 0xffd269, 0x63442a);
    }
  }

  function attachOrc(grp, u, kind, level) {
    if (level >= 2) {
      // Lv2: 侧翼兽皮尖顶偏帐 + 尖刺拒马桩 + 战鼓
      addPart(grp, u, 'taper', 0xd6c19e, [-4.3, 1.45, 0.6], [2.7, 2.9, 2.7]);
      addPart(grp, u, 'cone', 0x9e4b30, [-4.3, 3.25, 0.6], [3.1, 1.7, 3.1]);
      const stakes = [[-4.8, 2.5], [-3.8, 3.4], [4.5, 2.3], [3.8, 3.4]];
      for (const [sx, sz] of stakes) {
        addPart(grp, u, 'taper', 0x6b472d, [sx, 1.3, sz], [0.52, 2.6, 0.52], [0, 0, sx < 0 ? 0.16 : -0.16]);
      }
      addPart(grp, u, 'cyl', 0x875434, [4.1, 0.75, -2.0], [1.25, 1.5, 1.25]);
      addPart(grp, u, 'cyl', 0xe2cfb0, [4.1, 1.52, -2.0], [1.15, 0.14, 1.15]);
    }
    if (level >= 3) {
      // Lv3: 屋顶牛角骨雕望台 + 高耸部落图腾柱 + 炽焰火盆
      const topY = kind === 'shelter' ? 6.2 : 5.4;
      addPart(grp, u, 'box', 0x6b472d, [0, topY + 0.85, 0], [2.6, 1.8, 2.2]);
      addPart(grp, u, 'box', 0x9e4b30, [0, topY + 1.85, 0], [3.1, 0.45, 2.7]);
      addPart(grp, u, 'cone', 0xeae1cc, [-1.6, topY + 2.5, 0], [0.45, 1.6, 0.45], [0, 0, 0.55]);
      addPart(grp, u, 'cone', 0xeae1cc, [1.6, topY + 2.5, 0], [0.45, 1.6, 0.45], [0, 0, -0.55]);
      // 部落图腾柱
      addPart(grp, u, 'cyl', 0x523623, [-4.5, 3.0, -2.1], [0.52, 6.0, 0.52]);
      addPart(grp, u, 'box', 0xc94331, [-4.5, 4.7, -2.1], [1.6, 0.42, 0.3]);
      addPart(grp, u, 'cone', 0xeae1cc, [-5.25, 5.5, -2.1], [0.4, 1.35, 0.4], [0, 0, 0.65]);
      addPart(grp, u, 'cone', 0xeae1cc, [-3.75, 5.5, -2.1], [0.4, 1.35, 0.4], [0, 0, -0.65]);
      // 炽焰火盆
      addPart(grp, u, 'taper', 0x4d4640, [4.3, 0.75, 2.8], [1.3, 1.5, 1.3]);
      addPart(grp, u, 'orb', 0xff7b29, [4.3, 1.65, 2.8], [0.95, 0.85, 0.95], [0, 0, 0], {
        emissive: 0xff5a1f,
        emissiveIntensity: 0.85,
      });
    }
  }

  function attachElf(grp, u, kind, level) {
    if (level >= 2) {
      // Lv2: 左侧白桦高脚露台花亭 + 悬月星灯
      addPart(grp, u, 'cyl', 0xe5dfd1, [-4.5, 1.55, 0.8], [0.34, 3.1, 0.34]);
      addPart(grp, u, 'cyl', 0xe5dfd1, [-4.5, 1.55, 2.7], [0.34, 3.1, 0.34]);
      addPart(grp, u, 'cyl', 0xe5dfd1, [-2.9, 1.55, 2.7], [0.34, 3.1, 0.34]);
      addPart(grp, u, 'box', 0x8f6b47, [-3.7, 3.05, 1.75], [2.2, 0.25, 2.5]);
      addPart(grp, u, 'cone', 0x4d7a47, [-3.7, 4.75, 1.75], [2.6, 1.8, 2.6]);
      addPart(grp, u, 'orb', 0x89b366, [-3.7, 2.1, 2.4], [0.75, 0.95, 0.65]);
      addLantern(grp, u, [3.8, 3.4, 2.6], 0xffe999, 0xd9d2c2);
    }
    if (level >= 3) {
      // Lv3: 明显高出树冠的银叶星辉尖塔 + 发光月晶
      const topY = kind === 'shelter' ? 8.6 : 6.2;
      addPart(grp, u, 'cyl', 0xe5dfd1, [0, topY + 0.6, 0], [1.1, 1.8, 1.1]);
      addPart(grp, u, 'cone', 0x4d7a47, [0, topY + 2.0, 0], [2.3, 2.2, 2.3]);
      addPart(grp, u, 'orb', 0xffe38f, [0, topY + 3.45, 0], [0.75, 1.15, 0.75], [0, 0, 0], {
        emissive: 0xffd56b,
        emissiveIntensity: 0.82,
      });
      addLantern(grp, u, [-4.1, 3.5, -2.0], 0xffe999, 0xd9d2c2);
    }
  }

  function attachDryad(grp, u, kind, level) {
    if (level >= 2) {
      // Lv2: 左侧古树伴生树苗花坛 + 琥珀果实灯枝
      addPart(grp, u, 'cyl', 0x7d7668, [-4.4, 0.45, 2.0], [1.9, 0.9, 1.9]);
      addPart(grp, u, 'cyl', 0x5c422c, [-4.4, 1.6, 2.0], [0.46, 2.2, 0.46]);
      addPart(grp, u, 'orb', 0x699446, [-4.4, 2.95, 2.0], [2.1, 1.8, 2.1]);
      addPart(grp, u, 'orb', 0xf0ad42, [-4.9, 2.65, 2.7], [0.45, 0.45, 0.45], [0, 0, 0], {
        emissive: 0xe69524,
        emissiveIntensity: 0.65,
      });
      addLantern(grp, u, [4.1, 3.1, 2.6], 0xffbe59, 0x593d26);
    }
    if (level >= 3) {
      // Lv3: 明显高出树冠的圣树翡翠高冠 + 发光心木晶石尖塔
      const topY = kind === 'shelter' ? 8.6 : 6.2;
      addPart(grp, u, 'orb', 0x5b8a42, [-0.5, topY + 0.8, 0], [2.4, 1.8, 2.2]);
      addPart(grp, u, 'orb', 0x73a653, [0.7, topY + 1.1, 0.3], [2.0, 1.6, 1.9]);
      addPart(grp, u, 'orb', 0xf5c156, [0, topY + 2.35, 0], [0.85, 1.25, 0.85], [0, 0, 0], {
        emissive: 0xefa735,
        emissiveIntensity: 0.82,
      });
    }
  }

  function attach(holder, kind, clan, level, span = 12.0) {
    if (!holder || typeof THREE === 'undefined') return null;
    const lvl = Math.max(1, Math.min(3, Number(level) || 1));
    const existing = holder.getObjectByName('clan-upgrade-modules');
    if (existing) holder.remove(existing);
    if (lvl < 2) return null;

    const grp = new THREE.Group();
    grp.name = 'clan-upgrade-modules';
    const u = (span || 12.0) / 12.0;
    const c = ['human', 'fungi', 'river', 'orc', 'elf', 'dryad'].includes(clan) ? clan : 'human';
    if (c === 'human') attachHuman(grp, u, kind, lvl);
    else if (c === 'fungi') attachFungi(grp, u, kind, lvl);
    else if (c === 'river') attachRiver(grp, u, kind, lvl);
    else if (c === 'orc') attachOrc(grp, u, kind, lvl);
    else if (c === 'elf') attachElf(grp, u, kind, lvl);
    else if (c === 'dryad') attachDryad(grp, u, kind, lvl);

    holder.add(grp);
    return grp;
  }

  window.ClanBuildingUpgrades = Object.freeze({ attach });
})();
