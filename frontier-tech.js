(() => {
  'use strict';

  // 每个科技节点显式声明它归哪一档容量/产出（material / food / fiber）。
  // 声明只用于分层与展示，不产生新的结算入口；具体效果仍写在 effect 里。
  const craft = (id, name, description, requiresHomeLevel, effect, tag) => ({
    id, name, description, requiresHomeLevel, costs: { wood: requiresHomeLevel, food: 0, stone: 1 }, effect, tag,
    tier: requiresHomeLevel,
    track: id.endsWith('-storage') ? '仓储' : id.endsWith('-craft') ? '生产' : '专精',
  });

  const trees = {
    human: {
      name: '人族',
      home: { kind: 'shelter', name: '草棚' },
      storage: { name: '仓库', description: '用梁架与货格分开存放木材、食物和石料。' },
      workshop: { name: '木工棚', description: '每天黎明按等级额外产出木材，适合稳步扩建。' },
      campfire: { name: '营火', description: '石圈木堆营火，点亮时可顺道发现一份野果。' },
      nodes: [
        craft('human-storage', '梁架分储', '岛上有仓储建筑时，材料容量额外增加 4。', 1, { storage: { tag: 'material', amount: 4 } }, 'material'),
        craft('human-craft', '作坊分工', '每天黎明额外收获 1 木材。', 2, { dailyWood: 1 }, 'material'),
        craft('human-mastery', '百工历练', '族群专精：每天采集时额外带回 1 木材。', 3, { dailyItem: { wood: 1 } }, 'material'),
      ],
    },
    elf: {
      name: '精灵',
      home: { kind: 'treehouse', name: '树屋' },
      storage: { name: '林间藏柜', description: '沿树干支起分层柜格，食物与纤维容积更宽裕。' },
      workshop: { name: '采露织亭', description: '加快青果树再熟，每天额外收获羊毛纤维与木材。' },
      campfire: { name: '星灯火台', description: '林间暖金星灯火台，照亮夜色并指引野果。' },
      nodes: [
        craft('elf-storage', '枝间藏果', '岛上有仓储建筑时，食物容量额外增加 3。', 1, { storage: { tag: 'food', amount: 3 } }, 'food'),
        craft('elf-craft', '择枝采收', '青果树被采摘后，熟果早 1 日长回来。', 2, { berryRegrowReduction: 1 }, 'food'),
        craft('elf-mastery', '林间历练', '族群专精：每天采集时额外带回 1 羊毛。', 3, { dailyItem: { wool: 1 } }, 'fiber'),
      ],
    },
    orc: {
      name: '兽人',
      home: { kind: 'hunt-lodge', name: '猎棚' },
      storage: { name: '猎物架', description: '高架横梁风干猎获，食物与生皮容量更充足。' },
      workshop: { name: '熏制鞣皮棚', description: '每天黎明熏制野味、鞣制生皮并备足木料。' },
      campfire: { name: '炙肉篝火', description: '粗犷石砌炙肉火塘，点亮后可引来丰盛食物。' },
      nodes: [
        craft('orc-storage', '高架风干', '岛上有仓储建筑时，食物容量额外增加 3。', 1, { storage: { tag: 'food', amount: 3 } }, 'food'),
        // 主产是野味（食物），附带的生皮走纤维仓；节点只声明主产那一档。
        craft('orc-craft', '循踪狩猎', '每次狩猎额外带回 1 野味和 1 生皮。', 2, { yield: { hunt: 1, hide: 1 } }, 'food'),
        craft('orc-mastery', '山脊历练', '族群专精：每天采集时额外带回 1 生皮。', 3, { dailyItem: { hide: 1 } }, 'fiber'),
      ],
    },
    dryad: {
      name: '树灵',
      home: { kind: 'root-den', name: '根屋' },
      storage: { name: '根窖', description: '盘结古根围出干燥地窖，材料储量尤为深厚。' },
      workshop: { name: '育苗灵圃', description: '加速被砍树木再生，每天额外收获浆果与木料。' },
      campfire: { name: '萤火树桩', description: '散发琥珀微光的灵木火桩，温柔滋养林地。' },
      nodes: [
        craft('dryad-storage', '根络藏材', '岛上有仓储建筑时，材料容量额外增加 4。', 1, { storage: { tag: 'material', amount: 4 } }, 'material'),
        craft('dryad-craft', '护根丰枝', '每次采摘青果树额外获得 1 食物。', 2, { yield: { berry: 1 } }, 'food'),
        craft('dryad-mastery', '根系历练', '族群专精：每天采集时额外带回 1 浆果。', 3, { dailyItem: { berry: 1 } }, 'food'),
      ],
    },
    fungi: {
      name: '菌灵',
      home: { kind: 'mushroom-home', name: '菌伞居' },
      storage: { name: '菌窖', description: '伞盖遮雨、分层保鲜，食物储藏空间更大。' },
      workshop: { name: '菌床培育棚', description: '每天黎明在湿润菌床培育蘑菇，兼备木料供给。' },
      campfire: { name: '暖孢火塘', description: '温热透气的陶土菌塘，烘干湿气并备好野果。' },
      nodes: [
        craft('fungi-storage', '菌窖分层', '岛上有仓储建筑时，食物容量额外增加 4。', 1, { storage: { tag: 'food', amount: 4 } }, 'food'),
        craft('fungi-craft', '菌床培育', '每次从野外采集额外获得 1 食物。', 2, { yield: { wildForage: 1 } }, 'food'),
        craft('fungi-mastery', '菌丝历练', '族群专精：每天采集时额外带回 1 菌类。', 3, { dailyItem: { mushroom: 1 } }, 'food'),
      ],
    },
    river: {
      name: '河狸人',
      home: { kind: 'stilt-home', name: '桩屋' },
      storage: { name: '架高库', description: '木桩抬离潮气，兼顾木石与水产储藏。' },
      workshop: { name: '捕鱼簖', description: '水畔木簖每日额外收获鲜鱼与漂流木。' },
      campfire: { name: '岸边渔火', description: '架在岸边的防风渔火，点亮后可引来丰饶野果。' },
      nodes: [
        craft('river-storage', '桩基承重', '岛上有仓储建筑时，材料容量额外增加 3。', 1, { storage: { tag: 'material', amount: 3 } }, 'material'),
        craft('river-craft', '浅湾渔具', '每次钓鱼额外带回 1 食物。', 2, { yield: { fish: 1 } }, 'food'),
        craft('river-mastery', '水域历练', '族群专精：每天采集时额外带回 1 鱼。', 3, { dailyItem: { fish: 1 } }, 'food'),
      ],
    },
  };

  const FrontierTech = Object.freeze({ trees: Object.freeze(trees) });
  if (typeof module === 'object' && module.exports) module.exports = FrontierTech;
  if (typeof window !== 'undefined') window.FrontierTech = FrontierTech;
})();
