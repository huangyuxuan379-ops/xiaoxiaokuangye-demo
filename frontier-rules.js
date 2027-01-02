(() => {
  'use strict';

  const commonJS = typeof module !== 'undefined' && module.exports;
  const island = commonJS ? require('./frontier-island.js') : window.FrontierIsland;
  const legacyIsland = commonJS ? require('./island.js') : window.Island;
  const scale = commonJS ? require('./entity-scale.js') : window.EntityScale;
  const { trees } = commonJS ? require('./frontier-tech.js') : window.FrontierTech;
  const { careers, defaultGrowth, practice, inheritedTrait, experienceCap, workExperience } = commonJS
    ? require('./frontier-careers.js') : window.FrontierCareers;
  const { regions: mistConfig } = commonJS ? require('./frontier-mist.js') : window.FrontierMist;
  const battleRules = commonJS ? require('./frontier-battle.js') : window.FrontierBattle;
  const expeditionRules = commonJS ? require('./frontier-expedition.js') : window.FrontierExpedition;
  const { regions: expeditionCatalog } = commonJS
    ? require('./frontier-expedition-regions.js') : window.FrontierExpeditionRegions;
  const puppetRules = commonJS
    ? require('./frontier-puppet.js') : (typeof window !== 'undefined' ? window.FrontierPuppet : null);
  const version = 24;
  const dayMs = 10800000;
  const legacyDayMs = 300000;
  const seasonDays = 7;
  // 物品表是资源明细的唯一真源。三个老字段（wood/food/stone）降级为聚合
  // 缓存，由 addStock / spendStock 同步维护，供尚未迁移的调用点继续读取。
  const item = (id, name, tags, stack, icon, description) => Object.freeze({
    id, name, tags: Object.freeze(tags), stack, icon, description,
  });
  const items = Object.freeze({
    wood: item('wood', '木材', ['material'], 30, '木', '砍树得来，建造和放地块都要用。'),
    stone: item('stone', '石料', ['material'], 30, '石', '从岩面敲下，营火与建造要用。'),
    berry: item('berry', '浆果', ['food'], 20, '果', '青果树上的熟果，采完会重新长。'),
    fish: item('fish', '鱼', ['food'], 10, '鱼', '在浅湾下竿钓上来的。'),
    game: item('game', '野味', ['food'], 10, '肉', '狩猎带回的兽肉。'),
    mutton: item('mutton', '羊肉', ['food'], 10, '羊', '宰杀羊群得来的肉。'),
    milk: item('milk', '羊奶', ['food'], 10, '奶', '挤成年羊得来的奶。'),
    wool: item('wool', '羊毛', ['fiber'], 20, '毛', '从羊身上剪下，往后能织东西。'),
    hide: item('hide', '生皮', ['fiber'], 8, '皮', '羊死后留下的皮子，鞣过才能用。'),
    feather: item('feather', '羽毛', ['fiber'], 20, '羽', '鸟换羽时落下的，捡起来能做东西。'),
    poultry: item('poultry', '禽肉', ['food'], 10, '禽', '宰杀雉或鹭得来的肉。'),
    honey: item('honey', '蜂蜜', ['food'], 10, '蜜', '采蜜蜂群酿出的花蜜，可作口粮或手喂治病。'),
    mushroom: item('mushroom', '菌类', ['food'], 20, '菌', '阴湿处长的菌子，能顶一顿。'),
  });
  const itemIds = Object.keys(items);
  // 食物类的扣减顺序固定，不按数量排序：同一份存档在同样操作下必须扣出
  // 同样的东西，否则「我明明有鱼却被扣了浆果」无法解释。
  const foodOrder = Object.freeze(['berry', 'honey', 'mushroom', 'fish', 'game', 'mutton', 'poultry', 'milk']);
  // 容量按类别算：木材与石料共用「材料」一档，所有食物共用一档，羊毛自成一档。
  // 以前三个资源各算一份容量，等于仓库同时有三个计数器，而不是「装了多少东西」。
  const capacityBase = Object.freeze({ material: 14, food: 6, fiber: 8 });
  const granaryGain = Object.freeze({ material: 8, food: 6, fiber: 0 });
  // 三个聚合缓存仍在，供容量换算与老调用点读数；顺序固定，逐项处理时不要依赖对象键序。
  const storageResources = Object.freeze(['wood', 'food', 'stone']);
  const legacyStorageCap = 24;
  const seedLimit = 0x100000000;
  const uidLimit = 1000000000;
  const upgradePrices = [3, 6];
  const leadUid = -1;
  const shelterUid = -2;
  const storedTaskLimit = 64;
  const journalLimit = 24;
  const bondLimit = 64;
  const workGap = 600;
  const dailyMineAt = 30000;
  const dailyForageAt = 106000;
  const dailyPatrolAt = 90000;
  const fireBurnMs = 75000;
  const durations = Object.freeze({
    inspect: 6500, feed: 6500, tend: 6500, greet: 6500, survey: 6500, chop: 7600, build: 20000, rest: 7200,
    craft: 9400, fish: 11400, sleep: 13500, toilet: 5900, social: 7700, hunt: 10800,
    mine: 9200, forage: 8400, patrol: 10800,
    'fire-build': 45000, 'fire-light': 4000, 'fire-forage': 7000,
    'fire-tend': 5000, 'shelter-upgrade': 480000,
    'auto-build': 120000, 'auto-upgrade': 480000,
    'mist-survey': 6500, 'mist-work': 8500,
  });
  const fireJobs = new Set(['fire-build', 'fire-light', 'fire-forage', 'fire-tend']);
  const committedJobs = new Set(['shelter-upgrade', ...fireJobs]);
  const mistJobs = new Set(['mist-survey', 'mist-work']);
  // 羊群自己发生的事（玩家取用、下崽、老死）既不是「派出去干的活」，也没有
  // 时长与任务行，但刷新后还要看得见，所以在日志恢复时单独放行。
  const creatureKinds = new Set(['shear', 'milk', 'butcher', 'birth', 'old-death', 'sick-death', 'upkeep', 'predation', 'terraform', 'creature-build']);
  // 一天最多 8 只成体 / 每 3 只 1 份 = 3 份饲料；日志恢复不会放进更大的数。
  const feedDayCap = Math.ceil(8 / 3);
  // 牲口吃的是口粮之外的余粮：留两份给人，早期招募与迁居不至于被羊吃掉。
  const foodReserve = 2;
  const mistReceipts = new Set([
    'mist-decision', 'mist-puzzle', 'mist-joined', 'mist-travel', 'mist-trade', 'expedition-return', 'expedition-claim',
  ]);
  const mistPhases = new Set(['surveying', 'ready', 'working', 'puzzle', 'battle', 'joined']);
  const mistIds = Object.keys(mistConfig);
  const isMist = (id) => typeof id === 'string' && Object.hasOwn(mistConfig, id);
  const seaMist = (id) => ['coast', 'ocean'].includes(mistConfig[id]?.terrain);
  const mistOption = (region) => region && mistConfig[region.id]?.options.find(({ id }) => id === region.choice);
  const expeditionEnding = (regionId, ending) => {
    const outcomes = expeditionCatalog[regionId]?.outcomes;
    return outcomes && typeof ending === 'string' && Object.hasOwn(outcomes, ending) ? outcomes[ending] : null;
  };
  const expeditionEffect = (region) => region?.phase === 'joined' && region.expeditionOutcome?.victory
    ? expeditionEnding(region.id, region.expeditionOutcome.ending) : null;
  const foundingKinds = new Set(['chop', 'build', 'mine', 'forage']);
  const foodYield = Object.freeze({ forage: 1, fish: 1, hunt: 2 });
  const placementWork = Object.freeze({ animal: 'feed', plant: 'tend', building: 'inspect', land: 'survey', person: 'greet' });
  const home = Object.freeze({ x: 589, y: 233 });
  const workSites = Object.freeze({
    chop: { x: 428, y: 207 }, fish: { x: 632, y: 373 },
    hunt: { x: 420, y: 210 }, toilet: { x: 370, y: 266 }, craft: { x: 575, y: 263 },
    mine: { x: 646, y: 316 }, forage: { x: 449, y: 231 }, patrol: { x: 632, y: 373 },
  });
  const treeRegrowDays = 4;
  function treeRegrowDaysFor(state) {
    const dryadBonus = state?.clan === 'dryad' ? 1 : 0;
    const nurseryBonus = (state?.nodes ?? []).some((n) => n.id === 'workshop' && (n.variant ?? state?.clan) === 'dryad') ? 1 : 0;
    const ecoBonus = creaturesOf(state).some((c) => !c.sickSince && (c.id === 'bee' || c.id === 'deer'))
      || (state?.ecology?.fertility ?? 0) >= 2 ? 1 : 0;
    return Math.max(2, treeRegrowDays - dryadBonus - nurseryBonus - ecoBonus);
  }
  function treeStage(state, entry, day = settledDay(state)) {
    const regrow = treeRegrowDaysFor(state);
    const age = day - (entry?.felledDay ?? day);
    if (age >= regrow) return 'standing';
    if (age >= Math.max(1, Math.floor(regrow / 2))) return 'sapling';
    return 'stump';
  }
  const nativeChopSites = Object.freeze([
    { id: 'tree-1', x: 428, y: 207 }, { id: 'tree-2', x: 392, y: 220 },
    { id: 'tree-3', x: 468, y: 200 }, { id: 'tree-4', x: 518, y: 204 },
    { id: 'tree-5', x: 562, y: 212 }, { id: 'tree-6', x: 632, y: 245 },
    { id: 'tree-7', x: 650, y: 292 }, { id: 'tree-8', x: 638, y: 342 },
    { id: 'tree-9', x: 595, y: 378 }, { id: 'tree-10', x: 538, y: 388 },
    { id: 'tree-11', x: 472, y: 385 }, { id: 'tree-12', x: 412, y: 368 },
    { id: 'tree-13', x: 356, y: 338 }, { id: 'tree-14', x: 338, y: 294 },
    { id: 'tree-15', x: 352, y: 244 }, { id: 'tree-16', x: 448, y: 232 },
  ]);
  const pruneFelledTrees = (felledTrees, day, regrow = treeRegrowDays) => (Array.isArray(felledTrees) ? felledTrees : [])
    .filter((entry) => entry && Number.isFinite(entry.x) && Number.isFinite(entry.y)
      && Number.isInteger(entry.felledDay) && day - entry.felledDay < regrow);
  function nextChopSite(state, actorPos = null) {
    const day = settledDay(state);
    const regrow = treeRegrowDaysFor(state);
    const activeFelled = new Set(pruneFelledTrees(state?.felledTrees, day, regrow).map((entry) => entry.id));
    const buildings = [
      ...(state?.shelter ? [state.shelter] : []),
      ...((state?.nodes ?? []).filter((n) => cards[n.id]?.kind === 'building')),
    ];
    const standing = nativeChopSites.filter((site) => !activeFelled.has(site.id)
      && !buildings.some((b) => Math.hypot(b.x - site.x, b.y - site.y) < 32));
    if (!standing.length) return { ...workSites.chop };
    const origin = actorPos ?? state?.leader ?? workSites.chop;
    let best = standing[0];
    let bestDist = Infinity;
    for (const site of standing) {
      const d = Math.hypot(site.x - origin.x, site.y - origin.y);
      if (d < bestDist) { bestDist = d; best = site; }
    }
    return { x: best.x, y: best.y };
  }
  const councilKinds = ['tools', 'lakeside', 'hunting'];
  const councilOptions = Object.freeze({
    tools: [{ id: 'allow', cost: 1 }, { id: 'gather', cost: 0 }, { id: 'decline', cost: 0 }],
    lakeside: [{ id: 'allow', cost: 0 }, { id: 'decline', cost: 0 }],
    hunting: [{ id: 'allow', cost: 0 }, { id: 'decline', cost: 0 }],
  });
  // The altar rework deliberately leaves the older council engine intact for
  // saved games, while these declarations drive the player-facing morning
  // ritual and the altar-side assemblies.
  const morningCouncilOptions = Object.freeze([
    { id: 'growth', focus: 'growth', cost: 0 },
    { id: 'scouts', focus: 'animals', cost: 0 },
    { id: 'rest', focus: 'rest', cost: 0 },
  ]);
  const weatherCouncilOptions = Object.freeze([{ id: 'accept', cost: 0 }, { id: 'decline', cost: 0 }]);
  const ritualFoci = new Set(morningCouncilOptions.map(({ focus }) => focus));
  const unsigned = (value) => Number.isSafeInteger(value) && value >= 0;
  const validSeed = (value) => unsigned(value) && value < seedLimit;
  const validUid = (value) => unsigned(value) && value > 0 && value < uidLimit;
  const finitePoint = (point) => Number.isFinite(point?.x) && Number.isFinite(point?.y);
  const entries = (array) => Array.isArray(array) ? array : [];
  const card = (name, kind, cost, description) => Object.freeze({ name, kind, cost, description });
  const clan = (name, starter, description) => Object.freeze({ name, starter, description });
  const clans = Object.freeze({
    orc: clan('兽人', 'ibex', '追随山脊的兽人，带来一只岩羊。'),
    elf: clan('精灵', 'deer', '走出林间的精灵，带来一只白鹿。'),
    human: clan('人族', 'pheasant', '从平原出发的人族，带来一只锦雉。'),
    dryad: clan('树灵', 'sapling', '从老树醒来的植物种族，带来一株青芽树。'),
    fungi: clan('菌灵', 'berry', '沿苔径走来的菌灵，带来一株青果树。'),
    river: clan('河狸人', 'egret', '沿浅湾登岛的河狸人，带来一只白鹭。'),
  });
  const clanIds = Object.keys(clans);
  const legacyClanIds = ['orc', 'elf', 'human', 'dryad'];
  const settler = (id) => Object.freeze({
    ...card(`${clans[id].name}旅伴`, 'person', 1, '拖到岛上相识。旅伴会帮忙巡看新的造物。'),
    clan: id,
  });

  const cards = Object.freeze({
    deer: card('白鹿', 'animal', 1, '白鹿会在住处附近散步。'),
    ibex: card('岩羊', 'animal', 1, '岩羊善于沿岛坡走动。'),
    pheasant: card('锦雉', 'animal', 1, '锦雉会在落脚处附近踱步。'),
    hedgehog: card('刺猬', 'animal', 1, '一只经常贴着草丛活动的刺猬。'),
    egret: card('白鹭', 'animal', 1, '白鹭会迈着细腿在附近走动。'),
    fox: card('云狐', 'animal', 1, '云狐会在住处附近走动。'),
    marten: card('果狸', 'animal', 1, '果狸会在住处附近跑动。'),
    frog: card('湖岸蛙', 'animal', 1, '喜欢浅湾，会跳入水里又回到岸上。'),
    beaver: card('筑坝河狸', 'animal', 1, '会在水边筑起木坝，润湿岛面并帮营地省木料。'),
    bee: card('采蜜蜂群', 'animal', 1, '围绕花果飞舞传粉，酿出蜂蜜并催熟野果。'),
    beetle: card('腐殖甲虫', 'animal', 1, '把死去生灵与枯枝留下的养分翻成沃土与菌菇。'),
    owl: card('夜巡灵鸮', 'animal', 1, '夜间巡看林地，清理过剩小兽并护佑全岛少生病。'),
    sapling: card('青芽树', 'plant', 1, '一株浅绿的新树。'),
    berry: card('青果树', 'plant', 1, '熟果可以采摘，采完会重新长果。'),
    workshop: card('木工棚', 'building', 2, '每天按建筑等级额外产出木材。'),
    granary: card('仓库', 'building', 2, '每级增加 8 木材、6 食物和 6 石料的储存空间。'),
    campfire: card('营火', 'building', 1, '居民会搭建并点亮营火，第一次点火时会发现一份野果。'),
    shoal: card('云岸', 'land', 3, '沿已有地块的边接上一块浅湾湿地，自带一汪泉池、青果树与湖岸蛙。'),
    terrace: card('风台', 'land', 3, '沿已有地块的边接上一块松林高台，自带两株青芽树与一对岩羊。'),
    meadowland: card('花甸', 'land', 3, '沿已有地块的边接上一片丰饶草甸，自带青果树、青芽树与一对白鹿。'),
    ruinland: card('古墟', 'land', 3, '沿已有地块的边接上一片古迹灵台，自带古泉水源、神奇篝火与一对云狐。'),
    ...Object.fromEntries(mistIds.map((id) => [id, card(mistConfig[id].name, 'land', 3, mistConfig[id].clue)])),
    'settler-orc': settler('orc'),
    'settler-elf': settler('elf'),
    'settler-human': settler('human'),
    'settler-dryad': settler('dryad'),
    'settler-fungi': settler('fungi'),
    'settler-river': settler('river'),
    'settler-moth': Object.freeze({
      ...card('夜栖蛾族旅伴', 'person', 1, '常在黄昏提灯巡岸，留意浅湾里的动静。'),
      clan: 'moth',
    }),
    ...Object.fromEntries(clanIds.map((id) => [`leader-${id}`, Object.freeze({
      ...card(clans[id].name, 'person', 0, '拖到岛上落脚，同行者将亲自巡看岛屿。'),
      clan: id,
      isLeaderCard: true,
    })])),
  });
  const isCard = (id) => typeof id === 'string' && Object.hasOwn(cards, id);
  const footprintIds = Object.freeze({
    deer: 'fox', ibex: 'fox', pheasant: 'marten', hedgehog: 'grass', egret: 'marten', frog: 'grass',
    sapling: 'berry', workshop: 'camp-hall', granary: 'camp-granary', campfire: 'grass',
    'settler-orc': 'camp-resident', 'settler-elf': 'camp-resident',
    'settler-human': 'camp-resident', 'settler-dryad': 'camp-resident',
    'settler-fungi': 'camp-resident', 'settler-river': 'camp-resident',
    'settler-moth': 'camp-resident',
    ...Object.fromEntries(clanIds.map((id) => [`leader-${id}`, 'camp-resident'])),
    leader: 'camp-resident', shelter: 'camp-hall',
  });

  const season = (id, name) => Object.freeze({ id, name });
  const seasons = Object.freeze([
    season('spring', '春季'), season('summer', '夏季'), season('autumn', '秋季'), season('winter', '冬季'),
  ]);
  const weatherType = (id, name, wind) => Object.freeze({ id, name, wind });
  const weather = Object.freeze({
    clear: weatherType('clear', '晴朗', 24),
    cloudy: weatherType('cloudy', '多云', 34),
    rain: weatherType('rain', '小雨', 46),
    storm: weatherType('storm', '雷雨', 76),
    snow: weatherType('snow', '飘雪', 29),
  });
  // Thresholds are cumulative percentages. Snow is exclusive to winter.
  const weatherBySeason = {
    spring: [[47, 'clear'], [73, 'cloudy'], [100, 'rain']],
    summer: [[42, 'clear'], [58, 'cloudy'], [89, 'rain'], [100, 'storm']],
    autumn: [[59, 'clear'], [89, 'cloudy'], [100, 'rain']],
    winter: [[25, 'clear'], [53, 'cloudy'], [100, 'snow']],
  };
  const weatherRewards = Object.freeze({
    clear: Object.freeze({ kind: 'chop', resource: 'wood', label: '晒干的枝材多收 1 木' }),
    cloudy: Object.freeze({ kind: 'forage', resource: 'food', label: '云下采集多得 1 食' }),
    rain: Object.freeze({ kind: 'forage', resource: 'food', label: '雨润林地多得 1 食' }),
    storm: Object.freeze({ kind: 'mine', resource: 'stone', label: '雨后岩缝露出 1 石' }),
    snow: Object.freeze({ kind: 'mine', resource: 'stone', label: '冻裂岩层多得 1 石' }),
  });

  function randomWord(seed, counter, stream) {
    let value = seed ^ Math.imul(counter, 0x9e3779b9) ^ Math.imul(Math.floor(counter / seedLimit), 0x85ebca6b) ^ stream;
    value = Math.imul(value ^ (value >>> 16), 0x7feb352d);
    value = Math.imul(value ^ (value >>> 15), 0x846ca68b);
    return (value ^ (value >>> 16)) >>> 0;
  }

  const isClan = (id) => typeof id === 'string' && Object.hasOwn(clans, id);
  const legacyChief = (seed) => legacyClanIds[randomWord(seed, 1, 0x651aa603) % legacyClanIds.length];
  const settledDay = (state) => Math.floor(state.elapsedMs / dayMs) + 1;
  const fruitRegrowDays = 2;

  function homePlan(state) {
    const plan = isClan(state?.clan) ? trees[state.clan].home : trees.human.home;
    return state?.shelter && state.shelter.kind !== plan.kind ? trees.human.home : plan;
  }

  const homeLevel = (state) => state.shelter ? state.shelter.level ?? 1 : 0;
  const techNodes = (state) => isClan(state?.clan) ? trees[state.clan].nodes : [];
  const hasTech = (state, id) => state.researchedTech.includes(id);
  function techBonus(state, effect, key) {
    if (!state.researchedTech.length) return 0;
    return techNodes(state).reduce((sum, node) => {
      if (!hasTech(state, node.id)) return sum;
      return sum + ((key ? node.effect?.[effect]?.[key] : node.effect?.[effect]) ?? 0);
    }, 0);
  }

  // 六族专精从「每日 +1 食物」改成主产物品后，采集完成的额外产出写在这张表里。
  // 和 dailyFood 一样只在 forage 任务结算，不在黎明自动发放。
  function dailyItemTable(state) {
    if (!state.researchedTech.length) return {};
    return techNodes(state).reduce((table, node) => {
      if (!hasTech(state, node.id)) return table;
      for (const [id, count] of Object.entries(node.effect?.dailyItem ?? {})) {
        table[id] = (table[id] ?? 0) + count;
      }
      return table;
    }, {});
  }

  function forageYield(state, targetId) {
    return foodYield.forage + techBonus(state, 'yield', targetId === 'berry' ? 'berry' : 'wildForage');
  }

  function fruitStage(node, day) {
    if (node?.id !== 'berry') return null;
    if (!unsigned(node.fruitReadyDay) || node.fruitReadyDay <= day) return 'ripe';
    return node.fruitReadyDay === day + 1 ? 'growing' : 'bare';
  }

  const readyBerry = (nodes, day) => nodes.find((node) => fruitStage(node, day) === 'ripe');
  const harvestBerry = (state, uid, day) => {
    const fertilityBonus = (state?.ecology?.fertility ?? 0) >= 2 ? 1 : 0;
    const beeBonus = creaturesOf(state).some((c) => c.id === 'bee' && !c.sickSince) ? 1 : 0;
    const elfWorkshopBonus = (state?.nodes ?? []).some((n) => n.id === 'workshop' && (n.variant ?? state?.clan) === 'elf') ? 1 : 0;
    const days = Math.max(1, fruitRegrowDays - techBonus(state, 'berryRegrowReduction') - fertilityBonus - beeBonus - elfWorkshopBonus);
    return state.nodes.map((node) => node.uid === uid ? { ...node, fruitReadyDay: day + days } : node);
  };

  function create(seed) {
    if (!validSeed(seed)) return null;
    return {
      version, seed, startedAt: null, elapsedMs: 0, clan: null, wood: 0, food: 0, stone: 0, items: {},
      hand: [], nodes: [], lands: [], offer: [], draws: 0, nextDrawDay: 2, nextUid: 1, warehouseOfferSeen: false,
      tasks: [], journal: [], bonds: [], shelter: null, routineStartedAt: null, nextActivityId: 1,
      routineDay: 0, names: {}, toolLevel: 0, friendships: [], council: null,
      leader: { ...home }, shoreClueDays: [], researchedTech: [], residentsGrowth: {}, mistSeen: {}, expeditionGear: [],
      visits: 0, councilDay: 0, ritualPolicy: null, eventCouncilDays: [], encounterDays: [], knownCreatures: [],
      unlocks: [], guide: { gesture: 0, relocated: false },
      altarEnergy: 0, altarSummons: 0, altarDailyDay: '', altarDailyCount: 0, felledTrees: [],
    };
  }

  function founderOffer(state) {
    if (state?.startedAt !== null || state.clan !== null || !validSeed(state.seed)) return [];
    const pool = [...clanIds];
    const candidates = [];
    for (let slot = 0; slot < 3; slot += 1) {
      const index = randomWord(state.seed, slot, 0xb1bd531a) % pool.length;
      candidates.push(pool.splice(index, 1)[0]);
    }
    return candidates;
  }

  function open(state, now, clanId, opts = {}) {
    if (!unsigned(now) || !founderOffer(state).includes(clanId)) return null;
    const deferLeader = Boolean(opts?.deferLeader);
    const hand = deferLeader
      ? [{ uid: 1, id: clans[clanId].starter, free: true }, { uid: 2, id: `leader-${clanId}`, free: true }]
      : [{ uid: 1, id: clans[clanId].starter, free: true }];
    const opened = {
      ...state, startedAt: now, clan: clanId, wood: 1, items: { wood: 1 }, nextUid: deferLeader ? 3 : 2,
      leader: deferLeader ? null : state.leader,
      hand,
    };
    // 开局只有来客和他带来的初始生物，不额外送羊群。
    return markSeen(opened, [clans[clanId].starter]);
  }

  function clock(state, now) {
    const started = state.startedAt !== null;
    const elapsedMs = started && unsigned(now) ? Math.max(state.elapsedMs, now - state.startedAt) : state.elapsedMs;
    const date = Math.floor(elapsedMs / dayMs);
    const withinDay = elapsedMs % dayMs;
    const seasonIndex = Math.floor(date / seasonDays) % seasons.length;
    const current = seasons[seasonIndex];
    const roll = randomWord(state.seed, date, 0x1e61d009) % 100;
    const sky = started ? weather[weatherBySeason[current.id].find(([cutoff]) => roll < cutoff)[1]] : weather.clear;
    return {
      elapsedMs,
      day: date + 1,
      minute: (360 + withinDay * 1440 / dayMs) % 1440,
      season: current,
      seasonDay: date % seasonDays + 1,
      year: Math.floor(date / (seasonDays * seasons.length)) + 1,
      weather: sky,
      nextDayMs: dayMs - withinDay,
    };
  }

  // A deterministic, one-per-day fieldwork gift. It deliberately does not affect
  // expeditions, draws, or the former ecology systems.
  function weatherEffect(state, day = settledDay(state)) {
    if (!state || !unsigned(day) || day < 1) return null;
    const date = day - 1;
    const seasonEntry = seasons[Math.floor(date / seasonDays) % seasons.length];
    const roll = randomWord(state.seed, date, 0x1e61d009) % 100;
    const id = weatherBySeason[seasonEntry.id].find(([cutoff]) => roll < cutoff)[1];
    const reward = weatherRewards[id];
    return reward && { id, day, amount: 1, ...reward };
  }

  const weatherClaimed = (state, day) => state.journal.some((entry) => entry.kind === 'weather-bonus' && entry.day === day);
  function awardWeatherBonus(state, day, kind, point = workSites[kind]) {
    const effect = weatherEffect(state, day);
    if (!effect || effect.kind !== kind || weatherClaimed(state, day)) return state;
    const accepted = acceptStock(state, effect.resource, effect.amount);
    const blocked = effect.amount - accepted;
    const id = state.nextActivityId;
    const entry = {
      id, at: Math.max(0, (day - 1) * dayMs), kind: 'weather-bonus', day, weatherId: effect.id,
      actorUid: leadUid, targetId: null, targetUid: null, x: point.x, y: point.y,
      woodDelta: effect.resource === 'wood' ? accepted : 0,
      foodDelta: effect.resource === 'food' ? accepted : 0,
      stoneDelta: effect.resource === 'stone' ? accepted : 0,
      ...(blocked ? { storageBlocked: { [effect.resource]: blocked } } : {}),
    };
    const granted = addStock({ ...state, nextActivityId: id + 1 }, effect.resource, accepted);
    return appendJournal(granted, entry);
  }

  const buildingLevel = (state, id) => state.nodes.find((node) => node.id === id)?.level ?? 0;
  // 物品归哪一类，只由物品表决定，别处不要再写第二份映射。'wood' / 'stone' /
  // 'food' 这三个聚合名也要能用——容量按类算之后，老调用点仍然传它们。
  const categories = new Set(['material', 'food', 'fiber']);
  const itemCategory = (id) => categories.has(id) ? id : items[id]?.tags[0] ?? 'material';
  // 科技节点显式声明自己归哪一档，仓储效果也按 {tag, amount} 写。
  // 这样「材料 +4」就是材料 +4，不再需要一张 wood/stone → material 的第二份映射。
  function techEffectTag(node) {
    const tag = node?.tag;
    return tag === 'material' || tag === 'food' || tag === 'fiber' ? tag : 'material';
  }
  function techTags(state) {
    if (!state?.researchedTech?.length) return [];
    return techNodes(state)
      .filter((node) => hasTech(state, node.id))
      .map((node) => techEffectTag(node))
      .filter((tag, index, all) => all.indexOf(tag) === index);
  }
  function categoryTechBonus(state, category) {
    if (!state.researchedTech.length) return 0;
    return techNodes(state).reduce((sum, node) => {
      if (!hasTech(state, node.id)) return sum;
      const effect = node.effect?.storage;
      return effect?.tag === category ? sum + (effect.amount ?? 0) : sum;
    }, 0);
  }
  const clanBuildingVariants = new Set(['human', 'elf', 'orc', 'dryad', 'fungi', 'river']);
  const clanBuildingIds = new Set(['granary', 'workshop', 'campfire']);
  const clanGranarySpecialty = Object.freeze({
    human: { material: 2, food: 0, fiber: 0 },
    elf: { material: 0, food: 2, fiber: 2 },
    orc: { material: 0, food: 2, fiber: 2 },
    dryad: { material: 4, food: 0, fiber: 0 },
    fungi: { material: 0, food: 3, fiber: 0 },
    river: { material: 2, food: 2, fiber: 0 },
  });
  const clanWorkshopYield = Object.freeze({
    fungi: { item: 'mushroom', amount: 1, tier2Item: 'berry', tier2Amount: 1 },
    river: { item: 'fish', amount: 1, tier2Item: 'feather', tier2Amount: 1 },
    orc: { item: 'game', amount: 1, bonusItem: 'hide', bonusAmount: 1, tier2Item: 'stone', tier2Amount: 1 },
    elf: { item: 'wool', amount: 1, tier2Item: 'honey', tier2Amount: 1 },
    dryad: { item: 'berry', amount: 1, tier2Item: 'wool', tier2Amount: 1 },
    human: { item: null, amount: 0, tier2Item: 'stone', tier2Amount: 1 },
  });
  const coexistenceCap = (state) => {
    const lvl = homeLevel(state);
    return lvl >= 3 ? 5 : lvl === 2 ? 2 : 1;
  };
  function buildingUpgradePerk(kind, variant = 'human', level = 1) {
    const clan = clanBuildingVariants.has(variant) ? variant : 'human';
    const lvl = Math.max(1, Math.min(3, Number(level) || 1));
    if (kind === 'shelter' || kind === 'home') {
      const perks = {
        1: '基础住居 · 开放 1 阶科技与 1 支异族共居',
        2: '扩建住居 · 解锁 2 阶科技，共居上限提升至 2 支',
        3: '精装主屋 · 解锁 3 阶科技，全 5 支异族共居光环',
      };
      return { level: lvl, current: perks[lvl], next: lvl < 3 ? perks[lvl + 1] : null };
    }
    if (kind === 'granary') {
      const specNames = { human: '材料/食物扩容', elf: '食物+纤维扩容', orc: '食物+纤维扩容', dryad: '材料专精扩容', fungi: '菌粮保鲜扩容', river: '水产+材料扩容' };
      const spec = specNames[clan] ?? '综合扩容';
      const perks = {
        1: `1 级仓储 · ${spec}`,
        2: `2 级扩建 · 容量翻倍，共居异族专精 +2`,
        3: `3 级精装 · 容量三倍，共居异族专精 +4`,
      };
      return { level: lvl, current: perks[lvl], next: lvl < 3 ? perks[lvl + 1] : null };
    }
    if (kind === 'workshop') {
      const spec = clanWorkshopYield[clan];
      const mainLabel = spec?.item ? `每日 +${spec.amount} ${items[spec.item]?.name ?? spec.item}` : '每日 +1 木材';
      const t2Label = spec?.tier2Item ? `每日 +${spec.tier2Amount} ${items[spec.tier2Item]?.name ?? spec.tier2Item}` : '每日 +1 石料';
      const perks = {
        1: `1 级工坊 · ${mainLabel}`,
        2: `2 级扩建 · 产出翻倍并解锁副产（${t2Label}）`,
        3: `3 级精装 · 匠师增产（主产/副产额外 +1）`,
      };
      return { level: lvl, current: perks[lvl], next: lvl < 3 ? perks[lvl + 1] : null };
    }
    return { level: lvl, current: '', next: null };
  }
  function storageLimit(state, resource) {
    const granaries = (state?.nodes ?? []).filter((n) => n.id === 'granary');
    const level = granaries.reduce((sum, n) => sum + (n.level ?? 1), 0);
    const category = itemCategory(resource);
    // 异族共居仓储节点（variant 与主族不同）额外按该族仓储专长扩容；Lv2/Lv3 再叠加高阶保鲜专精。
    const coexistBonus = granaries.reduce((sum, n) => {
      if (!clanBuildingVariants.has(n.variant) || n.variant === state?.clan) return sum;
      const lvl = n.level ?? 1;
      const base = clanGranarySpecialty[n.variant]?.[category] ?? 0;
      const tierBonus = base > 0 ? (lvl >= 3 ? 4 : lvl === 2 ? 2 : 0) : 0;
      return sum + lvl * base + tierBonus;
    }, 0);
    const stashBonus = category === 'food' && state?.ecology?.constructions?.some((c) => c.id === 'camp-stash') ? 2 : 0;
    return capacityBase[category] + level * granaryGain[category] + (level ? categoryTechBonus(state, category) : 0) + coexistBonus + stashBonus;
  }
  // 一类里已经装了多少：按明细汇总，所以「材料」是真的一起算，不是各算各的。
  function categoryStock(state) {
    return Object.entries(alignState(state).items ?? {}).reduce((sums, [id, count]) => {
      if (unsigned(count)) sums[itemCategory(id)] += count;
      return sums;
    }, { material: 0, food: 0, fiber: 0 });
  }
  function storageCapacity(state) {
    return Object.fromEntries(Object.keys(capacityBase).map((category) => [category, storageLimit(state, category)]));
  }
  const woodCap = (state) => storageLimit(state, 'wood');
  function mistYield(state, resource) {
    return state.lands.reduce((amount, region) => region.phase === 'joined'
      ? amount + Number(mistOption(region)?.yield === resource) + Number(expeditionEffect(region)?.yield === resource) : amount, 0);
  }
  const woodPerDay = (state) => 1 + buildingLevel(state, 'workshop') + techBonus(state, 'dailyWood') + mistYield(state, 'wood');
  const storageRoom = (state, resource) => Math.max(0, storageLimit(state, resource) - categoryStock(state)[itemCategory(resource)]);
  // 单种物品还能再放多少：堆叠上限减去明细里已有的数量。
  const itemRoom = (state, id) => Math.max(0, (items[id]?.stack ?? Infinity) - itemCount(alignState(state), id));
  // 入库还要受单种堆叠上限约束。默认落点是食物→浆果、其余同名物品，所以按
  // 落点算余量即可；返回的 accepted 是真正写进去的数量，日志不会虚报。
  const acceptStock = (state, resource, amount) => {
    if (!amount) return 0;
    const landing = resource === 'food' ? 'berry' : resource;
    return Math.max(0, Math.min(amount, storageRoom(state, resource), itemRoom(state, landing)));
  };

  const itemCount = (state, id) => state?.items?.[id] ?? 0;
  const foodTotal = (state) => foodOrder.reduce((sum, id) => sum + itemCount(state, id), 0);

  // 老测试或旧工具会直接改 wood/food/stone，明细里没有对应的物品。每次
  // 变更库存前先按缓存把明细对齐，避免两者长期错位。
  function alignState(state) {
    if (!state?.items) return state;
    return { ...state, items: alignItems({ ...state.items }, state) };
  }

  // 不参与三种聚合缓存的物品（羊毛）没有对应的老字段，直接写明细。
  // 单种物品的堆叠上限在这里兜底，超出的部分不入库，缓存与明细才不会打架。
  function addItem(state, id, amount) {
    if (!Number.isInteger(amount) || amount <= 0 || !items[id]) return state;
    const base = alignState(state);
    const added = Math.min(amount, Math.max(0, items[id].stack - (base.items?.[id] ?? 0)));
    if (!added) return state;
    return { ...base, items: { ...(base.items ?? {}), [id]: (base.items?.[id] ?? 0) + added } };
  }

  // 新增资源：明细与聚合缓存同时加。resource 只有 wood/stone/food 三种叫法，
  // 食物通过 itemId 指定落到哪种具体物品（默认浆果）。
  function addStock(state, resource, amount, itemId) {
    if (!Number.isInteger(amount) || amount <= 0) return state;
    const id = itemId ?? (resource === 'food' ? 'berry' : resource);
    if (!items[id]) return state;
    const base = alignState(state);
    const added = Math.min(amount, Math.max(0, items[id].stack - (base.items?.[id] ?? 0)));
    if (!added) return state;
    return {
      ...base,
      items: { ...(base.items ?? {}), [id]: (base.items?.[id] ?? 0) + added },
      [resource]: (base[resource] ?? 0) + added,
    };
  }

  // 扣除资源：食物按 foodOrder 固定优先级扣具体物品。聚合缓存一律减掉
  // 全额——老存档与测试里手工拼的 state 可能没有明细，缓存才是它们认的数。
  function spendStock(state, resource, amount) {
    if (!Number.isInteger(amount) || amount <= 0) return state;
    const base = alignState(state);
    const pool = resource === 'food' ? foodOrder : [resource];
    const nextItems = { ...(base.items ?? {}) };
    let remaining = amount;
    for (const id of pool) {
      if (!remaining) break;
      const have = nextItems[id] ?? 0;
      const take = Math.min(have, remaining);
      if (take) {
        nextItems[id] = have - take;
        remaining -= take;
        if (!nextItems[id]) delete nextItems[id];
      }
    }
    return { ...base, items: nextItems, [resource]: Math.max(0, (base[resource] ?? 0) - amount) };
  }

  function spendItem(state, id, amount) {
    if (!Number.isInteger(amount) || amount <= 0 || !items[id]) return null;
    const base = alignState(state);
    const have = base.items?.[id] ?? 0;
    if (have < amount) return null;
    const nextItems = { ...(base.items ?? {}) };
    if (have === amount) delete nextItems[id];
    else nextItems[id] = have - amount;
    const next = { ...base, items: nextItems };
    if (id === 'wood' || id === 'stone') next[id] = Math.max(0, (base[id] ?? 0) - amount);
    else if (foodOrder.includes(id)) next.food = Math.max(0, (base.food ?? 0) - amount);
    return next;
  }

  // 饲料按物种食谱扣：只动它接受的食物，按 foodOrder 保证同档同结果。
  // 与 spendStock 的差别是池子更小——羊不吃鱼，仓里全是鱼也喂不饱它。
  // 返回 paid（真扣到的份数）、favorite（有没有吃到最爱），两者都供上层记账。
  function spendFoodOf(state, diet, favorite, amount) {
    if (!Number.isInteger(amount) || amount <= 0) return { state, paid: 0, favorite: false };
    const base = alignState(state);
    const pool = foodOrder.filter((id) => diet.includes(id));
    const nextItems = { ...(base.items ?? {}) };
    let remaining = amount;
    let gotFavorite = false;
    for (const id of pool) {
      if (!remaining) break;
      const have = nextItems[id] ?? 0;
      const take = Math.min(have, remaining);
      if (!take) continue;
      nextItems[id] = have - take;
      remaining -= take;
      if (id === favorite) gotFavorite = true;
      if (!nextItems[id]) delete nextItems[id];
    }
    const paid = amount - remaining;
    return {
      state: paid ? { ...base, items: nextItems, food: Math.max(0, (base.food ?? 0) - paid) } : base,
      paid, favorite: paid > 0 && gotFavorite,
    };
  }

  // 所有花费走同一个口径：逐资源扣减，食物按 foodOrder 落到具体物品。成本对外
  // 仍是 { wood, food, stone }——换成 { item } / { tag } 只是换个形状，今天没有
  // 第二种解释，却要同时动 UI 和全部成本断言，收益对不上风险。
  function spendCosts(state, costs) {
    if (!costs) return state;
    return storageResources.reduce((next, resource) => {
      const amount = costs[resource];
      return Number.isInteger(amount) && amount > 0 ? spendStock(next, resource, amount) : next;
    }, state);
  }

  // 存档里的资源转成明细。新档直接用 items；老档没有明细，按迁移规则把
  // 笼统的 food 兑成浆果，木材与石料各自对应。
  function seedItems(saved, stock) {
    const source = saved?.items;
    if (source && typeof source === 'object') {
      const kept = {};
      for (const [id, count] of Object.entries(source)) {
        if (items[id] && unsigned(count) && count > 0) kept[id] = count;
      }
      return kept;
    }
    const seeded = {};
    if (unsigned(stock?.wood) && stock.wood) seeded.wood = stock.wood;
    if (unsigned(stock?.stone) && stock.stone) seeded.stone = stock.stone;
    if (unsigned(stock?.food) && stock.food) seeded.berry = stock.food;
    return seeded;
  }

  // 明细与聚合缓存必须对得上。老测试或旧工具会直接改 wood/food/stone，
  // 明细里没有对应的物品；这里按差额补到该资源的代表物品，多出来的裁掉。
  function alignItems(kept, stock) {
    const pools = { wood: ['wood'], stone: ['stone'], food: foodOrder };
    for (const [resource, pool] of Object.entries(pools)) {
      const target = unsigned(stock?.[resource]) ? stock[resource] : 0;
      const have = pool.reduce((sum, id) => sum + (kept[id] ?? 0), 0);
      if (have === target) continue;
      if (have < target) {
        kept[pool[0]] = (kept[pool[0]] ?? 0) + (target - have);
        continue;
      }
      let cut = have - target;
      for (const id of pool) {
        if (!cut) break;
        const take = Math.min(kept[id] ?? 0, cut);
        if (take) {
          kept[id] -= take;
          cut -= take;
          if (!kept[id]) delete kept[id];
        }
      }
    }
    return kept;
  }

  function appendJournal(state, entry) {
    return { ...state, journal: [...state.journal, entry].slice(-journalLimit) };
  }

  function advanceClock(state, elapsedMs) {
    if (elapsedMs <= state.elapsedMs) return state;
    const days = Math.floor(elapsedMs / dayMs) + 1 - settledDay(state);
    const amounts = { wood: days * woodPerDay(state), food: days * mistYield(state, 'food'), stone: days * mistYield(state, 'stone') };
    let next = { ...state, elapsedMs, felledTrees: pruneFelledTrees(state.felledTrees, Math.floor(elapsedMs / dayMs) + 1, treeRegrowDaysFor(state)) };
    const storageBlocked = {};
    for (const resource of storageResources) {
      const accepted = acceptStock(state, resource, amounts[resource]);
      next = addStock(next, resource, accepted);
      if (accepted < amounts[resource]) storageBlocked[resource] = amounts[resource] - accepted;
    }
    // 生产建筑按节点自身 variant 与等级每日产出特色物产：Lv2 解锁副产，Lv3 额外 +1 匠师增产。
    if (days > 0) {
      for (const node of (state.nodes ?? [])) {
        if (node.id !== 'workshop') continue;
        const variant = clanBuildingVariants.has(node.variant) ? node.variant : state.clan;
        const spec = clanWorkshopYield[variant];
        if (!spec) continue;
        const lvl = node.level ?? 1;
        if (spec.item) {
          const masterBonus = lvl >= 3 ? 1 : 0;
          const mainRoom = Math.min(days * (spec.amount * lvl + masterBonus), storageRoom(next, spec.item), itemRoom(next, spec.item));
          if (mainRoom > 0) next = addItem(next, spec.item, mainRoom);
        }
        if (spec.bonusItem) {
          const bonusRoom = Math.min(days * spec.bonusAmount * lvl, storageRoom(next, spec.bonusItem), itemRoom(next, spec.bonusItem));
          if (bonusRoom > 0) next = addItem(next, spec.bonusItem, bonusRoom);
        }
        if (lvl >= 2 && spec.tier2Item) {
          const t2Amt = spec.tier2Amount + (lvl >= 3 && !spec.item ? 1 : 0);
          const t2Room = Math.min(days * t2Amt, storageRoom(next, spec.tier2Item), itemRoom(next, spec.tier2Item));
          if (t2Room > 0) next = addItem(next, spec.tier2Item, t2Room);
        }
      }
    }
    if (!Object.keys(storageBlocked).length) return next;
    const warehouse = state.nodes.find(({ id }) => id === 'granary');
    const site = warehouse ?? state.shelter ?? state.leader;
    return appendJournal({ ...next, nextActivityId: next.nextActivityId + 1 }, {
      id: next.nextActivityId, at: Math.floor(elapsedMs / dayMs) * dayMs, kind: 'storage-full', actorUid: leadUid,
      x: site?.x ?? 365, y: site?.y ?? 265, targetUid: warehouse?.uid ?? null, targetId: warehouse?.id ?? null,
      woodDelta: next.wood - state.wood, foodDelta: next.food - state.food, stoneDelta: next.stone - state.stone, storageBlocked,
    });
  }

  function settleThrough(state, elapsedMs) {
    const away = new Set(expeditionParty(state));
    const paused = Math.max(0, elapsedMs - state.elapsedMs);
    let next = paused && away.size ? { ...state, tasks: state.tasks.map((task) => expeditionPauses(task, away)
      ? { ...task, start: task.start + paused, end: task.end + paused } : task)
      .sort((first, second) => first.start - second.start || first.id - second.id) } : state;
    const finished = next.tasks.filter((task) => task.end <= elapsedMs && !expeditionPauses(task, away))
      .sort((a, b) => a.end - b.end || a.id - b.id);
    for (const task of finished) next = completeTask(advanceClock(next, task.end), task);
    next = advanceClock(next, elapsedMs);
    const expired = next.nodes.find((node) => node.id === 'campfire' && node.fireStage === 'lit' && node.litUntil <= elapsedMs);
    return expired ? { ...next, nodes: next.nodes.map((node) => node === expired ? { ...node, fireStage: 'out' } : node) } : next;
  }

  function gatherOffline(state, firstDay, days) {
    if (!readyResidents(state).length) return settleThrough(state, (firstDay + days - 1) * dayMs);
    let next = state;
    let food = 0;
    let stone = 0;
    let blockedFood = 0;
    let blockedStone = 0;
    let day = firstDay;
    for (; day < firstDay + days && (storageRoom(next, 'wood') || storageRoom(next, 'food') || storageRoom(next, 'stone')); day += 1) {
      const start = (day - 1) * dayMs;
      next = settleThrough(next, start);
      // Offline days synthesize the same daily fieldwork as the live agenda.
      // A clear day rewards the first chop before the mine/forage pair below.
      next = awardWeatherBonus(next, day, 'chop', workSites.chop);
      const berry = readyBerry(next.nodes, day);
      next = settleThrough(next, start + dailyMineAt + durations.mine);
      if (acceptStock(next, 'stone', 1)) {
        stone += 1;
        next = addStock(next, 'stone', 1);
      } else blockedStone += 1;
      next = awardWeatherBonus(next, day, 'mine', workSites.mine);
      next = settleThrough(next, start + dailyForageAt + durations.forage);
      const tree = berry && next.nodes.find(({ uid }) => uid === berry.uid);
      if (!tree || fruitStage(tree, day) === 'ripe') {
        const produced = forageYield(next, tree?.id);
        const received = acceptStock(next, 'food', produced);
        blockedFood += produced - received;
        if (received) {
          food += received;
          next = {
            ...addStock(next, 'food', received),
            nodes: tree ? harvestBerry(next, tree.uid, day) : next.nodes,
          };
        }
      }
      next = awardWeatherBonus(next, day, 'forage', workSites.forage);
    }
    // These older days have no room for either gathering yield. A ripe crop is not consumed at capacity.
    const fullDays = firstDay + days - day;
    if (fullDays > 0) {
      const firstRipe = next.nodes.filter(({ id }) => id === 'berry')
        .reduce((earliest, node) => Math.min(earliest, node.fruitReadyDay), Infinity);
      const cropDays = Math.max(0, firstDay + days - Math.max(day, firstRipe));
      blockedFood += cropDays * forageYield(next, 'berry') + (fullDays - cropDays) * forageYield(next);
    }
    blockedStone += fullDays;
    next = settleThrough(next, (firstDay + days - 1) * dayMs);
    const supplies = [
      { kind: 'forage', ...workSites.forage, foodDelta: food, stoneDelta: 0,
        ...(blockedFood ? { storageBlocked: { food: blockedFood } } : {}) },
      { kind: 'mine', ...workSites.mine, foodDelta: 0, stoneDelta: stone,
        ...(blockedStone ? { storageBlocked: { stone: blockedStone } } : {}) },
    ].filter(({ foodDelta, stoneDelta, storageBlocked }) => foodDelta || stoneDelta || storageBlocked);
    const received = supplies.map((entry, index) => ({
      ...entry, id: next.nextActivityId + index, at: next.elapsedMs, actorUid: leadUid, targetId: null, targetUid: null, woodDelta: 0, days,
    }));
    return {
      ...next,
      journal: [...next.journal, ...received].slice(-journalLimit),
      nextActivityId: next.nextActivityId + received.length,
    };
  }

  function advance(state, now) {
    if (!state || state.startedAt === null || !unsigned(now)) return state;
    const { elapsedMs, day } = clock(state, now);
    let next = state;
    // Keep current and preceding day's local activity and settle older full days in one batch.
    if (next.routineStartedAt !== null) {
      const first = Math.max(2, next.routineDay + 1, settledDay(next), day - 1);
      const firstUnplannedFullDay = Math.max(2, next.routineDay + 1, Math.ceil(next.elapsedMs / dayMs) + 1);
      for (let date = first; date <= day; date += 1) {
        const skipped = date === first ? first - firstUnplannedFullDay : 0;
        next = skipped > 0 ? gatherOffline(next, firstUnplannedFullDay, skipped) : settleThrough(next, (date - 1) * dayMs);
        next = advanceCreatures(next, date);
        next = dailyAgenda(next, date);
      }
    }
    next = settleThrough(next, elapsedMs);
    // 还没有第一块地时上面的循环不会跑，但时钟照样在走，羊也在老。
    next = advanceCreatures(next, settledDay(next));
    if (next.routineStartedAt === null) {
      const starter = next.nodes.find(({ uid }) => uid === 1);
      if (starter) next = startRoutine(next, starter, true);
    }
    return queueCampfireForage(next);
  }

  const canFastForward = (state) => Boolean(state?.clan && !activeExpedition(state) && state.elapsedMs < dayMs && state.nodes.some(({ uid }) => uid === 1));

  function fastForward(state, now) {
    if (!unsigned(now) || !canFastForward(state)) return null;
    const current = advance(state, now);
    if (!canFastForward(current)) return null;
    let dawn = advance(current, current.startedAt + dayMs);
    // A late first placement can leave the opening supplies queued after the dawn.
    for (const task of dawn.tasks) {
      if (task.founding && (task.kind === 'mine' || task.kind === 'forage')) {
        dawn = completeTask(dawn, { ...task, end: dayMs });
      }
    }
    return { ...dawn, startedAt: now - dayMs };
  }

  const canDraw = (state) => state?.clan != null && !state.offer.length && settledDay(state) >= state.nextDrawDay;
  const inInventory = (state, id) => state.nodes.some((node) => node.id === id) || state.hand.some((entry) => entry.id === id);

  function availableCards(state, options = {}) {
    const mistReady = options.ritual ? state.visits >= 3 : state.draws >= 2;
    return Object.keys(cards).filter((id) => {
      if (cards[id].isLeaderCard) return false;
      switch (cards[id].kind) {
        case 'building': return !inInventory(state, id);
        case 'land': return state.lands.length < island.maxExpansions && (!isMist(id) || mistReady
          && !state.lands.some((land) => land.id === id) && !inInventory(state, id));
        default: return true;
      }
    });
  }

  function draw(state, options = {}) {
    if (options.ignoreDailyLimit) {
      if (state?.clan == null || state.offer.length) return null;
    } else if (!canDraw(state)) return null;
    const pool = availableCards(state, options);
    const picks = [];
    const pick = (candidates, stream, featured, bonus = 0) => {
      const available = (candidates.length ? candidates : pool).filter((id) => !picks.includes(id));
      const weighted = available.includes(featured) ? [...available, ...Array(bonus).fill(featured)] : available;
      picks.push(weighted[randomWord(state.seed, state.draws, stream) % weighted.length]);
    };
    const early = state.draws < 3;
    const focus = options.ritual ? state.ritualPolicy?.focus : null;
    const previousDay = settledDay(state) - 1;
    const frogClue = state.shoreClueDays.includes(previousDay);
    const animals = pool.filter((id) => cards[id].kind === 'animal');
    pick(animals, 0x55aa7f93, 'frog', (early ? 3 : 0) + (frogClue ? 3 : 0) + (focus === 'animals' ? 3 : 0));
    const recruit = state.draws === 0 || (state.draws > 1 && randomWord(state.seed, state.draws, 0x279d63a1) % 100 < 40);
    pick(pool.filter((id) => cards[id].kind === (recruit ? 'person' : 'plant')), 0x5f62b7ac,
      recruit ? 'settler-moth' : 'berry', (early ? 3 : 0) + (focus === 'growth' && !recruit ? 3 : 0));
    const warehouseOffer = state.draws >= 1 && !state.warehouseOfferSeen && pool.includes('granary');
    let mistSeen = state.mistSeen;
    const mistPool = pool.filter(isMist);
    const firstMist = !Object.keys(mistSeen).length;
    if (warehouseOffer) picks.push('granary');
    else if (mistPool.length && (firstMist || state.draws % 2 === 0)) {
      const minimum = Math.min(...mistPool.map((id) => mistSeen[id] ?? 0));
      const leastSeen = mistPool.filter((id) => (mistSeen[id] ?? 0) === minimum);
      const lastHint = state.lands.findLast((region) => region.phase === 'joined' && mistOption(region)?.hint);
      const hint = mistOption(lastHint)?.hint;
      const preferred = leastSeen.find((id) => hint && seaMist(id) === (hint === 'water'));
      const explorationHints = state.lands.flatMap((region) => {
        const effect = expeditionEffect(region);
        if (!['water', 'land'].includes(effect?.hint)) return [];
        return leastSeen.filter((id) => seaMist(id) === (effect.hint === 'water'));
      });
      if (firstMist && mistPool.includes('mist-bell')) picks.push('mist-bell');
      else pick([...leastSeen, ...explorationHints], 0xf04529bd, preferred, 1);
      const id = picks.at(-1);
      mistSeen = { ...mistSeen, [id]: (mistSeen[id] ?? 0) + 1 };
    } else pick(pool.filter((id) => cards[id].kind === 'building' || cards[id].kind === 'land' && !isMist(id)),
      0x152f4c1f, 'campfire', (early ? 2 : 0) + (focus === 'rest' ? 3 : 0));
    if (options.ensureLand) {
      const landPool = pool.filter((id) => cards[id].kind === 'land' && !isMist(id));
      if (landPool.length >= 3) {
        const startIdx = randomWord(state.seed, state.draws, 0x4c5d6e7f) % landPool.length;
        picks.length = 0;
        for (let i = 0; i < 3; i += 1) {
          picks.push(landPool[(startIdx + i) % landPool.length]);
        }
      } else if (landPool.length) {
        const landPicked = picks.some((id) => cards[id]?.kind === 'land' && !isMist(id));
        if (!landPicked) {
          picks[picks.length - 1] = landPool[randomWord(state.seed, state.draws, 0x4c5d6e7f) % landPool.length];
        }
      }
    }
    return { ...state, offer: picks, draws: state.draws + 1,
      nextDrawDay: options.ignoreDailyLimit ? state.nextDrawDay : settledDay(state) + 1,
      warehouseOfferSeen: state.warehouseOfferSeen || warehouseOffer, mistSeen };
  }

  const ALTAR_DAILY_COSTS = Object.freeze([10, 20, 40, 70, 100]);
  const ALTAR_DAILY_CAP = ALTAR_DAILY_COSTS.length;

  function realDayKey(now = Date.now()) {
    const d = new Date(Number.isFinite(now) ? now : Date.now());
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  }

  function altarDailyUsed(state, now = Date.now()) {
    if (!state || state.altarDailyDay !== realDayKey(now)) return 0;
    return Math.min(ALTAR_DAILY_CAP, Math.max(0, Number(state.altarDailyCount) || 0));
  }

  function altarOfferingCost(state, now = Date.now()) {
    if ((state?.altarSummons ?? 0) === 0) return 1;
    const used = altarDailyUsed(state, now);
    return ALTAR_DAILY_COSTS[Math.min(used, ALTAR_DAILY_CAP - 1)];
  }

  function offerToAltar(state, itemId, amount = 1, options = {}) {
    if (!state?.clan || state.offer?.length > 0) return null;
    if (!Number.isInteger(amount) || amount < 1) return null;
    const now = options.now ?? Date.now();
    const broken = (state.altarSummons ?? 0) === 0;
    const used = altarDailyUsed(state, now);
    if (!broken && used >= ALTAR_DAILY_CAP) return null;
    const spent = spendItem(state, itemId, amount);
    if (!spent) return null;
    const cost = altarOfferingCost(spent, now);
    const newEnergy = (spent.altarEnergy ?? 0) + amount;
    if (newEnergy < cost) return { ...spent, altarEnergy: newEnergy };
    const ready = {
      ...spent,
      altarEnergy: newEnergy - cost,
      altarSummons: (spent.altarSummons ?? 0) + 1,
      ...(broken ? {} : { altarDailyDay: realDayKey(now), altarDailyCount: used + 1 }),
    };
    return draw(ready, { ritual: true, ignoreDailyLimit: true, ensureLand: options.ensureLand === true }) ?? ready;
  }

  function take(state, id, options = {}) {
    if (!isCard(id) || !state?.offer.includes(id) || !validUid(state.nextUid)) return null;
    return { ...state, offer: [], nextUid: state.nextUid + 1, hand: [...state.hand, { uid: state.nextUid, id, free: Boolean(options.free) }] };
  }

  const placementSite = (id, point) => ({ id: footprintIds[id] ?? id, x: point.x, y: point.y });
  function terrainIssue(patches, occupied, site) {
    const sealed = patches.some((patch) => isMist(patch.id) && patch.phase !== 'joined'
      && Math.abs(site.x - patch.x) < patch.rx && Math.abs(site.y - patch.y) < patch.ry);
    if (sealed) return '先完成这片雾域的踏勘与处置。';
    if (island.isWet(site, patches)) return '请把造物放到水域旁的干地上。';
    const restricted = patches.some((patch) => {
      if (patch.id !== 'mist-stele' || patch.choice !== 'bypass') return false;
      const { near } = island.mistPoints(patch);
      // The ridge gate is centered 20 world units forward in the landmark's local coordinates.
      const forward = 20 / (island.cellWidth / 2 - 26);
      const gate = { x: patch.x + (near.x - patch.x) * forward, y: patch.y + (near.y - patch.y) * forward };
      return island.distance(site, gate) < 32;
    });
    return restricted ? '这里是守岗人的内寨，请把造物放到外坡。' : scale.blocked(patches, occupied, site);
  }
  const handCost = (entry) => entry?.free ? 0 : cards[entry?.id]?.cost ?? 0;
  function handCosts(entry) {
    const cost = handCost(entry);
    if (cards[entry?.id]?.kind === 'person') return { wood: 0, food: cost, stone: 0 };
    return { wood: cost, food: 0, stone: entry?.id === 'campfire' ? 1 : 0 };
  }
  const planShelter = (state) => state.tasks.find(({ kind }) => kind === 'build');
  const availableWood = (state) => {
    const building = planShelter(state);
    const harvesting = building && state.tasks.some(({ kind, founding }) => kind === 'chop' && founding);
    return Math.max(0, state.wood - Number(Boolean(building && !harvesting)));
  };

  function missingResources(state, { wood, food, stone }) {
    const available = availableWood(state);
    if (wood > available) return `需要 ${wood} 木材，目前可用 ${available}。`;
    if (food > state.food) return `需要 ${food} 食物，目前有 ${state.food}。`;
    if (stone > state.stone) return `需要 ${stone} 石料，目前有 ${state.stone}。`;
    return '';
  }

  function techStatus(state) {
    if (!isClan(state?.clan)) return [];
    const level = homeLevel(state);
    const stock = { wood: availableWood(state), food: state.food, stone: state.stone };
    return techNodes(state).map((node) => {
      const missingPrerequisites = (node.requires ?? []).filter((id) => !hasTech(state, id));
      const missing = Object.fromEntries(storageResources.map((id) => [id, Math.max(0, node.costs[id] - stock[id])]));
      const status = hasTech(state, node.id) ? 'researched'
        : level < node.requiresHomeLevel || missingPrerequisites.length ? 'locked' : 'available';
      return {
        ...node, status, canResearch: status === 'available' && !Object.values(missing).some(Boolean),
        homeLevel: level, missingPrerequisites, missing,
      };
    });
  }

  function research(state, id) {
    const node = techStatus(state).find((entry) => entry.id === id && entry.canResearch);
    if (!node) return null;
    const { wood, food, stone } = node.costs;
    const { x, y } = state.shelter ?? state.leader;
    const charged = spendCosts(
      { ...state, researchedTech: [...state.researchedTech, id], nextActivityId: state.nextActivityId + 1 },
      node.costs,
    );
    const next = appendJournal(charged, {
      id: state.nextActivityId, at: state.elapsedMs, kind: 'research', techId: id,
      actorUid: leadUid, targetId: null, targetUid: null, x, y,
      woodDelta: 0 - wood, foodDelta: 0 - food, stoneDelta: 0 - stone,
    });
    return food ? queueCampfireForage(next) : next;
  }

  function occupiedSites(state, moveUid = null) {
    const sites = state.nodes.filter(({ uid }) => uid !== moveUid).map((node) => placementSite(node.id, node));
    if (state.clan && state.leader && moveUid !== leadUid) sites.push(placementSite('leader', state.leader));
    return sites;
  }

  // 通用占地避让把领队当 32×19、住居当 32×19，纵向只挡到 38 世界单位。
  // 首选 (37,17) 本来就过不了那层通用避让，实际落成的是 (−12,+43)——恰好
  // 放行，于是屋子盖在领队脚下。这里给住居单独留一圈：不换方向，沿原方位
  // 退到圈外；老档不因读档被搬走，旧预览也不动。
  const campClear = Object.freeze({ x: 36, y: 58 });
  const shelterOnLeader = (leader, point) => {
    if (!leader || !point) return false;
    const dx = (point.x - leader.x) / campClear.x;
    const dy = (point.y - leader.y) / campClear.y;
    return dx * dx + dy * dy < 1;
  };
  const pushShelterOut = (leader, point) => {
    const dx = point.x - leader.x;
    const dy = point.y - leader.y;
    const reach = Math.hypot(dx / campClear.x, dy / campClear.y);
    if (!Number.isFinite(reach) || reach < .001) return { x: point.x, y: point.y + campClear.y * 1.02 };
    if (reach >= 1) return point;
    const factor = 1.02 / reach;
    return { x: leader.x + dx * factor, y: leader.y + dy * factor };
  };

  function findShelter(state) {
    const patches = island.patches(state.lands);
    const occupied = occupiedSites(state);
    const leader = state.leader ?? home;
    const preferred = [[37, 17], [-12, 43], [-71, -16], [32, 87], [-89, 117]]
      .map(([dx, dy]) => [leader.x + dx, leader.y + dy]);
    const alternatives = patches.flatMap(({ x, y, rx, ry }) =>
      [[x, y], [x - .55 * rx, y], [x + .55 * rx, y], [x, y - .55 * ry], [x, y + .55 * ry]]);
    for (const [x, y] of [...preferred, ...alternatives]) {
      const spot = shelterOnLeader(leader, { x, y }) ? pushShelterOut(leader, { x, y }) : { x, y };
      if (!terrainIssue(patches, occupied, { id: 'camp-hall', ...spot })) return spot;
    }
    return null;
  }

  function resident(state, uid) {
    if (uid === leadUid && state?.clan) return { ...(state.leader ?? home), uid };
    return state?.nodes.find((node) => node.uid === uid && cards[node.id].kind === 'person');
  }

  const activeExpedition = (state) => state?.lands.find((land) => land.expedition);
  const expeditionParty = (state) => activeExpedition(state)?.expedition.party.map(({ uid }) => uid) ?? [];
  const onExpedition = (state, uid) => expeditionParty(state).includes(uid);
  const expeditionPauses = (task, away) => away.has(task.actorUid) || task.kind === 'social' && away.has(task.targetUid);

  function residentClan(state, uid, includeHand = false) {
    if (uid === leadUid) return state?.clan ?? null;
    if (!validUid(uid) || !state?.clan) return null;
    const entry = resident(state, uid) ?? (includeHand ? state.hand.find((card) => card.uid === uid) : null);
    const card = cards[entry?.id];
    return card?.kind === 'person' ? card.clan : null;
  }

  function residentGrowth(state, uid) {
    return residentClan(state, uid, true)
      ? state.residentsGrowth?.[uid] ?? defaultGrowth(state.seed, uid) : null;
  }

  // 智慧居民只展示单一成年状态：旧档 bornDay / stage 仍可读取，但不参与老化或寿终。
  const STAGE_BONUSES = Object.freeze({
    adult: Object.freeze({ label: '成年', workSpeed: 1.0, gatherBonus: 1, techBonus: 1, canBreed: true }),
  });

  function residentStage() {
    return 'adult';
  }

  function residentStageBonuses() {
    return STAGE_BONUSES.adult;
  }

  function residentAppearance(state, uid) {
    const clan = residentClan(state, uid, true);
    if (!clan) return null;
    const profile = residentGrowth(state, uid);
    if (profile?.appearance && typeof profile.appearance === 'object') return profile.appearance;
    return puppetRules ? puppetRules.generateAppearance(state.seed, uid, { race: clan }) : null;
  }

  function withGrowth(state, uid, profile) {
    return { ...state, residentsGrowth: { ...state.residentsGrowth, [uid]: profile } };
  }

  function careerStatus(state, uid) {
    if (!resident(state, uid)) return [];
    const profile = residentGrowth(state, uid);
    return Object.entries(careers).map(([career, plan]) => {
      const rank = profile.career === career ? profile.rank : 0;
      const xp = profile[`${career}Xp`];
      const node = plan.nodes[rank];
      let issue = '';
      if (onExpedition(state, uid)) issue = '岛民正在远征，返航后可进修。';
      else if (profile.career && profile.career !== career) issue = '已选择另一条职业分支。';
      else if (!node) issue = '已掌握本分支的全部技能。';
      else if (homeLevel(state) < node.homeLevel) issue = `需要 ${node.homeLevel} 级住居。`;
      else if (xp < node.xp) issue = `还缺 ${node.xp - xp} 点经验。`;
      return {
        career, rank, xp, threshold: node?.xp ?? null, nextRank: node?.rank ?? null,
        canTrain: !issue, issue,
      };
    });
  }

  function chooseCareer(state, uid, career) {
    const branch = careerStatus(state, uid).find((entry) => entry.career === career && entry.canTrain);
    if (!branch || !validUid(state.nextActivityId)) return null;
    const { x, y } = resident(state, uid);
    const next = withGrowth(state, uid, { ...residentGrowth(state, uid), career, rank: branch.nextRank });
    return appendJournal({ ...next, nextActivityId: next.nextActivityId + 1 }, {
      id: next.nextActivityId, at: next.elapsedMs, kind: 'career', career, rank: branch.nextRank,
      actorUid: uid, targetId: null, targetUid: null, x, y, woodDelta: 0, foodDelta: 0, stoneDelta: 0,
    });
  }

  function careerOrderStatus(state, uid) {
    if (!resident(state, uid)) return null;
    const profile = residentGrowth(state, uid);
    if (!profile.career) return null;
    const kind = profile.career === 'warrior' ? 'hunt' : state.toolLevel < profile.rank ? 'craft' : 'mine';
    const label = { craft: '打造工具', mine: '专业采石', hunt: '巡猎' }[kind];
    const costs = { wood: Number(kind === 'craft'), food: 0, stone: 0 };
    let issue = '';
    if (onExpedition(state, uid)) issue = '岛民正在远征，返航后可接工单。';
    else if (state.tasks.some((task) => task.actorUid === uid && task.careerOrderDay)) issue = '上一次职业工单尚未完成。';
    else if (profile.lastOrderDay >= settledDay(state)) issue = '今天已经派过职业工单。';
    else if (!readyResidents(state).includes(uid)) issue = '岛民正在与新旅伴相识。';
    else if (state.tasks.filter((task) => task.careerOrderDay).length >= storedTaskLimit - committedJobs.size - mistIds.length) issue = '工单已满。';
    else if (kind === 'craft' && state.tasks.some((task) => task.kind === 'craft')) issue = '已有岛民在制作工具。';
    else issue = missingResources(state, costs);
    return { kind, label, costs, canOrder: !issue, issue };
  }

  function assignCareerWork(state, uid) {
    const order = careerOrderStatus(state, uid);
    if (!order?.canOrder || !validUid(state.nextActivityId)) return null;
    const day = settledDay(state);
    const profile = residentGrowth(state, uid);
    const next = withGrowth(state, uid, { ...profile, lastOrderDay: day });
    return enqueue(spendStock(next, 'wood', order.costs.wood), [{
      kind: order.kind, site: workSites[order.kind], at: state.elapsedMs, actorUid: uid,
      approved: true, careerOrderDay: day, ...(order.kind === 'craft' ? { toolTarget: profile.rank } : {}),
    }]);
  }

  const pairId = (first, second) => `${first}:${second}`;

  function hasAncestor(state, uid, candidate) {
    const seen = new Set();
    const pending = [...residentGrowth(state, uid).parents];
    while (pending.length) {
      const ancestor = pending.pop();
      if (ancestor === candidate) return true;
      if (seen.has(ancestor)) continue;
      seen.add(ancestor);
      pending.push(...(residentGrowth(state, ancestor)?.parents ?? []));
    }
    return false;
  }

  function isFamilyPair(state, first, second) {
    const clan = residentClan(state, first);
    if (!clan || first >= second || residentClan(state, second) !== clan) return false;
    const firstParents = residentGrowth(state, first).parents;
    const secondParents = residentGrowth(state, second).parents;
    return !hasAncestor(state, second, first) && !hasAncestor(state, first, second)
      && !firstParents.some((uid) => secondParents.includes(uid));
  }

  function familyProposals(state) {
    if (!state?.clan) return [];
    const issued = new Set(Object.values(state.residentsGrowth ?? {})
      .filter(({ parents }) => parents.length === 2).map(({ parents }) => pairId(...parents)));
    return state.friendships.flatMap(({ actorUid, targetUid, closeness }) => {
      const pair = pairId(actorUid, targetUid);
      if (closeness < 2 || issued.has(pair) || onExpedition(state, actorUid) || onExpedition(state, targetUid)
        || !isFamilyPair(state, actorUid, targetUid)) return [];
      const clan = residentClan(state, actorUid);
      return [{ parents: [actorUid, targetUid], clan, id: `settler-${clan}` }];
    });
  }

  function welcomeDescendant(state, uidA, uidB) {
    const parents = [Math.min(uidA, uidB), Math.max(uidA, uidB)];
    const family = familyProposals(state).find((offer) => offer.parents.every((uid, index) => uid === parents[index]));
    if (!family || !validUid(state.nextUid) || !validUid(state.nextActivityId)) return null;
    const uid = state.nextUid;
    const trait = inheritedTrait(state.seed, uid, parents.map((parent) => residentGrowth(state, parent).trait));
    const appearance = puppetRules
      ? puppetRules.inheritAppearance(
        state.seed,
        { uid: parents[0], appearance: residentAppearance(state, parents[0]) },
        { uid: parents[1], appearance: residentAppearance(state, parents[1]) },
        uid,
      )
      : null;
    const next = withGrowth(state, uid, {
      ...defaultGrowth(state.seed, uid),
      trait,
      parents,
      bornDay: settledDay(state),
      ...(appearance ? { appearance } : {}),
    });
    const { x, y } = resident(state, parents[0]);
    return appendJournal({
      ...next, nextUid: uid + 1, nextActivityId: state.nextActivityId + 1,
      hand: [...next.hand, { uid, id: family.id, free: false }],
    }, {
      id: next.nextActivityId, at: next.elapsedMs, kind: 'lineage', actorUid: parents[0], parents, descendantUid: uid,
      targetId: null, targetUid: null, x, y, woodDelta: 0, foodDelta: 0, stoneDelta: 0,
    });
  }

  function readyResidents(state) {
    const welcoming = new Set(state.tasks.filter(({ kind }) => kind === 'greet').map(({ targetUid }) => targetUid));
    const away = new Set(expeditionParty(state));
    return [leadUid, ...state.nodes.filter((node) => cards[node.id].kind === 'person').map(({ uid }) => uid)]
      .filter((uid) => !away.has(uid) && !welcoming.has(uid));
  }

  function workActor(state, targetUid, preferred = null) {
    let workers = readyResidents(state).filter((uid) => uid !== targetUid);
    const specialists = preferred ? workers.filter((uid) => residentGrowth(state, uid).career === preferred) : [];
    if (specialists.length) workers = specialists;
    return workers.map((actorUid) => ({
      actorUid,
      until: state.tasks.filter((task) => task.actorUid === actorUid && (task.start <= state.elapsedMs || task.urgent))
        .reduce((last, task) => Math.max(last, task.end), state.elapsedMs),
    })).reduce((first, candidate) => !first || candidate.until < first.until ? candidate : first, null)?.actorUid ?? null;
  }

  const priority = (task) => task.urgent ? 2 : Number(task.approved === true);

  function enqueue(state, jobs) {
    const added = jobs.map(({ kind, site, at, actorUid = leadUid, urgent = false, approved, founding, targetLevel,
      careerOrderDay, toolTarget }, offset) => ({
      id: state.nextActivityId + offset, kind, actorUid, urgent, due: at,
      x: site.x, y: site.y, targetUid: site.uid ?? null, targetId: site.id ?? null,
      start: null, end: null, ...(approved ? { approved } : {}), ...(founding ? { founding } : {}),
      ...(targetLevel ? { targetLevel } : {}),
      ...(careerOrderDay ? { careerOrderDay } : {}), ...(toolTarget ? { toolTarget } : {}),
    }));
    const away = new Set(expeditionParty(state));
    const suspended = state.tasks.filter((task) => expeditionPauses(task, away));
    const lanes = new Map();
    for (const task of [...state.tasks, ...added]) {
      if (expeditionPauses(task, away)) continue;
      if (!lanes.has(task.actorUid)) lanes.set(task.actorUid, []);
      lanes.get(task.actorUid).push(task);
    }
    const tasks = [...lanes.values()].flatMap((lane) => {
      const current = lane.filter(({ start }) => start !== null && start <= state.elapsedMs);
      const pending = lane.filter(({ start }) => start === null || start > state.elapsedMs)
        .sort((a, b) => priority(b) - priority(a) || a.due - b.due || a.id - b.id);
      let cursor = current.reduce((end, task) => Math.max(end, task.end + workGap), state.elapsedMs);
      const taskDuration = (task) => ((task.kind === 'shelter-upgrade' || task.kind === 'auto-upgrade') && task.targetLevel >= 3 ? 1500000 : durations[task.kind]);
      const planned = pending.map((task) => {
        const start = Math.max(cursor, task.due);
        const end = start + taskDuration(task);
        cursor = end + workGap;
        return { ...task, start, end };
      });
      return [...current, ...planned];
    }).concat(suspended).sort((a, b) => a.start - b.start || a.id - b.id);
    return { ...state, tasks, nextActivityId: state.nextActivityId + added.length };
  }

  // 岛上每个物种都在这张表里：寿命、成年、衰老、周期产出、宰杀与老死掉落、
  // 繁殖下限与上限。图鉴与面板直接读表渲染，不把数字抄进第二份文案。
  //
  // 个体只记出生日，成熟/衰老/老死全部由出生日与该日的 day 派生（stage 不落盘）；
  // 数量也不再单独存一份——「几只」只有一个真源：creatures 里这个 id 的条数。
  const species = (id, name, needs, body) => Object.freeze({ id, name, needs: Object.freeze(needs), ...body });
  const speciesTable = Object.freeze({
    ibex: species('ibex', '岩羊', ['草甸'], {
      description: '温顺的草甸岩羊。点它，可以轻抚、手喂、剪毛、挤奶，或宰杀取肉。',
      periodic: {
        shear: { label: '剪毛', every: 3, gives: { wool: 1 } },
        milk: { label: '挤奶', every: 2, gives: { milk: 1 } },
      },
      diet: Object.freeze(["berry","mushroom"]),
      favorite: 'berry',
      feedPer: 3,
      butcher: { mutton: 2, hide: 1 },
      oldDeath: { hide: 1 },
      lifespan: 15, adultAt: 3, oldAt: 12,
      breed: { min: 2, every: 2, max: 8 },
      opening: 0,
      comfortMax: 6,
      behavior: Object.freeze({
        growth: { tameMax: 100, petXp: 15, feedXp: 25 },
        morph: { id: 'wool-ibex', name: '绒角岩羊', condition: '驯化≥80且喂食最爱浆果' },
        trophic: { role: 'herbivore', improvesSoil: true },
        builder: { canBuild: false, builds: null },
        terraform: { effect: 'fertile', label: '踩踏施肥（加速草木生长）' },
        interaction: { pet: true, handFeed: true, assign: true },
      }),
    }),
    deer: species('deer', '白鹿', ['草甸', '林地'], {
      description: '跟着精灵上岛的白鹿。换季时掉绒，杀了能得肉，也留一张皮。',
      periodic: {
        fleece: { label: '收鹿绒', every: 4, gives: { wool: 1 } },
      },
      diet: Object.freeze(["berry","mushroom"]),
      favorite: 'mushroom',
      feedPer: 3,
      butcher: { game: 3, hide: 1 },
      oldDeath: { hide: 1 },
      lifespan: 18, adultAt: 3, oldAt: 14,
      breed: { min: 2, every: 3, max: 5 },
      opening: 2,
      comfortMax: 5,
      behavior: Object.freeze({
        growth: { tameMax: 100, petXp: 15, feedXp: 25 },
        morph: { id: 'spirit-deer', name: '灵角白鹿', condition: '驯化≥80且喂食最爱菌类' },
        trophic: { role: 'herbivore', improvesSoil: true },
        builder: { canBuild: false, builds: null },
        terraform: { effect: 'sapling_seed', label: '林间播苗（空地生出树苗）' },
        interaction: { pet: true, handFeed: true, assign: true },
      }),
    }),
    pheasant: species('pheasant', '锦雉', ['草甸', '灌丛'], {
      description: '从平原跟来的锦雉，会在落脚处踱步，换羽时落下羽毛。',
      periodic: {
        plume: { label: '拾落羽', every: 4, gives: { feather: 1 } },
      },
      diet: Object.freeze(["berry","mushroom"]),
      favorite: 'berry',
      feedPer: 3,
      butcher: { poultry: 2, feather: 1 },
      oldDeath: { feather: 1 },
      lifespan: 10, adultAt: 2, oldAt: 8,
      breed: { min: 2, every: 2, max: 5 },
      opening: 2,
      comfortMax: 5,
      behavior: Object.freeze({
        growth: { tameMax: 100, petXp: 15, feedXp: 25 },
        morph: { id: 'golden-pheasant', name: '金翎锦雉', condition: '驯化≥80且喂食最爱浆果' },
        trophic: { role: 'forager', improvesSoil: false },
        builder: { canBuild: false, builds: null },
        terraform: { effect: 'berry_seed', label: '啄果散种（灌丛再生）' },
        interaction: { pet: true, handFeed: true, assign: true },
      }),
    }),
    egret: species('egret', '白鹭', ['浅湾'], {
      description: '沿浅湾登岛的白鹭，在浅水里赶鱼，自己也吃鱼。',
      periodic: {
        hook: { label: '收鱼', every: 3, gives: { fish: 1 } },
      },
      diet: Object.freeze(["fish","game"]),
      favorite: 'fish',
      feedPer: 4,
      butcher: { poultry: 1, feather: 2 },
      oldDeath: { feather: 2 },
      lifespan: 14, adultAt: 3, oldAt: 11,
      breed: { min: 2, every: 3, max: 5 },
      opening: 2,
      comfortMax: 5,
      behavior: Object.freeze({
        growth: { tameMax: 100, petXp: 15, feedXp: 25 },
        morph: { id: 'crown-egret', name: '苍冠白鹭', condition: '驯化≥80且喂食最爱鲜鱼' },
        trophic: { role: 'predator', prey: ['frog'], improvesSoil: false },
        builder: { canBuild: false, builds: null },
        terraform: { effect: 'wetland', label: '浅湾润泽（护水防旱）' },
        interaction: { pet: true, handFeed: true, assign: true },
      }),
    }),
    marten: species('marten', '果狸', ['果树'], {
      description: '在青果树附近跑动的果狸，会把果子囤在树下，你伸手就能取。',
      periodic: {
        glean: { label: '取果子', every: 2, gives: { berry: 1 } },
      },
      diet: Object.freeze(["berry","mushroom"]),
      favorite: 'berry',
      feedPer: 4,
      butcher: { game: 1, hide: 1 },
      oldDeath: { hide: 1 },
      lifespan: 10, adultAt: 2, oldAt: 8,
      breed: { min: 2, every: 3, max: 4 },
      opening: 2,
      comfortMax: 4,
      behavior: Object.freeze({
        growth: { tameMax: 100, petXp: 15, feedXp: 25 },
        morph: { id: 'builder-marten', name: '巧匠果狸', condition: '驯化≥80且喂食最爱浆果' },
        trophic: { role: 'forager', improvesSoil: false },
        builder: { canBuild: true, builds: 'camp-stash' },
        terraform: { effect: null, label: '林间囤果（协助仓储）' },
        interaction: { pet: true, handFeed: true, assign: true },
      }),
    }),
    fox: species('fox', '云狐', ['草甸', '林地'], {
      description: '在住处附近走动的云狐，捕到猎物会拖回来放在门口。',
      periodic: {
        prowl: { label: '收猎物', every: 4, gives: { game: 1 } },
      },
      diet: Object.freeze(["game","mutton","poultry"]),
      favorite: 'game',
      feedPer: 4,
      butcher: { game: 1, hide: 1 },
      oldDeath: { hide: 1 },
      lifespan: 12, adultAt: 3, oldAt: 9,
      breed: { min: 2, every: 3, max: 4 },
      opening: 2,
      comfortMax: 4,
      behavior: Object.freeze({
        growth: { tameMax: 100, petXp: 15, feedXp: 25 },
        morph: { id: 'frost-fox', name: '霜尾云狐', condition: '驯化≥80且喂食最爱野味' },
        trophic: { role: 'predator', prey: ['pheasant', 'hedgehog'], improvesSoil: false },
        builder: { canBuild: false, builds: null },
        terraform: { effect: null, label: '清理老弱（维系生态平衡）' },
        interaction: { pet: true, handFeed: true, assign: true },
      }),
    }),
    frog: species('frog', '湖岸蛙', ['浅湾'], {
      description: '喜欢浅湾的湖岸蛙。晴天伏在岸石上，雨后会跳进水里。它不产东西。',
      periodic: {},
      diet: Object.freeze(["fish","mushroom"]),
      favorite: 'fish',
      feedPer: 4,
      butcher: null,
      oldDeath: {},
      lifespan: 8, adultAt: 1, oldAt: 6,
      breed: { min: 2, every: 2, max: 5 },
      opening: 2,
      comfortMax: 5,
      behavior: Object.freeze({
        growth: { tameMax: 100, petXp: 15, feedXp: 25 },
        morph: { id: 'rain-frog', name: '雨鸣蛙', condition: '驯化≥80且喂食最爱鲜鱼' },
        trophic: { role: 'scavenger', improvesSoil: false },
        builder: { canBuild: false, builds: null },
        terraform: { effect: 'wetland', label: '引露润土（提升湿地湿度）' },
        interaction: { pet: true, handFeed: true, assign: true },
      }),
    }),
    hedgehog: species('hedgehog', '刺猬', ['草丛'], {
      description: '贴着草丛活动的刺猬，不产东西，宰了也只够一份肉。',
      periodic: {},
      diet: Object.freeze(["mushroom","berry","game"]),
      favorite: 'mushroom',
      feedPer: 4,
      butcher: { game: 1 },
      oldDeath: {},
      lifespan: 8, adultAt: 2, oldAt: 6,
      breed: { min: 2, every: 2, max: 4 },
      opening: 2,
      comfortMax: 4,
      behavior: Object.freeze({
        growth: { tameMax: 100, petXp: 15, feedXp: 25 },
        morph: { id: 'herb-hedgehog', name: '采菌刺猬', condition: '驯化≥80且喂食最爱菌类' },
        trophic: { role: 'scavenger', improvesSoil: true },
        builder: { canBuild: true, builds: 'compost-mound' },
        terraform: { effect: 'pest_control', label: '林下除虫（降低生病率）' },
        interaction: { pet: true, handFeed: true, assign: true },
      }),
    }),
    beaver: species('beaver', '筑坝河狸', ['浅湾', '林地'], {
      description: '勤劳的筑坝河狸，能捞沉木、在水岸搭木坝润湿全岛，还能替住居升级省下木料。',
      periodic: {
        dam: { label: '捞沉木', every: 3, gives: { wood: 1 } },
      },
      diet: Object.freeze(['berry', 'mushroom']),
      favorite: 'berry',
      feedPer: 3,
      butcher: { game: 2, hide: 1 },
      oldDeath: { hide: 1 },
      lifespan: 16, adultAt: 3, oldAt: 13,
      breed: { min: 2, every: 3, max: 4 },
      opening: 0,
      comfortMax: 4,
      behavior: Object.freeze({
        growth: { tameMax: 100, petXp: 15, feedXp: 25 },
        morph: { id: 'master-beaver', name: '巧匠河狸', condition: '驯化≥80且喂食最爱浆果' },
        trophic: { role: 'herbivore', improvesSoil: false },
        builder: { canBuild: true, builds: 'river-dam' },
        terraform: { effect: 'wetland', label: '筑坝蓄水（提升全岛湿度并减免住居升级木耗）' },
        interaction: { pet: true, handFeed: true, assign: true },
      }),
    }),
    bee: species('bee', '采蜜蜂群', ['果树', '青芽树'], {
      description: '穿梭花枝的采蜜蜂群，既能酿出蜂蜜，还能替青果树传粉加速结实。',
      periodic: {
        honey: { label: '采蜜', every: 3, gives: { honey: 1 } },
      },
      diet: Object.freeze(['berry', 'honey']),
      favorite: 'berry',
      feedPer: 4,
      butcher: null,
      oldDeath: {},
      lifespan: 10, adultAt: 2, oldAt: 8,
      breed: { min: 2, every: 2, max: 5 },
      opening: 0,
      comfortMax: 5,
      behavior: Object.freeze({
        growth: { tameMax: 100, petXp: 15, feedXp: 25 },
        morph: { id: 'golden-bee', name: '金翼蜂群', condition: '驯化≥80且喂食最爱浆果' },
        trophic: { role: 'forager', improvesSoil: true },
        builder: { canBuild: true, builds: 'bee-hive' },
        terraform: { effect: 'pollinate', label: '飞花传粉（加速青果树结实与林间酿蜜）' },
        interaction: { pet: true, handFeed: true, assign: true },
      }),
    }),
    beetle: species('beetle', '腐殖甲虫', ['林地', '草丛'], {
      description: '专吃腐殖与菌类的林下甲虫，能翻土采菌并把养分快速化作肥沃沃土。',
      periodic: {
        compost: { label: '翻土采菌', every: 3, gives: { mushroom: 1 } },
      },
      diet: Object.freeze(['mushroom', 'berry']),
      favorite: 'mushroom',
      feedPer: 4,
      butcher: null,
      oldDeath: {},
      lifespan: 10, adultAt: 2, oldAt: 8,
      breed: { min: 2, every: 2, max: 5 },
      opening: 0,
      comfortMax: 5,
      behavior: Object.freeze({
        growth: { tameMax: 100, petXp: 15, feedXp: 25 },
        morph: { id: 'jade-beetle', name: '翠甲圣虫', condition: '驯化≥80且喂食最爱菌类' },
        trophic: { role: 'scavenger', improvesSoil: true },
        builder: { canBuild: true, builds: 'compost-mound' },
        terraform: { effect: 'fertile', label: '腐殖翻土（双倍提升土壤肥沃度并积累养分）' },
        interaction: { pet: true, handFeed: true, assign: true },
      }),
    }),
    owl: species('owl', '夜巡灵鸮', ['林地', '青芽树'], {
      description: '暮色后在林梢巡视的灵鸮，能清理过剩小兽、掉落夜羽并降低全岛生病风险。',
      periodic: {
        patrol: { label: '拾夜羽', every: 4, gives: { feather: 1 } },
      },
      diet: Object.freeze(['game', 'poultry', 'fish']),
      favorite: 'game',
      feedPer: 4,
      butcher: { poultry: 1, feather: 2 },
      oldDeath: { feather: 2 },
      lifespan: 14, adultAt: 3, oldAt: 11,
      breed: { min: 2, every: 3, max: 4 },
      opening: 0,
      comfortMax: 4,
      behavior: Object.freeze({
        growth: { tameMax: 100, petXp: 15, feedXp: 25 },
        morph: { id: 'moon-owl', name: '月羽灵鸮', condition: '驯化≥80且喂食最爱野味' },
        trophic: { role: 'predator', prey: ['marten', 'hedgehog'], improvesSoil: false },
        builder: { canBuild: false, builds: null },
        terraform: { effect: 'night_guard', label: '夜巡护林（提升全岛生灵抗病缓冲）' },
        interaction: { pet: true, handFeed: true, assign: true },
      }),
    }),
  });
  const speciesIds = Object.keys(speciesTable);
  // 周期产出按成体规模给份数。S4b 之前一次只取 1 份、与羊群大小无关，
  // 宰掉一只不损失任何产能，宰杀就成了严格优解。份数由当日成体数派生、不落盘：
  // 每 2 只成体 1 份，小群保底 1 份，最多 3 份（免得一次点满整格纤维仓）。
  const gatherUnitPer = 2;
  const gatherUnitCap = 3;
  const gatherUnits = (adults) => Math.max(1, Math.min(gatherUnitCap, Math.ceil(adults / gatherUnitPer)));
  const scaleGains = (gives, units) => Object.fromEntries(Object.entries(gives)
    .map(([id, count]) => [id, count * units]));
  const speciesOf = (id) => speciesTable[id] ?? null;
  const isSpecies = (id) => Boolean(speciesTable[id]);
  // 个体总数上限：老档被改过、或者玩家反复抽牌，都不该把存档撑成几千条。
  const creatureLimit = 64;
  const capitalize = (word) => word.charAt(0).toUpperCase() + word.slice(1);
  const foodGainOf = (gains) => Object.entries(gains)
    .reduce((sum, [id, count]) => sum + (items[id]?.tags.includes('food') ? count : 0), 0);
  // 仓里这个物种肯吃的食物有多少份，按明细算（聚合 food 分不出种类）。
  const dietStock = (state, diet) => diet.reduce((sum, id) => sum + (state?.items?.[id] ?? 0), 0);

  // 开局只有来客和他自带的生物，不再默认刷出一群羊。
  const openingCohort = Object.freeze([]);
  // 缺省只存在于内存里，不写进存档：没杀过也没生过的档不该多出一串个体。
  // 其他物种按岛上的节点补一对——单只够不到繁殖下限，只会一路老死。
  function creaturesOf(state) {
    if (Array.isArray(state?.creatures)) return state.creatures;
    const found = openingCohort.slice();
    for (const node of entries(state?.nodes)) {
      if (node.id === 'ibex' || !isSpecies(node.id)) continue;
      found.push({ id: node.id, bornDay: -2 }, { id: node.id, bornDay: -3 });
      if (found.length >= creatureLimit) break;
    }
    return found;
  }
  // 一张动物牌落地代表一对：同日生会同日老死，第二只错开一天。
  function spawnCohort(id, day) {
    const entry = speciesTable[id];
    if (!entry) return [];
    return [{ id, bornDay: day - entry.adultAt }, { id, bornDay: day - entry.adultAt - 1 }];
  }

  // 一只个体对应岛上的一个节点。个体拿稳定 uid，节点用 creatureUid 指回去；
  // 老档里没有 uid 的个体在这里补齐，出生/宰杀/老死时节点跟着增减。
  const creatureUidFloor = 10000;
  function usedUids(state) {
    const set = new Set();
    const add = (value) => { if (validUid(value)) set.add(value); };
    add(state?.nextUid);
    for (const node of entries(state?.nodes)) add(node.uid);
    for (const card of entries(state?.hand)) add(card.uid);
    for (const creature of entries(state?.creatures)) add(creature.uid);
    return set;
  }
  function withCreatureUids(state) {
    const used = usedUids(state);
    let next = Math.max(creatureUidFloor, unsigned(state?.nextCreatureUid) ? state.nextCreatureUid : creatureUidFloor,
      unsigned(state?.nextUid) ? state.nextUid : 0);
    const original = creaturesOf(state);
    const creatures = original.map((creature, index) => {
      const spot = Number.isFinite(creature.x) && Number.isFinite(creature.y) ? null : creatureSpot(state, index);
      let nextCreature = creature;
      if (!validUid(creature.uid)) {
        while (used.has(next)) next += 1;
        used.add(next);
        nextCreature = { ...nextCreature, uid: next++ };
      }
      return spot ? { ...nextCreature, x: spot.x, y: spot.y } : nextCreature;
    });
    const changed = state.nextCreatureUid !== next || creatures.some((creature, index) => creature !== original[index]);
    return { state: changed ? { ...state, creatures, nextCreatureUid: next } : state, creatures };
  }
  function creatureSpot(state, index) {
    // 固定锚点：若拿上一次生成的节点当锚，restore 重建时会层层偏移，往返对不上。
    const anchor = home;
    const angle = index * 2.39996;
    const spot = { x: anchor.x + Math.cos(angle) * (18 + (index % 3) * 6), y: anchor.y + Math.sin(angle) * (12 + (index % 3) * 4) };
    return island.isWet(spot, island.patches(state.lands)) ? { x: anchor.x, y: anchor.y } : spot;
  }
  // 一只个体一个「展示节点」，单独存在 creatureNodes，不混进卡牌节点数组：
  // 卡牌节点仍按 handUid 排序，老存档与放置测试才不会被个体 uid 打乱。
  function syncCreatureNodes(state) {
    const withUids = withCreatureUids(state);
    const nodes = withUids.creatures.map((creature, index) => {
      const spot = Number.isFinite(creature.x) && Number.isFinite(creature.y)
        ? { x: creature.x, y: creature.y } : creatureSpot(withUids.state, index);
      return { uid: creature.uid, id: creature.id, x: spot.x, y: spot.y, level: 1, population: 1, creatureUid: creature.uid };
    });
    return { ...withUids.state, creatureNodes: nodes };
  }
  function creatureNodeOf(state, creature) {
    if (!creature) return null;
    return entries(state.creatureNodes).find((node) => node.creatureUid === creature.uid) ?? null;
  }
  const ageOf = (creature, day) => Math.max(0, day - creature.bornDay);
  function stageOf(creature, day) {
    const entry = speciesOf(creature?.id);
    if (!entry) return 'adult';
    const age = ageOf(creature, day);
    if (age < entry.adultAt) return 'young';
    return age >= entry.oldAt ? 'old' : 'adult';
  }
  const aliveOf = (state, id, day) => creaturesOf(state)
    .filter((creature) => creature.id === id && ageOf(creature, day) < speciesTable[id].lifespan);

  // 冷却与繁殖计时按物种分开，存在 `state.herds[speciesId]`。S2 只有一个
  // `state.flock`，那是羊自己的一份，restore 时迁到 `herds.ibex`。
  function herdOf(state, id) {
    const entry = speciesTable[id];
    if (!entry) return null;
    const record = state?.herds?.[id] ?? {};
    const lastBredDay = unsigned(record.lastBredDay) && record.lastBredDay > 0 ? record.lastBredDay : 1;
    const herd = { lastBredDay, lastButcherDay: unsigned(record.lastButcherDay) ? record.lastButcherDay : 0,
      // 喂到最爱的那一天；只在当天给产出加成，隔日作废。
      favoredDay: unsigned(record.favoredDay) ? record.favoredDay : 0,
      // 没喂饱的那一天；当天周期取用全停，白天补粮也救不回来。
      hungryDay: unsigned(record.hungryDay) ? record.hungryDay : 0,
      hungryStreak: unsigned(record.hungryStreak) ? record.hungryStreak : 0 };
    for (const action of Object.keys(entry.periodic)) {
      const key = `last${capitalize(action)}Day`;
      herd[key] = unsigned(record[key]) ? record[key] : 0;
    }
    return herd;
  }
  // 只写有意义的字段，避免存档里堆一排 0；herdOf 用同一套默认值重建，
  // 往返才不会因为「有没有这个键」而对不上。
  const herdRecord = (herd) => Object.fromEntries(Object.entries(herd)
    .flatMap(([key, value]) => value > 0 && !(key === 'lastBredDay' && value === 1) ? [[key, value]] : []));
  const speciesNode = (state, id) => state.nodes.find((node) => node.id === id) ?? null;
  // 0 表示从没取用过，冷却自然为 0。冷却按整日算，当天取用当天不恢复。
  const cooldownLeft = (lastDay, span, day) => lastDay ? Math.max(0, lastDay + span - day) : 0;
  // 掉落能不能全收下：单种堆叠与类别容量两道都要过。装不下的那份不写进
  // 日志，否则玩家会在仓库里找不到日志说的那只羊皮。
  const dropRoom = (state, table) => Object.entries(table)
    .every(([id, count]) => itemRoom(state, id) >= count && storageRoom(state, id) >= count);

  function addDrops(state, table) {
    let next = state;
    const gains = {};
    for (const [id, count] of Object.entries(table)) {
      const accepted = Math.min(count, itemRoom(next, id), storageRoom(next, id));
      if (!accepted) continue;
      // 木石要同步聚合缓存，食物走固定扣减顺序；其余物品只写明细。
      next = items[id].tags.includes('food') ? addStock(next, 'food', accepted, id)
        : id === 'wood' || id === 'stone' ? addStock(next, id, accepted, id)
          : addItem(next, id, accepted);
      gains[id] = accepted;
    }
    return { state: next, gains };
  }

  // 一个物种的当前状况。actions 是这个物种所有「不杀也能取」的动作，
  // butcher 为 null 表示这个物种杀不了（蛙）。
  function speciesStatus(state, id, day = settledDay(state)) {
    const entry = speciesOf(id);
    if (!entry) return null;
    const herd = herdOf(state, id);
    // 当天黎明没喂饱，周期取用全停——「饿肚子没奶」；吃最爱也得先吃饱，加成才算数。
    const hungry = entry.feedPer ? herd.hungryDay === day && herd.hungryDay > 0 : false;
    const favored = !hungry && entry.favorite ? herd.favoredDay === day && herd.favoredDay > 0 : false;
    const alive = aliveOf(state, id, day);
    const adults = alive.filter((creature) => stageOf(creature, day) !== 'young');
    const old = adults.filter((creature) => stageOf(creature, day) === 'old');
    // 整群只剩老羊时产出变慢：周期产出的间隔翻倍。还能干活的那只不算在内，
    // 否则取一次就会连带把往后的冷却一起拖长。
    const sluggish = adults.length > 0 && old.length === adults.length;
    const span = (base) => (sluggish ? base * 2 : base);
    // 一次取多少份看的是成体数量：宰掉一只，下一次就得少拿一份，代价当场可见。
    const units = gatherUnits(adults.length);
    const actions = Object.entries(entry.periodic).map(([action, plan]) => {
      const wait = cooldownLeft(herd[`last${capitalize(action)}Day`], span(plan.every), day);
      const base = scaleGains(plan.gives, units);
      // 喂到最爱：每种产出各加一份（不是翻倍），面板会写明加成来自哪一天。
      const morphedBonus = adults.some((c) => c.morphed) ? 1 : 0;
      const bonus = (favored ? 1 : 0) + morphedBonus;
      const gains = bonus ? Object.fromEntries(Object.entries(base)
        .map(([itemId, count]) => [itemId, count + bonus])) : base;
      // 堆满时不给取用：否则取了也进不了仓，还白扣一次冷却。
      const room = dropRoom(state, gains);
      return {
        id: action, label: plan.label, gains, units, baseGains: plan.gives,
        every: span(plan.every), wait, room, favored,
        can: adults.length > 0 && !hungry && !wait && room,
      };
    });
    const butcherWait = cooldownLeft(herd.lastButcherDay, 1, day);
    // 宰一只必须把整份掉落都装回去，仓库塞不下就不宰：不能白少一只动物。
    const butcher = entry.butcher ? {
      gains: entry.butcher, wait: butcherWait, room: dropRoom(state, entry.butcher),
      can: adults.length > 0 && !butcherWait && dropRoom(state, entry.butcher),
    } : null;
    const breeding = adults.length >= entry.breed.min && alive.length < entry.breed.max;
    return {
      id, name: entry.name, needs: entry.needs, entry, actions, butcher,
      // 食谱给面板读：吃什么、最爱什么、今天有没有吃饱/吃到最爱。
      diet: entry.diet ?? foodOrder.slice(), favorite: entry.favorite ?? null, favored, hungry,
      count: alive.length, adults: adults.length, young: alive.length - adults.length, old: old.length,
      max: entry.breed.max, lifespan: entry.lifespan,
      // 面板拿这三个数讲清「为什么这次是 3 份」，不在 UI 里再写一遍 2 和 3。
      units, unitPer: gatherUnitPer, unitCap: gatherUnitCap,
      // 每日饲料同样从这张表读，成体会计数、幼崽跟着母兽不另算。
      feed: {
        per: entry.feedPer ?? 0,
        due: entry.feedPer ? Math.ceil(adults.length / entry.feedPer) : 0,
        // 口粮先留两份给人，且只数它肯吃的食物——仓里全是鱼时羊照样饿着。
        short: entry.feedPer ? Math.max(0, Math.ceil(adults.length / entry.feedPer)
          - Math.max(0, dietStock(state, entry.diet ?? foodOrder) - foodReserve)) : 0,
      },
      // 最近一位还能活几日：消失之前玩家要能看到倒计时。
      daysLeft: alive.length ? Math.min(...alive.map((creature) => entry.lifespan - ageOf(creature, day))) : 0,
      breedIn: breeding ? Math.max(1, herd.lastBredDay + entry.breed.every - day) : 0,
      breeding, sluggish,
      // S2 的羊群面板只认这三个键，界面改完之前先留一份别名。
      ...(id === 'ibex' ? {
        shearIn: actions.find(({ id: action }) => action === 'shear')?.wait ?? 0,
        milkIn: actions.find(({ id: action }) => action === 'milk')?.wait ?? 0,
        butcherIn: butcherWait,
        canShear: actions.find(({ id: action }) => action === 'shear')?.can ?? false,
        canMilk: actions.find(({ id: action }) => action === 'milk')?.can ?? false,
        canButcher: butcher?.can ?? false,
      } : {}),
    };
  }

  // `at` 默认取那一天的开头。物种自己发生的事由日期驱动，补算时一次跨好几天，
  // 必须显式给出那一天的起点，否则日志时间会落错日。
  function creatureRecordEntry(state, id, kind, day, deltas) {
    const node = entries(state.creatureNodes).find((entry) => entry.id === id) ?? speciesNode(state, id);
    const entry = state.nextActivityId;
    return appendJournal({ ...state, nextActivityId: entry + 1 }, {
      id: entry, at: (day - 1) * dayMs, kind, day, actorUid: leadUid,
      targetId: id, targetUid: node?.uid ?? null,
      x: node?.x ?? home.x, y: node?.y ?? home.y,
      woodDelta: 0, foodDelta: 0, stoneDelta: 0, ...deltas,
    });
  }

  // 不杀就取的通用入口：剪毛、挤奶、收鹿绒、拾落羽、收鱼、取果子、收猎物
  // 走的是同一条路径，差异只在 species 表里写了什么。
  function gatherSpecies(state, id, action, day = settledDay(state)) {
    if (!state?.clan) return null;
    const status = speciesStatus(state, id, day);
    const plan = status?.actions.find((item) => item.id === action);
    if (!plan?.can) return null;
    const herd = herdOf(state, id);
    const dropped = addDrops(state, plan.gains);
    const next = {
      ...dropped.state,
      herds: { ...state.herds, [id]: herdRecord({ ...herd, [`last${capitalize(action)}Day`]: day }) },
    };
    const food = foodGainOf(dropped.gains);
    return creatureRecordEntry(next, id, action, day, {
      at: state.elapsedMs,
      ...(food ? { foodDelta: food } : {}),
      ...(Object.keys(dropped.gains).length ? { itemGains: dropped.gains } : {}),
    });
  }

  function butcherSpecies(state, id, day = settledDay(state)) {
    if (!state?.clan) return null;
    const entry = speciesOf(id);
    const status = speciesStatus(state, id, day);
    if (!entry?.butcher || !status?.butcher?.can) return null;
    const alive = aliveOf(state, id, day);
    // 宰最老的那只：玩家要的是肉，不是把还能生崽的壮年动物杀掉。
    const target = alive.filter((creature) => stageOf(creature, day) !== 'young')
      .reduce((oldest, creature) => (!oldest || creature.bornDay < oldest.bornDay ? creature : oldest), null);
    if (!target) return null;
    const herd = herdOf(state, id);
    const dropped = addDrops(state, entry.butcher);
    const node = creatureNodeOf(state, target);
    const next = syncCreatureNodes({
      ...dropped.state,
      creatures: creaturesOf(state).filter((creature) => creature !== target),
      herds: { ...state.herds, [id]: herdRecord({ ...herd, lastButcherDay: day }) },
    });
    const food = foodGainOf(dropped.gains);
    return creatureRecordEntry(next, id, 'butcher', day, {
      at: state.elapsedMs, targetUid: node?.uid ?? null,
      ...(food ? { foodDelta: food } : {}),
      ...(Object.keys(dropped.gains).length ? { itemGains: dropped.gains } : {}),
    });
  }

  function speciesDayStep(state, id, day) {
    const entry = speciesTable[id];
    const herd = herdOf(state, id);
    let next = state;
    const aged = creaturesOf(state)
      .filter((creature) => creature.id === id && ageOf(creature, day) >= entry.lifespan);
    if (aged.length) {
      const targetUid = creatureNodeOf(next, aged[0])?.uid ?? null;
      next = { ...next, creatures: creaturesOf(next).filter((creature) => !aged.includes(creature)) };
      const dropped = addDrops(next, entry.oldDeath ?? {});
      const food = foodGainOf(dropped.gains);
      next = creatureRecordEntry(dropped.state, id, 'old-death', day, {
        targetUid,
        ...(food ? { foodDelta: food } : {}),
        ...(Object.keys(dropped.gains).length ? { itemGains: dropped.gains } : {}),
      });
      next = syncCreatureNodes(next);
    }
    const remaining = creaturesOf(next).filter((creature) => creature.id === id);
    const grown = remaining.filter((creature) => stageOf(creature, day) !== 'young').length;
    // 养着是要吃的：黎明按当日成体数收一份饲料，真扣到了才记账；
    // 没扣到不写空账，但要在 herd 上记下饥饿日——当天不许取用。
    if (next.clan && entry.feedPer && grown > 0) {
      const due = Math.ceil(grown / entry.feedPer);
      // 人的口粮先留两份：第 2 日刚采到 1 份时不能因为养羊就招不了人。
      const spare = Math.max(0, (next.food ?? 0) - foodReserve);
      const want = Math.min(due, spare);
      // 只从它接受的食物里扣。仓里全是它不吃的东西时 want 看着够、实际扣不到，
      // paid 才是真吃进去的份数——「给了一盘鱼，羊看都不看」不会算喂过。
      const fed = spendFoodOf(next, entry.diet ?? foodOrder, entry.favorite, want);
      let herdNow = herdOf(next, id);
      if (fed.paid > 0) {
        next = creatureRecordEntry(fed.state, id, 'upkeep', day, {
          foodDelta: 0 - fed.paid, feedDue: due, feedPaid: fed.paid, shortfall: due - fed.paid,
        });
        herdNow = herdOf(next, id);
      }
      // 没吃饱的代价不是空账，而是「今天没奶」：状态落在 herd，白天补粮也救不回来。
      herdNow.hungryDay = fed.paid < due ? day : 0;
      herdNow.hungryStreak = fed.paid < due ? (herd.hungryStreak ?? 0) + 1 : 0;
      // 吃到最爱记在这一天的 herd 上；没吃饱时加成不算，speciesStatus 会一并关掉。
      if (fed.favorite) herdNow.favoredDay = day;
      next = { ...next, herds: { ...next.herds, [id]: herdRecord(herdNow) } };
    }
    // 病与死：持续生病 3 日未治愈则病逝（保留最后一对火种不至于直接灭绝）；饥饿或过度拥挤会触发个体生病。
    const sameSpeciesBeforeSick = creaturesOf(next).filter((creature) => creature.id === id);
    const sickDead = sameSpeciesBeforeSick.length > 2
      ? sameSpeciesBeforeSick.filter((creature) => creature.sickSince > 0 && day - creature.sickSince >= 3).slice(0, sameSpeciesBeforeSick.length - 2)
      : [];
    if (sickDead.length) {
      const targetUid = creatureNodeOf(next, sickDead[0])?.uid ?? null;
      next = { ...next, creatures: creaturesOf(next).filter((creature) => !sickDead.includes(creature)) };
      const dropped = addDrops(next, entry.oldDeath ?? {});
      const food = foodGainOf(dropped.gains);
      next = creatureRecordEntry(dropped.state, id, 'sick-death', day, {
        targetUid,
        ...(food ? { foodDelta: food } : {}),
        ...(Object.keys(dropped.gains).length ? { itemGains: dropped.gains } : {}),
      });
      next = syncCreatureNodes(next);
    }
    const afterSick = creaturesOf(next).filter((creature) => creature.id === id);
    const overcrowded = afterSick.length > (entry.breed?.max ?? 6);
    const hasHedgehog = creaturesOf(next).some((c) => c.id === 'hedgehog' && !c.sickSince);
    const hasOwl = creaturesOf(next).some((c) => c.id === 'owl' && !c.sickSince);
    const highHumidity = (next.ecology?.humidity ?? 0) >= 3;
    const hungryThreshold = (hasHedgehog || hasOwl ? 4 : 3) + (highHumidity ? 1 : 0);
    const starvedConsecutive = (herdOf(next, id).hungryStreak ?? 0) >= hungryThreshold;
    if ((overcrowded || starvedConsecutive) && afterSick.some((c) => !c.sickSince && stageOf(c, day) !== 'young')) {
      let infected = false;
      next = syncCreatureNodes({
        ...next,
        creatures: creaturesOf(next).map((c) => {
          if (!infected && c.id === id && !c.sickSince && stageOf(c, day) !== 'young') {
            infected = true;
            return { ...c, sickSince: day };
          }
          return c;
        }),
      });
    }
    const currentAfterSick = creaturesOf(next).filter((creature) => creature.id === id);
    const breedGrown = currentAfterSick.filter((creature) => stageOf(creature, day) !== 'young').length;
    if (breedGrown >= entry.breed.min && currentAfterSick.length < entry.breed.max
      && day - herd.lastBredDay >= entry.breed.every) {
      next = syncCreatureNodes({
        ...next,
        creatures: [...creaturesOf(next).slice(0, creatureLimit - 1), { id, bornDay: day }],
        // 用结算后的 herd 写入：饲料/加成/饥饿标记不能被同日的出生记录盖掉。
        herds: { ...next.herds, [id]: herdRecord({ ...herdOf(next, id), lastBredDay: day }) },
      });
      next = creatureRecordEntry(next, id, 'birth', day, {});
    }
    return next;
  }

  function findCreatureIndex(list, idOrUid) {
    if (typeof idOrUid === 'number') {
      const byUid = list.findIndex((c) => c.uid === idOrUid);
      if (byUid >= 0) return byUid;
    }
    if (typeof idOrUid === 'string') return list.findIndex((c) => c.id === idOrUid);
    return -1;
  }

  function petCreature(state, idOrUid, day = settledDay(state)) {
    const list = creaturesOf(state);
    const idx = findCreatureIndex(list, idOrUid);
    if (idx < 0) return null;
    const target = list[idx];
    if (target.lastPetDay === day) return null;
    const entry = speciesTable[target.id];
    const growth = entry?.behavior?.growth ?? { tameMax: 100, petXp: 15 };
    const nextTame = Math.min(growth.tameMax, (target.tame ?? 0) + growth.petXp);
    const updated = { ...target, tame: nextTame, lastPetDay: day };
    const next = syncCreatureNodes({
      ...state,
      creatures: list.map((c, i) => (i === idx ? updated : c)),
    });
    return { state: next, creature: updated, tame: nextTame, bubble: 'heart' };
  }

  function handFeedCreature(state, idOrUid, day = settledDay(state), itemId = null) {
    const list = creaturesOf(state);
    const idx = findCreatureIndex(list, idOrUid);
    if (idx < 0) return null;
    const target = list[idx];
    const entry = speciesTable[target.id];
    if (!entry) return null;
    const diet = entry.diet ?? foodOrder;
    const useDiet = itemId && diet.includes(itemId)
      ? [itemId]
      : (state?.items?.[entry.favorite] ?? 0) > 0
      ? [entry.favorite]
      : diet;
    const fed = spendFoodOf(state, useDiet, entry.favorite, 1);
    if (!fed.paid) return null;
    const growth = entry.behavior?.growth ?? { tameMax: 100, feedXp: 25 };
    const xp = fed.favorite ? growth.feedXp : Math.max(10, Math.round(growth.feedXp * 0.5));
    const nextTame = Math.min(growth.tameMax, (target.tame ?? 0) + xp);
    const cured = !!target.sickSince;
    const morphed = !!target.morphed || (fed.favorite && nextTame >= 80);
    const updated = {
      ...target,
      tame: nextTame,
      lastFeedDay: day,
      sickSince: 0,
      ...(morphed ? { morphed: true } : {}),
    };
    const next = syncCreatureNodes({
      ...fed.state,
      creatures: list.map((c, i) => (i === idx ? updated : c)),
    });
    return { state: next, creature: updated, tame: nextTame, favorite: fed.favorite, cured, morphed };
  }

  const discoverySpecs = Object.freeze({
    'predation-balance': { name: '清弱稳态', detail: '捕食者清理了病弱或过剩小兽，稳住岛上生态' },
    'nutrient-mushroom': { name: '腐殖生菌', detail: '分解者把岛上养分化作了可采食与治病的菌菇' },
    'wild-seeding': { name: '林野自生', detail: '肥沃沃土上的生灵开始自行播下树苗与果丛' },
    'creature-building': { name: '巧兽筑舍', detail: '生灵利用富余木料自主搭起了营地辅助设施' },
  });

  function unlockDiscovery(state, id) {
    if (!discoverySpecs[id]) return state;
    const prev = Array.isArray(state?.discoveries) ? state.discoveries : [];
    if (prev.includes(id)) return state;
    return { ...state, discoveries: [...prev, id] };
  }

  function cardTags(id) {
    const sp = speciesTable[id];
    if (sp) {
      const tags = [...(sp.needs ?? [])];
      if (sp.behavior?.trophic?.role === 'predator') tags.push('捕食老弱');
      else if (sp.behavior?.trophic?.role === 'scavenger') tags.push('分解除虫');
      else tags.push('草食产材');
      if (sp.behavior?.builder?.canBuild) tags.push('自主筑舍');
      return tags.slice(0, 3);
    }
    const card = cards[id];
    if (!card) return [];
    if (id === 'berry') return ['产浆果', '喂食/治病'];
    if (id === 'sapling') return ['林木庇荫', '产材'];
    if (card.kind === 'land') return ['拓土扩岛', '自带物产'];
    if (card.kind === 'building') return ['营地设施'];
    if (card.kind === 'person') return ['岛民帮手'];
    return [];
  }

  function recommendOffer(state, offerIds = state?.offer ?? []) {
    if (!Array.isArray(offerIds) || !offerIds.length) return null;
    const list = creaturesOf(state);
    const eco = ecologyStatus(state);
    const hasSick = list.some((c) => c.sickSince > 0);
    const hasDecomposer = state?.clan === 'fungi' || list.some((c) => speciesTable[c.id]?.behavior?.trophic?.role === 'scavenger');
    const hasShoal = entries(state?.lands).some((l) => l.id === 'shoal');
    const hasWetland = list.some((c) => c.id === 'frog' || c.id === 'egret');
    const preyExcess = list.filter((c) => c.id === 'pheasant').length >= 3 || list.filter((c) => c.id === 'hedgehog').length >= 3;
    const hasFox = list.some((c) => c.id === 'fox');
    const pickMatch = (ids, reason) => {
      const found = ids.find((id) => offerIds.includes(id));
      return found ? { id: found, badge: '造物契合', reason } : null;
    };
    if ((hasSick || eco.nutrients >= 2) && !hasDecomposer) {
      const m = pickMatch(['beetle', 'hedgehog', 'berry'], '岛上养分堆积，可分解出菌菇替生灵治病');
      if (m) return m;
    }
    if ((hasShoal || eco.humidity === 0) && !hasWetland) {
      const m = pickMatch(['beaver', 'frog', 'egret'], '水岸已开，正缺润土蓄水的湿地伙伴');
      if (m) return m;
    }
    if (preyExcess && !hasFox) {
      const m = pickMatch(['fox', 'owl'], '岛上小兽已成群，可引入捕食者维持生态平衡');
      if (m) return m;
    }
    if ((state?.food ?? 0) <= 2) {
      const m = pickMatch(['bee', 'berry', 'marten', 'pheasant'], '存粮偏紧，可酿蜜或加快浆果产出稳住口粮');
      if (m) return m;
    }
    if ((state?.items?.wood ?? 0) >= 4 && !eco.constructions.some((c) => c.id === 'camp-stash')) {
      const m = pickMatch(['beaver', 'marten'], '木料富余，它能自主搭出木坝或囤果架');
      if (m) return m;
    }
    const seen = new Set(entries(state?.knownCreatures));
    const unseen = offerIds.find((id) => isSpecies(id) && !seen.has(id));
    if (unseen) return { id: unseen, badge: '造物契合', reason: '岛上尚未迎来的新伙伴，可拓宽当前生态链' };
    return null;
  }

  const creatureBuildSpecs = Object.freeze({
    'camp-stash': { name: '果狸囤果架', woodCost: 1 },
    'compost-mound': { name: '刺猬堆肥丘', woodCost: 1 },
    'river-dam': { name: '河狸木坝', woodCost: 2 },
    'bee-hive': { name: '林间蜂箱', woodCost: 1 },
  });

  function ecologyStatus(state) {
    const eco = state?.ecology;
    return {
      fertility: unsigned(eco?.fertility) ? Math.min(10, eco.fertility) : 0,
      humidity: unsigned(eco?.humidity) ? Math.min(10, eco.humidity) : 0,
      nutrients: unsigned(eco?.nutrients) ? Math.min(20, eco.nutrients) : 0,
      constructions: Array.isArray(eco?.constructions) ? eco.constructions : [],
    };
  }

  function withEcology(state, patch) {
    const cur = ecologyStatus(state);
    return { ...state, ecology: { ...cur, ...patch } };
  }

  function ecologyDayStep(state, day) {
    let next = state;
    const list = creaturesOf(next);
    if (!list.length && !next.ecology) return next;
    let eco = ecologyStatus(next);
    let ecoChanged = false;

    // 1. 老死/病逝当日返还养分
    const deathsToday = (next.journal ?? []).filter((j) => j.day === day && (j.kind === 'old-death' || j.kind === 'sick-death')).length;
    if (deathsToday > 0) {
      eco = { ...eco, nutrients: Math.min(20, eco.nutrients + deathsToday) };
      ecoChanged = true;
    }

    // 2. 隐形生态链：捕食者清理多余(>2)且病弱/年老猎物
    for (const id of speciesIds) {
      const sp = speciesTable[id];
      const preyIds = sp?.behavior?.trophic?.prey;
      if (sp?.behavior?.trophic?.role !== 'predator' || !Array.isArray(preyIds)) continue;
      const preds = creaturesOf(next).filter((c) => c.id === id && !c.sickSince);
      if (!preds.length) continue;
      for (const preyId of preyIds) {
        const preys = creaturesOf(next).filter((c) => c.id === preyId);
        if (preys.length <= 2) continue;
        const target = [...preys].sort((a, b) => (b.sickSince ? 1 : 0) - (a.sickSince ? 1 : 0) || a.bornDay - b.bornDay)[0];
        const targetUid = creatureNodeOf(next, target)?.uid ?? null;
        next = syncCreatureNodes({
          ...next,
          creatures: creaturesOf(next).filter((c) => c !== target),
        });
        eco = { ...eco, nutrients: Math.min(20, eco.nutrients + 1) };
        ecoChanged = true;
        next = creatureRecordEntry(next, id, 'predation', day, { targetUid });
        next = unlockDiscovery(next, 'predation-balance');
        break;
      }
    }

    // 3. 生物自主建造的辅助设施每日生效
    if (eco.constructions.some((c) => c.id === 'compost-mound')) {
      eco = { ...eco, nutrients: Math.min(20, eco.nutrients + 1) };
      ecoChanged = true;
    }
    if (eco.constructions.some((c) => c.id === 'camp-stash')) {
      const res = addDrops(next, { berry: 1 });
      next = res.state;
    }
    if (eco.constructions.some((c) => c.id === 'river-dam')) {
      eco = { ...eco, humidity: Math.min(10, eco.humidity + 1) };
      ecoChanged = true;
    }
    if (eco.constructions.some((c) => c.id === 'bee-hive')) {
      const res = addDrops(next, { honey: 1 });
      next = res.state;
    }

    // 4. 分解闭环：养分 >= 2 且有分解者或菌灵时自动产出 1 份菌菇
    const hasDecomposer = next.clan === 'fungi' || creaturesOf(next).some((c) => speciesTable[c.id]?.behavior?.trophic?.role === 'scavenger');
    if (eco.nutrients >= 2 && hasDecomposer) {
      const res = addDrops(next, { mushroom: 1 });
      if ((res.gains.mushroom ?? 0) > 0) {
        next = res.state;
        eco = { ...eco, nutrients: eco.nutrients - 2 };
        ecoChanged = true;
        next = unlockDiscovery(next, 'nutrient-mushroom');
      }
    }

    // 5. 每 3 日环境改造（土地肥沃度/湿度提升、自然播苗/散种）
    if (day % 3 === 0) {
      const healthyAdult = (sid) => creaturesOf(next).some((c) => c.id === sid && !c.sickSince && stageOf(c, day) !== 'young');
      const morphedSoil = creaturesOf(next).some((c) => (c.id === 'ibex' || c.id === 'deer') && !c.sickSince && c.morphed);
      if (healthyAdult('ibex') || healthyAdult('deer')) {
        eco = { ...eco, fertility: Math.min(10, eco.fertility + (morphedSoil ? 2 : 1)) };
        ecoChanged = true;
      }
      if (healthyAdult('beetle')) {
        eco = { ...eco, fertility: Math.min(10, eco.fertility + 2), nutrients: Math.min(20, eco.nutrients + 1) };
        ecoChanged = true;
      }
      if (healthyAdult('egret') || healthyAdult('frog') || healthyAdult('beaver')) {
        eco = { ...eco, humidity: Math.min(10, eco.humidity + 1) };
        ecoChanged = true;
      }
      if (eco.humidity >= 2) {
        const res = addDrops(next, { mushroom: 1 });
        next = res.state;
      }
      const freeSpot = (id, pts) => {
        const patches = island.patches(next.lands);
        const occupied = occupiedSites(next);
        return pts.find((pt) => !terrainIssue(patches, occupied, placementSite(id, pt)));
      };
      if (healthyAdult('deer') && eco.fertility >= 2 && entries(next.nodes).filter((n) => n.id === 'sapling').length < 2) {
        const spot = freeSpot('sapling', [{ x: 485, y: 275 }, { x: 520, y: 255 }, { x: 550, y: 310 }, { x: 510, y: 325 }]);
        if (spot) {
          const uid = next.nextUid ?? 1;
          next = {
            ...next,
            nextUid: uid + 1,
            nodes: [...entries(next.nodes), { uid, id: 'sapling', x: spot.x, y: spot.y, population: 1, level: 1 }],
          };
          next = creatureRecordEntry(next, 'deer', 'terraform', day, { targetUid: uid });
          next = unlockDiscovery(next, 'wild-seeding');
        }
      }
      if (healthyAdult('pheasant') && eco.fertility >= 2 && entries(next.nodes).filter((n) => n.id === 'berry').length < 1) {
        const spot = freeSpot('berry', [{ x: 500, y: 295 }, { x: 535, y: 285 }, { x: 475, y: 305 }]);
        if (spot) {
          const uid = next.nextUid ?? 1;
          next = {
            ...next,
            nextUid: uid + 1,
            nodes: [...entries(next.nodes), { uid, id: 'berry', x: spot.x, y: spot.y, population: 1, level: 1, fruitReadyDay: day + 2 }],
          };
          next = creatureRecordEntry(next, 'pheasant', 'terraform', day, { targetUid: uid });
          next = unlockDiscovery(next, 'wild-seeding');
        }
      }
    }

    // 6. 生物自主建造（果狸/刺猬等 builder 生物在木料富余时搭建营地辅助设施）
    if (day % 3 === 1) {
      for (const id of speciesIds) {
        const sp = speciesTable[id];
        const buildId = sp?.behavior?.builder?.canBuild ? sp.behavior.builder.builds : null;
        const spec = buildId ? creatureBuildSpecs[buildId] : null;
        if (!spec || eco.constructions.some((c) => c.id === buildId)) continue;
        const builders = creaturesOf(next).filter((c) => c.id === id && !c.sickSince && stageOf(c, day) !== 'young');
        if (!builders.length) continue;
        const ready = builders.some((c) => (c.tame ?? 0) >= 20) || builders.length >= 2;
        if (!ready || (next.items?.wood ?? 0) < spec.woodCost + 1) continue;
        next = spendStock(next, 'wood', spec.woodCost);
        eco = { ...eco, constructions: [...eco.constructions, { id: buildId, name: spec.name, by: id, day }] };
        ecoChanged = true;
        next = creatureRecordEntry(next, id, 'creature-build', day, {});
        next = unlockDiscovery(next, 'creature-building');
      }
    }

    return ecoChanged ? withEcology(next, eco) : next;
  }

  // 生物结算只走这里：一次把水位线推到 day，多日离线与逐日在线必须得到同一个
  // 结果，所以内部按日循环，而不是「跳几天就乘几」。
  function creatureDayStep(state, day) {
    const stepped = speciesIds.reduce((next, id) => speciesDayStep(next, id, day), state);
    return ecologyDayStep(stepped, day);
  }

  function advanceCreatures(state, day = settledDay(state)) {
    if (!unsigned(day)) return state;
    const from = unsigned(state?.creatureDay) ? state.creatureDay : Math.min(day, 1);
    if (day <= from) return state;
    let next = state;
    for (let date = from + 1; date <= day; date += 1) next = creatureDayStep(next, date);
    return syncCreatureNodes({ ...next, creatureDay: day });
  }
  // 羊群是 S2 就有的入口，界面还在用它，名字先留着；实现已归到物种通用路径。
  const flockStatus = (state, day = settledDay(state)) => speciesStatus(state, 'ibex', day);
  const shearFlock = (state, day) => gatherSpecies(state, 'ibex', 'shear', day);
  const milkFlock = (state, day) => gatherSpecies(state, 'ibex', 'milk', day);
  const butcherFlock = (state, day) => butcherSpecies(state, 'ibex', day);
  // 图鉴是「见过才记」的册子。羊群与岩羊开局卡指向同一个物种 ibex，若各出一条，
  // 图鉴里会并排两行数量与产出完全相同的羊；这里只留「草甸羊群」，把岩羊作为别名。
  const flockAlias = '岩羊';
  function creatureCatalog() {
    const catalog = [{
      id: 'flock', name: '草甸羊群', alias: flockAlias, kind: 'animal', description: speciesTable.ibex.description,
      source: '开局常驻', route: null, flock: true, speciesId: 'ibex',
    }];
    Object.entries(cards).forEach(([id, info]) => {
      if (info.isLeaderCard || !['animal', 'person'].includes(info.kind)) return;
      const clanId = Object.keys(clans).find((key) => clans[key].starter === id);
      // 动物有物种表就用表里的文案：产出、寿命、上限都从同一处读。
      const entry = speciesOf(id);
      // 已被羊群条目代表的物种不再单独生成，否则同一群动物在册子里出现两次。
      if (entry && catalog.some((row) => row.speciesId === entry.id)) return;
      catalog.push({
        id, name: info.name, kind: info.kind, description: entry?.description ?? info.description,
        source: clanId ? `${clans[clanId].name}开局` : '生灵上门',
        flock: false, speciesId: entry ? id : null,
      });
    });
    return catalog;
  }
  const codexIds = () => new Set(creatureCatalog().map(({ id }) => id));
  // 物种 id 到图鉴条目 id 的对应：ibex 的个体都记在「草甸羊群」名下。
  const codexIdOfSpecies = (id) => creatureCatalog().find((row) => row.speciesId === id)?.id ?? id;
  // 「见过」= 显式记录 ∪ 岛上已有个体 ∪ 手牌或节点里有这张卡。
  // 后者让放牌、遭遇这类动作不必依赖写盘顺序，读档缺字段时也能补齐。
  function seenCreatures(state) {
    const valid = codexIds();
    const seen = new Set();
    const add = (id) => { if (valid.has(id)) seen.add(id); };
    for (const id of entries(state?.knownCreatures)) add(id);
    add('flock');
    if (state?.clan && isClan(state.clan)) add(clans[state.clan].starter);
    for (const row of [...entries(state?.hand), ...entries(state?.nodes)]) {
      if (row?.id && ['animal', 'person'].includes(cards[row.id]?.kind)) add(row.id);
    }
    for (const id of speciesIds) {
      if (speciesOf(id) && entries(state?.creatures).some((one) => one.id === id)) add(codexIdOfSpecies(id));
    }
    return seen;
  }
  function codexEntries(state) {
    const seen = seenCreatures(state);
    return creatureCatalog().map((entry) => ({ ...entry, known: seen.has(entry.id) }));
  }
  // 记录见闻：只收图鉴里真实存在的条目 id，越界值一律丢弃。
  function markSeen(state, ids) {
    const valid = codexIds();
    const next = [...new Set([...entries(state?.knownCreatures), ...entries(ids).filter((id) => valid.has(id))])];
    return next.length === entries(state?.knownCreatures).length ? state : { ...state, knownCreatures: next };
  }

  // —— 逐步解锁 ——
  // 每个系统都有「该露出的那一刻」：入口晚点出现，出现时讲一句为什么。
  // 显隐一律由存档状态推出来，读档即恢复；`unlocks` 只记「这句提示讲过了」，不驱动显隐。
  const trackOrder = ['clan', 'place', 'ritual', 'storage', 'tech', 'species', 'codex', 'expedition'];
  const trackSpec = {
    clan: { name: '同行者', hint: '三封来信里选一位，这座岛才算有主人。' },
    place: { name: '落脚', hint: '按住手牌拖到空地松手，岛就开始长东西。' },
    ritual: { name: '晨祭', hint: '祭坛每天给一次赐物，三选一。今天的先领了。' },
    storage: { name: '仓储', hint: '右上角能看木、食、石各剩多少空位。' },
    tech: { name: '族群科技', hint: '点领队头像，能看到这一族擅长研究什么。' },
    species: { name: '生灵', hint: '岛上的生灵能取用，也能宰杀。先点一只看看。' },
    codex: { name: '图鉴', hint: '见过一种就记一种；没见过的，先留白。' },
    expedition: { name: '雾域', hint: '雾散处可以踏勘，换来新通路与产出。' },
  };
  const trackGate = {
    clan: (state) => Boolean(state?.clan),
    place: (state) => entries(state?.nodes).length > 0,
    // 先晨议、后晨祭：第 2 日或晨议过后才亮出祭坛。第 1 日手上有牌，不需要它。
    ritual: (state, day) => Boolean(state?.clan)
      && (unsigned(state?.councilDay) && state.councilDay >= 1 || day >= 2),
    // 放下第一张牌之前不必看库存；真有存量了也照常露出。
    storage: (state) => entries(state?.nodes).length > 0
      && (entries(state.nodes).some(({ id }) => id === 'granary')
        || ['material', 'food', 'fiber'].some((key) => categoryStock(state)[key] > 0)),
    tech: (state, day) => Boolean(state?.clan)
      && (Boolean(state?.shelter) || entries(state?.researchedTech).length > 0 || day >= 3),
    species: (state) => entries(state?.nodes).some(({ id }) => isSpecies(id))
      || entries(state?.creatureNodes).length > 0,
    codex: (state) => entries(state?.nodes).length > 0 && seenCreatures(state).size > 0,
    expedition: (state) => entries(state?.lands).some((land) => isMist(land.id) && land.phase === 'joined'),
  };
  // 有序的轨道表：每一项都带「开没开」，UI 只读这个，不再各自写条件。
  function unlockState(state, day = settledDay(state)) {
    return trackOrder.map((id) => ({
      id, ...trackSpec[id], open: Boolean(trackGate[id]?.(state, day)),
    }));
  }
  // 开了但还没讲过的——一次讲一条，讲完写进存档。
  // 「选同行者」「落脚」两件事由引导条在开局讲，不重复播报。
  const silentTracks = new Set(['clan', 'place']);
  function pendingUnlocks(state, day = settledDay(state)) {
    if (!state?.clan) return [];
    const told = entries(state.unlocks);
    return unlockState(state, day)
      .filter((track) => track.open && !told.includes(track.id) && !silentTracks.has(track.id));
  }
  function ackUnlock(state, id) {
    if (!trackSpec[id] || entries(state?.unlocks).includes(id)) return state;
    return { ...state, unlocks: [...entries(state.unlocks), id] };
  }
  const unlockOpen = (state, id, day = settledDay(state)) =>
    Boolean(trackGate[id]?.(state, day));

  // Player-facing altar loop: the morning ritual is the only pack source.
  const canRitual = (state) => canDraw(state);
  const drawRitual = (state) => draw(state, { ritual: true });
  // Animals come to the island on their own. There is no expedition chore: the
  // proposal shows up in the council and the clan decides what to do with it.
  const encounterRoll = (state, day) => day === 2 || randomWord(state.seed, day, 0x3ab1c07d) % 100 < 55;
  const encounterAnimals = () => Object.keys(cards).filter((id) => cards[id].kind === 'animal');

  function encounterCouncil(state) {
    const today = settledDay(state);
    if (!state?.clan || today < 2) return null;
    const decided = entries(state.encounterDays);
    let day = 0;
    // A visitor that goes unanswered keeps waiting a few days before wandering
    // off, so opening the council late never silently drops the encounter.
    for (let date = today; date >= Math.max(2, today - 2); date -= 1) {
      if (encounterRoll(state, date) && !decided.includes(date)) { day = date; break; }
    }
    if (!day) return null;
    const owned = new Set([...entries(state.hand), ...entries(state.nodes)].map(({ id }) => id));
    const fresh = encounterAnimals().filter((id) => !owned.has(id));
    const pool = fresh.length ? fresh : encounterAnimals();
    const animal = pool[randomWord(state.seed, day, 0x6d2f84b1) % pool.length];
    return {
      id: `encounter-${day}`, kind: 'encounter', day, animal, actorUid: leadUid,
      options: [{ id: 'welcome', cost: 0 }, { id: 'release', cost: 0 }],
    };
  }

  function morningCouncil(state) {
    const day = settledDay(state);
    if (!state?.clan || !unsigned(state.councilDay) || state.councilDay >= day) return null;
    const actorUid = readyResidents(state)[(day - 1) % Math.max(1, readyResidents(state).length)] ?? leadUid;
    return {
      id: `morning-${day}`, kind: 'morning', day, actorUid,
      options: morningCouncilOptions.map((option) => ({ ...option })),
    };
  }

  function eventCouncil(state) {
    const day = settledDay(state);
    if (!state?.clan || !weatherEffect(state, day) || entries(state.eventCouncilDays).includes(day)) return null;
    return {
      id: `weather-${day}`, kind: 'weather', day, actorUid: leadUid,
      options: weatherCouncilOptions.map((option) => ({ ...option })),
    };
  }

  const assembleCouncil = (state) => [morningCouncil(state), encounterCouncil(state), eventCouncil(state)].filter(Boolean);

  function decideAssembly(state, proposalId, optionId) {
    const proposal = assembleCouncil(state).find((entry) => entry.id === proposalId);
    if (!proposal || !proposal.options.some((option) => option.id === optionId)) return null;
    const day = proposal.day;
    const actorUid = proposal.actorUid;
    const entry = {
      id: state.nextActivityId, at: state.elapsedMs, kind: 'decision', actorUid,
      targetId: null, targetUid: null, x: state.leader?.x ?? 0, y: state.leader?.y ?? 0,
      proposalId, proposalKind: proposal.kind, optionId, woodDelta: 0, foodDelta: 0, stoneDelta: 0,
    };
    let next = { ...state, nextActivityId: state.nextActivityId + 1 };
    if (proposal.kind === 'morning') {
      const option = proposal.options.find(({ id }) => id === optionId);
      next = { ...next, councilDay: day, ritualPolicy: { day, focus: option.focus },
        council: state.council?.kind === 'morning' ? null : state.council };
      if (option.focus === 'rest') {
        const gained = acceptStock(next, 'wood', 1);
        next = addStock(next, 'wood', gained);
        entry.woodDelta = gained;
      }
    } else if (proposal.kind === 'encounter') {
      // Both answers are a sighting the clan has now recorded, so either one
      // moves the clan closer to reading the mist.
      next = markSeen({ ...next, encounterDays: [...entries(state.encounterDays), day].slice(-14),
        visits: (next.visits ?? 0) + 1 }, [proposal.animal]);
      entry.targetId = proposal.animal;
      if (optionId === 'welcome' && isCard(proposal.animal) && validUid(next.nextUid)) {
        next = { ...next, hand: [...next.hand, { uid: next.nextUid, id: proposal.animal, free: false }],
          nextUid: next.nextUid + 1 };
      } else if (optionId === 'release') {
        const gained = acceptStock(next, 'food', 1);
        next = addStock(next, 'food', gained);
        entry.foodDelta = gained;
      }
    } else {
      next = { ...next, eventCouncilDays: [...entries(state.eventCouncilDays), day].slice(-14) };
      if (optionId === 'accept') {
        const gained = acceptStock(next, 'food', 1);
        next = addStock(next, 'food', gained);
        entry.foodDelta = gained;
      }
    }
    return { ...next, journal: [...next.journal, entry].slice(-journalLimit) };
  }

  const mistRegion = (state, uid) => state?.lands.find((land) => land.uid === uid && isMist(land.id));
  const mistProfession = (option) => option?.career ?? (option?.travel === 'portal' || option?.id === 'truce'
    || option?.id?.endsWith('-light') ? 'smith' : 'warrior');
  const experienceKind = (kind, option) => kind === 'mist-survey' ? 'survey'
    : kind === 'mist-work' ? mistProfession(option) === 'smith' ? 'craft' : 'survey' : kind;

  function updateMist(state, region, change) {
    return { ...state, lands: state.lands.map((land) => land.uid === region.uid ? { ...land, ...change } : land) };
  }

  function enqueueMist(state, region, kind, option = mistOption(region)) {
    const actorUid = workActor(state, region.uid, kind === 'mist-survey' ? 'warrior' : mistProfession(option));
    if (actorUid === null) return state;
    const { near } = island.mistPoints(region);
    return enqueue(state, [{
      kind, site: { ...near, uid: region.uid, id: region.id }, at: state.elapsedMs,
      actorUid, urgent: true,
    }]);
  }

  function mistReceipt(state, region, kind, deltas = {}, fields = {}) {
    const { marker } = island.mistPoints(region);
    return appendJournal({ ...state, nextActivityId: state.nextActivityId + 1 }, {
      id: state.nextActivityId, at: state.elapsedMs, kind, actorUid: leadUid,
      targetUid: region.uid, targetId: region.id, ...marker,
      woodDelta: deltas.wood ?? 0, foodDelta: deltas.food ?? 0, stoneDelta: deltas.stone ?? 0, ...fields,
    });
  }

  function decideMist(state, uid, choice) {
    const region = mistRegion(state, uid);
    if (region?.phase !== 'ready' || !validUid(state.nextActivityId) || !readyResidents(state).length) return null;
    const option = mistConfig[region.id].options.find(({ id }) => id === choice);
    if (!option || missingResources(state, option.costs) || !validUid(state.nextActivityId + 1)) return null;
    let paid = state;
    const deltas = {};
    for (const resource of storageResources) {
      const cost = option.costs[resource];
      paid = spendStock(paid, resource, cost);
      deltas[resource] = 0 - cost;
    }
    const working = updateMist(paid, region, { phase: 'working', choice });
    const scheduled = enqueueMist(mistReceipt(working, region, 'mist-decision', deltas, { choice }), { ...region, choice }, 'mist-work', option);
    return option.costs.food ? queueCampfireForage(scheduled) : scheduled;
  }

  function solveMist(state, uid, answer) {
    const region = mistRegion(state, uid);
    const option = mistOption(region);
    if (region?.phase !== 'puzzle' || !option?.puzzle || option.puzzle.answer !== answer || !validUid(state.nextActivityId)) return null;
    if (option.battle) {
      const battle = battleRules.create(residentGrowth(state, leadUid));
      return mistReceipt(updateMist(state, region, { phase: 'battle', battle }), region, 'mist-puzzle', {}, { choice: option.id });
    }
    return mistReceipt(updateMist(state, region, { phase: 'joined' }), region, 'mist-joined', {}, { choice: option.id });
  }

  function actMistBattle(state, uid, action) {
    const region = mistRegion(state, uid);
    if (region?.phase !== 'battle' || !region.battle || activeExpedition(state)) return null;
    const battle = battleRules.act(region.battle, action);
    if (!battle) return null;
    const joined = battle.status === 'won';
    if (joined && !validUid(state.nextActivityId)) return null;
    const next = updateMist(state, region, { battle, phase: joined ? 'joined' : 'battle' });
    return joined ? mistReceipt(next, region, 'mist-joined', {}, { choice: region.choice }) : next;
  }

  const expeditionResult = (state, reason) => reason ? { ok: false, state, reason } : { ok: true, state };
  function expeditionGate(region) {
    if (!region) return false;
    if (region.id === 'mist-bell') return ['battle', 'joined'].includes(region.phase) && mistOption(region)?.battle === true;
    return region.phase === 'joined' && Object.hasOwn(expeditionCatalog, region.id);
  }
  const expeditionAccess = (state, uid) => expeditionGate(mistRegion(state, uid));
  const expeditionGateReason = (region) => region?.id === 'mist-bell'
    ? '这处石环尚未开通。' : '先完成这片雾域的地表处置。';
  const equippedGear = (state, uid) => entries(state?.expeditionGear).find(({ owner }) => owner === uid)?.id;

  function expeditionRoster(state, uid) {
    if (!state?.clan) return [];
    const gate = mistRegion(state, uid);
    const ready = new Set(readyResidents(state));
    return [leadUid, ...state.nodes.filter(({ id }) => cards[id].kind === 'person').map((node) => node.uid)].map((residentUid) => {
      const profile = residentGrowth(state, residentUid);
      const gear = equippedGear(state, residentUid);
      let reason;
      if (onExpedition(state, residentUid)) reason = '正在远征。';
      else if (!expeditionGate(gate)) reason = expeditionGateReason(gate);
      else if (activeExpedition(state)) reason = '已有队伍在远征。';
      else if (!ready.has(residentUid)) reason = '正在与营地居民相识。';
      return {
        uid: residentUid, career: profile.career, rank: profile.rank, trait: profile.trait,
        available: !reason, ...(reason ? { reason } : {}), ...(gear ? { gear } : {}),
      };
    });
  }

  function startExpedition(state, uid, formation) {
    const region = mistRegion(state, uid);
    if (!expeditionGate(region)) return expeditionResult(state, expeditionGateReason(region));
    if (activeExpedition(state)) return expeditionResult(state, '先结束当前远征。');
    if (!Array.isArray(formation) || formation.length < 1 || formation.length > 3) {
      return expeditionResult(state, '请选择一至三位岛民。');
    }
    const roster = new Map(expeditionRoster(state, uid).map((member) => [member.uid, member]));
    const party = [];
    for (const seat of formation) {
      const member = roster.get(seat?.uid);
      if (!member?.available) return expeditionResult(state, member?.reason ?? '队伍里有未入岛的成员。');
      const { career, rank, trait, gear } = member;
      party.push({ uid: member.uid, row: seat.row, slot: seat.slot, career, rank, trait, gear });
    }
    const run = expeditionRules.create(state.seed, uid, party, region.id);
    return run ? expeditionResult(updateMist(state, region, { expedition: run, expeditionPractice: [] }))
      : expeditionResult(state, '队员或阵位重复，或阵位无效。');
  }

  function actExpedition(state, uid, action) {
    const region = mistRegion(state, uid);
    if (!region?.expedition) return expeditionResult(state, '远征尚未开始。');
    if (action?.expectedRevision !== undefined && action.expectedRevision !== region.expedition.revision) {
      return expeditionResult(state, '远征进度已更新，请重新选择行动。');
    }
    const result = expeditionRules.step(region.expedition, action);
    if (!result.ok) return expeditionResult(state, result.reason ?? '这项行动暂不可用。');
    const training = region.expeditionPractice ?? [];
    const deployed = action.type === 'startRaid' && Array.isArray(result.run.raid?.troops)
      ? result.run.raid.troops.filter((troop) => troop.deployed).map(({ uid: memberUid }) => memberUid) : [];
    const practiced = [...new Set([...training, ...deployed])];
    return expeditionResult(updateMist(state, region, { expedition: result.run, expeditionPractice: practiced }));
  }

  function depositExpeditionSupplies(state, supplies) {
    let next = { ...state };
    const deposited = {};
    const remaining = {};
    for (const resource of storageResources) {
      deposited[resource] = acceptStock(next, resource, supplies[resource]);
      remaining[resource] = supplies[resource] - deposited[resource];
      next = addStock(next, resource, deposited[resource]);
    }
    return { next, deposited, remaining };
  }

  function returnExpedition(state, uid) {
    const region = mistRegion(state, uid);
    const run = region?.expedition;
    if (!run) return expeditionResult(state, '这里没有可返航的远征。');
    const replay = Boolean(region.expeditionOutcome?.victory);
    const { expedition, expeditionPractice, ...land } = region;
    const victory = run.status === 'complete';
    const status = victory ? 'complete' : run.status === 'defeated' ? 'defeated' : 'retreated';
    const empty = { wood: 0, food: 0, stone: 0 };
    const supplies = victory && !replay ? run.rewards.supplies : empty;
    const gear = victory && !replay ? run.rewards.gear.filter((id) => !state.expeditionGear.some((entry) => entry.id === id)) : [];
    let { next, deposited, remaining } = depositExpeditionSupplies(state, supplies);
    if (victory && !replay) {
      for (const member of run.party) {
        const growth = residentGrowth(next, member.uid);
        const practiced = (expeditionPractice ?? []).includes(member.uid);
        const work = practiced && member.career === 'smith' ? 'craft' : practiced && run.hasEnemies ? 'hunt' : 'survey';
        const profile = practice(growth, work);
        if (profile !== growth) next = withGrowth(next, member.uid, profile);
      }
    }
    if (victory) {
      land.phase = 'joined';
      delete land.battle;
    }
    if (!replay) land.expeditionOutcome = {
      status, victory, at: state.elapsedMs, hasEnemies: run.hasEnemies, supplies, deposited, remaining, gear,
      ...(victory && expeditionEnding(region.id, run.ending) ? { ending: run.ending } : {}),
    };
    next = {
      ...next,
      lands: next.lands.map((entry) => entry.uid === uid ? land : entry),
      expeditionGear: [...next.expeditionGear, ...gear.map((id) => ({ id, owner: null }))],
    };
    // A local social visit may have been interrupted by its partner leaving. Append it to the visitor's agenda.
    const returning = new Set(run.party.map((member) => member.uid));
    const visits = next.tasks.filter((task) => task.kind === 'social' && !returning.has(task.actorUid) && returning.has(task.targetUid));
    if (visits.length) {
      const tasks = next.tasks.filter((task) => !visits.includes(task));
      for (const visit of visits) {
        const start = tasks.filter((task) => task.actorUid === visit.actorUid)
          .reduce((cursor, task) => Math.max(cursor, task.end + workGap), next.elapsedMs);
        tasks.push({ ...visit, start, end: start + Math.max(1, visit.end - Math.max(next.elapsedMs, visit.start)) });
      }
      next = { ...next, tasks: tasks.sort((first, second) => first.start - second.start || first.id - second.id) };
    }
    next = recoverMistJobs(next);
    if (!replay && validUid(next.nextActivityId)) next = mistReceipt(next, land, 'expedition-return', deposited, { choice: land.choice });
    return expeditionResult(next);
  }

  function claimExpeditionSupplies(state, uid) {
    const region = mistRegion(state, uid);
    const outcome = region?.expeditionOutcome;
    if (!outcome?.victory || !Object.values(outcome.remaining).some(Boolean)) return expeditionResult(state, '没有待领取的补给。');
    const { next, deposited, remaining } = depositExpeditionSupplies(state, outcome.remaining);
    if (!Object.values(deposited).some(Boolean)) return expeditionResult(state, '仓储没有足够余量。');
    const total = Object.fromEntries(storageResources.map((resource) => [resource, outcome.deposited[resource] + deposited[resource]]));
    const updated = updateMist(next, region, { expeditionOutcome: { ...outcome, deposited: total, remaining } });
    return expeditionResult(validUid(updated.nextActivityId)
      ? mistReceipt(updated, region, 'expedition-claim', deposited, { choice: region.choice }) : updated);
  }

  function equipExpeditionGear(state, id, residentUid) {
    const item = entries(state?.expeditionGear).find((gear) => gear.id === id);
    if (!item) return expeditionResult(state, '营地没有这件装备。');
    if (residentUid !== null && !resident(state, residentUid)) return expeditionResult(state, '只能交给已入岛的岛民。');
    if (onExpedition(state, item.owner) || onExpedition(state, residentUid)) return expeditionResult(state, '岛民返航后才能更换装备。');
    if (item.owner === residentUid) return expeditionResult(state, '装备状态已是最新。');
    const expeditionGear = state.expeditionGear.map((entry) => entry.id === id ? { ...entry, owner: residentUid }
      : residentUid !== null && entry.owner === residentUid ? { ...entry, owner: null } : entry);
    return expeditionResult({ ...state, expeditionGear });
  }

  function mistLanding(state, region) {
    if (region.phase !== 'joined' || !mistOption(region)?.travel || onExpedition(state, leadUid)) return null;
    const { near, far } = island.mistPoints(region);
    const destination = island.distance(state.leader, near) <= island.distance(state.leader, far) ? far : near;
    const patches = island.patches(state.lands);
    const tile = patches.find(({ uid }) => uid === region.uid);
    const occupied = occupiedSites(state, leadUid);
    if (state.shelter) occupied.push(placementSite('shelter', state.shelter));
    const offsets = [0, 8, -8, 16, -16, 24, -24, 32, -32];
    for (const dx of offsets) {
      for (const dz of offsets) {
        const candidate = { x: destination.x + dx, y: destination.y + dz * island.cellDepth / island.cellWidth };
        if (tile && island.contains([tile], candidate) && island.distance(candidate, destination) <= 35
          && !terrainIssue(patches, occupied, placementSite('leader', candidate))) return candidate;
      }
    }
    return null;
  }

  function travelMist(state, uid) {
    const region = mistRegion(state, uid);
    const destination = region && mistLanding(state, region);
    if (!destination || !validUid(state.nextActivityId)) return null;
    const moved = move(state, leadUid, destination);
    return moved ? mistReceipt(moved, region, 'mist-travel', {}, { choice: region.choice }) : null;
  }

  function mistTradeInfo(region, source) {
    if (region?.phase !== 'joined') return null;
    const surface = mistOption(region)?.trade;
    if (source === 'surface' || (source === undefined && surface)) {
      return surface ? { trade: surface, source: 'surface' } : null;
    }
    const expedition = expeditionEffect(region)?.trade;
    return expedition && (source === undefined || source === 'expedition') ? { trade: expedition, source: 'expedition' } : null;
  }

  function mistTradeReason(state, region, trade) {
    if (!trade) return '这里尚无交易。';
    if (region.lastTradeDay === settledDay(state)) return '今天已交换过补给。';
    const issue = missingResources(state, trade.costs);
    if (issue) return issue;
    // 容量按类别算，换进换出要合到类别上比，不能拿单个资源去比类别上限。
    const usage = categoryStock(state);
    const shift = { material: 0, food: 0, fiber: 0 };
    for (const resource of storageResources) {
      shift[itemCategory(resource)] += trade.reward[resource] - trade.costs[resource];
    }
    return Object.entries(shift).some(([category, delta]) => usage[category] + delta > storageLimit(state, category))
      ? '仓储余量不够。' : '';
  }

  function tradeMist(state, uid, source) {
    const region = mistRegion(state, uid);
    const info = mistTradeInfo(region, source);
    if (mistTradeReason(state, region, info?.trade) || !validUid(state.nextActivityId)) return null;
    const { trade } = info;
    let next = updateMist(state, region, { lastTradeDay: settledDay(state) });
    const deltas = {};
    for (const resource of storageResources) {
      deltas[resource] = trade.reward[resource] - trade.costs[resource];
      next = addStock(next, resource, trade.reward[resource]);
      next = spendStock(next, resource, trade.costs[resource]);
    }
    return queueCampfireForage(mistReceipt(next, region, 'mist-trade', deltas, {
      choice: region.choice, ...(info.source === 'expedition' ? { tradeSource: info.source } : {}),
    }));
  }

  function mistRegions(state) {
    return entries(state?.lands).filter((land) => isMist(land.id)).map((region) => {
      const option = mistOption(region);
      const canTravel = Boolean(option?.travel && mistLanding(state, region));
      const tradeInfo = mistTradeInfo(region);
      const tradeReason = mistTradeReason(state, region, tradeInfo?.trade);
      const effect = expeditionEffect(region);
      const attitude = region.phase === 'joined' ? (effect?.attitude ?? option?.attitude ?? ({
        ferry: '友善', truce: '中立',
      })[region.choice] ?? mistConfig[region.id].attitude) : mistConfig[region.id].attitude;
      const travelReason = canTravel ? '' : option?.travel && region.phase === 'joined' ? '渡口被占，先腾出岸边。' : '这里尚未开通。';
      return { ...region, attitude, canTravel, travelReason, canTrade: !tradeReason, tradeReason,
        canExpedition: expeditionGate(region), trade: tradeInfo?.trade ?? null, tradeSource: tradeInfo?.source ?? null,
      };
    });
  }

  const placementJob = (state, site) => ({
    kind: placementWork[cards[site.id].kind], site, at: state.elapsedMs,
    actorUid: site.uid === 1 ? leadUid : workActor(state, site.uid), urgent: true,
  });

  function startRoutine(state, starter, greetStarter = false) {
    if (onExpedition(state, leadUid)) return state;
    const at = state.elapsedMs;
    const jobs = greetStarter ? [placementJob(state, starter)] : [];
    const shelter = findShelter(state);
    if (shelter) {
      jobs.push({ kind: 'chop', site: nextChopSite(state), at: at + 7100, founding: true },
        { kind: 'build', site: { ...shelter, id: 'shelter' }, at: at + 15300, founding: true });
    }
    jobs.push({ kind: 'forage', site: workSites.fish, at: at + 109000, founding: true },
      { kind: 'mine', site: workSites.mine, at: at + 119000, founding: true });
    for (const [after, kind] of [[44000, 'inspect'], [98000, placementWork[cards[starter.id].kind]], [133000, 'inspect']]) {
      if (at + after < dayMs) jobs.push({ kind, site: starter, at: at + after });
    }
    if (at + 64000 < dayMs) jobs.push({ kind: 'toilet', site: workSites.toilet, at: at + 64000 });
    if (at + 153000 < dayMs) jobs.push({ kind: 'sleep', site: shelter ? { ...shelter, id: 'shelter' } : state.leader, at: at + 153000 });
    return enqueue({
      ...state, routineStartedAt: at,
      council: state.council ?? scheduleCouncil(state, at, 1),
    }, jobs);
  }

  function dailyAgenda(state, day) {
    const start = (day - 1) * dayMs;
    const people = readyResidents(state);
    if (!people.length) return { ...state, routineDay: day };
    const actor = (slot) => people[(day - 2 + slot) % people.length];
    const animals = state.nodes.filter(({ id }) => cards[id].kind === 'animal');
    const plants = state.nodes.filter(({ id }) => cards[id].kind === 'plant');
    const animal = animals.length ? animals[(day - 2) % animals.length] : null;
    const plant = plants.length ? plants[(day - 2) % plants.length] : null;
    const berry = readyBerry(plants, day);
    const moth = state.nodes.find((node) => node.id === 'settler-moth' && people.includes(node.uid));
    const sleepAt = state.shelter ? { ...state.shelter, id: 'shelter' } : state.leader;
    const jobs = [
      { kind: 'chop', site: nextChopSite(state, resident(state, actor(0))), at: start + 13000, actorUid: actor(0) },
      { kind: 'toilet', site: workSites.toilet, at: start + 41000, actorUid: actor(1) },
      { kind: 'mine', site: workSites.mine, at: start + dailyMineAt, actorUid: actor(1) },
      { kind: 'forage', site: berry ?? workSites.forage, at: start + dailyForageAt, actorUid: actor(2) },
      { kind: 'rest', site: sleepAt, at: start + 120000, actorUid: actor(2) },
      { kind: 'sleep', site: sleepAt, at: start + 152000, actorUid: actor(0) },
    ];
    if (animal) jobs.push({ kind: 'feed', site: animal, at: start + 57000, actorUid: actor(0) });
    if (plant) jobs.push({ kind: 'tend', site: plant, at: start + 71000, actorUid: actor(1) });
    if (moth) jobs.push({ kind: 'patrol', site: workSites.patrol, at: start + dailyPatrolAt, actorUid: moth.uid });
    if (people.length > 1) jobs.push({ kind: 'social', site: resident(state, actor(1)), at: start + 94000, actorUid: actor(0) });
    return enqueue({ ...state, routineDay: day }, jobs.filter(({ at }) => at >= state.elapsedMs));
  }

  function autoDevelop(state) {
    if (!state?.clan || !state.shelter || settledDay(state) < 3) return state;
    const people = readyResidents(state);
    if (!people.length) return state;
    const actorUid = people[0];
    const at = state.elapsedMs + 1500;
    if ((state.toolLevel === 0 || (buildingLevel(state, 'workshop') > 0 && state.toolLevel < 2))
      && state.wood >= (state.toolLevel === 0 ? 3 : 5)
      && !state.tasks.some((t) => t.kind === 'craft')) {
      return enqueue(state, [{ kind: 'craft', site: workSites.craft, at, actorUid, toolTarget: state.toolLevel + 1 }]);
    }
    const wantBuildId = buildingLevel(state, 'workshop') === 0 && state.wood >= 4 ? 'workshop'
      : buildingLevel(state, 'granary') === 0 && state.wood >= 5 ? 'granary' : null;
    if (wantBuildId && !state.tasks.some((t) => t.kind === 'auto-build')) {
      const pool = [...(state.felledTrees ?? []), ...nativeChopSites];
      const buildSite = pool.find((pt) => !placementIssue(state, wantBuildId, pt));
      if (buildSite) {
        return enqueue(state, [{ kind: 'auto-build', site: { x: buildSite.x, y: buildSite.y, id: wantBuildId }, at, actorUid }]);
      }
    }
    if (!state.tasks.some((t) => t.kind === 'auto-upgrade')) {
      const upgradable = state.nodes.find((n) => (n.id === 'workshop' || n.id === 'granary')
        && (n.level ?? 1) < 3 && state.wood >= (upgradePrices[(n.level ?? 1) - 1] ?? 99) + 1);
      if (upgradable) {
        return enqueue(state, [{
          kind: 'auto-upgrade',
          site: { x: upgradable.x, y: upgradable.y, uid: upgradable.uid, id: upgradable.id },
          at,
          actorUid,
          targetLevel: (upgradable.level ?? 1) + 1,
        }]);
      }
    }
    return state;
  }

  function activity(state, elapsedMs = state?.elapsedMs) {
    const away = new Set(expeditionParty(state));
    return (state?.tasks ?? []).filter((task) => task.start <= elapsedMs && elapsedMs < task.end && !expeditionPauses(task, away));
  }

  function nextActivityAt(state) {
    const away = new Set(expeditionParty(state));
    const tasks = (state?.tasks ?? []).filter((task) => !expeditionPauses(task, away));
    const councilAt = state?.council?.at > state?.elapsedMs && !away.has(state.council.actorUid) ? state.council.at : Infinity;
    const fire = state?.nodes.find(({ id }) => id === 'campfire');
    const expires = fire?.fireStage === 'lit' && fire.litUntil > state.elapsedMs ? fire.litUntil : Infinity;
    const at = tasks.reduce((earliest, { end }) => Math.min(earliest, end), Math.min(councilAt, expires));
    return Number.isFinite(at) ? at : null;
  }

  const nameText = (name) => Array.from(name.replace(/[\p{Cc}\p{Cf}]/gu, '').trim()).slice(0, 12).join('');

  function rename(state, uid, name) {
    if (typeof name !== 'string' || !resident(state, uid)) return null;
    const value = nameText(name);
    if ((state.names[uid] ?? '') === value) return null;
    const names = { ...state.names };
    if (value) names[uid] = value;
    else delete names[uid];
    return { ...state, names };
  }

  function scheduleCouncil(state, at, index) {
    const residents = readyResidents(state);
    const last = councilKinds.indexOf(state.council?.kind);
    let kind = councilKinds[(last + 1) % councilKinds.length];
    if (kind === 'tools' && (state.toolLevel > 0 || state.tasks.some((task) => task.kind === 'craft'))) kind = 'lakeside';
    return { at, index, kind, actorUid: residents[(index - 1) % residents.length] ?? leadUid };
  }

  function proposals(state) {
    const meeting = state?.council;
    if (!meeting || meeting.at > state.elapsedMs || onExpedition(state, meeting.actorUid)) return [];
    const { index, kind, actorUid } = meeting;
    return [{ id: `council-${index}`, kind, actorUid, options: councilOptions[kind].map((option) => ({ ...option })) }];
  }

  function proposedJob(state, kind, option) {
    if (option === 'decline') return null;
    if (kind === 'tools') return option === 'gather'
      ? { kind: 'chop', site: nextChopSite(state) }
      : { kind: 'craft', site: workSites.craft };
    if (kind === 'lakeside') return { kind: 'fish', site: workSites.fish };
    return { kind: 'hunt', site: workSites.hunt };
  }

  function decide(state, proposalId, optionId) {
    const [current] = proposals(state);
    if (!current || current.id !== proposalId) return null;
    const option = current.options.find(({ id }) => id === optionId);
    const { actorUid, kind: proposalKind } = current;
    const proposer = resident(state, actorUid);
    if (!option || !proposer || availableWood(state) < option.cost) return null;
    const { x, y } = proposer;
    const at = state.elapsedMs;
    const entry = {
      id: state.nextActivityId, at, kind: 'decision', actorUid, targetId: null, targetUid: null, x, y,
      proposalId, proposalKind, optionId, woodDelta: option.cost ? -option.cost : 0, foodDelta: 0, stoneDelta: 0,
    };
    const job = proposedJob(state, proposalKind, optionId);
    const charged = {
      ...spendStock({ ...state, nextActivityId: state.nextActivityId + 1 }, 'wood', option.cost),
      journal: [...state.journal, entry].slice(-journalLimit),
    };
    const next = job ? enqueue(charged, [{ ...job, at, actorUid, approved: true }]) : charged;
    return { ...next, council: scheduleCouncil(next, at + 38000, state.council.index + 1) };
  }

  function completeTask(state, task) {
    const { id, kind, actorUid, targetUid, targetId, x, y, end: at, targetLevel, careerOrderDay, toolTarget } = task;
    let { shelter, bonds, friendships, toolLevel, nodes, shoreClueDays, felledTrees, nextUid } = state;
    const harvest = kind === 'forage' && targetId === 'berry';
    const fire = fireJobs.has(kind) && nodes.find(({ uid }) => uid === targetUid);
    const day = settledDay(state);
    const tree = harvest && nodes.find(({ uid }) => uid === targetUid);
    const actorGrowth = residentGrowth(state, actorUid);
    const region = mistJobs.has(kind) ? mistRegion(state, targetUid) : null;
    const option = mistOption(region);
    const warriorBonus = kind === 'hunt' && actorGrowth?.career === 'warrior' ? actorGrowth.rank : 0;
    const workFood = kind === 'forage' ? forageYield(state, targetId) + techBonus(state, 'dailyFood')
      : (foodYield[kind] ?? 0) + techBonus(state, 'yield', kind) + warriorBonus;
    const produced = {
      wood: kind === 'chop' ? task.founding ? 1 : 1 + toolLevel : 0,
      food: kind === 'fire-forage' ? Number(unpickedFireFruit(fire))
        : harvest && fruitStage(tree, day) !== 'ripe' ? 0 : workFood,
      stone: kind === 'mine' ? 1 + (actorGrowth?.career === 'smith' ? actorGrowth.rank : 0) : 0,
    };
    const accepted = {
      wood: acceptStock(state, 'wood', produced.wood),
      food: acceptStock(state, 'food', produced.food),
      stone: acceptStock(state, 'stone', produced.stone),
    };
    const storageBlocked = Object.fromEntries(storageResources.filter((resource) => produced[resource] > accepted[resource])
      .map((resource) => [resource, produced[resource] - accepted[resource]]));
    let woodDelta = accepted.wood;
    const { food: foodDelta, stone: stoneDelta } = accepted;
    let familiarity;
    let closeness;
    const result = { fish: 'fish', hunt: 'game', craft: 'tools' }[kind];
    if (kind === 'craft') toolLevel = Math.max(toolLevel, toolTarget ?? 1);
    if (kind === 'patrol' && !shoreClueDays.includes(day)) shoreClueDays = [...shoreClueDays, day].slice(-2);
    if (harvest && foodDelta > 0) nodes = harvestBerry(state, targetUid, day);
    if (kind === 'build' && !shelter && state.wood > 0) {
      shelter = { x, y, kind: homePlan(state).kind };
      woodDelta = -1;
    }
    if (kind === 'shelter-upgrade' && shelter && targetLevel === (shelter.level ?? 1) + 1) {
      shelter = { ...shelter, level: targetLevel };
    }
    if (kind === 'auto-build' && targetId && cards[targetId]?.kind === 'building'
      && buildingLevel({ ...state, nodes }, targetId) === 0) {
      const buildCost = cards[targetId].cost ?? 2;
      if (state.wood >= buildCost && !placementIssue({ ...state, nodes }, targetId, { x, y })) {
        const builderClan = residentClan(state, actorUid, true);
        nodes = [...nodes, { uid: nextUid, id: targetId, x, y, level: 1,
          ...(clanBuildingIds.has(targetId) ? { variant: clanBuildingVariants.has(builderClan) ? builderClan : (state.clan ?? 'human') } : {}) }];
        nextUid += 1;
        woodDelta = -buildCost;
      }
    }
    if (kind === 'auto-upgrade' && targetUid != null && [2, 3].includes(targetLevel)) {
      const targetNode = nodes.find((n) => n.uid === targetUid);
      const upgCost = upgradePrices[targetLevel - 2];
      if (targetNode && (targetNode.level ?? 1) === targetLevel - 1 && upgCost !== undefined && state.wood >= upgCost) {
        nodes = nodes.map((n) => n.uid === targetUid ? { ...n, level: targetLevel } : n);
        woodDelta = -upgCost;
      }
    }
    if (fire) {
      let changed;
      if (kind === 'fire-build' && fire?.fireStage === 'building') changed = { ...fire, fireStage: 'unlit' };
      if ((kind === 'fire-light' && fire?.fireStage === 'unlit')
        || (kind === 'fire-tend' && ['lit', 'out'].includes(fire?.fireStage))) {
        changed = { ...fire, fireStage: 'lit', litUntil: Math.max(at, fire.litUntil ?? 0) + fireBurnMs };
      }
      if (kind === 'fire-forage' && foodDelta > 0) changed = { ...fire, firstForageDone: true };
      if (changed) nodes = nodes.map((node) => node === fire ? changed : node);
    }
    if (kind === 'feed' && cards[targetId]?.kind === 'animal') {
      const previous = bonds.find((bond) => bond.targetUid === targetUid && bond.actorUid === actorUid);
      familiarity = Math.min(5, (previous?.familiarity ?? 0) + 1);
      bonds = [...bonds.filter((bond) => bond !== previous), { targetUid, actorUid, familiarity, lastAt: at }].slice(-bondLimit);
    }
    if ((kind === 'social' || kind === 'greet') && targetUid !== actorUid && resident(state, targetUid)) {
      const first = Math.min(actorUid, targetUid);
      const second = Math.max(actorUid, targetUid);
      const previous = friendships.find((friend) => friend.actorUid === first && friend.targetUid === second);
      closeness = Math.min(8, (previous?.closeness ?? 0) + 1);
      friendships = [...friendships.filter((friend) => friend !== previous),
        { actorUid: first, targetUid: second, closeness, lastAt: at }].slice(-bondLimit);
    }
    const entry = {
      id, at, kind, actorUid, targetId, targetUid, x, y, woodDelta, foodDelta, stoneDelta,
      ...(familiarity ? { familiarity } : {}), ...(closeness ? { closeness } : {}), ...(result ? { result } : {}),
      ...(targetLevel ? { targetLevel } : {}),
      ...(Object.keys(storageBlocked).length ? { storageBlocked } : {}),
    };
    let grown = state;
    if (region?.phase === 'surveying' && kind === 'mist-survey') grown = updateMist(grown, region, { phase: 'ready' });
    if (region?.phase === 'working' && kind === 'mist-work' && option) {
      grown = updateMist(grown, region, { phase: option.puzzle ? 'puzzle' : 'joined' });
      entry.choice = option.id;
    }
    if (actorGrowth) {
      const activityKind = experienceKind(kind, option);
      let progress = practice(actorGrowth, activityKind);
      const experience = progress !== actorGrowth ? workExperience(activityKind, actorGrowth.trait) : null;
      if (experience) {
        const field = `${experience.career}Xp`;
        entry.experience = { career: experience.career, xp: progress[field] - actorGrowth[field] };
      }
      if (careerOrderDay && progress.lastOrderDay < day) progress = { ...progress, lastOrderDay: day };
      if (progress !== actorGrowth) grown = withGrowth(grown, actorUid, progress);
    }
    // 菌灵研究「菌床培育」之后，野外采到的是菌类而不是浆果：这一族的产出
    // 得落在自己的物品上，否则菌类和浆果在仓库里永远是一回事。
    const wildItem = techBonus(state, 'yield', 'wildForage') > 0 ? 'mushroom' : 'berry';
    const harvestedItem = kind === 'fish' ? 'fish' : kind === 'hunt' ? 'game'
      : harvest ? 'berry' : kind === 'forage' ? wildItem : 'berry';
    if (kind === 'chop') {
      const pruned = pruneFelledTrees(felledTrees, day, treeRegrowDaysFor(state));
      const taken = new Set(pruned.map((entry) => entry.id));
      const matched = nativeChopSites
        .filter((site) => !taken.has(site.id))
        .sort((a, b) => Math.hypot(a.x - x, a.y - y) - Math.hypot(b.x - x, b.y - y))[0];
      if (matched) felledTrees = [...pruned, { id: matched.id, x: matched.x, y: matched.y, felledDay: day }];
      else felledTrees = pruned;
    }
    let stocked = { ...grown, shelter, bonds, friendships, toolLevel, nodes, shoreClueDays, felledTrees, nextUid };
    stocked = woodDelta >= 0 ? addStock(stocked, 'wood', woodDelta) : spendStock(stocked, 'wood', -woodDelta);
    stocked = foodDelta >= 0
      ? addStock(stocked, 'food', foodDelta, harvestedItem) : spendStock(stocked, 'food', -foodDelta);
    stocked = addStock(stocked, 'stone', stoneDelta);
    // 额外产出走同一条入库路径：六族专精给主产物品，兽人「循踪狩猎」给生皮。
    // 装不下的部分不入库也不写进日志，免得玩家在仓库里找不到日志说的东西。
    const dropTable = kind === 'forage' ? dailyItemTable(state) : {};
    if (kind === 'hunt') {
      const bonus = techBonus(state, 'yield', 'hide');
      if (bonus) dropTable.hide = (dropTable.hide ?? 0) + bonus;
    }
    const drops = Object.keys(dropTable).length ? addDrops(stocked, dropTable) : { state: stocked, gains: {} };
    const stored = drops.state;
    const gained = drops.gains;
    const completed = appendJournal({
      ...stored,
      tasks: state.tasks.filter((pending) => pending.id !== id),
    }, Object.keys(gained).length ? { ...entry, itemGains: gained } : entry);
    return awardWeatherBonus(completed, day, kind, { x, y });
  }

  function landHints(state, id) {
    return state && cards[id]?.kind === 'land' ? island.landOptions(island.patches(state.lands), id) : [];
  }

  function snapLand(state, id, point) {
    return state && cards[id]?.kind === 'land' ? island.snapLand(island.patches(state.lands), id, point) : null;
  }

  const isLivingId = (id) => id === 'leader' || cards[id]?.kind === 'animal' || cards[id]?.kind === 'person';

  function placementIssue(state, id, point, moveUid) {
    if (!finitePoint(point)) return '请在岛上找一处落点。';
    const patches = island.patches(state.lands);
    if (cards[id]?.kind === 'land') return island.canExpand(patches, id, point);
    const living = isLivingId(id);
    const allOccupied = occupiedSites(state, moveUid);
    // 生灵之间只在几乎完全重合（<14×9）时才提示重叠，避免把领队当成巨大建筑挡住教程落卡。
    const occupied = living
      ? allOccupied.filter((site) => !isLivingId(site.id) || Math.hypot((point.x - site.x) / 14, (point.y - site.y) / 9) < 1)
      : allOccupied;
    const shelter = state.shelter ?? planShelter(state);
    if (shelter && moveUid !== shelterUid) occupied.push(placementSite('shelter', shelter));
    if (moveUid === shelterUid && shelterOnLeader(state.leader, point)) return '住居不能盖在领队身上，请留一点间距。';
    return terrainIssue(patches, occupied, placementSite(id, point));
  }

  function movable(state, uid) {
    if (uid === leadUid && state?.clan && state.leader) return { ...state.leader, uid, id: 'leader' };
    if (uid === shelterUid && state?.shelter) return { ...state.shelter, uid, id: 'shelter' };
    return state?.nodes.find((node) => node.uid === uid);
  }

  function checkPlacement(state, handUid, point, moveUid = null) {
    const moving = moveUid !== null;
    const source = moving ? movable(state, moveUid) : state?.hand.find(({ uid }) => uid === handUid);
    if (!source || (!moving && !isCard(source.id))) return '这张牌或造物已不在岛上。';
    if (moving && onExpedition(state, moveUid)) return '岛民正在远征，返航后才能搬动。';
    if (!moving && !readyResidents(state).length) return '岛民都在远征，返航后可放置卡牌。';
    if (!moving && cards[source.id].kind === 'building' && buildingLevel(state, source.id)) return '岛上已有一座同类建筑。';
    if (!moving && isMist(source.id) && state.lands.some((land) => land.id === source.id)) return '岛上已经接入这片雾域。';
    if (moveUid === shelterUid && state.tasks.some(({ kind }) => kind === 'shelter-upgrade')) return '小棚正在施工，完工后才能搬动。';
    if (source.id === 'campfire' && moving && state.tasks.some(({ kind, targetUid }) => targetUid === moveUid && fireJobs.has(kind))) {
      return '居民正在照料营火，结束后才能搬动。';
    }
    const issue = moving ? '' : missingResources(state, handCosts(source));
    if (issue) return issue;
    return placementIssue(state, source.id, point, moveUid);
  }

  function fireForageSite(state, fire) {
    const patches = island.patches(state.lands);
    const fireFootprint = placementSite(fire.id, fire);
    const occupied = [...occupiedSites(state, fire.uid), fireFootprint];
    if (state.shelter) occupied.push(placementSite('shelter', state.shelter));
    const neighbors = [[34, 15], [-34, 15], [0, 25], [34, -15], [-34, -15], [0, -25], [44, 0], [-44, 0]]
      .map(([dx, dy]) => ({ x: fire.x + dx, y: fire.y + dy }));
    const findSpot = (sites) => neighbors.find((point) => !terrainIssue(patches, sites, placementSite('grass', point)));
    return findSpot(occupied) ?? findSpot([fireFootprint]) ?? { x: fire.x, y: fire.y };
  }

  function campfireStatus(state, uid, elapsedMs = state?.elapsedMs) {
    const node = state?.nodes.find((entry) => entry.uid === uid && entry.id === 'campfire');
    if (!node) return null;
    const remainingMs = node.fireStage === 'lit' ? Math.max(0, node.litUntil - elapsedMs) : 0;
    const lit = remainingMs > 0;
    const stage = node.fireStage === 'lit' && !lit ? 'out' : node.fireStage;
    const refueling = state.tasks.some(({ kind, targetUid }) => kind === 'fire-tend' && targetUid === uid);
    return { stage, lit, remainingMs, refueling };
  }

  function refuelCampfire(state, uid) {
    const status = campfireStatus(state, uid);
    if (!status || !['lit', 'out'].includes(status.stage) || status.refueling || availableWood(state) < 1) return null;
    const actorUid = workActor(state, uid);
    if (actorUid === null) return null;
    const site = state.nodes.find((node) => node.uid === uid);
    return enqueue(spendStock(state, 'wood', 1), [
      { kind: 'fire-tend', site, at: state.elapsedMs, actorUid, urgent: true },
    ]);
  }

  function unpickedFireFruit(node) {
    return Boolean(node && ['lit', 'out'].includes(node.fireStage) && unsigned(node.litUntil) && !node.firstForageDone);
  }

  function queueCampfireForage(state) {
    if (!storageRoom(state, 'food') || state.tasks.some(({ kind }) => kind === 'fire-forage')) return state;
    const fire = state.nodes.find((node) => node.id === 'campfire' && unpickedFireFruit(node));
    if (!fire) return state;
    const actorUid = workActor(state, fire.uid);
    if (actorUid === null) return state;
    return enqueue(state, [{ kind: 'fire-forage', site: { ...fire, ...fire.forageSite }, at: state.elapsedMs,
      actorUid, urgent: true }]);
  }

  const landSubtypes = Object.freeze({
    shoal: Object.freeze([
      Object.freeze({ id: 'reed-marsh', name: '芦苇浅湾', nodes: [{ id: 'berry', dx: -95, dy: -35 }], creatures: [{ id: 'frog', spots: [[18, -32], [-28, 42]] }] }),
      Object.freeze({ id: 'lotus-pond', name: '荷风静沼', nodes: [{ id: 'berry', dx: -90, dy: -26 }], creatures: [{ id: 'egret', spots: [[-20, 36], [30, -34]] }] }),
      Object.freeze({ id: 'warm-spring', name: '暖雾温泉', nodes: [{ id: 'sapling', dx: -92, dy: -32 }], creatures: [{ id: 'frog', spots: [[14, -28], [-22, 38]] }] }),
      Object.freeze({ id: 'tidal-cove', name: '潮汐沙洲', nodes: [{ id: 'berry', dx: -86, dy: 30 }], creatures: [{ id: 'egret', spots: [[-28, -32], [22, 34]] }] }),
      Object.freeze({ id: 'jade-lagoon', name: '翡翠深潭', nodes: [{ id: 'sapling', dx: -88, dy: -24 }], creatures: [{ id: 'frog', spots: [[24, -30], [-24, 34]] }] }),
      Object.freeze({ id: 'silver-creek', name: '银溪漫滩', nodes: [{ id: 'berry', dx: -96, dy: 28 }], creatures: [{ id: 'egret', spots: [[18, -36], [-26, 28]] }] }),
    ]),
    terrace: Object.freeze([
      Object.freeze({ id: 'pine-ridge', name: '苍松石岭', nodes: [{ id: 'sapling', dx: -85, dy: -38 }, { id: 'sapling', dx: 82, dy: 34 }], creatures: [{ id: 'ibex', spots: [[-24, 34], [52, -32]] }] }),
      Object.freeze({ id: 'cypress-cliff', name: '翠柏崖台', nodes: [{ id: 'sapling', dx: -78, dy: 32 }, { id: 'sapling', dx: 76, dy: -28 }], creatures: [{ id: 'pheasant', spots: [[-20, -28], [40, 30]] }] }),
      Object.freeze({ id: 'wind-meadow', name: '风吟草坡', nodes: [{ id: 'sapling', dx: -82, dy: -30 }, { id: 'berry', dx: 74, dy: 28 }], creatures: [{ id: 'ibex', spots: [[-18, 28], [44, -26]] }] }),
      Object.freeze({ id: 'moss-crag', name: '青苔岩岗', nodes: [{ id: 'sapling', dx: -90, dy: -34 }], creatures: [{ id: 'ibex', spots: [[-26, 30], [46, -24]] }] }),
    ]),
    meadowland: Object.freeze([
      Object.freeze({ id: 'golden-bloom', name: '金秋花海', nodes: [{ id: 'berry', dx: -86, dy: -28 }, { id: 'sapling', dx: 78, dy: 32 }], creatures: [{ id: 'deer', spots: [[-22, 34], [48, -28]] }] }),
      Object.freeze({ id: 'rose-glade', name: '绯花林间', nodes: [{ id: 'berry', dx: -80, dy: 30 }, { id: 'sapling', dx: 72, dy: -26 }], creatures: [{ id: 'hedgehog', spots: [[-18, -26], [38, 28]] }] }),
      Object.freeze({ id: 'clover-pasture', name: '苜蓿牧野', nodes: [{ id: 'sapling', dx: -84, dy: -24 }, { id: 'berry', dx: 74, dy: 28 }], creatures: [{ id: 'ibex', spots: [[-24, 30], [42, -24]] }] }),
      Object.freeze({ id: 'sunlit-orchard', name: '向阳果坡', nodes: [{ id: 'berry', dx: -82, dy: -26 }, { id: 'berry', dx: 76, dy: 30 }], creatures: [{ id: 'deer', spots: [[-20, 32], [44, -26]] }] }),
    ]),
    ruinland: Object.freeze([
      Object.freeze({ id: 'sun-temple', name: '日冕石殿', nodes: [{ id: 'campfire', dx: -72, dy: -16, fallback: 'berry' }, { id: 'sapling', dx: -102, dy: 42 }], creatures: [{ id: 'fox', spots: [[16, -42], [68, 50]] }] }),
      Object.freeze({ id: 'moon-altar', name: '月泉废墟', nodes: [{ id: 'sapling', dx: -92, dy: -32 }, { id: 'berry', dx: -76, dy: 36 }], creatures: [{ id: 'fox', spots: [[18, -36], [56, 42]] }] }),
      Object.freeze({ id: 'moss-arch', name: '苔门古径', nodes: [{ id: 'campfire', dx: -70, dy: -18, fallback: 'berry' }, { id: 'berry', dx: -98, dy: 36 }], creatures: [{ id: 'marten', spots: [[14, -34], [60, 44]] }] }),
      Object.freeze({ id: 'ember-shrine', name: '余烬古祠', nodes: [{ id: 'campfire', dx: -68, dy: -14, fallback: 'sapling' }, { id: 'sapling', dx: -96, dy: 38 }], creatures: [{ id: 'fox', spots: [[20, -38], [62, 46]] }] }),
    ]),
  });

  const landPresets = Object.freeze({
    shoal: Object.freeze({
      nodes: Object.freeze([{ id: 'berry', dx: -95, dy: -35 }]),
      bonusNodes: Object.freeze(['sapling', 'berry']),
      creatures: Object.freeze([{ id: 'frog', spots: Object.freeze([[18, -32], [-28, 42]]) }]),
      bonusCreatures: Object.freeze(['egret']),
    }),
    terrace: Object.freeze({
      nodes: Object.freeze([{ id: 'sapling', dx: -85, dy: -38 }, { id: 'sapling', dx: 82, dy: 34 }]),
      bonusNodes: Object.freeze(['sapling']),
      creatures: Object.freeze([{ id: 'ibex', spots: Object.freeze([[-24, 34], [52, -32]]) }]),
      bonusCreatures: Object.freeze(['pheasant']),
    }),
    meadowland: Object.freeze({
      nodes: Object.freeze([{ id: 'berry', dx: -86, dy: -28 }, { id: 'sapling', dx: 78, dy: 32 }]),
      bonusNodes: Object.freeze(['berry', 'sapling']),
      creatures: Object.freeze([{ id: 'deer', spots: Object.freeze([[-22, 34], [48, -28]]) }]),
      bonusCreatures: Object.freeze(['hedgehog']),
    }),
    ruinland: Object.freeze({
      nodes: Object.freeze([{ id: 'campfire', dx: -72, dy: -16, fallback: 'berry' }, { id: 'sapling', dx: -102, dy: 42 }]),
      bonusNodes: Object.freeze(['sapling']),
      creatures: Object.freeze([{ id: 'fox', spots: Object.freeze([[16, -42], [68, 50]]) }]),
      bonusCreatures: Object.freeze(['marten']),
    }),
  });

  function spawnLandFeatures(state, site, day) {
    const preset = landPresets[site.id];
    if (!preset) return { state, nodes: state.nodes, creatures: creaturesOf(state), seen: [], subtype: null };
    const subtypes = landSubtypes[site.id];
    const pickedSubtype = subtypes?.length
      ? (subtypes.find((s) => s.id === site.subtype) ?? subtypes[randomWord(state.seed ?? 1, site.uid ?? 1, 0x71b3c9a5) % subtypes.length])
      : null;
    const activeNodes = pickedSubtype?.nodes ?? preset.nodes;
    const activeCreatures = pickedSubtype?.creatures ?? preset.creatures;
    let nextState = state;
    let nextUid = state.nextUid;
    let stream = 0x31a7c5e1;
    const roll = (mod) => {
      stream = (stream + 0x9e3779b9) >>> 0;
      return randomWord(state.seed ?? 1, site.uid ?? 1, stream) % mod;
    };
    const nodes = [...state.nodes];
    const landWithSubtype = pickedSubtype ? { ...site, subtype: pickedSubtype.id } : site;
    const patches = island.patches([...state.lands, landWithSubtype]);
    const occupied = occupiedSites(state);
    if (state.shelter) occupied.push(placementSite('shelter', state.shelter));
    const placeNodeSpec = (specId, baseDx, baseDy, fallbackId = null) => {
      let nodeId = specId;
      let usedFallback = false;
      if (cards[nodeId]?.kind === 'building' && buildingLevel(nextState, nodeId)) {
        if (!fallbackId) return;
        nodeId = fallbackId;
        usedFallback = true;
      }
      for (let attempt = 0; attempt < 6; attempt += 1) {
        const jx = attempt === 0 ? (roll(33) - 16) : (roll(121) - 60);
        const jy = attempt === 0 ? (roll(21) - 10) : (roll(65) - 32);
        const point = { x: site.x + baseDx + jx, y: site.y + baseDy + jy };
        if (terrainIssue(patches, occupied, placementSite(nodeId, point))) continue;
        const uid = nextUid++;
        const fire = nodeId === 'campfire'
          ? {
              fireStage: 'lit',
              litUntil: state.elapsedMs + fireBurnMs,
              forageSite: fireForageSite({ ...nextState, lands: [...state.lands, site], nodes }, { id: nodeId, uid, ...point }),
              firstForageDone: true,
            }
          : null;
        nodes.push({
          uid, id: nodeId, ...point, level: 1, population: 1,
          ...(nodeId === 'berry' ? { fruitReadyDay: day } : {}),
          ...fire,
        });
        occupied.push(placementSite(nodeId, point));
        if (usedFallback) {
          nextState = addStock(addStock(nextState, 'wood', 1), 'stone', 1);
        }
        return;
      }
    };
    for (const spec of activeNodes) {
      placeNodeSpec(spec.id, spec.dx, spec.dy, spec.fallback ?? null);
    }
    if (preset.bonusNodes?.length && roll(100) < 65) {
      const bonusId = preset.bonusNodes[roll(preset.bonusNodes.length)];
      placeNodeSpec(bonusId, roll(161) - 80, roll(81) - 40);
    }
    const creatures = [...creaturesOf(nextState)];
    const seen = [];
    for (const spec of activeCreatures) {
      if (!isSpecies(spec.id)) continue;
      const cohort = spawnCohort(spec.id, day).map((entry, idx) => {
        const offset = spec.spots[idx] ?? spec.spots[0] ?? [0, 0];
        return {
          ...entry,
          x: site.x + offset[0] + (roll(25) - 12),
          y: site.y + offset[1] + (roll(17) - 8),
        };
      });
      creatures.push(...cohort);
      seen.push(spec.id);
    }
    if (preset.bonusCreatures?.length && roll(100) < 55) {
      const bonusSpecies = preset.bonusCreatures[roll(preset.bonusCreatures.length)];
      if (isSpecies(bonusSpecies)) {
        const cohort = spawnCohort(bonusSpecies, day).map((entry, idx) => ({
          ...entry,
          x: site.x + (idx === 0 ? -42 : 36) + (roll(25) - 12),
          y: site.y + (idx === 0 ? -24 : 26) + (roll(17) - 8),
        }));
        creatures.push(...cohort);
        seen.push(bonusSpecies);
      }
    }
    return { state: { ...nextState, nextUid }, nodes, creatures, seen, subtype: pickedSubtype?.id ?? null };
  }

  function place(state, handUid, point, opts = {}) {
    if (checkPlacement(state, handUid, point)) return null;
    const entry = state.hand.find(({ uid }) => uid === handUid);
    const isLand = cards[entry.id].kind === 'land';
    const isLeaderCard = Boolean(cards[entry.id]?.isLeaderCard);
    const { x, y } = isLand ? snapLand(state, entry.id, point) : point;
    const site = { uid: entry.uid, id: entry.id, x, y };
    if (isLeaderCard) {
      const next = {
        ...state,
        leader: { x, y },
        hand: state.hand.filter(({ uid }) => uid !== handUid),
      };
      const noFreeLeft = !next.hand.some((c) => c.free);
      return noFreeLeft && next.routineStartedAt === null ? startRoutine(next, site) : next;
    }
    const region = isMist(entry.id) ? { ...site, entry: island.entryFor(island.patches(state.lands), site), phase: 'surveying' } : null;
    if (region && (!region.entry || !validUid(state.nextActivityId))) return null;
    const { wood, food, stone } = handCosts(entry);
    const fire = site.id === 'campfire' ? { fireStage: 'building', litUntil: null, forageSite: fireForageSite(state, site), firstForageDone: false } : null;
    let stocked = spendStock(state, 'wood', wood);
    stocked = spendStock(stocked, 'food', food);
    stocked = spendStock(stocked, 'stone', stone);
    const day = settledDay(state);
    const landSpawn = isLand && !region ? spawnLandFeatures(stocked, site, day) : null;
    const baseState = landSpawn ? landSpawn.state : stocked;
    const placedForCard = markSeen({
      ...baseState,
      hand: state.hand.filter(({ uid }) => uid !== handUid),
      nodes: landSpawn ? landSpawn.nodes : isLand ? baseState.nodes : [...baseState.nodes, { ...site, population: 1, level: 1,
        ...(site.id === 'berry' ? { fruitReadyDay: day } : {}),
        ...(clanBuildingIds.has(site.id) ? { variant: (() => {
          const requested = opts?.variant ?? entry?.variant;
          if (!clanBuildingVariants.has(requested)) return state.clan ?? 'human';
          const present = new Set([state.clan, ...(state.nodes ?? []).map((n) => cards[n.id]?.clan).filter(Boolean)]);
          return present.has(requested) ? requested : (state.clan ?? 'human');
        })() } : {}), ...fire }],
      // 动物放下时带一对个体，并落在玩家实际松手的坐标附近；单只够不到繁殖下限。
      ...(landSpawn
        ? { creatures: landSpawn.creatures }
        : isSpecies(site.id) ? {
          creatures: [...creaturesOf(baseState), ...spawnCohort(site.id, day).map((creature, idx) => {
            const offset = idx === 0 ? { x: site.x, y: site.y } : { x: site.x + 16, y: site.y + 8 };
            const spot = island.isWet(offset, island.patches(baseState.lands)) ? { x: site.x, y: site.y } : offset;
            return { ...creature, x: spot.x, y: spot.y };
          })],
        } : {}),
      lands: isLand ? [...baseState.lands, region ?? (landSpawn?.subtype ? { ...site, subtype: landSpawn.subtype } : site)] : baseState.lands,
    // 亲手放下的生灵或新大陆自带的生灵，图鉴当场记上。
    }, [
      ...(['animal', 'person'].includes(cards[site.id]?.kind) ? [site.id] : []),
      ...(landSpawn?.seen ?? []).map(codexIdOfSpecies),
    ]);
    const placed = (isSpecies(site.id) || landSpawn?.seen.length) ? syncCreatureNodes(placedForCard) : placedForCard;
    if (region) return enqueueMist(placed, region, 'mist-survey');
    if (fire) {
      const actorUid = workActor(state, site.uid);
      const build = { site, at: state.elapsedMs, actorUid, urgent: true };
      return enqueue(placed, [
        { ...build, kind: 'fire-build' }, { ...build, kind: 'fire-light' },
        { ...build, kind: 'fire-forage', site: { ...site, ...fire.forageSite } },
      ]);
    }
    const next = queueCampfireForage(enqueue(placed, [placementJob(state, site)]));
    if (site.id === 'settler-moth') {
      const day = settledDay(state);
      const greeting = next.tasks.find(({ kind, targetUid }) => kind === 'greet' && targetUid === site.uid);
      const at = Math.max((day - 1) * dayMs + dailyPatrolAt, greeting.end + workGap);
      if (at + durations.patrol < day * dayMs) {
        return enqueue(next, [{ kind: 'patrol', site: workSites.patrol, at, actorUid: site.uid }]);
      }
    }
    return !next.hand.some((c) => c.free) && next.routineStartedAt === null ? startRoutine(next, site) : next;
  }

  function landsShowcase(now) {
    const blank = create(2);
    const opened = open(blank, now, founderOffer(blank)[0]);
    if (!opened) return null;
    const elapsedMs = dayMs + Math.round((82000 / 180000) * dayMs);
    let state = {
      ...opened, startedAt: now - elapsedMs, elapsedMs, wood: 24, food: 4, stone: 4,
      routineStartedAt: 0, routineDay: 2,
    };
    for (const [id, point] of [
      ['shoal', { x: 960, y: 295 }],
      ['meadowland', { x: 500, y: 552.6 }],
      ['terrace', { x: 40, y: 295 }],
      ['ruinland', { x: 500, y: 37.4 }],
    ]) {
      const uid = state.nextUid;
      const withCard = { ...state, nextUid: uid + 1, hand: [...state.hand, { uid, id, free: false }] };
      state = place(withCard, uid, point) ?? state;
    }
    return state;
  }

  function showcase(now) {
    const opened = open(create(2), now, 'fungi');
    if (!opened) return null;
    const elapsedMs = dayMs + Math.round((82000 / 180000) * dayMs);
    const roster = [
      { uid: 1, x: 445, y: 289 },
      { uid: 2, x: 626, y: 373 },
      { uid: 3, x: 480, y: 260 },
    ];
    let state = {
      ...opened, startedAt: now - elapsedMs, elapsedMs, wood: 3, food: 1, stone: 1,
      routineStartedAt: 0, routineDay: 2, nextUid: 4,
      hand: [...opened.hand, { uid: 2, id: 'frog', free: false }, { uid: 3, id: 'settler-moth', free: false }],
    };
    for (const spot of roster) {
      state = place(state, spot.uid, spot);
      if (!state) return null;
    }
    const berry = state.nodes.find(({ uid }) => uid === 1);
    return enqueue({
      ...state, tasks: [], nextActivityId: 1,
      council: scheduleCouncil(state, elapsedMs + 120000, 1),
    }, [
      { kind: 'patrol', site: workSites.patrol, at: elapsedMs + 5000, actorUid: 3 },
      { kind: 'forage', site: berry, at: elapsedMs + 7000 },
    ]);
  }

  function campShowcase(now) {
    const opened = open(create(0), now, 'river');
    if (!opened) return null;
    const elapsedMs = dayMs + Math.round((82000 / 180000) * dayMs);
    let state = {
      ...opened, startedAt: now - elapsedMs, elapsedMs, wood: 14, food: 3, stone: 4,
      routineStartedAt: 0, routineDay: 2, shelter: { x: 577, y: 276, kind: homePlan(opened).kind }, nextUid: 6,
      hand: [...opened.hand, { uid: 2, id: 'fox', free: false }, { uid: 3, id: 'ibex', free: false },
        { uid: 4, id: 'campfire', free: false }, { uid: 5, id: 'granary', free: false }],
    };
    for (const [uid, x, y] of [[1, 610, 385], [2, 420, 305], [3, 506, 340], [5, 675, 245]]) {
      state = place(state, uid, { x, y });
      if (!state) return null;
    }
    return { ...state, tasks: [], nextActivityId: 1, council: { ...scheduleCouncil(state, elapsedMs, 1), kind: 'lakeside' } };
  }

  function move(state, uid, point) {
    if (checkPlacement(state, null, point, uid)) return null;
    const { x, y } = point;
    const nodes = uid > 0 ? state.nodes.map((node) => {
      if (node.uid !== uid) return node;
      const moved = { ...node, x, y };
      return node.id === 'campfire' ? { ...moved, forageSite: fireForageSite(state, moved) } : moved;
    }) : state.nodes;
    const tasks = state.tasks.map((task) => {
      const atHome = uid === leadUid && task.targetId === null && (task.kind === 'sleep' || task.kind === 'rest');
      const atShelter = uid === shelterUid && task.targetId === 'shelter';
      return task.targetUid === uid || atHome || atShelter ? { ...task, x, y } : task;
    });
    return {
      ...state, nodes, tasks,
      leader: uid === leadUid ? { x, y } : state.leader,
      shelter: uid === shelterUid ? { ...state.shelter, x, y } : state.shelter,
    };
  }

  function upgradeCost(node) {
    return node?.id !== 'campfire' && cards[node?.id]?.kind === 'building' ? upgradePrices[node.level - 1] ?? null : null;
  }

  function upgradeCosts(node) {
    const wood = upgradeCost(node);
    return wood === null ? null : { wood, food: 0, stone: node.level };
  }

  function upgrade(state, uid) {
    const node = state?.nodes.find((entry) => entry.uid === uid);
    const costs = upgradeCosts(node);
    if (!costs || missingResources(state, costs)) return null;
    const stocked = spendCosts(state, costs);
    return queueCampfireForage({
      ...stocked,
      nodes: state.nodes.map((entry) => entry.uid === uid ? { ...entry, level: entry.level + 1 } : entry),
    });
  }

  function shelterUpgradeCosts(state) {
    if (!state?.shelter || state.tasks.some(({ kind }) => kind === 'shelter-upgrade')) return null;
    const level = state.shelter.level ?? 1;
    const baseWood = upgradePrices[level - 1];
    if (baseWood === undefined) return null;
    const damDiscount = state?.ecology?.constructions?.some((c) => c.id === 'river-dam') ? 1 : 0;
    return { wood: Math.max(1, baseWood - damDiscount), food: 0, stone: level };
  }

  function upgradeShelter(state) {
    const costs = shelterUpgradeCosts(state);
    if (!costs || missingResources(state, costs)) return null;
    const actorUid = workActor(state, shelterUid);
    if (actorUid === null) return null;
    const site = { ...state.shelter, id: 'shelter', uid: shelterUid };
    let stocked = spendStock(state, 'wood', costs.wood);
    stocked = spendStock(stocked, 'stone', costs.stone);
    return enqueue(stocked, [
      { kind: 'shelter-upgrade', site, at: state.elapsedMs, actorUid, urgent: true, targetLevel: (site.level ?? 1) + 1 },
    ]);
  }

  const buildJobKinds = new Set(['build', 'shelter-upgrade', 'auto-build', 'auto-upgrade', 'fire-build']);

  function assistBuild(state, targetUid = shelterUid, now = Date.now()) {
    if (!state?.clan) return null;
    const settled = advance(state, now);
    const elapsed = settled.elapsedMs;
    const activeIdx = settled.tasks.findIndex((task) =>
      buildJobKinds.has(task.kind)
      && task.start !== null && task.start <= elapsed && task.end > elapsed
      && (targetUid === shelterUid
        ? (task.kind === 'build' || task.kind === 'shelter-upgrade')
        : task.targetUid === targetUid));
    if (activeIdx < 0) return null;
    const active = settled.tasks[activeIdx];
    const boost = Math.max(5000, Math.round((active.end - active.start) * 0.14));
    const newEnd = Math.max(elapsed, active.end - boost);
    const delta = active.end - newEnd;
    if (delta <= 0) return null;
    let cursor = newEnd + workGap;
    const tasks = settled.tasks.map((task, idx) => {
      if (idx === activeIdx) return { ...task, end: newEnd };
      if (task.actorUid === active.actorUid && task.start !== null && task.start >= active.end) {
        const span = task.end - task.start;
        const start = Math.max(cursor, task.due);
        const end = start + span;
        cursor = end + workGap;
        return { ...task, start, end };
      }
      return task;
    });
    return advance({ ...settled, tasks }, now);
  }

  function migrateActivityTimes(saved, oldElapsedMs, elapsedMs) {
    if (saved.version !== 3) return saved;
    const historical = (at) => unsigned(at) ? Math.floor(at * dayMs / legacyDayMs) : at;
    const pending = (at) => unsigned(at) ? Math.max(0, elapsedMs + (at - oldElapsedMs)) : at;
    return {
      ...saved, routineStartedAt: historical(saved.routineStartedAt),
      journal: entries(saved.journal).slice(-journalLimit).map((row) => ({ ...row, at: historical(row?.at) })),
      bonds: entries(saved.bonds).slice(-bondLimit).map((row) => ({ ...row, lastAt: historical(row?.lastAt) })),
      tasks: entries(saved.tasks).slice(0, storedTaskLimit).map((row) => ({
        ...row, due: pending(row?.due), start: pending(row?.start), end: pending(row?.end),
        founding: row?.kind === 'chop' || row?.kind === 'build',
      })),
    };
  }

  function roomForShelter(state, point) {
    return finitePoint(point)
      && !terrainIssue(island.patches(state.lands), occupiedSites(state, leadUid), placementSite('shelter', point));
  }

  function nearestDrySite(patches, occupied, id, source) {
    if (!finitePoint(source)) return null;
    const shape = scale.profile(footprintIds[id] ?? id);
    const mapScale = island.cellDepth / island.cellWidth;
    let best = null;
    let distance = Infinity;
    const test = (x, y) => {
      const point = { x, y };
      const separation = island.distance(source, point);
      if (separation >= distance || terrainIssue(patches, occupied, placementSite(id, point))) return;
      best = point;
      distance = separation;
    };
    test(source.x, source.y);
    if (distance === 0) return best;
    const clamp = (value, low, high) => Math.max(low, Math.min(value, high));
    for (const { x, y, rx, ry } of patches) {
      test(clamp(source.x, x - rx + shape.rx, x + rx - shape.rx), clamp(source.y, y - ry + shape.ry, y + ry - shape.ry));
      test(x, y);
    }
    for (const { x, y, rx, ry } of patches) {
      if (island.distance(source, { x: clamp(source.x, x - rx, x + rx), y: clamp(source.y, y - ry, y + ry) }) >= distance) continue;
      for (let dx = -rx; dx <= rx; dx += 8) {
        for (let dy = -ry; dy <= ry; dy += 8 * mapScale) test(x + dx, y + dy);
      }
    }
    for (let step = 4; best && step >= .5; step /= 2) {
      const { x, y } = best;
      for (const dx of [-step, 0, step]) {
        for (const dz of [-step, 0, step]) test(x + dx, y + dz * mapScale);
      }
    }
    return best;
  }

  function restoreShelter(state, saved, formerPatches) {
    if (saved.version < 3 || !finitePoint(saved.shelter)) return;
    const { kind, level } = saved.shelter;
    const point = roomForShelter(state, saved.shelter) ? saved.shelter
      : formerPatches && !scale.blocked(formerPatches, [], placementSite('shelter', saved.shelter))
        ? nearestDrySite(island.patches(state.lands), occupiedSites(state, leadUid), 'shelter', saved.shelter) : null;
    if (!point) return;
    const { x, y } = point;
    const currentStyle = saved.version >= 10 && kind === homePlan(state).kind;
    state.shelter = { x, y, ...(currentStyle ? { kind } : {}), ...([2, 3].includes(level) ? { level } : {}) };
  }

  function migrateMapJobs(state, saved, formerPatches) {
    if (!formerPatches) return saved;
    const planned = entries(saved.tasks).find((row) => row?.kind === 'build');
    const patches = island.patches(state.lands);
    const occupied = occupiedSites(state, saved.version < 5 ? leadUid : null);
    const shelter = state.shelter ?? (finitePoint(planned) && !terrainIssue(patches, occupied, placementSite('shelter', planned)) ? planned
      : finitePoint(planned) && !scale.blocked(formerPatches, [], placementSite('shelter', planned))
        ? nearestDrySite(patches, occupied, 'shelter', planned) : null);
    const formerLeader = finitePoint(saved.leader) ? saved.leader : home;
    return {
      ...saved,
      tasks: entries(saved.tasks).map((row) => {
        if (!row) return row;
        let point;
        if (row.targetId === 'shelter') point = shelter;
        else if (row.targetId === null && row.actorUid === leadUid && (row.kind === 'sleep' || row.kind === 'rest')
          && row.x === formerLeader.x && row.y === formerLeader.y) point = state.leader;
        else if (row.kind === 'patrol' && island.isWet(row)) point = workSites.patrol;
        return point ? { ...row, x: point.x, y: point.y } : row;
      }),
    };
  }

  function restoreResearch(state, saved) {
    if (saved.version < 10 || !state.shelter) return;
    const nodes = new Map(techNodes(state).map((node) => [node.id, node]));
    for (const id of entries(saved.researchedTech)) {
      const node = nodes.get(id);
      if (!node || homeLevel(state) < node.requiresHomeLevel || !(node.requires ?? []).every((key) => hasTech(state, key))) continue;
      state.researchedTech.push(id);
      nodes.delete(id);
    }
  }

  function restoreGrowth(state, saved) {
    if (saved.version < 11) return;
    const recorded = Object.entries(saved.residentsGrowth ?? {}).flatMap(([key, row]) => {
      const uid = Number(key);
      return String(uid) === key && residentClan(state, uid, true) && row && typeof row === 'object' ? [[uid, row]] : [];
    }).sort(([first], [second]) => first - second);
    const recordedFamilies = new Set();
    for (const [uid, row] of recorded) {
      const profile = defaultGrowth(state.seed, uid);
      const parents = entries(row.parents);
      const [first, second] = parents;
      const pair = pairId(first, second);
      const clan = residentClan(state, uid, true);
      if (parents.length === 2 && second < uid && !recordedFamilies.has(pair)
        && residentClan(state, first) === clan && isFamilyPair(state, first, second)) {
        profile.parents = [first, second];
        profile.trait = inheritedTrait(state.seed, uid, parents.map((parent) => residentGrowth(state, parent).trait));
        if (puppetRules) {
          profile.appearance = puppetRules.inheritAppearance(
            state.seed,
            { uid: first, appearance: residentAppearance(state, first) },
            { uid: second, appearance: residentAppearance(state, second) },
            uid,
          );
        }
        recordedFamilies.add(pair);
      }
      if (row.appearance && typeof row.appearance === 'object' && !profile.appearance) {
        profile.appearance = { ...row.appearance };
      }
      if (unsigned(row.bornDay)) profile.bornDay = Math.min(row.bornDay, settledDay(state));
      if (resident(state, uid)) {
        for (const key of ['smithXp', 'warriorXp']) if (unsigned(row[key])) profile[key] = Math.min(row[key], experienceCap);
        const plan = typeof row.career === 'string' && Object.hasOwn(careers, row.career) ? careers[row.career] : null;
        const rank = plan?.nodes.findLast((node) => row.rank >= node.rank && profile[`${row.career}Xp`] >= node.xp
          && homeLevel(state) >= node.homeLevel)?.rank;
        if ([1, 2].includes(row.rank) && rank) {
          profile.career = row.career;
          profile.rank = rank;
          if (unsigned(row.lastOrderDay)) profile.lastOrderDay = Math.min(row.lastOrderDay, settledDay(state));
        }
      }
      if (profile.parents.length || profile.smithXp || profile.warriorXp || unsigned(profile.bornDay)) state.residentsGrowth[uid] = profile;
    }
  }

  function restorableStock(state, resource) {
    const legacyCap = legacyStorageCap + (resource === 'wood' ? 4 * buildingLevel(state, 'granary') : 0);
    return Math.max(legacyCap, storageLimit(state, resource));
  }

  function restoreMistRegion(state, source, site, day) {
    const raw = { ...site, entry: source.entry, phase: 'surveying' };
    const patch = island.patches([...state.lands, raw]).find((entry) => entry.uid === site.uid);
    if (!patch?.entry) return null;
    const region = { ...site, entry: patch.entry, phase: mistPhases.has(source.phase) ? source.phase : 'surveying' };
    if (region.phase === 'surveying' || region.phase === 'ready') return region;
    const option = mistConfig[site.id].options.find(({ id }) => id === source.choice);
    if (!option || (['puzzle', 'battle'].includes(region.phase) && !option.puzzle)) return { ...region, phase: 'ready' };
    region.choice = option.id;
    const battle = option.battle && battleRules.restore(source.battle);
    if (region.phase === 'battle' && (!battle || battle.status === 'won')) region.phase = battle ? 'joined' : 'puzzle';
    if (battle && (region.phase === 'battle' || region.phase === 'joined' && battle.status === 'won')) region.battle = battle;
    if (region.phase === 'joined' && option.trade && unsigned(source.lastTradeDay) && source.lastTradeDay > 0
      && source.lastTradeDay <= day) region.lastTradeDay = source.lastTradeDay;
    return region;
  }

  function pendingMistRegion(state, row) {
    const region = row && mistRegion(state, row.targetUid);
    const phase = row?.kind === 'mist-survey' ? 'surveying' : 'working';
    return region?.phase === phase && region.id === row.targetId ? region : null;
  }

  function recoverMistJobs(state) {
    let next = state;
    for (const region of state.lands) {
      if (!validUid(next.nextActivityId) || !isMist(region.id) || !['surveying', 'working'].includes(region.phase)
        || next.tasks.some((task) => mistJobs.has(task.kind) && task.targetUid === region.uid)) continue;
      next = enqueueMist(next, region, region.phase === 'working' ? 'mist-work' : 'mist-survey');
    }
    return next;
  }

  function restoreExpeditionOutcome(state, regionId, outcome) {
    if (!['complete', 'defeated', 'retreated'].includes(outcome?.status)) return null;
    const victory = outcome.status === 'complete';
    const supply = (amount) => victory && unsigned(amount) ? Math.min(100, amount) : 0;
    const supplies = Object.fromEntries(storageResources.map((id) => [id, supply(outcome.supplies?.[id])]));
    const deposited = Object.fromEntries(storageResources.map((id) => [id, Math.min(supplies[id], supply(outcome.deposited?.[id]))]));
    const remaining = Object.fromEntries(storageResources.map((id) => [id, supplies[id] - deposited[id]]));
    const gear = victory ? [...new Set(entries(outcome.gear).filter((id) => typeof id === 'string'
      && Object.hasOwn(expeditionRules.gear, id)))] : [];
    return {
      status: outcome.status, victory, at: unsigned(outcome.at) ? Math.min(state.elapsedMs, outcome.at) : 0,
      hasEnemies: outcome.hasEnemies === true, supplies, deposited, remaining, gear,
      ...(victory && expeditionEnding(regionId, outcome.ending) ? { ending: outcome.ending } : {}),
    };
  }

  function restoreExpeditions(state, saved) {
    if (saved.version < 14) return;
    const items = new Set();
    const owners = new Set();
    for (const item of entries(saved.expeditionGear)) {
      const id = item?.id;
      if (typeof id !== 'string' || !Object.hasOwn(expeditionRules.gear, id) || items.has(id)) continue;
      const owner = resident(state, item.owner) && !owners.has(item.owner) ? item.owner : null;
      items.add(id);
      if (owner !== null) owners.add(owner);
      state.expeditionGear.push({ id, owner });
    }
    let active = false;
    for (const region of state.lands) {
      if (!expeditionGate(region)) continue;
      const source = entries(saved.lands).find((entry) => entry?.uid === region.uid && entry.id === region.id);
      if (!source) continue;
      const outcome = restoreExpeditionOutcome(state, region.id, source.expeditionOutcome);
      if (outcome) region.expeditionOutcome = outcome;
      if (expeditionEffect(region)?.trade && unsigned(source.lastTradeDay)
        && source.lastTradeDay > 0 && source.lastTradeDay <= settledDay(state)) region.lastTradeDay = source.lastTradeDay;
      if (active || !source.expedition) continue;
      const run = expeditionRules.restore(source.expedition, state.seed, region.uid, region.id);
      if (!run || !run.party.every((member) => {
        if (!resident(state, member.uid)) return false;
        const profile = residentGrowth(state, member.uid);
        return member.career === profile.career && member.rank === profile.rank && member.trait === profile.trait
          && member.gear === (equippedGear(state, member.uid) ?? null);
      })) continue;
      region.expedition = run;
      region.expeditionPractice = [...new Set(entries(source.expeditionPractice).filter((uid) =>
        run.party.some((member) => member.uid === uid)))];
      active = true;
    }
  }

  function validPendingCareer(state, row) {
    if (!row || !unsigned(row.careerOrderDay) || row.careerOrderDay < 1 || !unsigned(row.due)
      || row.careerOrderDay !== Math.floor(row.due / dayMs) + 1 || row.targetId !== null || row.targetUid !== null
      || row.urgent === true || row.founding === true || row.approved !== true) return false;
    const profile = residentGrowth(state, row.actorUid);
    if (!profile?.rank || profile.lastOrderDay !== row.careerOrderDay) return false;
    if (row.kind === 'craft') return profile.career === 'smith' && [1, 2].includes(row.toolTarget) && row.toolTarget <= profile.rank;
    return row.toolTarget === undefined && (profile.career === 'smith' ? row.kind === 'mine' : row.kind === 'hunt');
  }

  function restoreActivity(state, saved) {
    if (saved.version < 3) return;
    if (unsigned(saved.routineStartedAt) && saved.routineStartedAt <= state.elapsedMs) state.routineStartedAt = saved.routineStartedAt;
    const actorExists = (uid) => Boolean(resident(state, uid));
    const targetExists = (uid, kind) => state.nodes.some((node) => node.uid === uid && cards[node.id].kind === kind);
    const ownPoint = ({ x, y }) => ({ x, y });
    if (state.shelter && state.routineStartedAt === null) state.routineStartedAt = state.elapsedMs;

    const ids = new Set();
    const recordedResearch = new Set();
    const recordedCareers = new Set();
    const recordedDescendants = new Set();
    state.journal = entries(saved.journal).slice(-journalLimit).flatMap((row) => {
      if (!validUid(row?.id) || ids.has(row.id) || (!['decision', 'storage-full', 'research', 'career', 'lineage', 'weather-bonus'].includes(row.kind)
        && !Object.hasOwn(durations, row.kind) && !mistReceipts.has(row.kind) && !creatureKinds.has(row.kind))
        || !unsigned(row.at) || row.at > state.elapsedMs || !actorExists(row.actorUid) || !finitePoint(row)) return [];
      const { id, at, kind, actorUid, targetId, targetUid, x, y, woodDelta, foodDelta, stoneDelta, familiarity, closeness, result, days, targetLevel, feedDue, feedPaid, shortfall } = row;
      if (kind === 'patrol' && resident(state, actorUid)?.id !== 'settler-moth') return [];
      if (!(targetId === null || targetId === 'shelter' || isCard(targetId))
        || !(targetUid === null || validUid(targetUid) || (kind === 'social' && targetUid === leadUid)
          || (kind === 'shelter-upgrade' && targetUid === shelterUid))) return [];
      const { proposalId, proposalKind, optionId } = row;
      if (kind === 'decision' && (!/^council-[1-9]\d{0,8}$/.test(proposalId)
        || !councilKinds.includes(proposalKind) || !councilOptions[proposalKind].some(({ id: option }) => option === optionId))) return [];
      if (kind === 'research') {
        const { techId } = row;
        if (actorUid !== leadUid || targetId !== null || targetUid !== null || !hasTech(state, techId) || recordedResearch.has(techId)) return [];
        const { costs } = techNodes(state).find((node) => node.id === techId);
        recordedResearch.add(techId);
        ids.add(id);
        return [{ id, at, kind, techId, actorUid, targetId, targetUid, x, y,
          woodDelta: 0 - costs.wood, foodDelta: 0 - costs.food, stoneDelta: 0 - costs.stone }];
      }
      if (kind === 'career') {
        const { career, rank } = row;
        const profile = residentGrowth(state, actorUid);
        const key = `${actorUid}:${rank}`;
        if (targetId !== null || targetUid !== null || ![1, 2].includes(rank) || profile?.career !== career || profile.rank < rank
          || recordedCareers.has(key)) return [];
        recordedCareers.add(key);
        ids.add(id);
        return [{ id, at, kind, career, rank, actorUid, targetId, targetUid, x, y, woodDelta: 0, foodDelta: 0, stoneDelta: 0 }];
      }
      if (kind === 'lineage') {
        const { descendantUid } = row;
        const child = residentGrowth(state, descendantUid);
        const parents = entries(row.parents);
        if (targetId !== null || targetUid !== null || parents.length !== 2 || parents[0] !== actorUid || child?.parents.length !== 2
          || !parents.every((uid, index) => uid === child.parents[index]) || recordedDescendants.has(descendantUid)) return [];
        recordedDescendants.add(descendantUid);
        ids.add(id);
        return [{ id, at, kind, parents: [...parents], descendantUid, actorUid, targetId, targetUid, x, y, woodDelta: 0, foodDelta: 0, stoneDelta: 0 }];
      }
      if (kind === 'weather-bonus') {
        const effect = weatherEffect(state, row.day);
        const expected = effect && effect.id === row.weatherId;
        const delta = expected ? row[`${effect.resource}Delta`] : null;
        if (!expected || targetId !== null || targetUid !== null || !Number.isInteger(delta) || delta < 0 || delta > 1) return [];
        ids.add(id);
        const blocked = Number(row.storageBlocked?.[effect.resource]) > 0 ? { [effect.resource]: 1 } : {};
        return [{ id, at, kind, day: row.day, weatherId: effect.id, actorUid, targetId, targetUid, x, y,
          woodDelta: effect.resource === 'wood' ? delta : 0,
          foodDelta: effect.resource === 'food' ? delta : 0,
          stoneDelta: effect.resource === 'stone' ? delta : 0,
          ...(Object.keys(blocked).length ? { storageBlocked: blocked } : {}) }];
      }
      const region = (mistJobs.has(kind) || mistReceipts.has(kind)) && mistRegion(state, targetUid);
      const option = mistOption(region);
      if ((mistJobs.has(kind) || mistReceipts.has(kind)) && (!region || region.id !== targetId
        || kind !== 'mist-survey' && (!option || option.id !== row.choice))) return [];
      if (mistReceipts.has(kind)) {
        const trade = kind === 'mist-trade' ? mistTradeInfo(region, row.tradeSource) : null;
        if (kind === 'mist-trade' && !trade) return [];
        const delta = (resource) => kind === 'mist-decision' ? 0 - option.costs[resource]
          : trade ? trade.trade.reward[resource] - trade.trade.costs[resource]
            : kind === 'expedition-return' || kind === 'expedition-claim'
              ? unsigned(row[`${resource}Delta`]) ? Math.min(row[`${resource}Delta`], 100) : 0 : 0;
        ids.add(id);
        return [{ id, at, kind, actorUid, targetId, targetUid, x, y, choice: option.id,
          ...(trade?.source === 'expedition' ? { tradeSource: trade.source } : {}),
          woodDelta: delta('wood'), foodDelta: delta('food'), stoneDelta: delta('stone') }];
      }
      ids.add(id);
      const blocked = Object.fromEntries(storageResources.flatMap((resource) => {
        const amount = row.storageBlocked?.[resource];
        return unsigned(amount) && amount > 0 ? [[resource, amount]] : [];
      }));
      const itemGains = Object.fromEntries(Object.entries(row.itemGains ?? {}).flatMap(([id, count]) =>
        items[id] && unsigned(count) && count > 0 && count <= items[id].stack ? [[id, count]] : []));
      const awarded = saved.version >= 11 && row.experience
        ? workExperience(experienceKind(kind, option), residentGrowth(state, actorUid).trait) : null;
      const xp = row.experience?.xp;
      const experience = awarded && row.experience.career === awarded.career && unsigned(xp) && xp > 0 && xp <= awarded.xp
        ? { career: awarded.career, xp } : null;
      return [{
        id, at, kind, actorUid, targetId, targetUid, x, y,
        woodDelta: (kind === 'storage-full' ? unsigned(woodDelta) && woodDelta <= restorableStock(state, 'wood')
          : [-6, -3, -2, -1, 0, 1, 2, 3].includes(woodDelta)) ? woodDelta : 0,
        foodDelta: Number.isInteger(foodDelta) && foodDelta >= (kind === 'upkeep' ? -feedDayCap : -1)
          && foodDelta <= restorableStock(state, 'food') ? foodDelta : 0,
        stoneDelta: Number.isInteger(stoneDelta) && stoneDelta >= -2 && stoneDelta <= restorableStock(state, 'stone') ? stoneDelta : 0,
        ...(unsigned(days) && days > 0 && (kind === 'mine' || kind === 'forage') ? { days } : {}),
        ...(unsigned(familiarity) && familiarity > 0 && familiarity <= 5 ? { familiarity } : {}),
        ...(unsigned(closeness) && closeness > 0 && closeness <= 8 ? { closeness } : {}),
        ...(['fish', 'game', 'flock', 'tools'].includes(result) ? { result } : {}),
        ...(kind === 'shelter-upgrade' && [2, 3].includes(targetLevel) ? { targetLevel } : {}),
        ...(kind === 'decision' ? { proposalId, proposalKind, optionId } : {}),
        ...(kind === 'mist-work' ? { choice: option.id } : {}),
        ...(Object.keys(blocked).length ? { storageBlocked: blocked } : {}),
        ...((creatureKinds.has(kind) || kind === 'hunt' || kind === 'forage') && Object.keys(itemGains).length ? { itemGains } : {}),
        // 羊群的事是按日发生的（下崽、老死），日期本身就是内容，必须留住。
        ...(creatureKinds.has(kind) && unsigned(row.day) && row.day <= settledDay(state) ? { day: row.day } : {}),
        ...(kind === 'upkeep' ? {
          feedDue: unsigned(feedDue) && feedDue <= feedDayCap ? feedDue : 0,
          feedPaid: unsigned(feedPaid) && feedPaid <= feedDayCap ? feedPaid : 0,
          shortfall: unsigned(shortfall) && shortfall <= feedDayCap ? shortfall : 0,
        } : {}),
        ...(experience ? { experience } : {}),
      }];
    });

    const pairs = new Set();
    state.bonds = entries(saved.bonds).slice(-bondLimit).flatMap((row) => {
      if (!row || !actorExists(row.actorUid) || !targetExists(row.targetUid, 'animal')
        || !unsigned(row.familiarity) || row.familiarity < 1 || row.familiarity > 5
        || !unsigned(row.lastAt) || row.lastAt > state.elapsedMs) return [];
      const { actorUid, targetUid, familiarity, lastAt } = row;
      const pair = `${actorUid}:${targetUid}`;
      if (pairs.has(pair)) return [];
      pairs.add(pair);
      return [{ actorUid, targetUid, familiarity, lastAt }];
    });

    const uniqueJobs = new Set();
    const soloWork = new Set(['chop', 'craft', 'fish', 'sleep', 'toilet', 'hunt', 'rest', 'mine']);
    const rawTasks = entries(saved.tasks)
      // v18 drops the retired 寻访 chore. A save written before it was removed
      // can still hold a party "on the road"; the trio they already drew lives
      // in `state.offer`, so discarding the task costs the player nothing.
      .filter((row) => row?.kind !== 'journey');
    // Retain already-paid construction and pending exploration even behind an unusually long routine queue.
    const pendingTransactions = rawTasks.filter((row) => committedJobs.has(row?.kind)).slice(0, committedJobs.size);
    const pendingMist = rawTasks.filter((row) => mistJobs.has(row?.kind) && pendingMistRegion(state, row)).slice(0, mistIds.length);
    const isCareerOrder = (row) => saved.version >= 11 && row?.careerOrderDay !== undefined;
    const pendingCareer = rawTasks.filter((row) => isCareerOrder(row) && validPendingCareer(state, row))
      .slice(0, storedTaskLimit - pendingTransactions.length - pendingMist.length);
    const pendingRoutine = rawTasks.filter((row) => !committedJobs.has(row?.kind) && !mistJobs.has(row?.kind) && !isCareerOrder(row))
      .slice(0, storedTaskLimit - pendingTransactions.length - pendingMist.length - pendingCareer.length);
    state.tasks = [...pendingTransactions, ...pendingMist, ...pendingCareer, ...pendingRoutine].flatMap((row) => {
      const maxSpan = ((row?.kind === 'shelter-upgrade' || row?.kind === 'auto-upgrade') && row?.targetLevel >= 3)
        ? 1500000
        : durations[row?.kind];
      if (!validUid(row?.id) || ids.has(row.id) || !Object.hasOwn(durations, row.kind) || !actorExists(row.actorUid)
        || !unsigned(row.due) || !unsigned(row.start) || !unsigned(row.end) || row.start < row.due
        || row.end <= state.elapsedMs || row.end <= row.start || row.end - row.start > maxSpan) return [];
      const { id, kind, actorUid, targetId, targetUid, due, start, end, targetLevel } = row;
      const urgent = row.urgent === true;
      const approved = row.approved === true;
      const founding = row.founding === true && foundingKinds.has(kind);
      const fixedJob = kind === 'build' || committedJobs.has(kind);
      const key = fixedJob || founding ? kind : mistJobs.has(kind) ? `mist-${targetUid}`
        : isCareerOrder(row) ? `career-${actorUid}` : urgent ? targetUid : null;
      if (key !== null && uniqueJobs.has(key)) return [];
      const target = kind === 'social' ? resident(state, targetUid)
        : (kind === 'survey' ? state.lands : state.nodes).find((site) => site.uid === targetUid && site.id === targetId);
      let point = target ?? row;
      if (kind === 'build') {
        if (targetUid !== null || state.shelter || urgent || targetId !== 'shelter' || !roomForShelter(state, row)) return [];
      } else if (soloWork.has(kind)) {
        if (targetUid !== null || (targetId !== null && targetId !== 'shelter') || urgent || !finitePoint(row)
          || (founding && kind === 'chop' && state.shelter)) return [];
      } else if (kind === 'social') {
        if (!target || targetUid === actorUid || (target.id ?? null) !== targetId) return [];
      } else if (kind === 'forage') {
        if (targetUid === null ? targetId !== null || !finitePoint(row) : !target || target.id !== 'berry') return [];
      } else if (kind === 'patrol') {
        if (resident(state, actorUid)?.id !== 'settler-moth' || targetUid !== null || targetId !== null || urgent || !finitePoint(row)) return [];
      } else if (kind === 'auto-build') {
        if (targetUid !== null || !isCard(targetId) || cards[targetId]?.kind !== 'building' || urgent || !finitePoint(row)) return [];
      } else if (kind === 'auto-upgrade') {
        if (!target || cards[target.id]?.kind !== 'building' || ![2, 3].includes(targetLevel) || targetLevel !== (target.level ?? 1) + 1) return [];
      } else if (kind === 'shelter-upgrade') {
        if (targetUid !== shelterUid || targetId !== 'shelter' || !state.shelter || ![2, 3].includes(targetLevel)
          || targetLevel !== (state.shelter.level ?? 1) + 1) return [];
        point = state.shelter;
      } else if (mistJobs.has(kind)) {
        const region = pendingMistRegion(state, row);
        if (!region) return [];
        point = island.mistPoints(region).near;
      } else if (fireJobs.has(kind)) {
        if (target?.id !== 'campfire') return [];
        if (kind === 'fire-build' && target.fireStage !== 'building') return [];
        if (kind === 'fire-light' && !['building', 'unlit'].includes(target.fireStage)) return [];
        if (kind === 'fire-tend' && !['lit', 'out'].includes(target.fireStage)) return [];
        if (kind === 'fire-forage') {
          if (target.firstForageDone || (target.fireStage === 'out' && !unpickedFireFruit(target))) return [];
          point = target.forageSite;
        }
      } else if (!target || (kind !== 'inspect' && placementWork[cards[target.id].kind] !== kind)) return [];
      ids.add(id);
      if (key !== null) uniqueJobs.add(key);
      return [{
        id, kind, actorUid, urgent, due, ...ownPoint(point), targetUid, targetId, start, end,
        ...(approved ? { approved } : {}), ...(founding ? { founding } : {}),
        ...(kind === 'shelter-upgrade' ? { targetLevel } : {}),
        ...(isCareerOrder(row) ? { careerOrderDay: row.careerOrderDay } : {}),
        ...(isCareerOrder(row) && kind === 'craft' ? { toolTarget: row.toolTarget } : {}),
      }];
    }).sort((a, b) => a.start - b.start || a.id - b.id);

    if (state.routineStartedAt === null && state.tasks.some(({ kind }) => kind === 'build')) state.routineStartedAt = state.elapsedMs;
    state.nextActivityId = [...ids].reduce((next, id) => Math.max(next, id + 1), validUid(saved.nextActivityId) ? saved.nextActivityId : 1);
  }

  function restoreCouncil(state, saved) {
    const seen = new Set();
    for (const [key, name] of Object.entries(saved.names ?? {})) {
      const uid = Number(key);
      if (String(uid) !== key || !resident(state, uid) || typeof name !== 'string') continue;
      const value = nameText(name);
      if (value) state.names[key] = value;
    }
    state.toolLevel = saved.version >= 11 && saved.toolLevel === 2 ? 2 : Number(saved.toolLevel === 1);
    state.routineDay = unsigned(saved.routineDay) ? Math.min(saved.routineDay, settledDay(state)) : 0;
    state.friendships = entries(saved.friendships).slice(-bondLimit).flatMap((row) => {
      if (!row || row.actorUid >= row.targetUid || !resident(state, row.actorUid) || !resident(state, row.targetUid)
        || ![1, 2, 3, 4, 5, 6, 7, 8].includes(row.closeness) || !unsigned(row.lastAt) || row.lastAt > state.elapsedMs) return [];
      const pair = `${row.actorUid}:${row.targetUid}`;
      if (seen.has(pair)) return [];
      seen.add(pair);
      const { actorUid, targetUid, closeness, lastAt } = row;
      return [{ actorUid, targetUid, closeness, lastAt }];
    });
    const meeting = saved.council;
    const decided = state.journal.filter(({ kind }) => kind === 'decision')
      .reduce((last, { proposalId }) => Math.max(last, Number(proposalId.slice(8))), 0);
    if (validUid(meeting?.index) && meeting.index > decided && unsigned(meeting.at)
      && councilKinds.includes(meeting.kind) && resident(state, meeting.actorUid)) {
      const { index, at, kind, actorUid } = meeting;
      state.council = { index, at, kind, actorUid };
    } else if (state.routineStartedAt !== null) state.council = scheduleCouncil(state, state.elapsedMs + 26000, decided + 1);
  }

  // 羊群数量与冷却日都会落盘。这里只收有效值，并把冷却日夹到今天以内——
  // 否则一份时钟被改过的存档会让羊群永久无法取用。
  // 每物种的冷却日与繁殖计时都会落盘。这里只收有效值，并把冷却日夹到今天
  // 以内——否则一份时钟被改过的存档会让这一群动物永久无法取用。
  function restoreHerds(state, saved, day) {
    const clamp = (value) => (unsigned(value) && value > 0 ? Math.min(value, day) : 0);
    const build = (id, record) => {
      const entry = speciesTable[id];
      const herd = { lastBredDay: clamp(record.lastBredDay) || 1, lastButcherDay: clamp(record.lastButcherDay) };
      // 只接受不晚于今天的整数日，改过时钟的存档不会把「喂到最爱」或「饿肚子」提前。
      const favoredDay = clamp(record.favoredDay);
      if (favoredDay) herd.favoredDay = favoredDay;
      const hungryDay = clamp(record.hungryDay);
      if (hungryDay) herd.hungryDay = hungryDay;
      const hungryStreak = clamp(record.hungryStreak);
      if (hungryStreak) herd.hungryStreak = hungryStreak;
      for (const action of Object.keys(entry.periodic)) {
        const key = `last${capitalize(action)}Day`;
        herd[key] = clamp(record[key]);
      }
      return herdRecord(herd);
    };
    const source = saved?.herds && typeof saved.herds === 'object' ? saved.herds : null;
    if (source) {
      state.herds = Object.fromEntries(speciesIds.flatMap((id) => {
        const record = source[id];
        return record && typeof record === 'object' ? [[id, build(id, record)]] : [];
      }));
      return;
    }
    // 旧档只有 `state.flock`，那是羊自己的一份冷却。迁到 herds.ibex 之后旧键不再读。
    const legacy = saved?.flock;
    if (legacy && typeof legacy === 'object') {
      state.herds = { ibex: build('ibex', legacy) };
    }
  }

  function restoreCreatures(state, saved, day) {
    restoreHerds(state, saved, day);
    if (Array.isArray(saved.creatures)) {
      // 不按出生日去重：放一张牌会带两只同日龄的个体，与开局那批也可能撞上
      // 同一个出生日，去重会静默吃掉玩家合法拥有的一只。总数上限已经兜底。
      const kept = saved.creatures.flatMap((row) => {
        const id = row?.id;
        const bornDay = row?.bornDay;
        if (!isSpecies(id) || !Number.isInteger(bornDay) || bornDay > day) return [];
        return [{ id, bornDay,
          ...(validUid(row.uid) ? { uid: row.uid } : {}),
          ...(Number.isFinite(row.x) && Number.isFinite(row.y) ? { x: row.x, y: row.y } : {}),
          ...(unsigned(row.tame) ? { tame: Math.min(100, row.tame) } : {}),
          ...(unsigned(row.lastPetDay) ? { lastPetDay: Math.min(day, row.lastPetDay) } : {}),
          ...(unsigned(row.lastFeedDay) ? { lastFeedDay: Math.min(day, row.lastFeedDay) } : {}),
          ...(unsigned(row.sickSince) && row.sickSince > 0 ? { sickSince: Math.min(day, row.sickSince) } : {}),
          ...(row.morphed === true ? { morphed: true } : {}),
        }];
      });
      // 只防「一份被改过的存档塞进两千条」：玩家自己放牌可以超过自然繁殖上限，
      // 那个上限管的是繁殖，不管玩家肯在岛上摆几只。
      state.creatures = kept.slice(0, creatureLimit);
    } else if (saved.version < 20 && unsigned(saved?.flock?.count)) {
      // v19 的 `flock.count` 是一个数字，没有个体。按「今天分别是 3/5/7/9/11 日
      // 龄」重新摊开：老档没有更细的信息，摊开比留一个数字更接近真相。
      const count = Math.min(saved.flock.count, speciesTable.ibex.breed.max);
      state.creatures = Array.from({ length: count }, (_, index) => ({ id: 'ibex', bornDay: day - 3 - 2 * index }));
    }
    if (saved.version >= 20 && unsigned(saved.creatureDay)) {
      state.creatureDay = Math.min(saved.creatureDay, day);
    }
    if (saved.version >= 22 && unsigned(saved.nextCreatureUid)) {
      state.nextCreatureUid = Math.min(uidLimit - 1, saved.nextCreatureUid);
    }
  }

  function restore(saved) {
    if (!Number.isInteger(saved?.version) || saved.version < 1 || saved.version > version || !validSeed(saved.seed)) return null;
    let state = create(saved.seed);
    if (saved.startedAt === null) return state;
    if (!Number.isSafeInteger(saved.startedAt) || (saved.version < 5 && saved.startedAt < 0)) return null;
    const clanId = isClan(saved.clan) ? saved.clan : saved.version === 1 ? legacyChief(saved.seed) : null;
    if (!clanId) return null;
    const used = new Set();
    const oldElapsedMs = unsigned(saved.elapsedMs) ? saved.elapsedMs : 0;
    const elapsedMs = saved.version >= 4 ? oldElapsedMs : Math.floor(oldElapsedMs * dayMs / legacyDayMs);
    state.startedAt = saved.startedAt + (oldElapsedMs - elapsedMs);
    if (!Number.isSafeInteger(state.startedAt)) return null;
    state.elapsedMs = elapsedMs;
    state.clan = clanId;
    // Pre-v5 layouts could be built on top of the former decorative leader.
    state.leader = null;
    const day = settledDay(state);
    state.altarEnergy = unsigned(saved.altarEnergy) ? saved.altarEnergy : 0;
    state.altarSummons = unsigned(saved.altarSummons) ? saved.altarSummons : 0;
    state.altarDailyDay = typeof saved.altarDailyDay === 'string' ? saved.altarDailyDay : '';
    state.altarDailyCount = unsigned(saved.altarDailyCount) ? Math.min(ALTAR_DAILY_CAP, saved.altarDailyCount) : 0;
    state.draws = unsigned(saved.draws) ? Math.min(saved.draws, day - 1 + state.altarSummons) : 0;
    state.warehouseOfferSeen = saved.version >= 9 && saved.warehouseOfferSeen === true;
    if (saved.version >= 13) {
      state.mistSeen = Object.fromEntries(mistIds.flatMap((id) => unsigned(saved.mistSeen?.[id]) && saved.mistSeen[id] > 0
        ? [[id, Math.min(saved.mistSeen[id], state.draws)]] : []));
    }
    const cooldown = unsigned(saved.nextDrawDay) ? saved.nextDrawDay - Number(saved.version < 5) : day + 1;
    state.nextDrawDay = state.draws ? Math.min(day + 1, Math.max(3, cooldown)) : 2;
    state.visits = saved.version >= 16 && unsigned(saved.visits)
      ? Math.min(saved.visits, Math.max(day - 1, state.draws)) : state.draws;
    state.councilDay = saved.version >= 16 && unsigned(saved.councilDay)
      ? Math.min(saved.councilDay, day) : 0;
    state.ritualPolicy = saved.version >= 16 && unsigned(saved.ritualPolicy?.day)
      && ritualFoci.has(saved.ritualPolicy.focus) && saved.ritualPolicy.day <= day
      ? { day: saved.ritualPolicy.day, focus: saved.ritualPolicy.focus } : null;
    state.eventCouncilDays = saved.version >= 16 && Array.isArray(saved.eventCouncilDays)
      ? [...new Set(saved.eventCouncilDays.filter((date) => unsigned(date) && date <= day))].slice(-14) : [];
    state.encounterDays = saved.version >= 17 && Array.isArray(saved.encounterDays)
      ? [...new Set(saved.encounterDays.filter((date) => unsigned(date) && date <= day))].slice(-14) : [];
    restoreCreatures(state, saved, day);

    function available(entry) {
      return validUid(entry?.uid) && !used.has(entry.uid) && isCard(entry.id)
        && (entry.uid !== 1 || entry.id === clans[state.clan].starter || cards[entry.id]?.isLeaderCard);
    }

    function takeUid(entry) {
      used.add(entry.uid);
      state.nextUid = Math.max(state.nextUid, entry.uid + 1);
    }

    const legacy = saved.version < 12;
    const formerLands = [];
    for (const entry of entries(saved.lands)) {
      if (!available(entry) || cards[entry.id].kind !== 'land'
        || isMist(entry.id) && (saved.version < 13 || state.lands.some((land) => land.id === entry.id))) continue;
      const { uid, id } = entry;
      const patches = island.patches(state.lands);
      let site;
      if (legacy) {
        if (legacyIsland.canExpand(legacyIsland.patches(formerLands), id, entry)) continue;
        site = island.landOptions(patches, id).reduce((closest, candidate) =>
          island.distance(candidate, entry) < island.distance(closest, entry) ? candidate : closest, null);
      } else if (!island.canExpand(patches, id, entry)) site = island.snapLand(patches, id, entry);
      if (!site) continue;
      const { x, y } = site;
      const validSubtype = !isMist(id) && typeof entry.subtype === 'string' && landSubtypes[id]?.some((s) => s.id === entry.subtype)
        ? entry.subtype : null;
      const land = validSubtype ? { uid, id, x, y, subtype: validSubtype } : { uid, id, x, y };
      const restored = isMist(id) ? restoreMistRegion(state, entry, land, day) : land;
      if (!restored) continue;
      state.lands.push(restored);
      if (legacy) formerLands.push(entry);
      takeUid(entry);
    }
    const formerPatches = legacy ? legacyIsland.patches(formerLands) : null;
    const patches = island.patches(state.lands);
    const formerSites = [];
    const deferred = [];
    const nodeOrder = new Map();
    const buildings = new Set();
    function restoreNode(entry, { x, y }) {
      const { uid, id } = entry;
      const level = cards[id].kind === 'building' && id !== 'campfire' && [2, 3].includes(entry.level) ? entry.level : 1;
      const fruitReadyDay = unsigned(entry.fruitReadyDay) ? Math.min(day + fruitRegrowDays, entry.fruitReadyDay) : day;
      const node = { uid, id, x, y, level, population: 1, ...(id === 'berry' ? { fruitReadyDay } : {}) };
      if (clanBuildingIds.has(id) && saved.version >= 10 && clanBuildingVariants.has(entry.variant)) {
        const presentClans = new Set([clanId, ...state.nodes.map((n) => cards[n.id]?.clan).filter(Boolean)]);
        if (presentClans.has(entry.variant)) node.variant = entry.variant;
      }
      if (id === 'campfire') {
        const litUntil = unsigned(entry.litUntil) ? entry.litUntil : null;
        let fireStage = ['building', 'unlit', 'lit', 'out'].includes(entry.fireStage) ? entry.fireStage : 'out';
        if (fireStage === 'lit' && !(litUntil > elapsedMs)) fireStage = 'out';
        const spot = finitePoint(entry.forageSite) ? { x: entry.forageSite.x + (x - entry.x), y: entry.forageSite.y + (y - entry.y) } : null;
        const forageSite = finitePoint(spot) && Math.hypot(spot.x - x, spot.y - y) <= 44
          && !terrainIssue(patches, [], placementSite('grass', spot))
          ? { x: spot.x, y: spot.y } : fireForageSite(state, node);
        Object.assign(node, { fireStage, litUntil, forageSite, firstForageDone: entry.firstForageDone === true });
      }
      state.nodes.push(node);
    }
    for (const entry of entries(saved.nodes)) {
      // 个体节点由 creatures 重建，不走地形重定位：否则同一份档往返后羊会挪位。
      if (entry.creatureUid) continue;
      if (!available(entry) || cards[entry.id].kind === 'land' || !finitePoint(entry) || buildings.has(entry.id)) continue;
      const footprint = placementSite(entry.id, entry);
      const problem = terrainIssue(patches, occupiedSites(state), footprint);
      if (!problem) restoreNode(entry, entry);
      else if (formerPatches && terrainIssue(patches, [], footprint) && !scale.blocked(formerPatches, formerSites, footprint)) deferred.push(entry);
      else continue;
      nodeOrder.set(entry.uid, nodeOrder.size);
      if (cards[entry.id].kind === 'building') buildings.add(entry.id);
      if (formerPatches) formerSites.push(footprint);
      // 个体节点的 uid 来自自己的计数器，不能把卡牌 uid 推到一万以上。
      if (!entry.creatureUid) takeUid(entry);
    }
    restoreShelter(state, saved, formerPatches);
    const fixedSites = () => [
      ...occupiedSites(state), ...(state.shelter ? [placementSite('shelter', state.shelter)] : []),
    ];
    const formerLeader = saved.version >= 5 && finitePoint(saved.leader) ? saved.leader : home;
    const pendingLeaderCard = saved.leader === null && entries(saved.hand).some((c) => cards[c?.id]?.isLeaderCard);
    state.leader = pendingLeaderCard ? null : (nearestDrySite(patches, fixedSites(), 'leader', formerLeader) ?? { ...home });
    for (const entry of deferred) {
      const site = nearestDrySite(patches, fixedSites(), entry.id, entry);
      if (site) restoreNode(entry, site);
    }
    if (deferred.length) state.nodes.sort((a, b) => nodeOrder.get(a.uid) - nodeOrder.get(b.uid));
    for (const entry of entries(saved.hand)) {
      if (!available(entry) || (cards[entry.id].kind === 'building' && inInventory(state, entry.id))
        || (isMist(entry.id) && (saved.version < 13 || inInventory(state, entry.id)
          || state.lands.some((land) => land.id === entry.id)))) continue;
      const canKeepFreeLand = cards[entry.id]?.kind === 'land' && state.lands.length <= 1;
      state.hand.push({ uid: entry.uid, id: entry.id, free: entry.uid === 1 || (entry.free === true && (entry.uid <= 2 || canKeepFreeLand)) });
      takeUid(entry);
    }
    if (!used.has(1)) state.hand.unshift({ uid: 1, id: clans[state.clan].starter, free: true });
    state.nextUid = Math.max(2, state.nextUid, validUid(saved.nextUid) ? saved.nextUid : 0);
    const offer = entries(saved.offer);
    if (state.draws && offer.length === 3 && new Set(offer).size === 3 && offer.every(isCard)) {
      state.offer = [...offer];
    }
    restoreResearch(state, saved);
    restoreGrowth(state, saved);
    restoreExpeditions(state, saved);
    // Preserve previously earned balances even when they exceed the current room.
    const oldSupplies = Number(saved.version < 6 && state.nodes.some(({ uid }) => uid === 1));
    const truncated = {
      wood: unsigned(saved.wood) ? Math.min(restorableStock(state, 'wood'), saved.wood) : 1,
      food: saved.version >= 6 && unsigned(saved.food) ? Math.min(restorableStock(state, 'food'), saved.food) : oldSupplies,
      stone: saved.version >= 6 && unsigned(saved.stone) ? Math.min(restorableStock(state, 'stone'), saved.stone) : oldSupplies,
    };
    state.wood = truncated.wood;
    state.food = truncated.food;
    state.stone = truncated.stone;
    state.items = alignItems(seedItems(saved, truncated), truncated);
    restoreActivity(state, migrateMapJobs(state, migrateActivityTimes(saved, oldElapsedMs, elapsedMs), formerPatches));
    const clues = Array.isArray(saved.shoreClueDays) ? saved.shoreClueDays
      : state.journal.filter(({ kind }) => kind === 'patrol').map(({ at }) => Math.floor(at / dayMs) + 1);
    state.shoreClueDays = [...new Set(clues.filter((date) => unsigned(date) && date > 0 && date <= day))]
      .sort((left, right) => left - right).slice(-2);
    restoreCouncil(state, saved);
    // 一只个体一个节点：老档把群体节点摊开，新档把节点和个体对齐。
    // 全新开局既没有个体也没有动物节点，不要在这里无中生有。
    if (saved.creatures || saved.flock || entries(saved.nodes).some((node) => isSpecies(node.id))) {
      const synced = syncCreatureNodes(state);
      state.creatures = synced.creatures;
      state.creatureNodes = synced.creatureNodes;
      state.nextCreatureUid = synced.nextCreatureUid;
    }
    // 图鉴进度是玩家看得见的收集数据，要落盘。老档没有这份字段时按「羊群 +
    // 本族 + 岛上与手牌里的生灵」补齐——不整本空白，也不把没见过的全翻开。
    const validCodex = codexIds();
    state.knownCreatures = saved.version >= 23 && Array.isArray(saved.knownCreatures)
      ? [...new Set(saved.knownCreatures.filter((id) => validCodex.has(id)))]
      : [...seenCreatures(state)];
    // 逐步解锁：老档把「此刻已经开着」的都记为讲过，不让老玩家一进来挨八条提示；
    // 手势课与搬移提示同理，老档视为学过，刷新不再重放。
    const knownTracks = new Set(trackOrder);
    state.unlocks = saved.version >= 24 && Array.isArray(saved.unlocks)
      ? [...new Set(saved.unlocks.filter((id) => knownTracks.has(id)))]
      : unlockState(state, day).filter((track) => track.open).map(({ id }) => id);
    state.guide = saved.version >= 24 && saved.guide && typeof saved.guide === 'object'
      ? { gesture: Math.min(3, unsigned(saved.guide.gesture) ? saved.guide.gesture : 0), relocated: saved.guide.relocated === true }
      : { gesture: 3, relocated: true };
    if (saved.ecology && typeof saved.ecology === 'object') {
      const constructions = Array.isArray(saved.ecology.constructions)
        ? saved.ecology.constructions.flatMap((c) => (c?.id && creatureBuildSpecs[c.id]
          ? [{ id: c.id, name: creatureBuildSpecs[c.id].name, by: isSpecies(c.by) ? c.by : 'marten', day: clamp(c.day) }] : []))
        : [];
      state.ecology = {
        fertility: unsigned(saved.ecology.fertility) ? Math.min(10, saved.ecology.fertility) : 0,
        humidity: unsigned(saved.ecology.humidity) ? Math.min(10, saved.ecology.humidity) : 0,
        nutrients: unsigned(saved.ecology.nutrients) ? Math.min(20, saved.ecology.nutrients) : 0,
        constructions,
      };
    }
    if (Array.isArray(saved.discoveries)) {
      state.discoveries = [...new Set(saved.discoveries.filter((id) => Boolean(discoverySpecs[id])))];
    }
    if (Array.isArray(saved.felledTrees)) {
      state.felledTrees = pruneFelledTrees(saved.felledTrees, day, treeRegrowDaysFor(state))
        .map((entry) => ({ id: String(entry.id || ''), x: entry.x, y: entry.y, felledDay: entry.felledDay }))
        .filter((entry) => entry.id);
    }
    return recoverMistJobs(state);
  }

  const FrontierRules = Object.freeze({
    version, dayMs, seasonDays, clans, cards, footprintIds, items, itemIds, foodOrder, itemCount, foodTotal,
    itemCategory, categoryStock,
    create, founderOffer, open, clock, advance, canDraw, draw, take,
    handCost, handCosts, checkPlacement, place, move, upgradeCost, upgradeCosts, upgrade, storageCapacity, storageRoom, itemRoom, woodCap, woodPerDay, availableWood,
    canFastForward, fastForward, landHints, snapLand, fruitStage, showcase, landsShowcase, activity, nextActivityAt, rename, proposals, decide, restore,
    canRitual, drawRitual, altarOfferingCost, altarDailyUsed, altarDailyCap: ALTAR_DAILY_CAP, offerToAltar,
    flockStatus, shearFlock, milkFlock, butcherFlock, advanceCreatures, species: speciesTable, stageOf,
    speciesStatus, gatherSpecies, butcherSpecies, petCreature, handFeedCreature, ecologyStatus,
    recommendOffer, cardTags, discoverySpecs, speciesIds, creaturesOf, gatherUnitPer, gatherUnitCap,
    morningCouncil, encounterCouncil, eventCouncil, assembleCouncil, decideAssembly,
    campfireStatus, refuelCampfire, shelterUpgradeCosts, upgradeShelter, assistBuild, campShowcase,
    buildingUpgradePerk, coexistenceCap,
    homePlan, techStatus, techEffectTag, techTags, research, creatureCatalog, codexEntries, markSeen,
    nativeChopSites, nextChopSite, autoDevelop, treeRegrowDaysFor, treeStage,
    trackOrder, trackSpec, unlockState, pendingUnlocks, ackUnlock, unlockOpen,
    residentGrowth, residentStage, residentStageBonuses, residentAppearance, careerStatus, chooseCareer, careerOrderStatus, assignCareerWork, familyProposals, welcomeDescendant,
    mistRegions, decideMist, solveMist, actMistBattle, travelMist, tradeMist,
    expeditionAccess, expeditionRoster, startExpedition, actExpedition, returnExpedition, claimExpeditionSupplies, equipExpeditionGear,
    weatherEffect,
  });
  if (commonJS) module.exports = FrontierRules;
  if (typeof window !== 'undefined') window.FrontierRules = FrontierRules;
})();
