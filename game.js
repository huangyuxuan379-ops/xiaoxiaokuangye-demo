(() => {
  'use strict';

  const { cards, drawOffer } = window.Ecology;
  const calendar = window.Calendar;
  const disasters = window.Disasters;
  const island = window.Island;
  const orbit = window.IslandOrbit;
  const scale = window.EntityScale;
  const mergeRules = window.FacilityMerge;
  const life = window.Life;
  const campRules = window.Camp;
  const wisdom = window.Wisdom;
  const tribes = window.Tribes;
  const cities = window.Cities;
  const diplomacy = window.Relations;
  const federation = window.Federation;
  const adaptation = window.Adaptation;
  const $ = (id) => document.getElementById(id);
  const saveKey = 'fangcun-shengsheng-v12';
  const secondIslandKey = 'fangcun-shengsheng-second-island-v1';
  const seasonMs = 8000;
  const selfSustainSeasons = calendar.yearLength * 2;
  const dialog = $('dialog');
  const worldView = document.body.hasAttribute('data-world-view');
  const newDisasterSeed = () => Math.floor(Math.random() * 0x100000000);
  const starterCards = [
    { id: 'pond', title: '放下蓄雨池', note: '从手牌拖上岛。只要放得下，岛面哪里都可以。' },
    { id: 'soil', title: '铺一片沃土', note: '沃土能养草。和池子相邻会更容易给草留出一块好地。' },
    { id: 'grass', title: '种下第一丛露草', note: '拖动时看水和肥力能不能送到草边，落点由你决定。' },
    { id: 'rabbit', title: '让团角兔住进来', note: '兔子吃草。拖动时能看到附近有没有它的食物。' },
    { id: 'fungus', title: '让养分回到沃土', note: '腐殖菌吃食余，把养分送回沃土。拖动看这两条路。' },
    { id: 'rain', title: '给岛上下一场春雨', note: '把「甘霖」拖到岛的右上角，放进「气候」位。' },
  ];
  const oldStarterSites = [['pond', 345, 280], ['soil', 426, 360], ['rabbit', 609, 267]];
  const startingState = (awaitingClan = true) => ({
    nodes: [], lands: [], climate: null, hand: [], offer: [], draws: 0, achieved: false, onboarding: false,
    awaitingClan, camp: null, firstSession: awaitingClan, firstRecap: null, openingIssued: null,
    tutorialVersion: 2, starterStarted: false,
    improvements: [], tribes: [], cities: [], lastCityImpact: null, relations: [], pendingBuff: null, lastBuff: null,
    federation: null, lastFederalImpact: null,
    disasterSeed: newDisasterSeed(), preparedTurn: null, lastDisaster: null, lastEcologyRecovery: null,
    adaptation: [], adaptationReports: [],
    showTerritory: true, nextUid: 1, season: 0, running: false,
  });
  const isCard = (id) => typeof id === 'string' && Object.hasOwn(cards, id);
  const isWeather = (id) => isCard(id) && cards[id].category === 'weather';
  const isLand = (id) => isCard(id) && cards[id].category === 'land';
  const isBuff = (id) => isCard(id) && cards[id].category === 'buff';
  const isPreparation = (id) => isCard(id) && cards[id].category === 'prepare';
  const isEntity = (id) => isCard(id) && !isWeather(id) && !isLand(id) && !isBuff(id) && !isPreparation(id);
  const positiveUid = (uid) => Number.isSafeInteger(uid) && uid > 0 && uid < 1e9;
  const campSites = {
    hall: { x: 555, y: 205, kind: 'camp-hall' },
    granary: { x: 645, y: 317, kind: 'camp-granary' },
    cistern: { x: 549, y: 365, kind: 'camp-cistern' },
  };
  let persistNewSeed = false;

  function starterNeeded(game) {
    return starterCards.findIndex(({ id }) => isWeather(id) ? !game.climate
      : !game.nodes.some((node) => node.id === id && (!cards[id].trophic || node.population > 0)));
  }

  function supplyStarter(game) {
    if (!game.onboarding || !game.starterStarted) return;
    const need = starterCards[starterNeeded(game)]?.id;
    if (need && !game.hand.some(({ id, resident }) => id === need
      && (!resident || !cards[id].trophic || resident.population > 0))) game.hand.push({ id: need });
  }

  const hasLivingCard = (game, id) => game.nodes.some((node) => node.id === id && node.population > 0);

  function supplyCampOpening(game) {
    const { camp, openingIssued, season } = game;
    if (!camp || openingIssued === null || openingIssued >= 3) return;
    const [plant, animal, fungus] = campRules.clans[camp.clan].kit;
    // The first season gets a two-link food chain. The third card answers its first report.
    const next = openingIssued === 0 ? plant : openingIssued === 1 && hasLivingCard(game, plant) ? animal
      : openingIssued === 2 && season > camp.foundedTurn ? fungus : null;
    if (!next) return;
    if (!game.hand.some(({ id }) => id === next) && !hasLivingCard(game, next)) game.hand.push({ id: next });
    game.openingIssued += 1;
  }

  function pristineLegacyTutorial(game) {
    if (game.tutorialVersion === 2 || game.onboarding !== true || game.season || game.draws
      || game.hand?.length || game.offer?.length || game.lands?.length || game.climate !== 'rain') return false;
    return game.nodes?.length === 3 && oldStarterSites.every(([id, x, y], i) => {
      return game.nodes[i]?.id === id && game.nodes[i]?.x === x && game.nodes[i]?.y === y;
    });
  }

  // A placement accepted by an older build is still valid to load, even if its new footprint is larger.
  const savedSite = (patches, entry) => !scale.blocked(patches, [], entry)
    || (entry.mergeLevel !== 2 && !island.canPlace(patches, [], entry));

  function restoreCityImpact(saved, founded, season) {
    if (season < 1 || saved?.season !== season || !Array.isArray(saved.byOwner)) return null;
    const byOwner = founded.filter((city) => city.founded).flatMap(({ owner }) => {
      const row = saved.byOwner.find((entry) => entry?.owner === owner);
      if (!row || ![row.cistern, row.pantry].every((value) => Number.isSafeInteger(value) && value >= 0)) return [];
      return [{ owner, cistern: row.cistern, pantry: row.pantry }];
    });
    return byOwner.length ? { season, byOwner } : null;
  }

  function restoreFederalImpact(saved, season) {
    if (season < 1 || saved?.season !== season || saved.working !== true
      || ![saved.water, saved.food].every((value) => Number.isSafeInteger(value) && value >= 0)) return null;
    return { season, water: saved.water, food: saved.food, working: true };
  }

  function restoreDisaster(saved, turn) {
    if (!saved || !Object.hasOwn(disasters.types, saved.kind) || !Number.isSafeInteger(saved.season)
      || saved.season < 1 || saved.season > turn || ![-1, 0, 1].includes(saved.rainDelta)
      || ![saved.loss, saved.prevented].every((value) => Number.isSafeInteger(value) && value >= 0)) return null;
    const { season, kind, rainDelta, loss, prevented } = saved;
    const lines = (value, max) => Array.isArray(value)
      ? value.filter((entry) => typeof entry === 'string').slice(0, max).map((entry) => entry.slice(0, 240)) : [];
    return { season, kind, rainDelta, loss, prevented, prepared: saved.prepared === true,
      federated: saved.federated === true, affected: lines(saved.affected, 32), relief: lines(saved.relief, 16),
      damaged: lines(saved.damaged, 2).filter((work) => work === 'canal' || work === 'granary') };
  }

  function restoreEcologyRecovery(saved, turn) {
    if (!Number.isSafeInteger(saved?.season) || saved.season < 1 || saved.season > turn || !Array.isArray(saved.names)) return null;
    const names = saved.names.filter((name) => typeof name === 'string').slice(0, 32).map((name) => name.slice(0, 40));
    return names.length ? { season: saved.season, names } : null;
  }

  function restoreAdaptationReports(saved, projects, turn) {
    if (!Array.isArray(saved)) return [];
    return projects.filter(({ built }) => built !== null).flatMap(({ owner, kind, built }) => {
      const result = saved.find((entry) => entry?.owner === owner && entry.kind === kind);
      if (!result || !Number.isSafeInteger(result.season) || result.season <= built || result.season > turn
        || !Number.isSafeInteger(result.amount) || result.amount < 0) return [];
      return [{ owner, kind, season: result.season, amount: result.amount,
        prepared: result.prepared === true, active: result.active === true }];
    });
  }

  function load(rawOverride = null) {
    try {
      const currentSave = rawOverride ?? localStorage.getItem(saveKey);
      const saved = JSON.parse(currentSave ?? localStorage.getItem('fangcun-shengsheng-v11')
        ?? localStorage.getItem('fangcun-shengsheng-v10') ?? localStorage.getItem('fangcun-shengsheng-v9')
        ?? localStorage.getItem('fangcun-shengsheng-v8') ?? localStorage.getItem('fangcun-shengsheng-v7')
        ?? localStorage.getItem('fangcun-shengsheng-v6')
        ?? localStorage.getItem('fangcun-shengsheng-v5')
        ?? localStorage.getItem('fangcun-shengsheng-v4')
        ?? localStorage.getItem('fangcun-shengsheng-v3')
        ?? localStorage.getItem('fangcun-shengsheng-v2')
        ?? localStorage.getItem('fangcun-shengsheng-v1'));
      if (!saved || typeof saved !== 'object') {
        persistNewSeed = !currentSave;
        return startingState();
      }
      if (pristineLegacyTutorial(saved) || (saved.tutorialVersion !== 2 && Array.isArray(saved.nodes) && !saved.nodes.length
        && !saved.lands?.length && !saved.draws && !saved.season && !saved.climate && !saved.hand?.length && !saved.offer?.length)) {
        persistNewSeed = true;
        return startingState();
      }
      const patches = island.patches(Array.isArray(saved.lands) ? saved.lands : []);
      const nodes = [];
      const uids = new Set();
      let nextUid = positiveUid(saved.nextUid) ? saved.nextUid : 1;
      const hydrate = (node) => {
        const uid = positiveUid(node.uid) && !uids.has(node.uid) ? node.uid : nextUid++;
        uids.add(uid);
        nextUid = Math.max(nextUid, uid + 1);
        return life.initialize({ ...node, uid });
      };
      const rawNodes = Array.isArray(saved.nodes) ? saved.nodes
        : Array.isArray(saved.board) && saved.board.length === 16 ? saved.board.map((id, i) => ({
          id, x: 500 + (i % 4 - 1.5) * 89, y: 295 + (Math.floor(i / 4) - 1.5) * 58,
        })) : [];
      for (const node of rawNodes) {
        if (node && isEntity(node.id) && savedSite(patches, node)) {
          nodes.push(hydrate(node));
        }
      }
      const hand = [];
      for (const entry of Array.isArray(saved.hand) ? saved.hand : []) {
        const id = typeof entry === 'string' ? entry : entry?.id;
        if (!isCard(id)) continue;
        const resident = isEntity(id) && entry?.resident?.id === id ? hydrate(entry.resident) : null;
        hand.push(resident ? { id, resident } : { id });
      }
      const improvements = [];
      for (const entry of Array.isArray(saved.improvements) ? saved.improvements : []) {
        if (improvements.length >= wisdom.maxImprovements) break;
        if (!entry || typeof entry.kind !== 'string' || !Object.hasOwn(wisdom.features, entry.kind)
          || !positiveUid(entry.owner) || improvements.some(({ owner }) => owner === entry.owner)
          || !savedSite(patches, entry)) continue;
        const { kind, x, y, owner } = entry;
        improvements.push({ kind, x, y, owner });
        nextUid = Math.max(nextUid, owner + 1);
      }
      const settlements = tribes.restore(saved.tribes, patches);
      const cityRecords = cities.restore(saved.cities, settlements, patches);
      const season = Number.isSafeInteger(saved.season) && saved.season >= 0 ? saved.season : 0;
      const projects = adaptation.restore(saved.adaptation, settlements, cityRecords, nodes);
      persistNewSeed = !disasters.validSeed(saved.disasterSeed);
      const disasterSeed = persistNewSeed ? newDisasterSeed() : saved.disasterSeed;
      const upcoming = disasters.forecast(disasterSeed, season + 1);
      const preparedTurn = upcoming && saved.preparedTurn === season + 1 ? saved.preparedTurn : null;
      for (const tribe of settlements) nextUid = Math.max(nextUid, tribe.owner + 1);
      const game = {
        nodes,
        lands: patches.slice(1).map(({ id, x, y }) => ({ id, x, y })),
        climate: isWeather(saved.climate) ? saved.climate : null,
        hand, improvements, nextUid, tribes: settlements, cities: cityRecords,
        lastCityImpact: restoreCityImpact(saved.lastCityImpact, cityRecords, season),
        federation: federation.restore(saved.federation, settlements, cityRecords, patches),
        lastFederalImpact: restoreFederalImpact(saved.lastFederalImpact, season),
        disasterSeed, preparedTurn, lastDisaster: restoreDisaster(saved.lastDisaster, season),
        lastEcologyRecovery: restoreEcologyRecovery(saved.lastEcologyRecovery, season),
        adaptation: projects, adaptationReports: restoreAdaptationReports(saved.adaptationReports, projects, season),
        relations: diplomacy.restore(saved.relations, settlements, patches), showTerritory: saved.showTerritory !== false,
        pendingBuff: isBuff(saved.pendingBuff) ? saved.pendingBuff : null,
        lastBuff: diplomacy.restoreBuff(saved.lastBuff, settlements),
        season, onboarding: saved.onboarding === true && season === 0,
        awaitingClan: saved.awaitingClan === true || (saved.onboarding === true && !saved.starterStarted
          && !nodes.length && !hand.length && season === 0),
        camp: campRules.restore(saved.camp, season),
        tutorialVersion: 2, starterStarted: saved.tutorialVersion === 2 ? saved.starterStarted === true : saved.onboarding === true,
        running: saved.onboarding !== true && saved.running === true && (!upcoming || preparedTurn !== null)
          && nodes.some(({ id }) => cards[id].trophic),
        offer: Array.isArray(saved.offer) && saved.offer.length === 3 && new Set(saved.offer).size === 3
          && saved.offer.every(isCard) ? saved.offer : [],
        draws: Number.isSafeInteger(saved.draws) && saved.draws >= 0 ? saved.draws : 0,
        achieved: saved.achieved === true,
      };
      if (game.camp || game.awaitingClan) game.onboarding = false;
      game.openingIssued = game.camp && Number.isInteger(saved.openingIssued)
        && saved.openingIssued >= 0 && saved.openingIssued <= 3 ? saved.openingIssued : null;
      game.firstSession = game.awaitingClan || (saved.firstSession === true && Boolean(game.camp)
        && (game.openingIssued !== null || Object.values(game.camp.levels).every((level) => level === 1)));
      const recap = saved.firstRecap;
      game.firstRecap = game.firstSession && game.camp && recap?.season === season ? {
        season,
        fed: recap.fed === true, returned: recap.returned === true,
        issue: typeof recap.issue === 'string' ? recap.issue.slice(0, 160) : '',
        uid: nodes.some((node) => node.uid === recap.uid) ? recap.uid : null,
      } : null;
      if (game.onboarding && saved.tutorialVersion !== 2) persistNewSeed = true;
      supplyStarter(game);
      supplyCampOpening(game);
      return game;
    } catch {
      return startingState();
    }
  }

  function save() {
    if (sampleBackup) return;
    try {
      localStorage.setItem(saveKey, JSON.stringify(state));
    } catch {
      // The current game remains playable when storage is unavailable.
    }
  }

  let state = load();
  let sampleBackup = null;
  let sampleMode = null;
  let view = 'map';
  let settlementPanel = 'tribes';
  let selected = null;
  let offerFocus = worldView ? null : 1;
  let founderFocus = null;
  let sessionFeedback = '';
  let sessionFeedbackTone = 'ok';
  let catalogPosition = null;
  let report = null;
  let starterResult = null;
  let dragging = null;
  let roundIndex = 0;
  let liveRounds = [];
  let timer;
  let focusedTribe = null;
  let focusedRelation = null;
  let message = state.hand.length || state.nodes.length || state.climate
    ? '继续布置你的孤岛。' : '从一张造物牌开始。';

  const slotDefs = [
    ['植物', ['grass', 'berry', 'sedge']], ['取食者', ['rabbit', 'marten']],
    ['捕食者 · 选配', ['fox']], ['分解', ['fungus']],
    ['沃土', ['soil']], ['储水', ['pond', 'marsh']], ['天时', ['rain', 'mist']],
  ];
  const flowNames = { water: '水', fertility: '肥力', grass: '青草', fruit: '果实', prey: '猎物', waste: '食余', nutrient: '回流养分' };
  const flowColors = { water: '#317fa6', fertility: '#a46b25', grass: '#428046', fruit: '#a16b24', prey: '#a13a5c', waste: '#a25039', nutrient: '#617d36' };
  let camera = { x: 0, y: 0, width: island.width, height: island.height, angle: 0 };
  let customCamera = null;
  let worldAngle = 0;
  let cinemaReturnCamera = null;
  let worldFocus = 'overview';
  let worldCameraFrame = null;
  let worldAmbientPaused = false;
  let terrainKey = '';
  let engineTerrainKey = '';
  let engineTerrain = '';
  const living = window.LivingScene.create({ board: $('board'), getCamera: () => camera,
    project: orbit.project, onFrame: (poses) => sceneEngine?.setPoses(poses) });
  const position = (point) => {
    if (worldEngine) return `--ground-x:${point.x};--ground-y:${point.y}`;
    const { x, y } = orbit.project(point, camera.angle);
    return `--x:${100 * (x - camera.x) / camera.width}%;--y:${100 * (y - camera.y) / camera.height}%`;
  };
  const groundRank = (point) => Math.round(orbit.project(point, camera.angle).y);
  const mapSvgIds = ['flows', 'occupied-footprints', 'placement-links', 'territory', 'relations-map', 'federation-map'];
  const mapLayer = (id) => $(id).firstElementChild;
  const portraits = {
    rabbit: [114, 137, 194, 205], marten: [516, 137, 221, 204], fox: [927, 152, 221, 187],
    grass: [94, 556, 246, 175], berry: [467, 501, 318, 254], sedge: [928, 518, 210, 220],
    fungus: [110, 952, 219, 201], pond: [492, 949, 261, 216], marsh: [492, 949, 261, 216], soil: [902, 971, 265, 176],
  };
  const artUrl = (id) => $(id)?.getAttribute('href');
  const engineOptions = {
    scene: $('scene'), board: $('board'), host: $('engine-layer'),
    backdrop: $('engine-layer').dataset.backdrop, atlas: artUrl('life-atlas'),
    symbols: $('life-atlas').parentElement, portraits,
  };
  let worldEngine = worldView ? window.Island3D?.create({
    scene: $('scene'), layer: $('engine-layer'), onFrame: frameWorld3D,
    onLoss() {
      firstWorld?.destroy();
      worldEngine = firstWorld = null;
      sceneEngine = window.IslandEngine?.create(engineOptions);
      if (dragging) cancelPlacement();
      else render();
    },
  }) : null;
  let sceneEngine = worldEngine ?? window.IslandEngine?.create(engineOptions);
  let firstWorld = worldEngine && window.WorldFirst3D?.create($('scene'), worldEngine.project);
  const founderSites = {
    orc: { x: 366, y: 249 }, elf: { x: 498, y: 232 }, human: { x: 631, y: 266 },
  };
  const founderPins = Object.entries(campRules.clans).map(([id, clan]) => ({
    id, name: clan.name, card: cards[clan.kit[0]].name, point: founderSites[id],
  }));

  function frameWorld3D() {
    if (!worldEngine) return;
    firstWorld?.frame();
    const board = $('board');
    const projection = worldEngine.planeTransform();
    if (board.style.getPropertyValue('--world-ground') !== projection) board.style.setProperty('--world-ground', projection);
    for (const element of board.querySelectorAll('[style*="--ground-x"]')) {
      const style = element.style;
      const node = element.dataset.dragNode ? state.nodes[Number(element.dataset.index)] : null;
      const point = worldEngine.getPose(node?.uid) ?? {
        x: Number(style.getPropertyValue('--ground-x')), y: Number(style.getPropertyValue('--ground-y')),
      };
      const lift = node ? worldEngine.hitHeight(node) : element.dataset.campStructure ? 18 : 0;
      const { x, y, visible, depth } = worldEngine.projectLocal(point, lift);
      element.toggleAttribute('data-off-camera', !visible);
      if (!visible) continue;
      const left = `${x.toFixed(2)}px`;
      const top = `${y.toFixed(2)}px`;
      if (style.getPropertyValue('--three-x') !== left) style.setProperty('--three-x', left);
      if (style.getPropertyValue('--three-y') !== top) style.setProperty('--three-y', top);
      style.setProperty('--rank', String(Math.round((1 - depth) * 100000)));
    }
    const angle = worldEngine.getView().angle;
    const degrees = (Math.round(angle * 180 / Math.PI) + 360) % 360;
    $('world-orbit-label').textContent = degrees ? `${degrees}°` : '正面';
  }
  const islandAudio = window.IslandAudio?.create();
  const sprite = (id, attrs = 'class="sprite" aria-hidden="true"', onMap = false) => {
    const portraitId = id === 'berry-bare' ? 'berry' : id;
    if (Object.hasOwn(portraits, portraitId)) {
      const crop = portraits[portraitId];
      const scale = 100 / Math.max(crop[2], crop[3]);
      const width = crop[2] * scale;
      const height = crop[3] * scale;
      const view = onMap ? `${(100 - width) / 2} ${100 - height} ${width} ${height}` : '0 0 100 100';
      const fruit = id === 'berry' ? '<g fill="#bd694a" stroke="#79543a" stroke-width="1"><circle cx="31" cy="48" r="4"/><circle cx="54" cy="36" r="4"/><circle cx="71" cy="50" r="4"/></g>' : '';
      return `<svg ${attrs} viewBox="${view}"${onMap ? ' preserveAspectRatio="none"' : ''}><svg x="${(100 - width) / 2}" y="${100 - height}" width="${width}" height="${height}" viewBox="${crop.join(' ')}" overflow="hidden"><use href="#life-atlas"></use></svg>${fruit}</svg>`;
    }
    const sheet = document.getElementById('inline-sprites') ? '' : 'assets/sprites.svg';
    return `<svg ${attrs} viewBox="0 0 100 100"${onMap ? ' preserveAspectRatio="none"' : ''}><use href="${sheet}#${id}"></use></svg>`;
  };
  const selectedId = () => state.hand[selected]?.id;
  const facilityName = (id, node) => (node?.mergeLevel === 2 ? mergeRules.recipes[id]?.name : null) ?? cards[id].name;
  const capacityText = (node) => `${node.id === 'soil' ? '肥力' : '储水'} ${life.storageCapacity(node)}`;
  const hasLife = () => state.nodes.some(({ id, population }) => cards[id].trophic && population > 0);
  const needsCampPlacement = () => state.camp && state.season === state.camp.foundedTurn
    ? campRules.clans[state.camp.clan].kit.slice(0, state.openingIssued === null ? 3 : 2)
      .filter((id) => !hasLivingCard(state, id)) : [];
  const needsOpeningFungus = () => state.firstSession && state.camp && state.openingIssued !== null
    && state.season === state.camp.foundedTurn + 1 && state.hand.some(({ id }) => id === 'fungus')
    && !hasLivingCard(state, 'fungus');
  const openingCard = () => needsCampPlacement()[0] ?? (needsOpeningFungus() ? 'fungus' : null);
  const canAdvance = () => !state.awaitingClan && (state.camp ? !needsCampPlacement().length : hasLife());
  const hasBuffPool = () => state.tribes.filter(({ stage }) => stage >= 1).length >= 2;
  const nextDisaster = () => disasters.forecast(state.disasterSeed, state.season + 1);
  const isPrepared = () => state.preparedTurn === state.season + 1;
  const currentHazard = () => {
    const warning = nextDisaster();
    return warning ? { kind: warning.kind, prepared: isPrepared() } : null;
  };
  const cardStyle = (id) => `card-${cards[id].category} ${isPreparation(id) ? 'prepare-card' : isBuff(id) ? 'buff-card' : ''}`;
  const cardHabitat = {
    plant: [0, 0], herbivore: [50, 0], predator: [50, 0], decomposer: [100, 0],
    building: [0, 100], terrain: [50, 100], land: [50, 100], weather: [100, 100],
    buff: [100, 0], prepare: [100, 100],
  };
  const cardSummaries = {
    grass: '长出青草，喂团角兔', berry: '结出青果，喂果狸', sedge: '远处取水，长出嫩叶',
    rabbit: '取食青草，饱食可繁殖', marten: '取食青果，饱食可繁殖', fox: '捕食兔群和狸群',
    fungus: '分解食余，肥力回到沃土', soil: '蓄存肥力，供草木生长',
    pond: '供应水源；相邻两座可合并', marsh: '储水养果树；两座可合并',
    shoal: '接在岛岸，增加落点', terrace: '接上大片新地',
  };
  const cardSummary = (card) => cardSummaries[card.id] ?? card.role;

  function cardArt(card, grip = false) {
    const [x, y] = cardHabitat[card.trophic ?? card.category];
    return `<span class="card-art"${grip ? ' data-card-grip' : ''} style="--art-x:${x}%;--art-y:${y}%">${sprite(card.id)}</span>`;
  }

  function paperCard(card) {
    return `<span class="paper-card">${cardArt(card)}<span class="card-inscription">
      <small class="card-category">${card.label}</small><b class="card-name">${card.name}</b>
      <small class="card-role">${cardSummary(card)}</small></span></span>`;
  }
  const known = () => [
    ...state.nodes.filter(({ id, population }) => !cards[id].trophic || population > 0).map(({ id }) => id),
    ...state.lands.map(({ id }) => id),
    ...state.hand.filter(({ resident }) => !resident || !cards[resident.id].trophic || resident.population > 0).map(({ id }) => id),
    state.climate,
  ].filter(Boolean);
  const populationUnit = (node) => cards[node.id].trophic === 'plant' ? '株'
    : cards[node.id].trophic === 'decomposer' ? '簇' : '只';
  const homes = () => state.tribes.map(({ home }) => home);
  const stations = () => state.relations.flatMap(({ work }) => work ? [work] : []);
  const occupiedSites = (except = null) => [
    ...state.nodes.filter(({ uid }) => uid !== except), ...state.improvements,
    ...homes().map((site) => ({ ...site, kind: 'home' })),
    ...stations().map((site) => ({ ...site, kind: 'station' })),
    ...(state.camp ? Object.values(campSites) : []),
  ];
  const relationKey = ({ a, b }) => `${a}-${b}`;
  const tribeByOwner = (owner) => state.tribes.find((tribe) => tribe.owner === owner);
  const cityByOwner = (owner) => state.cities.find((city) => city.owner === owner);
  const seasonLabel = (turn) => calendar.at(turn).label;
  const signed = (value) => value > 0 ? `+${value}` : String(value);
  const escapeText = (value) => String(value).replace(/[&<>"']/g, (char) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  })[char]);
  const eventNames = {
    contact: '初次接触', trade: '资源交换', alliance: '共建补给站',
    resource: '资源争执', territory: '领地争执', reconcile: '关系缓和', visit: '部落互访',
    buff_trade: '通商符 · 成交', buff_mediation: '和解书 · 停争', buff_alliance: '盟誓令 · 立盟',
    technology: '技术交流',
  };
  const federalProjects = {
    canal: { name: '联邦水渠', detail: '水渠连通两端。当地缺水时，每季可从另一端的水源调来 1 点水。' },
    granary: { name: '联邦粮仓', detail: '两端附近的植物各多出 2 点储粮空间，用来收存原本会装不下的产粮。' },
  };
  const federalLabels = { member: '联邦成员', watch: '留盟观察', eligible: '可加入', waiting: '暂未加入' };
  const federalEventNames = { found: '成立', join: '加入', leave: '退出', canal: '修渠', granary: '建仓', share: '物资调剂', relief: '灾期支援',
    damage: '工程受损', repair_aid: '重建调拨', repair: '修缮进度', reopen: '修复完工' };
  const federalView = (patches) => federation.inspect({ ...state, patches, hazard: currentHazard() });
  const adaptationImpact = {
    flood: (amount) => `保住 ${amount} 点肥力`,
    drought: (amount) => `补入 ${amount} 点备用水`,
    cold: (amount) => `用备粮顶上 ${amount} 点额外口粮`,
  };
  const adaptationLabel = { flood: '堤', drought: '水', cold: '粮' };
  const tribeName = (tribe) => {
    const peers = state.tribes.filter(({ id }) => id === tribe.id);
    const ordinal = peers.findIndex(({ owner }) => owner === tribe.owner) + 1;
    const title = cityByOwner(tribe.owner)?.founded ? '城邦' : tribe.kind === 'plant' ? '根族' : '部落';
    return `${cards[tribe.id].name}${title}${peers.length > 1 ? ` · ${ordinal}` : ''}`;
  };
  const tribeColors = {
    grass: '#386b4b', berry: '#81623b', sedge: '#317678',
    rabbit: '#aa513a', marten: '#986121', fox: '#7c506b',
  };

  function showDialog(kicker, title, contents, mode = '') {
    dialog.dataset.mode = mode;
    $('dialog-eyebrow').textContent = kicker;
    $('dialog-title').textContent = title;
    $('dialog-content').innerHTML = contents;
    if (!dialog.open) dialog.showModal();
    if (mode) dialog.scrollTop = 0;
    pauseWorld();
  }

  const clanTone = { orc: '#ce642d', elf: '#169977', human: '#387acc' };
  function founderOffer(focus = null) {
    if (!state.awaitingClan) return;
    founderFocus = Object.hasOwn(campRules.clans, focus) ? focus : null;
    if (worldView && founderFocus) {
      foundCamp();
      return;
    }
    renderFirstSession();
    if (founderFocus) $('first-founder-options').querySelector(`[data-clan="${founderFocus}"]`)?.focus({ preventScroll: true });
  }

  function foundCamp() {
    const clan = campRules.clans[founderFocus];
    if (!state.awaitingClan || !clan) return;
    const camp = campRules.create(founderFocus, newDisasterSeed(), state.season, worldView ? 2 : undefined);
    if (!camp) return;
    state.camp = camp;
    state.awaitingClan = false;
    state.onboarding = false;
    state.climate = clan.climate;
    state.nodes = [
      life.initialize({ id: clan.pool, x: 366, y: 279, uid: state.nextUid++ }),
      life.initialize({ id: 'soil', x: 423, y: 363, uid: state.nextUid++ }),
    ];
    state.hand = [];
    state.openingIssued = 0;
    founderFocus = null;
    sessionFeedback = '';
    if (dialog.open) dialog.close();
    commit(`${clan.name}营地已建立。先种下${cards[clan.kit[0]].name}。`, true);
    islandAudio?.play('place');
  }

  const startingHints = {
    grass: '按住下方的露草，拖到水池和沃土附近松手。',
    sedge: '按住下方的云苇，拖到水池和沃土附近松手。',
    berry: '按住下方的青果树，拖到浅泽和沃土附近松手。',
    rabbit: '把团角兔拖到草丛附近，让它找得到食物。',
    marten: '把果狸拖到青果树附近，让它找得到果实。',
    fungus: '把腐殖菌放在动物和沃土附近，让养分回到土里。',
  };
  const founderTraits = { orc: '草食多收木', elf: '果食多收粮', human: '升级少花木' };
  const founderNotes = { orc: '云苇能从较远处取水。', elf: '在浅泽边种下果树。', human: '从一丛露草开始营建。' };

  function sessionProjects() {
    if (!state.camp) return [];
    const sequence = state.firstRecap?.issue.includes('水') ? ['cistern', 'granary', 'hall']
      : state.camp.clan === 'elf' ? ['granary', 'hall', 'cistern'] : ['hall', 'cistern', 'granary'];
    return sequence.map((id) => ({ id, ...campRules.inspect(state.camp, id) }));
  }

  function updateSessionFeedback(text = '', tone = 'ok') {
    sessionFeedback = text;
    sessionFeedbackTone = tone;
    const node = $('session-feedback');
    node.hidden = !text;
    node.textContent = text;
    node.dataset.tone = tone;
  }

  const drawWait = (camp) => Math.max(0, campRules.nextTokenTurn(camp) - state.season);
  const firstDraftPending = () => state.firstSession && state.camp && state.openingIssued !== null;

  function renderFirstSession() {
    const panel = $('first-session');
    panel.hidden = !state.firstSession;
    if (panel.hidden) {
      delete document.body.dataset.firstSession;
      firstWorld?.sync();
      return;
    }
    const camp = state.camp;
    const needed = needsCampPlacement();
    const nextCard = openingCard();
    const staged = state.openingIssued !== null;
    const projects = sessionProjects();
    const ready = !staged && projects.find((project) => project.ready);
    const firstTurn = camp && state.season === camp.foundedTurn;
    const canDraft = staged && camp && (state.offer.length || camp.token);
    const phase = state.awaitingClan ? 'choose' : nextCard ? 'place'
      : firstTurn ? 'season' : canDraft ? 'draft' : ready ? 'upgrade' : 'reward';
    document.body.dataset.firstSession = phase;
    const pick = $('first-founder-options');
    const detail = $('founder-detail');
    pick.hidden = detail.hidden = phase !== 'choose';
    const action = $('session-action');
    action.hidden = phase === 'place';
    action.disabled = false;
    delete action.dataset.kind;
    let title;
    let body;
    let kicker;
    if (phase === 'choose') {
      kicker = worldView ? '序章' : '01 / 04 · 选择领队牌';
      title = worldView ? '选择领队' : '用第一张牌开辟你的岛';
      body = worldView ? '三族带来不同的起手牌。' : '选择领队牌，决定先在岛上种什么。';
      pick.innerHTML = Object.entries(campRules.clans).map(([id, info]) =>
        `<button type="button" class="founder-card" data-action="founder-choice" data-clan="${id}"${worldView ? ` aria-label="与${info.name}落营，起手${cards[info.kit[0]].name}"` : ` aria-pressed="${id === founderFocus}"`}>
          <span class="founder-portrait" aria-hidden="true"></span><b class="founder-name">${info.name}</b><small class="founder-trait">${worldView ? cards[info.kit[0]].name : founderTraits[id]}</small></button>`).join('');
      const chosen = campRules.clans[founderFocus];
      detail.textContent = worldView ? '点一位领队，直接落营。' : chosen
        ? `${founderNotes[founderFocus]} 第一张：${cards[chosen.kit[0]].name}。` : '点一位领队，看看它带来的第一张牌。';
      action.hidden = worldView;
      action.disabled = !chosen;
      action.dataset.action = 'founder-confirm';
      action.textContent = chosen ? `用${chosen.name}牌开局` : '先选择领队牌';
    } else if (phase === 'place') {
      kicker = nextCard === 'fungus' && staged ? '03 / 04 · 第一季回执' : staged
        ? (nextCard === campRules.clans[camp.clan].kit[0] ? '02 / 04 · 植物牌' : '02 / 04 · 动物牌')
        : `02 / 04 · 安置生灵 ${3 - needed.length}/3`;
      title = `安置${cards[nextCard].name}`;
      body = startingHints[nextCard];
      if (worldView && nextCard !== 'fungus') {
        kicker = `${cards[nextCard].label}牌`;
        title = cards[nextCard].name;
        body = needsCampPlacement().includes(campRules.clans[camp.clan].kit[0])
          ? '拖到池边种下' : '拖到食物附近，让它安家';
      }
      if (nextCard === 'fungus' && staged && state.firstRecap) {
        const { issue, fed } = state.firstRecap;
        const animal = cards[campRules.clans[camp.clan].kit[1]].name;
        body = `${issue ? `首季：${issue} ` : fed ? `${animal}吃到了食物，还没有养分回流。` : ''}${body}`;
      }
    } else if (phase === 'season') {
      kicker = '03 / 04 · 第一次收成';
      title = worldView ? '第一口食物' : '让岛自己运转一季';
      body = worldView ? '让刚安家的动物出去找食。' : staged ? '看看刚放进岛上的动物能不能找到食物。' : '看动物找食，也看看哪些水和养分没能送到。';
      action.dataset.action = 'advance';
      action.textContent = worldView ? '出发觅食' : '过第一季';
    } else if (phase === 'draft') {
      kicker = '04 / 04 · 首次抽卡';
      title = worldView ? '岛的下一步' : state.offer.length ? '选一张牌，决定岛的下一步' : '第一张抽卡券到手了';
      body = worldView ? '三张新牌，留一张上岛。' : '翻看三张牌，只能带走一张。先想想岛上缺的是落点、水源，还是生灵。';
      action.dataset.action = 'draw';
      action.textContent = state.offer.length ? '继续选牌 · 三选一' : worldView ? '翻开三张牌' : '抽卡 · 三选一';
    } else if (phase === 'upgrade') {
      kicker = '04 / 04 · 升级第一座建筑';
      const name = campRules.buildings[ready.id].name;
      title = `材料齐了，升级${name}`;
      body = `${ready.effect}（${ready.cost.wood} 木 · ${ready.cost.food} 粮）`;
      action.dataset.action = 'camp-upgrade';
      action.dataset.kind = ready.id;
      action.textContent = `查看${name}升级`;
    } else {
      const { issue, fed, returned } = state.firstRecap ?? {};
      const { wood = 0, food = 0 } = camp.lastYield ?? {};
      const animal = cards[campRules.clans[camp.clan].kit[1]].name;
      kicker = '03 / 04 · 本季回执';
      title = issue ? '发现一处断供' : fed && returned ? '第一条食物链接通了' : '营地有了收成';
      body = issue
        ? `${issue} 拖动岛上的生灵可调整位置，种群为零时可点开补种。`
        : fed && returned ? `${animal}找到了食物，养分也回到了沃土。`
          : staged ? '继续观察这些牌能不能接成一条食物链。' : '继续观察生灵，并积攒第一次建筑升级的材料。';
      if (staged) body += ` 距首次抽卡还有 ${drawWait(camp)} 季。`;
      else if (wood || food) body += ` 本季 +${wood} 木、+${food} 粮。`;
      action.dataset.action = 'advance';
      action.textContent = issue ? '调整好后，再过一季' : staged && state.season === camp.foundedTurn + 1
        ? '再过一季，看养分回流' : staged ? '过一季，领取抽卡券' : '再过一季，攒建材';
      if (worldView && staged && state.season === camp.foundedTurn + 1) action.textContent = '让养分回到土地';
    }
    $('session-kicker').textContent = kicker;
    $('session-title').textContent = title;
    $('session-body').textContent = body;
    updateSessionFeedback(phase === 'choose' ? '' : sessionFeedback, sessionFeedbackTone);
    firstWorld?.sync({ step: phase, clans: founderPins, card: nextCard ? cards[nextCard].name : null });
  }

  function skipFirstSession() {
    if (!state.camp || !state.firstSession) return;
    state.firstSession = false;
    state.firstRecap = null;
    sessionFeedback = '';
    if (dialog.open) dialog.close();
    commit('已进入营地经营。拖放、过季和建筑升级都在原来的岛上。');
  }

  function campArt(kind, level, tint, surface = 'map', stockpile = false) {
    const id = `craft-${surface}-${kind}-${level}`;
    const shadow = `<ellipse cx="57" cy="79" rx="39" ry="10" fill="#12233a" opacity=".31"/><ellipse cx="50" cy="78" rx="27" ry="5" fill="#172b28" opacity=".31"/>`;
    const tent = `<path d="m9 69 27-41 24-8 30 44-38 16Z" fill="url(#${id}-cloth)" stroke="#182947" stroke-width="1.8"/>
      <path d="M10 69 36 28l16 52Z" fill="#e5b875"/><path d="M16 69 36 32l13 45Z" fill="#ae6b43"/>
      <path d="m26 74 10-31 9 35Z" fill="#242035"/><path d="m19 69 16-32m1-9 16 52m8-60 29 44M53 77l34-14M36 28l24-8m-18 26 29-10" fill="none" stroke="#ffda8f" stroke-width="1.8" stroke-linecap="round"/>
      <path d="m36 27-3-12m27 5-2-9" stroke="#544532" stroke-width="2"/><path d="m33 16 15 1-5 6-9-2Z" fill="#f8ca63"/><path d="m12 71-6 4m83-11 6 6" stroke="#ffe0a1" stroke-width="1.4"/>`;
    const cabin = `<path d="m15 56 27-13 42 12v19L46 87 15 73Z" fill="#814a33" stroke="#302337" stroke-width="2"/>
      <path d="m15 56 31 10v21L15 73Z" fill="url(#${id}-wood)"/><path d="m19 68 23 7m7 5 30-10M18 64l23 8" stroke="#f0bc75" opacity=".48" stroke-width="1.5"/>
      <path d="m25 67 10 3v11l-10-3Z" fill="#2e2433"/><path d="m59 68 13-5v7l-13 5Z" fill="#ffc66f"/><path d="m65 67v5m-5-2 11-5" stroke="#975132" stroke-width="1.5"/>
      <path d="m9 56 27-35 30-8 28 37-49 18Z" fill="url(#${id}-cloth)" stroke="#1e2a45" stroke-width="2"/>
      <path d="m9 56 27-35 9 47Z" fill="#d69f58" opacity=".65"/><path d="m36 21 9 47m-25-24 21 8 43-15M15 50l28 11 45-16M36 21l30-8" fill="none" stroke="#f7d08a" stroke-width="1.9" opacity=".78"/>`;
    const chest = `<path d="m23 58 24-14 32 10-25 15Z" fill="#efbc72"/><path d="m23 58 31 11v15L23 73Z" fill="url(#${id}-wood)"/><path d="m54 69 25-15v16L54 84Z" fill="#62372f"/>
      <path d="m29 60 25 9 22-13m-46 13 24 8 22-13" fill="none" stroke="#f8c778" stroke-width="1.4"/><path d="m34 62 2 15m10-11 2 15m18-19v15" stroke="#394156" stroke-width="3"/>`;
    const pool = `<path d="M17 53v12a33 15 0 0 0 66 0V53Z" fill="#283a58"/><ellipse cx="50" cy="53" rx="33" ry="15" fill="#cbac79"/><ellipse cx="50" cy="53" rx="25" ry="10.5" fill="url(#${id}-water)"/>
      <path d="M31 52q8-3 16-1t16-1M42 57q12 2 23-2" fill="none" stroke="#adfff0" stroke-width="1.6"/><path d="m30 65-1 6m15-3-1 7m17-7 1 7m14-12 2 6" stroke="#7093a2" stroke-width="1.5"/>`;
    const channel = `<path d="M70 62q13 6 22 16" fill="none" stroke="#a48e78" stroke-width="10" stroke-linecap="round"/><path d="M70 62q13 6 22 16" fill="none" stroke="#39c6cf" stroke-width="4" stroke-linecap="round"/>`;
    const flag = `<path d="M69 29V3" stroke="#4e382d" stroke-width="2"/><path d="m70 4 23 6-10 5 6 8-19-7Z" fill="#f2b955" stroke="#7a5229" stroke-width="1.2"/>`;
    const annex = kind === 'granary' ? chest : pool;
    const landmark = kind === 'hall' ? (level === 1 ? tent : cabin) : level > 1
      ? (kind === 'granary' ? cabin : pool + channel) : annex;
    return `<svg viewBox="0 0 100 92" aria-hidden="true" class="camp-art"><defs>
      <linearGradient id="${id}-cloth" x2=".85" y2="1"><stop stop-color="#ffe4a0"/><stop offset=".26" stop-color="${tint}"/><stop offset=".85" stop-color="#253151"/></linearGradient>
      <linearGradient id="${id}-wood" x2=".85" y2="1"><stop stop-color="#e9b873"/><stop offset=".55" stop-color="#a45b39"/><stop offset="1" stop-color="#59342f"/></linearGradient>
      <linearGradient id="${id}-water" x2=".8" y2="1"><stop stop-color="#24daca"/><stop offset=".65" stop-color="#166ec1"/><stop offset="1" stop-color="#143760"/></linearGradient></defs>
      ${stockpile ? `<g transform="translate(17 27) scale(.68)">${shadow}${annex}</g>` : shadow + landmark + (level === 3 ? flag : '')}</svg>`;
  }

  function campResident(clan) {
    const id = `traveller-${clan}`;
    const skin = clan === 'orc' ? '#9ca45c' : '#d69b6c';
    const hair = clan === 'elf' ? '#ead78b' : clan === 'orc' ? '#6c322a' : '#3e302e';
    return `<svg viewBox="0 0 48 78" aria-hidden="true"><defs><linearGradient id="${id}" x2=".95" y2="1"><stop stop-color="#f6cf82"/><stop offset=".26" stop-color="${clanTone[clan]}"/><stop offset="1" stop-color="#192b50"/></linearGradient></defs>
      <ellipse cx="27" cy="68" rx="16" ry="4" fill="#132239" opacity=".35"/><path d="m18 52 1 14-5 3 1 3 10-1 2-16m3-2 2 12 7 3-2 4-10-2-4-14" fill="#30273a"/>
      <path d="M17 24q-9 7-8 28l9 5 18 1 4-9-7-22Z" fill="#172847"/><path d="M17 25q8-6 15 0l7 25-6 5-17-1-4-7Z" fill="url(#${id})"/>
      <path d="M14 30 8 45l3 3 7-9m14-10 9 13-4 4-8-9" fill="${skin}" stroke="#673f37" stroke-width="1.3"/>
      <path d="m14 30 6-5 1 7-6 5m11-12 6 1 4 7-6 4m-14 7 18 1" fill="#e6b975"/><path d="m17 43 15 1-1 4-16-1Z" fill="#463746"/>
      <path d="M17 12q1-10 11-9 10 4 7 17l-5 6-8-2-5-8Z" fill="${skin}" stroke="#654339" stroke-width="1.3"/><path d="M16 13q-2-10 8-12 12 0 12 10l-7-3-7 6-3 7Z" fill="${hair}"/><path d="m27 15 5-1m-5 6 4 1" stroke="#46343a" stroke-width="1.4" stroke-linecap="round"/>
      ${clan === 'elf' ? `<path d="m19 15-10-3 9 9" fill="${skin}"/>` : clan === 'orc' ? '<path d="m26 22 1-5 3 5" fill="#ffe9c8"/>' : '<path d="m18 11 16-4" stroke="#edbe65" stroke-width="2"/>'}
    </svg>`;
  }

  function renderCampWorld() {
    const camp = state.camp;
    const resident = { x: 602, y: 223 };
    const sparse = state.firstSession && state.openingIssued !== null && state.season === camp?.foundedTurn;
    $('camp-world').innerHTML = !camp ? '' : Object.entries(campSites).map(([id, site]) => {
      const level = camp.levels[id];
      const stockpile = sparse && id !== 'hall';
      const lamp = worldView && id === 'hall' ? '<span class="world-camp-glow" aria-hidden="true"></span>' : '';
      return `<button class="camp-landmark" type="button" data-action="camp-upgrade" data-kind="${id}" data-camp-structure="${id}"
        data-level="${level}" data-unit-id="${site.kind}"${stockpile ? ' data-stockpile tabindex="-1" disabled' : ''}
        style="${position(site)};${unitVars(site.kind)};--rank:${groundRank(site)}" aria-label="${campRules.buildings[id].name} Lv.${level}">${campArt(id, level, clanTone[camp.clan], 'map', stockpile)}${lamp}</button>`;
    }).join('') + `<span class="camp-unit camp-resident" data-unit-id="camp-resident" data-clan="${camp.clan}" aria-hidden="true"
      style="${position(resident)};${unitVars('camp-resident')};--rank:${groundRank(resident)}">${campResident(camp.clan)}</span>`;
  }

  function renderCampConsole() {
    const camp = state.camp;
    const console = $('camp-console');
    const mainButton = console.querySelector('[data-action="founder-draw"]');
    const advance = $('camp-advance');
    const event = $('camp-event');
    const upgrades = $('camp-upgrades');
    console.hidden = !state.awaitingClan && !camp;
    if (console.hidden) {
      delete document.body.dataset.camp;
      delete document.body.dataset.campPhase;
      return;
    }
    const needed = needsCampPlacement();
    document.body.dataset.camp = camp ? 'active' : 'choose';
    document.body.dataset.campPhase = !camp ? 'choose' : needed.length ? 'place' : 'grow';
    mainButton.hidden = !state.awaitingClan;
    advance.hidden = !camp || Boolean(needed.length) || worldView;
    advance.disabled = !canAdvance();
    advance.textContent = state.season ? '过一季' : '开始第一季';
    event.hidden = upgrades.hidden = !camp || Boolean(needed.length);
    if (!camp) {
      $('camp-status').innerHTML = '<strong class="camp-heading">谁来带领你的岛？</strong>';
      $('camp-objectives').textContent = '兽人、精灵、人族，选一位领队，和它的生灵一起建营地。';
      return;
    }
    const clan = campRules.clans[camp.clan];
    const seasonName = state.season ? seasonLabel(state.season) : '春将至';
    $('camp-status').innerHTML = `<strong class="camp-heading">${clan.name}营地</strong><span class="camp-season">${seasonName}</span><span class="camp-resources"><span>木 <b>${camp.wood}</b></span><span>粮 <b>${camp.food}</b></span></span>`;
    const current = needsCampPlacement()[0];
    $('camp-objectives').textContent = current ? `把手里的${cards[current].name}牌拖到岛上。`
      : state.season === camp.foundedTurn ? '过第一季，看看手里的牌改变了什么。'
        : '木材和粮食可用于升级建筑。';
    const next = campRules.forecast(camp, state.season + 1);
    const result = camp.lastYield;
    const used = camp.lastEvent;
    event.innerHTML = `${result ? `<span>本季 +${result.wood} 木 · +${result.food} 粮${result.token ? ' · +1 抽卡券' : ''}${used ? ` · ${used.title}` : ''}</span>` : ''}
      <span><b>下季 · ${next.title}</b> ${next.text}</span>`;
    upgrades.innerHTML = Object.entries(campRules.buildings).map(([id, building]) => {
      const project = campRules.inspect(camp, id);
      return `<button type="button" class="camp-project${project.ready ? ' upgrade-ready' : ''}" data-action="camp-upgrade" data-kind="${id}">
        <b>${building.name}</b><small>Lv.${project.level}${project.ready ? ' · 可升' : ''}</small></button>`;
    }).join('');
  }

  function showCampUpgrade(id) {
    if (!state.camp || !Object.hasOwn(campRules.buildings, id)) return;
    const project = campRules.inspect(state.camp, id);
    const name = campRules.buildings[id].name;
    showDialog('营地 · 建筑', `${name} Lv.${project.level}`,
      `<div class="upgrade-preview">${campArt(id, project.level, clanTone[state.camp.clan], 'modal')}
        ${project.level < 3 ? `<span aria-hidden="true">→</span>${campArt(id, project.level + 1, clanTone[state.camp.clan], 'modal')}` : ''}</div>
      <p class="dialog-text">${campRules.buildings[id].description}</p>
      ${project.level < 3 ? `<p class="dialog-text"><b>${project.nextName}</b> · ${project.effect}</p>
        <p class="dialog-text">需要 ${project.cost.wood} 木材、${project.cost.food} 粮食。${project.reason ?? ''}</p>
        <button type="button" class="button primary" data-action="confirm-camp-upgrade" data-kind="${id}"${project.ready ? '' : ' disabled'}>升级到 Lv.${project.level + 1}</button>`
        : '<p class="dialog-text">已到最高等级。</p>'}`, 'camp-project');
  }

  function upgradeCamp(id) {
    if (!state.camp) return;
    const upgraded = campRules.upgrade(state.camp, id);
    if (!upgraded) return;
    state.camp = upgraded;
    const firstUpgrade = state.firstSession && state.openingIssued === null;
    if (firstUpgrade) {
      state.firstSession = false;
      state.firstRecap = null;
      sessionFeedback = '';
    }
    dialog.close();
    commit(`${campRules.buildings[id].name}已升到 Lv.${upgraded.levels[id]}。${firstUpgrade ? '第三季起可以用抽卡券补充手牌。' : ''}`);
    sceneEngine?.effect('place', campSites[id]);
    islandAudio?.play('place');
  }

  function currentRound() {
    return report?.rounds[roundIndex] ?? null;
  }

  const realRound = () => liveRounds.at(-1);

  function firstStep() {
    if (!state.onboarding) return 0;
    if (!state.starterStarted) return 1;
    const need = starterNeeded(state);
    return need < 0 ? 8 : need + 2;
  }

  const starterId = () => {
    const step = firstStep();
    return step >= 2 && step <= 7 ? starterCards[step - 2].id : null;
  };

  function ellipse({ x, y, rx, ry }, style) {
    return `<ellipse cx="${x}" cy="${y}" rx="${rx}" ry="${ry}" ${style}/>`;
  }

  function territoryPath(claims) {
    const radius = tribes.claimRadius;
    const height = radius / 1.35;
    return claims.map(({ x, y }) => `M${x - radius} ${y} a${radius} ${height} 0 1 0 ${2 * radius} 0 a${radius} ${height} 0 1 0 ${-2 * radius} 0 Z`).join(' ');
  }

  function tribeStage(tribe) {
    if (cityByOwner(tribe.owner)?.founded) return tribe.kind === 'plant' ? '根脉城邦' : '兽群城邦';
    return tribes.cultures[tribe.kind].stages[tribe.stage];
  }

  const tribeAction = (tribe) => state.nodes.some(({ uid, population }) => uid === tribe.owner && population > 0)
    ? tribe.action : 'dormant';
  const tribeActivity = (tribe) => tribes.actions[tribeAction(tribe)];

  function renderTribeMap(patches) {
    const toggle = $('territory-toggle');
    toggle.setAttribute('aria-pressed', String(state.showTerritory));
    $('territory-label').textContent = state.showTerritory ? '领地 · 显' : '领地 · 隐';
    const areas = state.tribes.map((tribe) => {
      const color = tribeColors[tribe.id];
      const focused = focusedTribe === tribe.owner;
      const action = tribeActivity(tribe);
      const path = territoryPath(tribe.claims);
      const route = tribe.target && action !== tribes.actions.dormant ? `<path class="tribe-route" d="M${tribe.home.x} ${tribe.home.y} Q${(tribe.home.x + tribe.target.x) / 2} ${(tribe.home.y + tribe.target.y) / 2 - 16} ${tribe.target.x} ${tribe.target.y}" fill="none" stroke="${color}"/>` : '';
      return `<g opacity="${action === tribes.actions.dormant ? '.48' : '1'}">
        <path class="claim-outline ${focused ? 'is-focused' : ''}" d="${path}" fill="${color}" fill-opacity="${focused ? '.28' : '.16'}" stroke="${color}"/>${route}</g>`;
    }).join('');
    mapLayer('territory').innerHTML = state.showTerritory && areas
      ? `<defs><clipPath id="tribe-island-mask">${patches.map((patch) => ellipse(patch, '')).join('')}</clipPath></defs>
      <g clip-path="url(#tribe-island-mask)">${areas}</g>` : '';
    $('tribe-markers').innerHTML = state.tribes.map((tribe, index) => {
      const art = tribe.kind === 'plant' ? 'tribe-root' : 'tribe-nest';
      const action = tribeAction(tribe);
      const city = cityByOwner(tribe.owner);
      const active = action !== 'dormant' && action !== 'recover';
      const project = city?.founded ? cities.paths[tribe.kind].building : city?.progress ? '筹建城邦' : '';
      const glyph = active && project ? (city.founded ? '城' : '研')
        : { found: '择', gather: '集', build: '筑', expand: '拓', survey: '巡', recover: '养', dormant: '歇', settled: '守' }[action];
      const artId = city?.founded ? `city-${cities.paths[tribe.kind].tech}` : tribe.stage >= 2 ? `${art}-hall` : art;
      const caption = active && project ? project : tribes.actions[action];
      const focused = tribe.owner === focusedTribe;
      return `<button type="button" class="tribe-marker ${city?.founded ? 'city-marker' : ''} ${tribe.stage === 0 ? 'preparing' : ''} ${action === 'dormant' ? 'dormant' : ''}"
        style="${position(tribe.home)};--tribe-color:${tribeColors[tribe.id]}" data-action="tribe" data-index="${index}" aria-pressed="${focused}" aria-label="${tribeName(tribe)}" title="${caption}">
        ${sprite(artId)}<span class="tribe-action-glyph" aria-hidden="true">${glyph}</span><span class="tribe-marker-name">${tribeStage(tribe)}</span>
        ${focused ? `<span class="tribe-map-action">${caption}</span>` : ''}</button>`;
    }).join('');
  }

  function renderTribeJournal(area) {
    const summary = $('tribe-summary');
    if (area < tribes.minArea) {
      summary.innerHTML = `<p>扩岛到 <b>${tribes.minArea} 方</b> 后，健康的启智种群会开始筹备聚落。</p>
        <progress aria-label="部落阶段领土进度" value="${area}" max="${tribes.minArea}"></progress>
        <small>已拓 ${area} / ${tribes.minArea} 方</small>`;
    } else if (!state.tribes.length) {
      summary.textContent = '岛面已足够宽广。等健康的启智植物或动物找到空地，它们就会筹备自己的聚落。';
    } else {
      const founded = state.cities.filter((city) => city.founded).length;
      const villageCount = state.tribes.length - founded;
      const groups = [villageCount ? `${villageCount} 个部落` : '', founded ? `${founded} 座城邦` : ''].filter(Boolean).join('、');
      summary.textContent = `岛上有 ${groups}。点开查看升城条件、科技进度与生态成效。`;
    }
    $('tribe-list').innerHTML = state.tribes.map((tribe, index) => {
      const culture = tribes.cultures[tribe.kind];
      const city = cityByOwner(tribe.owner);
      const path = cities.paths[tribe.kind];
      const project = city?.founded ? `已建 ${path.building}${city.imported ? ' · 已习得外来技术' : ''}`
        : city?.progress === cities.researchMax ? `待建 ${path.building}`
          : city?.progress ? `在研 ${path.name} · ${city.progress}/${cities.researchMax}` : '';
      const defenses = state.adaptation.filter(({ owner }) => owner === tribe.owner);
      const planned = defenses.find(({ built }) => !built);
      const adaptationNote = planned ? `备灾计划 · ${adaptation.projects[planned.kind].name}`
        : defenses.length ? `防灾工程 ${defenses.length} 项` : '';
      return `<button type="button" class="tribe-entry" data-action="tribe" data-index="${index}" aria-pressed="${tribe.owner === focusedTribe}" style="--tribe-color:${tribeColors[tribe.id]}">
        <span class="tribe-entry-head">${sprite(tribe.id)}<span class="tribe-swatch" aria-hidden="true"></span><b>${tribeName(tribe)}</b><small>${tribeStage(tribe)}</small></span>
        <span class="tribe-entry-detail">${tribeActivity(tribe)} · ${culture.stores} ${tribe.stores} · ${culture.materials} ${tribe.materials} · 领地 ${tribe.claims.length} 处</span>
        ${project ? `<span class="tribe-entry-project">${project}</span>` : ''}
        ${adaptationNote ? `<span class="tribe-entry-project">${adaptationNote}</span>` : ''}</button>`;
    }).join('');
  }

  function cityTechCard(path, source, measured) {
    return `<article class="city-tech"><h4>${path.name} <small>${source}</small></h4>
      <p>${path.effect}</p>${measured ? `<p class="city-measured">${measured}</p>` : ''}</article>`;
  }

  function cityDetails(tribe, patches, culture) {
    const city = cityByOwner(tribe.owner);
    const path = cities.paths[tribe.kind];
    const status = cities.inspect({ tribe, nodes: state.nodes, round: liveRounds.at(-1), patches, city });
    if (city?.founded) {
      const last = state.lastCityImpact;
      const row = last?.byOwner.find(({ owner }) => owner === tribe.owner);
      const local = cities.effects([city], [tribe], state.nodes);
      const measured = (tech, learned = 0) => row && last.season > learned
        ? `${seasonLabel(last.season)} · ${tech === 'cistern' ? '额外存水' : '保住存粮'} ${row[tech]} 点`
        : '投入运转后可查看实际成效。';
      const other = city.imported && tribeByOwner(city.imported.from);
      const foreign = cities.paths[tribe.kind === 'plant' ? 'animal' : 'plant'];
      const shared = city.imported ? cityTechCard(foreign, `${seasonLabel(city.imported.season)} · 来自${other ? tribeName(other) : '盟友'}`,
        measured(foreign.tech, city.imported.season)) : '<p>与另一种族的城邦缔结盟约、保持信任且无争执时，可在共建补给站交流技术。</p>';
      return `<section class="city-panel" aria-label="城邦科技"><h3>${path.building}已建成</h3>
        ${local.length ? '' : '<p>创立种群未在岛上活动，城邦设施暂时停运。</p>'}
        ${cityTechCard(path, '本邦科技', measured(path.tech))}${shared}</section>`;
    }
    const unit = { area: '方', claims: '处', population: tribe.kind === 'plant' ? '株' : '只' };
    const requirements = status.requirements.map(({ id, label, current, required, met }) => {
      const value = typeof required === 'boolean' ? (met ? '已满足' : '待满足') : `${current} / ${required} ${unit[id] ?? ''}`;
      return `<li class="${met ? 'met' : ''}"><span>${escapeText(label)}</span><b>${escapeText(value)}</b></li>`;
    }).join('');
    const researched = status.progress === status.researchMax;
    const title = researched ? `待建 · ${path.building}` : `研究 · ${path.name}`;
    const nextStep = status.reason || (researched ? '建城条件已齐备，部落会自行营建。' : '研究条件已齐备，部落会自行推进。');
    const cost = status.cost ? `<p>下一步需 ${culture.stores} ${status.cost.stores}、${culture.materials} ${status.cost.materials}。</p>` : '';
    return `<section class="city-panel" aria-label="城邦升级"><h3>城邦之路</h3>
      <ul class="city-requirements" aria-label="升城条件">${requirements}</ul>
      <div class="city-tech"><h4>${title} <small>${status.progress}/${status.researchMax} 次</small></h4>
        <progress aria-label="城邦研究进度" value="${status.progress}" max="${status.researchMax}"></progress>
        <p>${escapeText(nextStep)}</p>${cost}</div>
      <p>建成${path.building}后，${path.effect}</p></section>`;
  }

  function showTribe(index) {
    const tribe = state.tribes[index];
    if (!tribe) return;
    focusedTribe = tribe.owner;
    const patches = island.patches(state.lands);
    renderTribeMap(patches);
    renderTribeJournal(island.area(patches));
    const culture = tribes.cultures[tribe.kind];
    const method = tribe.kind === 'plant'
      ? '根族靠供水和肥力积累蓄露与根材，沿着岛面延伸根脉。'
      : '兽群靠实际觅食储粮，在附近植物中收集巢材，搭好营地后向外设立领地。';
    const ties = state.relations.flatMap((relation, index) => {
      if (relation.a !== tribe.owner && relation.b !== tribe.owner) return [];
      const other = tribeByOwner(relation.a === tribe.owner ? relation.b : relation.a);
      return other ? [`<button type="button" class="button neutral" data-action="relation" data-index="${index}">与${tribeName(other)}的往来</button>`] : [];
    });
    showDialog(`部落志 · ${culture.name}`, tribeName(tribe),
      `<p class="dialog-text">${method}</p><div class="detail-stats"><span>聚落 <b>${tribeStage(tribe)}</b></span>
      <span>最近行动 <b>${tribeActivity(tribe)}</b></span><span>${culture.stores} <b>${tribe.stores}</b></span>
      <span>${culture.materials} <b>${tribe.materials}</b></span><span>领地 <b>${tribe.claims.length} 处</b></span></div>
      ${cityDetails(tribe, patches, culture)}
      ${cityRepairDetails(tribe, patches)}
      ${cityAdaptationDetails(tribe, patches)}
      ${cityByOwner(tribe.owner)?.founded ? '<div class="relation-links"><button type="button" class="button neutral" data-action="federal-journal">查看联邦志</button></div>' : ''}
      ${ties.length ? `<div class="relation-links">${ties.join('')}</div>` : ''}`);
  }

  function fundingText(contributors) {
    return contributors.map(({ owner, stores, materials }) => {
      const tribe = tribeByOwner(owner);
      const culture = tribe && tribes.cultures[tribe.kind];
      const spent = [materials ? `${materials} 份${culture?.materials ?? '建材'}` : '', stores ? `${stores} 份${culture?.stores ?? '储备'}` : ''].filter(Boolean).join('、');
      return `${tribe ? tribeName(tribe) : '邻邦'}出 ${spent}`;
    }).join('；');
  }

  function adaptationResultText(result) {
    if (result.amount) return adaptationImpact[result.kind](result.amount);
    if (!result.active) return '工程当季未投运';
    if (result.prepared) return '当季由备灾卡提供保护';
    return '当季未产生额外减损';
  }

  function cityAdaptationDetails(tribe, patches) {
    if (!cityByOwner(tribe.owner)?.founded) return '';
    const projects = adaptation.inspect({ ...state, patches }).filter(({ owner }) => owner === tribe.owner);
    const labels = { ready: '材料齐备', materials: '备料中', paused: '暂停', built: '已完工' };
    const culture = tribes.cultures[tribe.kind];
    const rows = projects.map((entry) => {
      const project = adaptation.projects[entry.kind];
      const site = state.nodes.find(({ uid }) => uid === entry.target);
      const result = state.adaptationReports.find(({ owner, kind }) => owner === entry.owner && kind === entry.kind);
      const type = disasters.types[entry.kind];
      const cost = `${project.materials} 份${culture.materials}${project.stores ? `、${project.stores} 份${culture.stores}` : ''}`;
      const reserve = entry.built && site && (entry.kind === 'drought' ? `备用水 ${site.waterReserve ?? 0} / 1 点`
        : entry.kind === 'cold' ? `备用粮 ${site.winterReserve ?? 0} / 1 点` : '');
      const missing = [entry.missing.materials ? `${entry.missing.materials} 份建材` : '',
        entry.missing.stores ? `${entry.missing.stores} 份${culture.stores}` : ''].filter(Boolean).join('、');
      const date = result ? `<p class="adaptation-copy">${seasonLabel(result.season)} · ${type.name} · ${adaptationResultText(result)}。</p>` : '';
      return `<li class="adaptation-row"><div class="adaptation-head">${sprite(`adaptation-${entry.kind}`)}<b>${project.name}</b><small>${labels[entry.status]}</small></div>
        <p class="adaptation-copy">观察${type.name} ${entry.experience} 次 · ${site ? cards[site.id].name : '工址暂不在岛上'}</p>
        <p class="adaptation-copy">${escapeText(entry.reason)}</p>
        <p class="adaptation-copy">${escapeText(entry.reasonDetail)}${missing ? `还缺 ${missing}。` : ''}</p>
        <p class="adaptation-funding">${entry.built ? `实际出资 · ${fundingText(entry.contributors)}。` : `计划用 ${cost}。`}</p>
        <p class="adaptation-copy">${project.effect}${reserve ? ` ${reserve}。` : ''}</p>${date}</li>`;
    });
    return `<section class="city-panel" aria-label="城邦防灾"><h3>城邦防灾</h3>
      ${rows.length ? `<ul class="adaptation-list">${rows.join('')}</ul>` : '<p>亲历附近的灾害风险后，本城会考虑建设防灾工程。</p>'}</section>`;
  }

  function renderRelationsMap(patches) {
    const paths = state.relations.flatMap((relation) => {
      const { history, work } = relation;
      const focused = relationKey(relation) === focusedRelation;
      const latest = history.at(-1);
      if (!focused && (!state.showTerritory || (!work && (!latest || latest.kind === 'contact'
        || state.season - latest.season > 1)))) return [];
      const from = tribeByOwner(relation.a)?.home;
      const to = tribeByOwner(relation.b)?.home;
      if (!from || !to) return [];
      const { tone } = diplomacy.status(relation);
      const path = work && tone === 'friendly' ? `M${from.x} ${from.y} L${work.x} ${work.y} L${to.x} ${to.y}`
        : `M${from.x} ${from.y} Q${(from.x + to.x) / 2} ${(from.y + to.y) / 2 - 17} ${to.x} ${to.y}`;
      const dispute = latest?.point && (latest.kind === 'resource' || latest.kind === 'territory')
        ? `<circle class="relation-dispute" cx="${latest.point.x}" cy="${latest.point.y}" r="10"><title>${eventNames[latest.kind]}</title></circle>` : '';
      return [`<path class="relation-line ${tone} ${focused ? 'is-focused' : ''}" d="${path}"/>${dispute}`];
    });
    mapLayer('relations-map').innerHTML = paths.length
      ? `<defs><clipPath id="relations-island-mask">${patches.map((patch) => ellipse(patch, '')).join('')}</clipPath></defs>
        <g clip-path="url(#relations-island-mask)">${paths.join('')}</g>` : '';
    $('shared-works').innerHTML = state.relations.flatMap((relation, index) => {
      if (!relation.work) return [];
      const { tone } = diplomacy.status(relation);
      return [`<button type="button" class="shared-work ${tone}" style="${position(relation.work)}" data-action="relation" data-index="${index}" aria-label="共建补给站">
        <svg class="sprite" viewBox="0 0 36 36" aria-hidden="true"><path d="M7 18 18 8l11 10Z" fill="#6c8e70" stroke="#314638" stroke-width="1.6"/>
        <path d="M10 18v10h16V18" fill="#f1d396" stroke="#735639" stroke-width="1.5"/>
        <path d="M15 28v-6h6v6M7 29h22" fill="none" stroke="#735639" stroke-width="1.5"/></svg><span class="shared-work-name">补给站</span></button>`];
    }).join('');
  }

  function renderRelationsJournal() {
    const summary = $('relations-summary');
    const expanded = $('relations-list').querySelector('details')?.open;
    summary.textContent = state.relations.length
      ? '青线表示友好，朱线表示争执。点开一对部落，回看每季往来。'
      : '邻近部落接触后，这里会记下它们第一次往来。';
    const entries = state.relations.map((relation, index) => ({ relation, index }))
      .sort((left, right) => (right.relation.history.at(-1)?.season ?? 0) - (left.relation.history.at(-1)?.season ?? 0))
      .flatMap(({ relation, index }) => {
        const a = tribeByOwner(relation.a);
        const b = tribeByOwner(relation.b);
        if (!a || !b) return [];
        const { label, tone } = diplomacy.status(relation);
        const latest = relation.history.at(-1);
        return [`<button type="button" class="relation-entry" aria-pressed="${focusedRelation === relationKey(relation)}" data-action="relation" data-index="${index}">
          <span class="relation-entry-top"><b>${tribeName(a)} ↔ ${tribeName(b)}</b><span class="relation-tone ${tone}">${label}</span></span>
          <span class="relation-note">信任 ${signed(relation.score)}${relation.work ? ' · 共建补给站' : ''}</span>
          ${latest ? `<span class="relation-note">${seasonLabel(latest.season)} · ${eventNames[latest.kind]} ${latest.delta ? signed(latest.delta) : ''}</span>` : ''}</button>`];
      });
    $('relations-list').innerHTML = entries.slice(0, 6).join('') + (entries.length > 6
      ? `<details class="relation-more"${expanded ? ' open' : ''}><summary>其余 ${entries.length - 6} 对部落</summary>${entries.slice(6).join('')}</details>` : '');
  }

  function renderFederalMap(patches) {
    const active = new Set(federation.effects(state.federation, state.tribes, state.nodes, patches).map(({ kind }) => kind));
    const routes = (state.federation?.works ?? []).flatMap(({ kind, a, b, repair }) => {
      const from = tribeByOwner(a)?.home;
      const to = tribeByOwner(b)?.home;
      if (!from || !to) return [];
      const dx = to.x - from.x;
      const dy = to.y - from.y;
      const fraction = kind === 'canal' ? .32 : .68;
      const bend = kind === 'canal' ? -32 : 32;
      const marker = { x: from.x + dx * fraction, y: from.y + dy * fraction + 2 * (1 - fraction) * fraction * bend };
      const status = active.has(kind) ? '' : 'inactive';
      return [{
        line: `<path class="federal-link ${kind} ${status}" d="M${from.x} ${from.y} Q${from.x + dx / 2} ${from.y + dy / 2 + bend} ${to.x} ${to.y}"/>`,
        pin: `<button type="button" class="federal-marker ${kind} ${status}${repair ? ' repairing' : ''}" style="${position(marker)}" data-action="federal-work" data-kind="${kind}" aria-label="岛上${federalProjects[kind].name}${repair ? '，修复中' : ''}">
          ${sprite(`federation-${kind}`)}<span class="federal-marker-name" aria-hidden="true">${repair ? '待修 · ' : ''}${kind === 'canal' ? '水渠' : '粮仓'}</span></button>`,
      }];
    });
    mapLayer('federation-map').innerHTML = routes.length && state.showTerritory
      ? `<defs><clipPath id="federal-island-mask">${patches.map((patch) => ellipse(patch, '')).join('')}</clipPath></defs>
        <g clip-path="url(#federal-island-mask)">${routes.map(({ line }) => line).join('')}</g>` : '';
    $('federal-markers').innerHTML = state.showTerritory ? routes.map(({ pin }) => pin).join('') : '';
  }

  function federalWorkDetails(kind, view) {
    const work = view.works.find((entry) => entry.kind === kind);
    if (!work) {
      const cost = kind === 'canal' ? '两端各出 2 份建材。' : '两端各出 1 份储备和 1 份建材。';
      return { status: '待建', detail: `等陆路相通的两座成员城邦备齐物资。${cost}` };
    }
    const from = tribeByOwner(work.a);
    const to = tribeByOwner(work.b);
    const route = from && to ? `${tribeName(from)} ↔ ${tribeName(to)}` : '';
    const operating = view.activeWorks.some((entry) => entry.kind === kind);
    return { status: work.repair ? '待修复 · 停运' : operating ? '运作中' : '暂时停用', detail: route };
  }

  const repairSeasons = federation.repairSeasons;
  const repairLabels = { ready: '材料齐备', materials: '等待建材', blocked: '暂停修缮', disaster: '灾季停工' };

  function repairRows(repairs, tribe = null) {
    return `<ul class="recovery-list">${repairs.map((entry) => {
      const project = federalProjects[entry.kind];
      const progress = repairSeasons - entry.remaining;
      const shortage = tribe && entry.status === 'materials'
        ? entry.missing.includes(tribe.owner) ? `本城缺 1 份${tribes.cultures[tribe.kind].materials}。`
          : '本城建材已齐，等待另一端备料。' : '';
      return `<li class="recovery-row"><div class="recovery-heading"><b>${project.name}</b><span class="recovery-status">${repairLabels[entry.status]}</span></div>
        <progress class="recovery-meter" aria-label="${project.name}修缮进度" value="${progress}" max="${repairSeasons}"></progress>
        <p class="recovery-copy">已修 ${progress} / ${repairSeasons} 季。${shortage || escapeText(entry.reason)}</p></li>`;
    }).join('')}</ul>`;
  }

  function cityRepairDetails(tribe, patches) {
    if (!(state.federation?.works ?? []).some(({ repair, a, b }) => repair && [a, b].includes(tribe.owner))) return '';
    const repairs = federalView(patches).repairs.filter(({ a, b }) => a === tribe.owner || b === tribe.owner);
    return repairs.length ? `<section class="city-panel" aria-label="城邦重建"><h3>本城参与的修缮</h3>${repairRows(repairs, tribe)}</section>` : '';
  }

  function renderFederationRecovery(view) {
    const panel = $('federation-recovery');
    panel.hidden = !view.repairs.length;
    if (panel.hidden) return;
    const rows = state.tribes.flatMap((tribe) => {
      const repairs = view.repairs.filter(({ a, b }) => a === tribe.owner || b === tribe.owner);
      if (!repairs.length) return [];
      const culture = tribes.cultures[tribe.kind];
      return [`<li class="recovery-row"><b>${tribeName(tribe)}</b>
        <p class="recovery-copy">库存 · ${culture.stores} ${tribe.stores} · ${culture.materials} ${tribe.materials}</p>
        ${repairRows(repairs, tribe)}</li>`];
    });
    panel.innerHTML = `<div class="recovery-heading"><h3>城邦重建</h3></div>
      <p class="recovery-copy">每个施工季，两端各用 1 份建材。联邦可调拨余料，设施修好后才恢复服务。</p>
      <ul class="recovery-list">${rows.join('')}</ul>`;
  }

  function renderFederationAdaptation() {
    const panel = $('federation-adaptation');
    const projects = state.adaptation.filter(({ contributors }) => contributors.length > 1)
      .sort((left, right) => right.built - left.built);
    panel.hidden = !projects.length;
    if (!projects.length) return;
    const rows = projects.map(({ owner, kind, built, contributors }) => {
      const tribe = tribeByOwner(owner);
      const name = adaptation.projects[kind].name;
      return `<li class="adaptation-row"><div class="adaptation-head">${sprite(`adaptation-${kind}`)}<b>${tribe ? `${tribeName(tribe)} · ` : ''}${name}</b></div>
        <p class="adaptation-copy">${seasonLabel(built)}完工</p><p class="adaptation-funding">${fundingText(contributors)}。</p></li>`;
    });
    panel.innerHTML = `<h3>联邦合资防灾</h3><ul class="adaptation-list">${rows.join('')}</ul>`;
  }

  function renderFederationJournal(patches) {
    const section = $('federation-journal');
    section.hidden = !state.cities.some(({ founded }) => founded) && !state.federation;
    if (section.hidden) return;
    const view = federalView(patches);
    const count = view.members.length;
    $('federation-summary').textContent = count >= 2
      ? `${count} 座城邦结为联邦。成员调剂库存，共建跨领地设施，灾后为缺补给的邻邦送援。`
      : '至少两座城邦保持正式盟约、信任达到 +3 且没有争执，才能沿陆路结成联邦。';
    $('federation-members').innerHTML = view.cities.flatMap(({ owner, status, reason, lastDecision }) => {
      const tribe = tribeByOwner(owner);
      if (!tribe) return [];
      const recent = lastDecision ? `<p><small>${seasonLabel(lastDecision.season)} · ${federalEventNames[lastDecision.kind]}。${escapeText(lastDecision.text)}</small></p>` : '';
      return [`<article class="federation-member ${status === 'member' || status === 'watch' ? 'current' : ''}">
        <div class="federation-row-head"><b>${tribeName(tribe)}</b><span class="federation-state">${federalLabels[status]}</span></div>
        <p>${escapeText(reason)}</p>${recent}</article>`];
    }).join('');
    $('federation-projects').innerHTML = count >= 2 || view.works.length ? Object.entries(federalProjects).map(([kind, project]) => {
      const { status, detail } = federalWorkDetails(kind, view);
      return `<button type="button" class="federation-project ${kind}" data-action="federal-work" data-kind="${kind}">
        ${sprite(`federation-${kind}`)}<span><span class="federation-row-head"><b>${project.name}</b><span class="federation-state">${status}</span></span><small>${detail}</small></span></button>`;
    }).join('') : '';
    renderFederationRecovery(view);
    renderFederationAdaptation();
    const latest = view.history.at(-1);
    $('federation-latest').hidden = !latest;
    $('federation-latest').textContent = latest ? `${seasonLabel(latest.season)} · ${latest.text}` : '';
    $('federation-log').hidden = !latest;
    $('federation-history').innerHTML = [...view.history].reverse().map(({ season, kind, text }) =>
      `<li><b>${seasonLabel(season)} · ${federalEventNames[kind]}</b><p>${escapeText(text)}</p></li>`).join('');
  }

  function showFederalWork(kind) {
    if (!Object.hasOwn(federalProjects, kind)) return;
    const project = federalProjects[kind];
    const view = federalView(island.patches(state.lands));
    const { status, detail } = federalWorkDetails(kind, view);
    const repairs = view.repairs.filter((entry) => entry.kind === kind);
    showDialog('联邦志 · 跨领地工程', project.name,
      `<div class="detail-stats"><span>${status}</span><span>${detail}</span></div>
      <p class="dialog-text">${project.detail}</p>${repairs.length ? `<section class="city-panel" aria-label="修缮进度">${repairRows(repairs)}</section>` : ''}
      <p class="dialog-text">食物网会记下每季实际送到的水和存下的粮。</p>`);
  }

  function buffSummary(result) {
    const accepted = result.outcomes.filter(({ applied }) => applied).length;
    return result.outcomes.length
      ? `${accepted} 对达成 · ${result.outcomes.length - accepted} 对未达成`
      : '本季没有可回应的部落组合';
  }

  function renderBuffBoard() {
    const board = $('buff-board');
    const indicator = $('buff-indicator');
    const pending = state.pendingBuff && cards[state.pendingBuff];
    const latest = state.lastBuff;
    if (indicator) {
      indicator.hidden = !pending;
      indicator.textContent = pending ? `${pending.name} · 下季回应` : '';
    }
    board.hidden = !pending && !latest && !hasBuffPool();
    board.innerHTML = (pending ? `<div class="buff-box pending"><p class="buff-title">待回应 · ${pending.name}</p>
      <p class="buff-copy">下一季，全岛部落分别判断是否接受。</p></div>` : '')
      + (latest ? `<div class="buff-box"><p class="buff-title">${seasonLabel(latest.season)} · ${cards[latest.id].name}</p>
        <p class="buff-copy">${buffSummary(latest)}</p><button type="button" class="button neutral" data-action="buff-result">查看干预结果</button></div>`
        : !pending ? '<div class="buff-box"><p class="buff-title">全岛 Buff 卡</p><p class="buff-copy">抽牌可获得通商符、和解书或盟誓令。打出一张后，下季查看各部落的回应。</p></div>' : '');
  }

  function showBuffResult() {
    const result = state.lastBuff;
    if (!result) return;
    const outcomes = result.outcomes.map((entry) => {
      const a = tribeByOwner(entry.a);
      const b = tribeByOwner(entry.b);
      if (!a || !b) return '';
      const decision = (tribe, accepted, reason) => `<div class="buff-vote">
        <b class="buff-decision ${accepted ? 'accepted' : 'rejected'}">${tribeName(tribe)} · ${accepted ? '接受' : '拒绝'}</b>
        <span>${escapeText(reason)}</span></div>`;
      return `<li class="buff-result-row"><div class="relation-change"><b>${tribeName(a)} ↔ ${tribeName(b)}</b>
        <span class="relation-tone ${entry.applied ? 'friendly' : 'neutral'}">${entry.applied ? '已达成' : '未达成'}</span></div>
        ${decision(a, entry.aAccept, entry.aReason)}${decision(b, entry.bAccept, entry.bReason)}
        <p class="buff-copy">干预信任 ${signed(entry.before)} → ${signed(entry.after)}</p>
        ${entry.detail ? `<p class="buff-copy">${escapeText(entry.detail)}</p>` : ''}</li>`;
    }).join('');
    showDialog(`${seasonLabel(result.season)} · 全岛回应`, `${cards[result.id].name}结果`,
      `<p class="dialog-text">${buffSummary(result)}。只有双方同意才会产生干预效果。</p>
      ${outcomes ? `<ol class="buff-result-list" aria-label="逐对部落回应">${outcomes}</ol>` : ''}`);
  }

  function buffBlocker() {
    if (state.pendingBuff) return '已有一张 Buff 卡待回应。过一季后可再次打出。';
    if (!hasBuffPool()) return '岛上至少要有两座部落聚落，才能发出全岛倡议。';
    if (!hasLife()) return '岛上有存活的种群时，才能推进到下一季。';
    return '';
  }

  function showBuffCard(card, index) {
    const blocked = buffBlocker();
    showDialog('Buff 卡 · 全岛倡议', card.name,
      `<div class="catalog-row">${sprite(card.id)}<p>${card.description}</p></div>
      <p class="dialog-text buff-detail">${blocked || '打出后消耗这张牌。下一季，各对部落会按自己的库存、利益和信任分别回应。'}</p>
      <div class="dialog-actions"><button type="button" class="button neutral" data-action="close">留在手中</button>
      <button type="button" class="button primary" data-action="play-buff" data-index="${index}" ${blocked ? 'disabled' : ''}>打出${card.name}</button></div>`);
  }

  function playBuff(index) {
    const id = state.hand[index]?.id;
    if (!isBuff(id) || buffBlocker()) return;
    state.hand.splice(index, 1);
    state.pendingBuff = id;
    selected = null;
    dialog.close();
    commit(`${cards[id].name}已发往全岛。过一季后，到「往来录」看各部落的回应。`);
  }

  function renderDisasterWarning() {
    const panel = $('disaster-warning');
    const warning = nextDisaster();
    panel.hidden = !warning;
    if (!warning) return;
    const ready = isPrepared();
    const index = state.hand.findIndex(({ id }) => id === warning.card);
    const existing = state.offer.length && !state.offer.includes(warning.card);
    const action = ready ? '' : index >= 0
      ? `<button type="button" class="button primary" data-action="select" data-index="${index}">使用${warning.cardName}</button>`
      : `<button type="button" class="button neutral" data-action="draw">${existing ? '先选择已有牌' : '抽取备灾卡'}</button>`;
    panel.innerHTML = `<div class="disaster-head"><b>${warning.name}预警</b><span>${seasonLabel(state.season + 1)}</span></div>
      <p class="disaster-copy">${warning.warning}</p><p class="disaster-copy"><b>${warning.cardName}</b> · ${warning.preparation}</p>
      <div class="disaster-actions">${action}<span class="disaster-status ${ready ? 'prepared' : ''}">${ready ? '已准备 · 下季生效' : '自动演化已暂停'}</span></div>`;
  }

  function showPreparation(index) {
    const card = cards[state.hand[index]?.id];
    if (!card || !isPreparation(card.id)) return;
    const warning = nextDisaster();
    const blocked = warning?.card !== card.id || isPrepared();
    const hint = warning?.card !== card.id ? '出现对应预警时可使用。' : isPrepared() ? '这一季已经备灾。' : '使用后消耗这张牌，下季生效。';
    showDialog('备灾卡', card.name,
      `<div class="catalog-row">${sprite(card.id)}<p>${card.description}</p></div>
      <p class="dialog-text disaster-detail">${hint}</p><div class="dialog-actions">
      <button type="button" class="button neutral" data-action="close">留在手中</button>
      <button type="button" class="button primary" data-action="prepare-disaster" data-index="${index}" ${blocked ? 'disabled' : ''}>确认备灾</button></div>`);
  }

  function prepareDisaster(index) {
    const warning = nextDisaster();
    if (!warning || state.hand[index]?.id !== warning.card || isPrepared()) return;
    state.hand.splice(index, 1);
    state.preparedTurn = state.season + 1;
    selected = null;
    if (report?.mode !== 'live') report = null;
    dialog.close();
    commit(`${warning.cardName}已部署。过一季后，可在「食物网」查看这次备灾保住了什么。`);
  }

  function showRelation(index) {
    const relation = state.relations[index];
    if (!relation) return;
    const a = tribeByOwner(relation.a);
    const b = tribeByOwner(relation.b);
    if (!a || !b) return;
    focusedRelation = relationKey(relation);
    renderRelationsMap(island.patches(state.lands));
    renderRelationsJournal();
    const { label, tone } = diplomacy.status(relation);
    const history = [...relation.history].reverse().map((entry) => `<li><div class="relation-change">
      <b>${seasonLabel(entry.season)} · ${eventNames[entry.kind]}</b>
      ${entry.delta ? `<span class="relation-tone ${entry.delta > 0 ? 'friendly' : 'hostile'}">信任 ${signed(entry.delta)}</span>` : ''}
      </div><p>${escapeText(entry.text)}</p></li>`).join('');
    showDialog('部落往来', `${tribeName(a)}与${tribeName(b)}`,
      `<div class="detail-stats"><span class="relation-tone ${tone}">${label}</span><span>信任 <b>${signed(relation.score)}</b></span></div>
      ${relation.pact ? '<p class="dialog-text">双方已有盟约。发生争执时，盟约能减少 1 点信任损失。</p>' : ''}
      ${relation.pact && a.kind !== b.kind ? '<p class="dialog-text">双方成为城邦后，可以通过补给站互传本邦科技。争执期间暂停交流。</p>' : ''}
      ${relation.work ? '<p class="dialog-text">共建补给站已落地。双方健康且信任稳定时，植物少花一份根材，动物少花一份粮水，就能拓出新领地。</p>' : ''}
      <ol class="relation-history" aria-label="关系变化">${history}</ol>`);
  }

  function fitIsland(patches, selectingLand = false) {
    const ratio = island.width / island.height;
    const projected = patches.map((patch) => orbit.ellipse(patch, worldAngle));
    const left = Math.min(...projected.map(({ x, rx }) => x - rx)) - 38;
    const right = Math.max(...projected.map(({ x, rx }) => x + rx)) + 38;
    const top = Math.min(...projected.map(({ y, ry }) => y - ry)) - 42;
    const bottom = Math.max(...projected.map(({ y, ry }) => y + ry * 1.78)) + 25;
    const width = selectingLand ? island.width : Math.min(island.width, Math.max(615, right - left, (bottom - top) * ratio));
    const height = width / ratio;
    return {
      x: Math.max(0, Math.min(island.width - width, (left + right - width) / 2)),
      y: Math.max(0, Math.min(island.height - height, (top + bottom - height) / 2)),
      width,
      height,
    };
  }

  function frameIsland(patches, selectingLand) {
    camera = { ...(!selectingLand && customCamera ? customCamera : fitIsland(patches, selectingLand)), angle: worldAngle };
    const viewBox = `${camera.x} ${camera.y} ${camera.width} ${camera.height}`;
    $('land-shapes').ownerSVGElement.setAttribute('viewBox', viewBox);
    const { a, b, c, d, e, f } = orbit.matrix(camera.angle);
    const transform = `matrix(${a} ${b} ${c} ${d} ${e} ${f})`;
    for (const id of mapSvgIds) {
      $(id).setAttribute('viewBox', worldEngine ? `0 0 ${island.width} ${island.height}` : viewBox);
      if (worldEngine) mapLayer(id).removeAttribute('transform');
      else if (worldView) mapLayer(id).setAttribute('transform', transform);
    }
    if (worldView && !worldEngine) {
      $('scene').dataset.worldAngle = String(camera.angle);
      const degrees = (Math.round(camera.angle * 180 / Math.PI) + 360) % 360;
      $('world-orbit-label').textContent = degrees ? `${degrees}°` : '正面';
    }
    $('board').style.setProperty('--map-scale', Math.min(1.24, Math.max(.74, 640 / camera.width)));
    document.querySelector('[data-action="zoom-in"]').disabled = selectingLand || camera.width <= 370;
    document.querySelector('[data-action="zoom-out"]').disabled = selectingLand || camera.width >= island.width;
  }

  function updateCamera(next) {
    if (dragging || isLand(selectedId())) return;
    if (worldView) {
      stopWorldCamera();
      showWorldFocus('');
      if (Number.isFinite(next.angle)) worldAngle = Math.atan2(Math.sin(next.angle), Math.cos(next.angle));
    }
    const width = Math.max(370, Math.min(island.width, next.width));
    const height = width * island.height / island.width;
    // At a zoom limit, clamp around the proposed center.
    const x = next.x + (next.width - width) / 2;
    const y = next.y + (next.height - height) / 2;
    customCamera = {
      x: Math.max(0, Math.min(island.width - width, x)),
      y: Math.max(0, Math.min(island.height - height, y)),
      width, height,
    };
    reframeBoard();
  }

  function setWorldAngle(angle) {
    if (worldEngine) {
      adjustWorldView({ angle });
      return;
    }
    if (dragging || isLand(selectedId()) || !Number.isFinite(angle)) return;
    stopWorldCamera();
    const nextAngle = Math.atan2(Math.sin(angle), Math.cos(angle));
    if (customCamera) {
      const focus = orbit.unproject({ x: camera.x + camera.width / 2, y: camera.y + camera.height / 2 }, worldAngle);
      const next = orbit.project(focus, nextAngle);
      customCamera = { ...customCamera, x: next.x - camera.width / 2, y: next.y - camera.height / 2 };
    }
    worldAngle = nextAngle;
    reframeBoard();
  }

  function unitSize(style, id, mergeLevel) {
    const { width, height } = scale.profile(id, mergeLevel);
    style.setProperty('--unit-w', `${100 * width / camera.width}%`);
    style.setProperty('--unit-h', `${100 * height / camera.height}%`);
  }

  function unitVars(id, mergeLevel) {
    const { width, height, anchor } = scale.profile(id, mergeLevel);
    return `--unit-w:${100 * width / camera.width}%;--unit-h:${100 * height / camera.height}%;--unit-anchor:${anchor * 100}%`;
  }

  function reframeBoard() {
    const before = camera;
    const patches = island.patches(state.lands);
    frameIsland(patches, isLand(selectedId()));
    if (before.x === camera.x && before.y === camera.y && before.width === camera.width && before.angle === camera.angle) return;
    if (worldView && before.angle !== camera.angle) window.Landscape.orient?.($('land-shapes'), patches, camera.angle);
    for (const element of $('board').querySelectorAll('[style*="--x:"]')) {
      const style = element.style;
      const x = before.x + parseFloat(style.getPropertyValue('--x')) * before.width / 100;
      const y = before.y + parseFloat(style.getPropertyValue('--y')) * before.height / 100;
      if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
      const projected = orbit.project(orbit.unproject({ x, y }, before.angle), camera.angle);
      style.setProperty('--x', `${100 * (projected.x - camera.x) / camera.width}%`);
      style.setProperty('--y', `${100 * (projected.y - camera.y) / camera.height}%`);
      if (style.getPropertyValue('--rank')) style.setProperty('--rank', String(Math.round(projected.y)));
      if (element.dataset.unitId) unitSize(style, element.dataset.unitId, Number(element.dataset.mergeLevel));
    }
    if (sceneEngine?.setCamera) sceneEngine.setCamera(camera);
    else if (sceneEngine) renderBoard();
  }

  function zoomMap(factor) {
    if (worldEngine) {
      adjustWorldView({ zoom: worldEngine.getView().zoom / factor });
      return;
    }
    const width = Math.max(370, Math.min(island.width, camera.width * factor));
    const height = width * island.height / island.width;
    updateCamera({
      x: camera.x + (camera.width - width) / 2,
      y: camera.y + (camera.height - height) / 2, width, height,
    });
  }

  const worldScenes = {
    overview: ['浮岛原野', '风掠过草坡，羊群沿坡慢行。'],
    meadow: ['风行草甸', '羊群走过，草叶轻伏又抬起。'],
    camp: ['营地一隅', '这里是你的第一处落脚地。'],
  };
  const worldLightStops = [
    [0, 33, 53, 100, .73], [270, 38, 54, 105, .70], [360, 235, 165, 124, .21],
    [540, 255, 241, 207, .05], [900, 255, 241, 207, .05], [1080, 236, 137, 94, .31],
    [1170, 64, 79, 132, .53], [1320, 33, 53, 100, .73], [1440, 33, 53, 100, .73],
  ];

  function updateWorldLight() {
    const control = $('world-time');
    const minute = control.valueAsNumber;
    const hour = Math.floor(minute / 60);
    const time = `${String(hour).padStart(2, '0')}:${String(minute % 60).padStart(2, '0')}`;
    const light = hour < 5 || hour >= 20 ? 'night' : hour < 8 ? 'dawn' : hour < 17 ? 'day' : 'dusk';
    const end = worldLightStops.findIndex(([at]) => at > minute);
    const [from, ...left] = worldLightStops[end - 1];
    const [to, ...right] = worldLightStops[end];
    const amount = (minute - from) / (to - from);
    const [r, g, b, opacity] = left.map((value, index) => value + (right[index] - value) * amount);
    const scene = $('scene');
    scene.style.setProperty('--world-light-wash', `rgb(${Math.round(r)} ${Math.round(g)} ${Math.round(b)} / ${opacity.toFixed(3)})`);
    scene.dataset.worldLight = document.body.dataset.worldLight = light;
    worldEngine?.setLight(light);
    const themes = { night: '#182837', dawn: '#e7dfcf', day: '#edf0e6', dusk: '#e6d9ca' };
    document.querySelector('meta[name="theme-color"]').content = themes[light];
    $('world-time-value').value = time;
    control.setAttribute('aria-valuetext', time);
    for (const button of document.querySelectorAll('[data-world-hour]')) {
      button.setAttribute('aria-pressed', String(Number(button.dataset.worldHour) * 60 === minute));
    }
  }

  function updateWorldWind() {
    const control = $('world-wind');
    const wind = control.valueAsNumber;
    const name = wind === 0 ? '静风' : wind < 45 ? '微风' : wind < 72 ? '和风' : '强风';
    $('scene').dataset.worldWind = String(wind);
    $('world-wind-value').value = name;
    control.setAttribute('aria-valuetext', `${name} ${wind}%`);
  }

  function showWorldFocus(focus) {
    worldFocus = focus;
    const [title, description] = worldScenes[focus] ?? worldScenes.overview;
    $('world-title').textContent = title;
    $('world-description').textContent = description;
    for (const button of $('world-heading').querySelectorAll('[data-world-focus]')) {
      button.setAttribute('aria-pressed', String(button.dataset.worldFocus === focus));
      button.disabled = button.dataset.worldFocus === 'camp' && !state.camp;
    }
  }

  function stopWorldCamera() {
    if (worldCameraFrame === null) return;
    cancelAnimationFrame(worldCameraFrame);
    worldCameraFrame = null;
  }

  function adjustWorldView(next) {
    if (!worldEngine || dragging) return;
    if (worldFocus) showWorldFocus('');
    worldEngine.setView(next);
    frameWorld3D();
  }

  function focusWorldCamera(focus) {
    if (worldEngine) {
      if (dragging) return;
      showWorldFocus(focus);
      worldEngine.setView(focus === 'overview' ? window.Island3D.home : {
        focus: focus === 'meadow' ? { x: 500, y: 330 } : campSites.hall, zoom: 1.85,
      });
      frameWorld3D();
      return;
    }
    if (dragging || isLand(selectedId())) return;
    stopWorldCamera();
    const start = camera;
    let target = fitIsland(island.patches(state.lands));
    if (focus !== 'overview') {
      const width = focus === 'meadow' ? 410 : 450;
      const height = width * island.height / island.width;
      const point = orbit.project(focus === 'meadow' ? { x: 500, y: 330 } : campSites.hall, worldAngle);
      target = {
        x: Math.min(island.width - width, Math.max(0, point.x - width / 2)),
        y: Math.min(island.height - height, Math.max(0, point.y - height / 2)),
        width, height,
      };
    }
    showWorldFocus(focus);
    function finish() {
      worldCameraFrame = null;
      customCamera = focus === 'overview' ? null : target;
      reframeBoard();
    }
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) {
      finish();
      return;
    }
    const began = performance.now();
    const frame = (now) => {
      const progress = Math.min(1, (now - began) / 310);
      if (progress === 1) { finish(); return; }
      const ease = 1 - (1 - progress) ** 3;
      customCamera = {
        x: start.x + (target.x - start.x) * ease, y: start.y + (target.y - start.y) * ease,
        width: start.width + (target.width - start.width) * ease,
        height: start.height + (target.height - start.height) * ease,
      };
      reframeBoard();
      worldCameraFrame = requestAnimationFrame(frame);
    };
    worldCameraFrame = requestAnimationFrame(frame);
  }

  function bindWorldControls() {
    for (const id of ['world-heading', 'world-light', 'world-controls', 'world-camera-hint', 'world-orbit-controls']) $(id).hidden = false;
    document.querySelector('.world-brand-mark').hidden = false;
    document.querySelector('.world-menu-glyph').removeAttribute('hidden');
    const notebook = $('world-camp-notebook');
    notebook.append($('camp-console'));
    notebook.addEventListener('toggle', () => {
      if (notebook.open && !notebook.hidden) $('camp-upgrades').scrollIntoView({ block: 'center' });
    });
    $('world-time').addEventListener('input', updateWorldLight);
    $('world-wind').addEventListener('input', updateWorldWind);
    for (const button of document.querySelectorAll('[data-world-hour]')) {
      button.addEventListener('click', () => {
        $('world-time').value = Number(button.dataset.worldHour) * 60;
        updateWorldLight();
      });
    }
    for (const button of $('world-heading').querySelectorAll('[data-world-focus]')) {
      button.addEventListener('click', () => focusWorldCamera(button.dataset.worldFocus));
    }
    $('world-pause').addEventListener('click', (event) => {
      worldAmbientPaused = !worldAmbientPaused;
      $('scene').dataset.worldPaused = String(worldAmbientPaused);
      event.currentTarget.setAttribute('aria-pressed', String(worldAmbientPaused));
      event.currentTarget.querySelector('span').textContent = worldAmbientPaused ? '继续' : '暂停';
      pauseWorld();
    });
    $('world-reset').addEventListener('click', () => {
      if (!worldEngine) setWorldAngle(0);
      focusWorldCamera('overview');
    });
    for (const button of $('world-orbit-controls').querySelectorAll('[data-orbit-step]')) {
      button.addEventListener('click', () => setWorldAngle((worldEngine?.getView().angle ?? worldAngle) + Number(button.dataset.orbitStep) * Math.PI / 4));
    }
    const board = $('board');
    board.addEventListener('wheel', (event) => {
      if (!event.deltaY || dragging || (!worldEngine && isLand(selectedId()))) return;
      event.preventDefault();
      if (worldEngine) {
        zoomMap(Math.exp(Math.sign(event.deltaY) * .13));
        return;
      }
      const rect = board.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      const x = (event.clientX - rect.left) / rect.width;
      const y = (event.clientY - rect.top) / rect.height;
      const width = Math.min(island.width, Math.max(370, camera.width * Math.exp(Math.sign(event.deltaY) * .13)));
      const height = width * island.height / island.width;
      updateCamera({ x: camera.x + (camera.width - width) * x, y: camera.y + (camera.height - height) * y, width, height });
    }, { passive: false });
    $('scene').dataset.worldPaused = 'false';
    updateWorldLight();
    updateWorldWind();
  }

  function keyboardSites(patches, id) {
    if (isLand(id)) return island.landOptions(patches, id);
    const near = state.nodes.flatMap(({ x, y }) => Array.from({ length: 8 }, (_, i) => ({
      x: x + 106 * Math.cos(i * Math.PI / 4), y: y + 79 * Math.sin(i * Math.PI / 4),
    })));
    const open = patches.flatMap(({ x, y, rx, ry }) => [
      { x, y }, { x: x - .48 * rx, y: y + .01 * ry }, { x: x + .48 * rx, y: y + .02 * ry },
      { x: x - .1 * rx, y: y - .55 * ry }, { x: x + .13 * rx, y: y + .55 * ry },
    ]);
    const occupied = occupiedSites();
    const source = { id, mergeLevel: state.hand[selected]?.resident?.mergeLevel };
    const candidates = [...near, ...open].filter((point) => !scale.blocked(patches, occupied, { ...point, ...source }));
    const score = (point) => state.nodes.filter((node) => island.distance(point, node) <= 162).length;
    candidates.sort((a, b) => score(b) - score(a));
    const unique = [];
    for (const point of candidates) {
      if (unique.every((other) => island.distance(other, point) >= 93)) unique.push(point);
      if (unique.length === 4) break;
    }
    const mergeOptions = Object.hasOwn(mergeRules.recipes, id) ? state.nodes.flatMap((target) => {
      if (target.id !== id || target.mergeLevel === 2) return [];
      const plan = mergeRules.find({ patches, occupied, source, point: target });
      return plan && !plan.issue && plan.target.uid === target.uid ? [{ x: target.x, y: target.y, mergeName: plan.name }] : [];
    }) : [];
    return [...unique, ...mergeOptions];
  }

  let suggestions = [];
  function renderBoard(patches = island.patches(state.lands)) {
    const round = realRound();
    $('scene').classList.toggle('raining', (round?.rain ?? 0) > 0);
    const active = dragging?.id ?? selectedId();
    const laying = isEntity(active) || isLand(active);
    $('board').classList.toggle('placing', laying);
    frameIsland(patches, isLand(active));
    const season = calendar.at(round?.season ?? Math.max(1, state.season)).id;
    $('scene').dataset.season = season;
    const issueCells = new Set((round?.issues ?? []).map(({ index }) => index));
    const key = JSON.stringify([patches, isEntity(active), season]);
    if (!worldEngine && key !== terrainKey) {
      $('land-shapes').innerHTML = window.Landscape.render(patches, { placing: isEntity(active), season, worldView });
      if (worldView) window.Landscape.orient?.($('land-shapes'), patches, camera.angle);
      terrainKey = key;
    }
    if (worldEngine) {
      const camp = state.camp;
      worldEngine.sync({
        patches, nodes: state.nodes.filter(({ uid }) => uid !== dragging?.uid),
        camp: camp ? {
          sites: campSites, levels: camp.levels, clan: camp.clan,
          sparse: state.firstSession && state.openingIssued !== null && state.season === camp.foundedTurn,
        } : null,
      });
      worldEngine.setPaused(scenePaused());
    } else if (sceneEngine) {
      const stageKey = JSON.stringify([patches, season]);
      if (stageKey !== engineTerrainKey) {
        engineTerrain = window.Landscape.render(patches, { season, worldView, layer: worldView ? 'top' : undefined });
        engineTerrainKey = stageKey;
      }
      sceneEngine.sync({
        camera, terrainKey: stageKey, terrain: engineTerrain, nodes: state.nodes,
        patches, season, rain: round?.rain ?? 0, paused: scenePaused(), draggingUid: dragging?.uid,
        meadowObstacles: worldView ? occupiedSites(dragging?.uid) : null,
      });
    }
    updateSceneAudio();
    renderTribeMap(patches);
    renderRelationsMap(patches);
    renderFederalMap(patches);
    renderCampWorld();
    const protectedSites = new Map(adaptation.effects(state.adaptation, state.tribes, state.nodes, patches)
      .map(({ target, kind }) => [target, kind]));
    $('island-nodes').innerHTML = state.nodes.map((node, index) => {
      const card = cards[node.id];
      const level = card.trophic ? wisdom.level(node.xp) : null;
      const plant = card.trophic === 'plant';
      const wilted = plant && (node.population === 0 || node.wilted);
      const fruit = node.id === 'berry' && node.population > 0 ? Math.min(4, node.food) : 0;
      const classes = [card.category, card.trophic ?? '', issueCells.has(index) ? 'problem' : '',
        level && node.population === 0 ? 'depleted' : ''].join(' ');
      const protection = protectedSites.get(node.uid);
      const name = facilityName(node.id, node);
      const merged = node.mergeLevel === 2;
      return `<button type="button" class="island-node ${classes}" style="${position(node)};${unitVars(node.id, node.mergeLevel)};--rank:${groundRank(node)};--plant-size:${.80 + .025 * Math.min(node.population, 8)}" data-action="entity" data-index="${index}" data-drag-node="${node.uid}" data-unit-id="${node.id}"${merged ? ' data-merge-level="2"' : ''}${plant ? ` data-botany="${wilted ? 'wilt' : 'live'}"` : ''} aria-label="${name}，岛上${card.label}"${level ? ` title="${node.population}${populationUnit(node)} · ${level.name}"` : ''}>
        <span class="node-hit-area" aria-hidden="true"></span>
        ${sprite(node.id === 'berry' ? 'berry-bare' : node.id, Object.hasOwn(portraits, node.id) ? 'class="sprite engine-sprite" aria-hidden="true"' : undefined, true)}${level ? `<span class="pop-badge">${node.population}</span>` : ''}
        ${merged ? `<span class="facility-detail" aria-hidden="true">${node.id === 'soil' ? sprite('soil', undefined, true) : ''}</span><span class="facility-rank" aria-hidden="true">Ⅱ</span>` : ''}
        ${fruit ? `<span class="fruit-cluster engine-sprite" aria-hidden="true">${'<i></i>'.repeat(fruit)}</span>` : ''}
        ${plant ? '<span class="plant-effect" aria-hidden="true"></span>' : ''}
        <span class="motion-caption" aria-hidden="true"></span>
        ${level?.rank === 4 ? '<span class="tier-badge wise">智</span>' : ''}
        ${protection ? `<span class="adaptation-pin" aria-hidden="true">${adaptationLabel[protection]}</span>` : ''}
        <span class="node-name">${name}</span></button>`;
    }).join('');
    const featureIcon = { grove: 'soil', trail: '⇢', mycelium: 'fungus' };
    $('realm-features').innerHTML = state.improvements.map((feature, index) => {
      const icon = featureIcon[feature.kind];
      return `<button type="button" class="realm-feature ${feature.kind}" style="${position(feature)}" data-action="feature" data-index="${index}" aria-label="${wisdom.features[feature.kind].name}">${icon === '⇢' ? `<span aria-hidden="true">${icon}</span>` : sprite(icon)}</button>`;
    }).join('');
    const keyboardPlacing = Boolean(selectedId() && selectedId() === active && !dragging);
    suggestions = laying && keyboardPlacing ? keyboardSites(patches, active) : [];
    $('land-hints').innerHTML = suggestions.map((point, index) => `<button type="button" class="land-option placement-target keyboard-site" style="${position(point)}" data-action="suggestion" data-index="${index}" aria-label="${point.mergeName ? `合并成${point.mergeName}` : `键盘落点 ${index + 1}`}"><span aria-hidden="true">+</span></button>`).join('');
    mapLayer('occupied-footprints').innerHTML = dragging && isEntity(active) ? occupiedSites(dragging.uid).map(({ x, y, id, kind, mergeLevel }) => {
      const { rx, ry } = scale.profile(id ?? kind, mergeLevel);
      return ellipse({ x, y, rx, ry }, '');
    }).join('') : '';
    const lines = (round?.flows ?? []).map(({ from, to, kind, via }) => {
      const a = state.nodes[from];
      const b = state.nodes[to];
      if (!a || !b || !flowColors[kind]) return '';
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const bend = kind === 'prey' ? 24 : 8;
      const x1 = a.x + dx * .16;
      const y1 = a.y + dy * .16 + 8;
      const x2 = a.x + dx * .82;
      const y2 = a.y + dy * .82 + 8;
      return `<path class="flow ${kind === 'prey' ? 'predation' : ''}" d="M${x1} ${y1} Q${(x1 + x2) / 2} ${(y1 + y2) / 2 - bend} ${x2} ${y2}" stroke="${flowColors[kind]}" fill="none" marker-end="url(#tip-${kind})"><title>${via === 'canal' ? '联邦水渠送水' : flowNames[kind]}</title></path>`;
    });
    mapLayer('flows').innerHTML = lines.length ? `<defs>${Object.entries(flowColors).map(([kind, color]) =>
      `<marker id="tip-${kind}" markerWidth="4" markerHeight="4" refX="3" refY="2" orient="auto"><path d="M0 0 4 2 0 4Z" fill="${color}"/></marker>`).join('')}</defs>${lines.join('')}` : '';
    living.sync({ nodes: state.nodes, patches, idle: !laying, paused: motionPaused() });
    if (worldEngine) frameWorld3D();
  }

  function motionPaused() {
    return scenePaused() || Boolean(selectedId() || dragging);
  }

  function scenePaused() {
    return view !== 'map' || document.hidden || dialog.open || worldAmbientPaused;
  }

  function updateSceneAudio() {
    const round = realRound();
    islandAudio?.scene({
      season: calendar.at(round?.season ?? Math.max(1, state.season)).id,
      rain: round?.rain ?? 0, visible: view === 'map' && !document.hidden && !worldAmbientPaused,
    });
  }

  function pauseWorld() {
    living.setPaused(motionPaused());
    sceneEngine?.setPaused(scenePaused());
    updateSceneAudio();
  }

  function cinema(next) {
    if (dragging) return;
    stopWorldCamera();
    if (next && view !== 'map') showView('map');
    const control = $('cinema-toggle');
    if (next) {
      cinemaReturnCamera = customCamera;
      const width = Math.max(370, camera.width * .82);
      const height = width * island.height / island.width;
      customCamera = {
        x: Math.max(0, Math.min(island.width - width, camera.x + (camera.width - width) / 2)),
        y: Math.max(0, Math.min(island.height - height, camera.y + (camera.height - height) / 2)),
        width, height,
      };
      document.body.dataset.cinema = '';
    } else {
      customCamera = cinemaReturnCamera;
      cinemaReturnCamera = null;
      delete document.body.dataset.cinema;
    }
    control.setAttribute('aria-pressed', String(next));
    control.querySelector('.cinema-label').textContent = next ? '返回' : '观岛';
    for (const id of ['island-nodes', 'realm-features', 'shared-works', 'federal-markers', 'tribe-markers', 'land-hints', 'camp-world']) {
      $(id).inert = next;
    }
    selected = null;
    window.scrollTo(0, 0);
    render();
  }

  async function toggleSceneSound() {
    const control = $('scene-sound');
    if (!islandAudio) return;
    const enabled = await islandAudio.toggle();
    control.setAttribute('aria-pressed', String(enabled));
    control.querySelector('.sound-label').textContent = enabled ? '声音开' : '声音关';
    if (!enabled && !islandAudio.enabled) updateSceneAudio();
  }

  function playSeason(round, replay = false) {
    living.play(round, { replay });
    round.conditions.forEach((condition, index) => {
      const node = state.nodes[index];
      if (!node || cards[node.id].trophic !== 'plant') return;
      const effect = condition.lost && !condition.healthy ? '萎蔫'
        : node.id === 'berry' && condition.harvested ? `结果 +${condition.harvested}`
          : condition.born ? `长出 +${condition.born}` : '';
      if (!effect) return;
      sceneEngine?.effect(condition.lost && !condition.healthy ? 'wilt' : condition.harvested ? 'fruit' : 'grow', node);
      const element = document.querySelector(`.island-node[data-index="${index}"]`);
      if (!element) return;
      element.dataset.plantAction = effect;
      const stamp = element.querySelector('.plant-effect');
      stamp.textContent = effect;
      const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      stamp.getAnimations?.().forEach((animation) => animation.cancel());
      const frames = reduced ? [{ opacity: 1 }, { opacity: 1 }]
        : [{ opacity: 0, transform: 'translateY(5px) scale(.78)' }, { opacity: 1, offset: .2 },
          { opacity: 1, offset: .77 }, { opacity: 0, transform: 'translateY(-10px) scale(1)' }];
      stamp.animate?.(frames, { duration: 2200, easing: 'ease-out' });
      if (!reduced) {
        element.querySelector('.sprite').animate?.(plantFrames(condition), { duration: 620, easing: 'ease-out' });
      }
    });
  }

  function plantFrames(condition) {
    return condition.lost && !condition.healthy
      ? [{ scale: '1' }, { scale: '1.08 .82', rotate: '-8deg' }, { scale: '1', rotate: '0deg' }]
      : [{ scale: '.9 .76' }, { scale: '1.06 1.16' }, { scale: '1' }];
  }

  function renderHand() {
    const rack = $('hand-cards');
    const currentTask = state.firstSession ? openingCard() : null;
    const camp = state.camp;
    if (worldView) {
      const play = Boolean(camp && !state.firstSession);
      const advance = $('world-advance');
      advance.hidden = !play;
      advance.disabled = !canAdvance();
      $('world-camp-notebook').hidden = !play;
    }
    const drawButton = $('camp-explore');
    drawButton.hidden = !camp;
    drawButton.disabled = !camp || (!state.offer.length && !camp.token);
    if (camp) {
      const wait = drawWait(camp);
      drawButton.textContent = state.offer.length ? '继续选牌' : camp.token ? '抽卡 · 三选一' : `${wait} 季后可抽卡`;
      drawButton.dataset.ready = String(!drawButton.disabled);
      drawButton.title = drawButton.disabled ? `还有 ${wait} 季获得一张抽卡券` : '';
    }
    rack.hidden = Boolean(camp && !state.hand.length);
    const offset = rack.scrollLeft;
    $('hand-count').textContent = `${state.hand.length} 张在手`;
    rack.innerHTML = state.hand.length ? state.hand.map(({ id, resident }, index) => {
      const card = cards[id];
      const name = facilityName(id, resident);
      const label = resident?.mergeLevel === 2 ? `已合并 · ${capacityText(resident)}`
        : resident && card.trophic ? `${resident.population}${populationUnit(resident)} · ${wisdom.level(resident.xp).name}` : `${card.label} · ${card.role}`;
      const category = isBuff(id) || isPreparation(id) ? card.label : `${card.label}卡`;
      const drag = isEntity(id) || isLand(id) || isWeather(id);
      return `<button type="button" class="hand-card card-theme ${cardStyle(id)}${id === starterId() ? ' tutorial-card' : ''}${id === currentTask ? ' session-current-card' : ''}" data-action="select" data-index="${index}"${drag ? ` data-drag-card="${index}"` : ''}${resident?.mergeLevel === 2 ? ' data-merge-level="2"' : ''} aria-pressed="${selected === index}" aria-label="${name}，${category}">${cardArt(card, drag)}<span><b class="card-name">${name}</b><small class="card-role">${label}</small></span></button>`;
    }).join('') : `<div class="empty-hand"><span class="deck-back" aria-hidden="true">✧</span><p>${state.onboarding ? '造物牌会出现在这里。' : '抽牌后，按住卡片拖进岛上。'}</p></div>`;
    rack.scrollLeft = offset;
  }

  function renderCityImpact(round) {
    const panel = $('city-impact');
    const last = state.lastCityImpact;
    const estimate = report?.mode === 'preview' || report?.mode === 'test';
    const measured = round?.cityImpact;
    const showRound = measured && (measured.cistern > 0 || measured.pantry > 0
      || (estimate ? state.cities.some(({ founded }) => founded) : last?.season === round.season));
    const saved = !round ? last : null;
    const season = showRound ? round.season : saved?.season;
    panel.hidden = !season;
    if (!season) return;
    const sum = (kind) => showRound ? measured[kind] : saved.byOwner.reduce((total, row) => total + row[kind], 0);
    panel.innerHTML = `<b>${estimate ? '预演 · ' : ''}${seasonLabel(season)} · 城邦科技</b>
      <span>额外存水 ${sum('cistern')} 点 · 保住存粮 ${sum('pantry')} 点</span>`;
  }

  function renderFederalImpact(round) {
    const panel = $('federation-impact');
    const estimate = report?.mode === 'preview' || report?.mode === 'test';
    const impact = round ? (round.federalWorksActive ? { season: round.season, ...round.federationImpact } : null)
      : state.lastFederalImpact;
    panel.hidden = !impact;
    if (!impact) return;
    panel.innerHTML = `<b>${estimate ? '预演 · ' : ''}${seasonLabel(impact.season)} · 联邦工程</b>
      <span>水渠送水 ${impact.water} 点 · 粮仓多存 ${impact.food} 点粮</span>`;
  }

  function disasterSummary(round, coalition) {
    const { disaster, season } = round;
    if (!disaster) return null;
    const { kind, rainDelta, loss, prevented, prepared } = disaster;
    const affected = disaster.affected.map((index) => cards[state.nodes[index]?.id]?.name).filter(Boolean);
    const damaged = (coalition?.federation?.works ?? []).filter(({ repair }) => repair?.since === season).map(({ kind: work }) => work);
    return { season, kind, rainDelta, loss, prevented, prepared, affected, damaged,
      federated: (coalition?.federation?.members.length ?? 0) >= 2, relief: (coalition?.relief ?? []).map(({ text }) => text) };
  }

  function renderDisasterReport(round) {
    const panel = $('disaster-report');
    const estimate = report?.mode === 'preview' || report?.mode === 'test';
    const record = estimate ? (round && disasterSummary(round)) : round?.disasterResult ?? state.lastDisaster;
    panel.hidden = !record;
    if (!record) return;
    const type = disasters.types[record.kind];
    const effects = {
      flood: `沃土流失 ${record.loss} 点肥力 · 备灾保住 ${record.prevented} 点肥力`,
      drought: `降雨减少 ${record.loss} 点 · 备灾保住 ${record.prevented} 点降雨`,
      cold: `动物额外需要 ${record.loss} 点食物 · 备灾免去 ${record.prevented} 点需求`,
    };
    const relief = record.relief.length ? `<ul class="disaster-relief">${record.relief.map((line) => `<li>${escapeText(line)}</li>`).join('')}</ul>`
      : `<p>${record.federated ? '本季无联邦援助发出。' : '当季没有运作中的联邦。'}</p>`;
    const shortage = record.affected.length
      ? `<p>灾季相关断供 ${record.affected.length} 群 · ${escapeText(record.affected.join('、'))}</p>` : '<p>未记录到灾害相关的种群断供。</p>';
    const damaged = record.damaged.length ? `<p>${record.damaged.map((kind) => federalProjects[kind].name).join('、')}当季受损停运。修缮进度见「联邦志」。</p>` : '';
    panel.innerHTML = `<div class="disaster-head"><b>${estimate ? '灾害预演' : '灾情回执'} · ${type.name}</b><span>${seasonLabel(record.season)}</span></div>
      <p>${record.prepared ? `已使用${type.cardName}` : '未使用备灾卡'}${record.rainDelta > 0 ? ` · 降雨 +${record.rainDelta}` : ''}</p>
      <p>${effects[record.kind]}</p>${shortage}${damaged}${estimate ? '' : `<b>联邦救援</b>${relief}`}`;
  }

  function ecologyRecoveryInfo(node) {
    const repair = node?.recovery;
    if (!repair) return null;
    if (repair.kind === 'soil') {
      return { name: '沃土', status: '土层恢复', value: repair.progress, max: 2,
        detail: `回流 ${repair.progress} / 2 季 · 肥力 ${node.fertility} / ${repair.target} 点。${repair.progress < 2
          ? '需要腐殖菌持续送回养分。' : '等待肥力补足。'}` };
    }
    const stock = `种群 ${node.population} / ${repair.target} ${populationUnit(node)}。`;
    const extinct = node.population === 0;
    const resting = state.season <= repair.since;
    return { name: cards[node.id].name, status: extinct ? '需重新引入' : resting ? '等待休养' : '种群恢复',
      value: Math.min(node.population, repair.target), max: repair.target,
      detail: stock + (extinct ? '收回已消失的种群，再用生灵卡重新引入。'
        : resting ? '灾后第一季休养，供给恢复后会逐季回升。' : '供给充足时，种群会逐季回升。') };
  }

  function ecologyRecoveryRow(info, index = null) {
    const { name, status, value, max, detail } = info;
    const title = index === null ? `<b>${name}</b>` : `<button type="button" data-action="entity" data-index="${index}">${name}</button>`;
    return `<li class="recovery-row"><div class="recovery-heading">${title}<span class="recovery-status">${status}</span></div>
      <progress class="recovery-meter" aria-label="${name}恢复进度" value="${value}" max="${max}"></progress>
      <p class="recovery-copy">${detail}</p></li>`;
  }

  function renderEcologyRecovery() {
    const panel = $('ecology-recovery');
    const rows = state.nodes.flatMap((node, index) => {
      const info = ecologyRecoveryInfo(node);
      return info ? [ecologyRecoveryRow(info, index)] : [];
    });
    const completed = state.lastEcologyRecovery;
    panel.hidden = !rows.length && !completed;
    if (panel.hidden) return;
    panel.innerHTML = `<div class="recovery-heading"><h3>生态恢复</h3><span>${rows.length ? `${rows.length} 处待恢复` : '当前无待恢复项目'}</span></div>
      ${rows.length ? `<ul class="recovery-list">${rows.join('')}</ul>` : ''}
      ${completed ? `<p class="recovery-copy">最近恢复 · ${seasonLabel(completed.season)} · ${escapeText(completed.names.join('、'))}</p>` : ''}`;
  }

  function adaptationResults(round, effects) {
    if (!round.disaster) return [];
    const { kind, prepared } = round.disaster;
    return state.adaptation.filter((entry) => entry.kind === kind && entry.built && entry.built < round.season).map(({ owner }) => {
      const active = effects.some((effect) => effect.owner === owner && effect.kind === kind);
      const amount = round.adaptationSaved.filter((entry) => entry.owner === owner && entry.kind === kind)
        .reduce((sum, entry) => sum + entry.amount, 0);
      return { owner, kind, season: round.season, amount, prepared, active };
    });
  }

  function renderAdaptationImpact(round) {
    const panel = $('adaptation-impact');
    const estimate = report?.mode === 'preview' || report?.mode === 'test';
    const latest = Math.max(0, ...state.adaptationReports.map(({ season }) => season));
    const results = estimate ? round?.adaptationResults ?? []
      : round?.adaptationResults?.length ? round.adaptationResults : state.adaptationReports.filter(({ season }) => season === latest);
    const structures = state.adaptation.filter(({ built }) => built);
    panel.hidden = !structures.length && !results.length;
    if (panel.hidden) return;
    const stores = [];
    for (const [kind, field, unit] of [['drought', 'waterReserve', '水'], ['cold', 'winterReserve', '粮']]) {
      const sites = structures.filter((entry) => entry.kind === kind);
      if (!sites.length) continue;
      const amount = sites.reduce((sum, { target }) => sum + (state.nodes.find(({ uid }) => uid === target)?.[field] ?? 0), 0);
      stores.push(`备用${unit} ${amount} 点`);
    }
    const rows = results.map((entry) => {
      const city = tribeByOwner(entry.owner);
      const label = city ? `${tribeName(city)} · ` : '';
      return `<li class="adaptation-row"><b>${label}${adaptation.projects[entry.kind].name}</b>
        <p class="adaptation-copy">${adaptationResultText(entry)}。</p></li>`;
    });
    const detail = results.length ? `${estimate ? '预演 · ' : ''}${seasonLabel(results[0].season)} · ${disasters.types[results[0].kind].name}`
      : '工程的实际减损会在同类灾害到来时记录。';
    panel.innerHTML = `<h3>城邦防灾实效</h3><p class="adaptation-copy">${detail}</p>
      ${stores.length ? `<p class="adaptation-copy">岛上备存 · ${stores.join(' · ')}</p>` : ''}
      ${rows.length ? `<ul class="adaptation-list">${rows.join('')}</ul>` : ''}`;
  }

  function renderJournal() {
    $('checklist').innerHTML = slotDefs.map(([label, ids]) => {
      const present = ids.find((id) => id === state.climate || state.nodes.some((node) => node.id === id
        && (!cards[id].trophic || node.population > 0)));
      return `<div class="check ${present ? 'ok' : ''}" aria-label="${label}，${present ? '已布置' : '待布置'}">${sprite(present ?? ids[0])}<span>${label}<small>${present ? cards[present].name : '待布置'}</small></span><span class="check-sign" aria-hidden="true">${present ? '✓' : '·'}</span></div>`;
    }).join('');
    $('journal-note').textContent = state.achieved
      ? '初生神国已点亮。持续健康的种群会逐步启智，自己留下领土改造。'
      : '每季查看种群消长。找到第一处断供，就知道该往哪里补。';
    const reportEl = $('report');
    const round = currentRound();
    renderCityImpact(round);
    renderFederalImpact(round);
    renderDisasterReport(round);
    renderEcologyRecovery();
    renderAdaptationImpact(round);
    reportEl.hidden = !report;
    if (!report) {
      reportEl.innerHTML = '';
      return;
    }
    const issue = round.issues[0];
    const { mode } = report;
    const good = mode === 'test' ? report.passed : !issue;
    const phase = calendar.at(round.season);
    const title = mode === 'live' ? `${phase.label} · ${issue ? '生态告警' : '生息记录'}`
      : mode === 'preview' ? `${phase.label} · 预演`
        : good ? '未来两年 · 可以自持' : '未来两年 · 自持未达成';
    const detail = issue?.message ?? (good && mode === 'test' ? '预计两年内每季都有养分回流。' : '本季水、食物和养分正常流转。');
    const feeding = round.flows.filter(({ kind }) => ['grass', 'fruit', 'prey'].includes(kind));
    const meals = feeding.slice(0, 8).map(({ from, to, amount }) =>
      `${cards[state.nodes[from].id].name} → ${cards[state.nodes[to].id].name}${amount > 1 ? ` × ${amount}` : ''}`);
    const rows = round.conditions.flatMap((condition, index) => {
      const node = state.nodes[index];
      if (!cards[node.id].trophic) return [];
      const { before, after, born, lost } = condition;
      const change = after - before;
      const turnover = [born ? `生长或繁殖 +${born}` : '', lost ? `损失 −${lost}` : ''].filter(Boolean).join(' · ');
      return [`<li class="population-row"><button type="button" data-action="entity" data-index="${index}">${sprite(node.id)}${cards[node.id].name}</button>
        <span class="${change > 0 ? 'gain' : change < 0 ? 'loss' : ''}">${before} → ${after} ${populationUnit(node)}</span>${turnover ? `<small>${turnover}</small>` : ''}</li>`];
    });
    const warnings = round.issues.map(({ index, message }) => `<li>${index === null ? message
      : `<button type="button" data-action="entity" data-index="${index}">${message}</button>`}</li>`);
    reportEl.innerHTML = `<p class="report-title ${good ? 'good' : ''}" role="status"><span aria-hidden="true">${good ? '✦' : '◇'}</span>${title}</p>
      <p class="report-text">${detail}</p>
      ${report.rounds.length < 2 ? '' : `<div class="season-buttons" aria-label="季节记录">${report.rounds.map((entry, i) => {
        const date = calendar.at(entry.season);
        return `<button type="button" data-action="round" data-index="${i}" class="season-button ${entry.issues.length ? 'bad' : ''}" aria-label="${date.label}${entry.issues.length ? '，断供' : '，运转正常'}" aria-pressed="${i === roundIndex}">${date.year}年${date.short}</button>`;
      }).join('')}</div>`}
      <p class="calendar-report-note"><b>${phase.label}</b> · ${round.disaster ? `遇到${disasters.types[round.disaster.kind].name}，影响详见灾情回执。` : phase.note}</p>
      ${mode === 'test' ? '<p class="report-text">检验计入下一季已预警的灾害，停运设施按当前状态试算。</p>' : ''}
      <div class="stats"><span>降水 ${round.rain}</span><span>余水 ${round.water}</span><span>肥力 ${round.fertility}</span><span>回流 ${round.returned}</span><span>捕食 ${round.catches}</span></div>
      ${meals.length ? `<p class="meal-log">本季取食：${meals.join(' · ')}</p>` : ''}
      ${rows.length ? `<ul class="population-list" aria-label="种群变化">${rows.join('')}</ul>` : ''}
      ${warnings.length ? `<ul class="warning-list" aria-label="断供原因">${warnings.join('')}</ul>` : ''}
      ${round.events?.length ? `<ul class="season-events" aria-label="演化事件">${round.events.map(({ kind, message }) => `<li><b>${{ build: '领土改造', level: '等级提升', tribe: '部落行动', relations: '部落往来', city: '城邦发展', federation: '联邦行动', recovery: '生态恢复', adaptation: '防灾工程' }[kind]}</b> ${escapeText(message)}</li>`).join('')}</ul>` : ''}`;
  }

  function renderCalendar() {
    const phase = calendar.at(Math.max(1, state.season));
    const next = calendar.at(state.season + 1);
    $('season-label').textContent = state.season ? phase.label : `第 ${phase.year} 年 · ${phase.short}将至`;
    const warning = nextDisaster();
    const hold = warning && !isPrepared();
    $('clock-note').textContent = hold ? '预警中 · 自动演化暂停' : state.running ? '每 8 秒推进一季'
      : state.season ? '已结算 · 暂停演化' : '布置后即可演化';
    $('season-track').innerHTML = calendar.seasons.map(({ id, name, short }) =>
      `<span class="season-chip ${id}${id === phase.id ? ' current' : ''}" aria-label="${name}"${id === phase.id ? ' aria-current="date"' : ''}>${short}</span>`).join('');
    const climate = $('climate');
    const card = cards[state.climate];
    const expected = calendar.rain(state.climate, state.season + 1);
    const baseRain = warning?.kind === 'flood' && card ? expected + 1
      : warning?.kind === 'drought' && !isPrepared() ? Math.max(0, expected - 1) : expected;
    const rain = Math.max(0, baseRain + (state.camp ? campRules.forecast(state.camp, state.season + 1).rainDelta : 0));
    const forecast = `${state.season ? '下季' : ''}${next.short} · ${rain} 点雨`;
    $('season-note').textContent = state.season ? `下季 · ${next.label}。${warning ? `预计有${warning.name}。` : next.note}` : phase.note;
    climate.innerHTML = `${sprite(card?.id ?? 'mist')}<span><strong>${card?.name ?? '气候位'}</strong><small>${card ? forecast : '拖天气牌到这里'}</small></span>`;
    climate.setAttribute('aria-label', card ? `气候位，${card.name}，${forecast}` : '气候位');
    climate.classList.toggle('ready', isWeather(selectedId()));
  }

  function render() {
    const patches = island.patches(state.lands);
    renderCampConsole();
    renderFirstSession();
    if (worldView) showWorldFocus(worldFocus);
    renderBoard(patches);
    renderHand();
    renderJournal();
    const area = island.area(patches);
    $('land-area').textContent = area;
    renderTribeJournal(area);
    renderRelationsJournal();
    renderBuffBoard();
    renderFederationJournal(patches);
    $('species-count').textContent = new Set(state.nodes.filter(({ id, population }) => cards[id].trophic && population > 0).map(({ id }) => id)).size;
    $('island-title').textContent = state.camp ? `${campRules.clans[state.camp.clan].name}领地`
      : sampleMode === 'tutorial' ? '练习空岛' : sampleBackup ? '试游样岛' : '初始浮岛';
    $('sample-exit').hidden = !sampleBackup;
    $('sample-exit').textContent = sampleMode === 'tutorial' ? '回到我的岛' : '退出样岛';
    document.querySelector('.topbar [data-action="menu"]').hidden = Boolean(sampleBackup);
    const active = selectedId();
    const step = firstStep();
    renderFirstTask(step);
    $('starter-result').hidden = !starterResult;
    if (starterResult) {
      $('starter-result-title').textContent = starterResult.title;
      $('starter-result-copy').textContent = starterResult.copy;
    }
    renderLifeFeed(active);
    $('placement-bar').hidden = !active || Boolean(step);
    $('placement-text').innerHTML = active ? `${sprite(active)}<span><b>${cards[active].name}</b><small>${isWeather(active) ? '拖到气候位' : isLand(active) ? '拖到岛岸外侧' : '从手牌拖到岛面'}</small></span>` : '';
    $('federation-empty').hidden = !$('federation-journal').hidden;
    $('scene-tip').textContent = message;
    $('scene-tip').classList.remove('map-error');
    $('territory-toggle').hidden = !state.tribes.length;
    renderCalendar();
    renderDisasterWarning();
    const toggle = $('run-toggle');
    toggle.textContent = state.running ? '暂停演化' : state.season ? '继续演化' : '开始演化';
    toggle.setAttribute('aria-pressed', String(state.running));
    toggle.disabled = !state.running && (!canAdvance() || Boolean(step) || Boolean(nextDisaster() && !isPrepared()));
    document.querySelector('.clock-actions [data-action="advance"]').disabled = !canAdvance() || Boolean(step);
    const drawLabel = state.offer.length ? '查看三张牌' : '抽三选一';
    const drawButton = $('legacy-draw');
    drawButton.hidden = Boolean(step) || Boolean(state.camp) || state.awaitingClan;
    document.querySelector('.clock-actions').hidden = Boolean(step) || Boolean(state.camp) || state.awaitingClan;
    drawButton.innerHTML = `<span class="draw-icon" aria-hidden="true">✧</span> ${drawLabel}`;
    drawButton.title = `已抽卡 ${state.draws} 次`;
  }

  function renderFirstTask(step) {
    $('first-task').hidden = !step;
    $('hand-guide').hidden = step < 2 || step > 7;
    if (step) document.body.dataset.onboardingStep = step;
    else delete document.body.dataset.onboardingStep;
    $('climate').classList.toggle('tutorial-climate', step === 7);
    if (!step) return;
    const task = step === 1
      ? { title: '从一座空岛开始', note: '这座岛还没有生命。领第一张牌，亲手搭起它的食物网。', action: '领第一张牌' }
      : step === 8
        ? { title: '看看岛能不能养活自己', note: '推进一季，看春雨入池、兔子找食、养分回到沃土。', action: '过第一季' }
        : starterCards[step - 2];
    $('task-step').textContent = `${step}/8`;
    $('task-title').textContent = task.title;
    $('task-note').textContent = task.note;
    $('task-action').hidden = !task.action;
    $('task-action').textContent = task.action ?? '';
  }

  function renderLifeFeed(active) {
    const round = realRound();
    $('life-feed').hidden = !round || Boolean(active);
    if (!round) return;
    const failed = round.conditions.findIndex((condition, index) => condition.need > condition.fed
      && condition.lost > 0 && cards[state.nodes[index]?.id]?.trophic);
    const hunt = round.flows.find(({ kind }) => kind === 'prey');
    const meal = round.flows.find(({ kind }) => kind === 'grass' || kind === 'fruit');
    const name = (index) => cards[state.nodes[index]?.id]?.name ?? '生灵';
    const facts = [
      round.disaster?.name,
      failed >= 0 ? `${name(failed)}${cards[state.nodes[failed].id].trophic === 'plant' ? '萎蔫' : '断供'}` : '',
      hunt ? `${name(hunt.to)}捕到 ${hunt.amount} 只${name(hunt.from)}` : '',
      meal ? `${name(meal.to)}吃到${meal.kind === 'grass' ? '青草' : '果实'}` : '',
    ].filter(Boolean);
    $('life-feed-text').textContent = facts.slice(0, 2).join(' · ') || '本季生息已结算';
  }

  function showView(next, panel) {
    if (!['map', 'ecology', 'settlement'].includes(next)) return;
    const previous = view;
    view = next;
    pauseWorld();
    if (panel) settlementPanel = panel;
    $('journal-drawer').hidden = view === 'map';
    $('ecology-page').hidden = view !== 'ecology';
    $('settlement-tabs').hidden = view !== 'settlement';
    for (const button of document.querySelectorAll('[data-action="settlement-tab"]')) {
      const current = button.dataset.panel === settlementPanel;
      button.setAttribute('aria-pressed', String(current));
      $(`settlement-${button.dataset.panel}`).hidden = view !== 'settlement' || !current;
    }
    for (const button of document.querySelectorAll('[data-action="view"]')) {
      button.setAttribute('aria-pressed', String(button.dataset.view === view));
    }
    if (view === 'map') {
      if (previous !== 'map') document.querySelector('[data-view="map"]').focus({ preventScroll: true });
      return;
    }
    $('drawer-title').textContent = view === 'ecology' ? '岛上生息' : '城邦志';
    $('drawer-content').scrollTop = 0;
    if (!panel || previous === 'map') $('drawer-title').focus({ preventScroll: true });
  }

  function resetView() {
    selected = null;
    founderFocus = null;
    sessionFeedback = '';
    if (document.body.hasAttribute('data-cinema')) cinema(false);
    starterResult = null;
    focusedTribe = null;
    focusedRelation = null;
    customCamera = null;
    stopWorldCamera();
    worldAngle = 0;
    worldEngine?.setView(window.Island3D.home);
    worldFocus = 'overview';
    living.clear({ forget: true });
    worldEngine?.clearPoses();
    showView('map');
    if (dialog.open) dialog.close();
    schedule();
  }

  function startSample() {
    if (sampleBackup) return;
    sampleBackup = state;
    sampleMode = 'sample';
    state = startingState(false);
    const sites = [
      ['pond', 345, 280], ['grass', 460, 250], ['rabbit', 609, 267],
      ['soil', 426, 360], ['fungus', 548, 368],
      ['berry', 340, 370], ['marten', 484, 410], ['fox', 676, 322],
    ];
    state.nodes = sites.map(([id, x, y]) => life.initialize({ id, x, y, uid: state.nextUid++ }));
    state.climate = 'rain';
    state.hand = ['pond', 'sedge', 'shoal'].map((id) => ({ id }));
    resetView();
    commit('拖一张蓄雨池到岛上原有水池旁，就能试一次合并。也可以过季观察觅食。', true);
  }

  function replayTutorial() {
    if (sampleBackup) return;
    sampleBackup = state;
    sampleMode = 'tutorial';
    state = startingState();
    resetView();
    commit('练习岛和你的存档分开。', true);
  }

  function alternateIsland() {
    try { return localStorage.getItem(secondIslandKey); } catch { return null; }
  }

  function switchIsland() {
    if (sampleBackup) return;
    try {
      const alternate = alternateIsland();
      if (!alternate && (state.camp || state.awaitingClan)) return;
      localStorage.setItem(secondIslandKey, JSON.stringify(state));
      state = alternate ? load(alternate) : startingState();
      resetView();
      commit(state.camp || state.awaitingClan ? '已切换到新营地，原岛可以从更多切回。' : '已切回原岛。', true);
    } catch {
      message = '浏览器无法保存另一座岛，请先允许本地存储。';
      render();
    }
  }

  function exitSample() {
    if (!sampleBackup) return;
    state = sampleBackup;
    sampleBackup = null;
    sampleMode = null;
    resetView();
    commit('已返回你的孤岛。', true);
  }

  function commit(tip, layoutChanged = false) {
    if (layoutChanged) {
      liveRounds = [];
      report = null;
      living.clear();
      if (state.running && !canAdvance()) {
        state.running = false;
        schedule();
      }
    }
    supplyStarter(state);
    supplyCampOpening(state);
    message = tip;
    save();
    render();
  }

  const offerSlot = (index) => worldView ? ['left', 'center', 'right'][index]
    : ['center', 'right', 'left'][(index - offerFocus + 3) % 3];

  function expeditionOffer(neededCard, landUseful) {
    const owned = new Set(known());
    const roll = drawOffer([...owned], Math.random, state.draws + 1, landUseful, hasBuffPool(), neededCard);
    if (!state.camp) return roll;
    const starters = campRules.clans[state.camp.clan].kit;
    const rescue = starters.filter((id) => !owned.has(id));
    const discovery = state.camp.clan === 'elf' ? ['sedge', 'rabbit', 'grass', 'fox']
      : ['berry', 'marten', 'fox', 'sedge'];
    const fresh = discovery.filter((id) => !owned.has(id));
    const land = state.draws === 0 && landUseful ? ['shoal'] : [];
    const pool = campRules.clans[state.camp.clan].pool;
    const mergeMaterial = state.draws === 0 && state.nodes.some((node) => node.id === pool && node.mergeLevel !== 2) ? [pool] : [];
    const bonus = fresh.length ? [fresh[Math.floor(Math.random() * fresh.length)]] : [];
    const choices = [...new Set([neededCard, rescue[0], ...mergeMaterial, ...land, ...bonus, ...roll].filter(Boolean))].slice(0, 3);
    const shift = Math.floor(Math.random() * choices.length);
    return choices.slice(shift).concat(choices.slice(0, shift));
  }

  function draw() {
    if (state.onboarding || state.awaitingClan) return;
    const dealing = !state.offer.length;
    if (dealing) {
      if (state.camp) {
        const afterDraw = campRules.drawToken(state.camp);
        if (!afterDraw) return;
        state.camp = afterDraw;
      }
      const neededCard = !isPrepared() ? nextDisaster()?.card ?? null : null;
      state.offer = expeditionOffer(neededCard, state.lands.length < island.maxExpansions);
      offerFocus = worldView ? null : 1;
      state.draws += 1;
      save();
      render();
    }
    const id = state.offer[offerFocus];
    const front = cards[id];
    const choices = state.offer.map((id, index) => {
      const card = cards[id];
      return `<button type="button" id="offer-card-${index}" class="deck-choice card-theme ${cardStyle(id)}" data-action="focus-offer" data-index="${index}" data-slot="${offerSlot(index)}" aria-pressed="${index === offerFocus}" aria-label="查看${card.name}，${cardSummary(card)}">${paperCard(card)}</button>`;
    }).join('');
    showDialog(firstDraftPending() ? '首次抽卡 · 三选一' : '抽卡 · 三选一', '选一张牌',
      `<div class="draw-sheet">
        <div id="draw-deck" class="card-deck${dealing ? ' is-dealing' : ''}" role="group" aria-label="候选纸牌">${choices}</div>
        <div class="draw-controls">
          <span id="draw-count" class="draw-count" aria-live="polite">${front ? (worldView ? `已选 ${front.name}` : `第 ${offerFocus + 1} 张 · 共 3 张`) : '点一张牌查看'}</span>
          <button type="button" id="offer-confirm" class="button primary" data-action="take"${front ? ` data-index="${offerFocus}"` : ' disabled'}>${front ? `收下「${front.name}」` : '收下这张牌'}</button>
        </div>
        <details class="draw-rules"${worldView && !front ? ' data-awaiting-card inert' : ''}><summary>查看这张牌的规则</summary><p id="draw-description">${front?.description ?? ''}</p></details>
      </div>`, 'draw');
    if (dealing) islandAudio?.play('draw');
  }

  function focusOffer(index) {
    const card = cards[state.offer[index]];
    if (!dialog.open || dialog.dataset.mode !== 'draw' || !card || index === offerFocus) return;
    const deck = $('draw-deck');
    deck.classList.remove('is-dealing');
    if (!worldView) deck.dataset.shift = offerSlot(index);
    offerFocus = index;
    for (const option of deck.querySelectorAll('[data-action="focus-offer"]')) {
      const position = Number(option.dataset.index);
      option.dataset.slot = offerSlot(position);
      option.setAttribute('aria-pressed', String(position === index));
    }
    const confirm = $('offer-confirm');
    confirm.disabled = false;
    confirm.dataset.index = index;
    confirm.textContent = `收下「${card.name}」`;
    $('draw-count').textContent = worldView ? `已选 ${card.name}` : `第 ${index + 1} 张 · 共 3 张`;
    $('draw-description').textContent = card.description;
    const rules = $('draw-description').closest('details');
    rules.removeAttribute('data-awaiting-card');
    rules.inert = false;
  }

  function showCatalog(restore = false) {
    showDialog(`${Object.keys(cards).length} 张造物与倡议`, '岛上牌谱',
      `<div class="paper-catalog">${Object.values(cards).map((card) =>
        `<button type="button" id="catalog-card-${card.id}" class="catalog-entry card-theme ${cardStyle(card.id)}" data-action="catalog-card" data-id="${card.id}" aria-label="查看${card.name}规则">${paperCard(card)}</button>`
      ).join('')}</div>`, 'catalog');
    if (restore && catalogPosition) {
      dialog.scrollTop = catalogPosition.scroll;
      $(`catalog-card-${catalogPosition.id}`)?.focus({ preventScroll: true });
    }
    catalogPosition = null;
  }

  function showCatalogCard(id) {
    if (!isCard(id)) return;
    const card = cards[id];
    catalogPosition = { id, scroll: dialog.scrollTop };
    showDialog(`牌谱 · ${card.label}`, card.name,
      `<div class="card-detail-face card-theme ${cardStyle(id)}">${paperCard(card)}</div>
      <p class="card-detail-rules">${card.description}</p>
      <div class="dialog-actions"><button type="button" class="button neutral" data-action="catalog-back">回牌谱</button></div>`, 'card-detail');
  }

  function select(index) {
    const card = cards[state.hand[index]?.id];
    if (!card) return;
    if (isPreparation(card.id)) {
      showPreparation(index);
      return;
    }
    if (isBuff(card.id)) {
      showBuffCard(card, index);
      return;
    }
    selected = selected === index ? null : index;
    message = selected === null ? '按住手牌，拖到你想放的位置。' : placingTip(card.id);
    render();
    document.querySelector(`[data-action="select"][data-index="${index}"]`)?.focus({ preventScroll: true });
  }

  function placingTip(id) {
    if (isWeather(id)) return `把「${cards[id].name}」拖到右上角气候位。`;
    if (isLand(id)) return `把「${cards[id].name}」拖到岛岸外侧，接上原岛。`;
    if (Object.hasOwn(mergeRules.recipes, id)) return `拖到空地可放置。靠近同类基础设施时，可预览合并。`;
    return `把「${cards[id].name}」拖到岛面空处，松手放下。`;
  }

  function details(card, index) {
    const node = state.nodes[index];
    const recipe = mergeRules.recipes[card.id];
    const merged = node?.mergeLevel === 2;
    const recovery = ecologyRecoveryInfo(node);
    const source = view === 'ecology' ? currentRound() : realRound();
    const issue = source?.issues.find((entry) => entry.index === index);
    const condition = source?.conditions[index];
    const level = card.trophic ? wisdom.level(node.xp) : null;
    const feature = node && state.improvements.find(({ owner }) => owner === node.uid);
    const tribeIndex = node ? state.tribes.findIndex(({ owner }) => owner === node.uid) : -1;
    const stats = level ? `<div class="detail-stats"><span>种群 <b>${node.population} ${populationUnit(node)}</b></span><span>等级 <b>${level.rank} · ${level.name}</b></span></div>
      ${level.next !== null ? `<label class="level-progress">健康积累 ${node.xp} / ${level.next}<progress value="${node.xp}" max="${level.next}"></progress></label>`
        : `<p class="dialog-text">${feature ? `已建成${wisdom.features[feature.kind].name}。` : '已启智，会寻找附近可改造的空地。'}</p>`}`
      : node && recipe ? `<p class="dialog-text" id="facility-capacity">当前${node.id === 'soil' ? `肥力 ${node.fertility}` : `储水 ${node.water}`} · 基础容量 ${life.storageCapacity(node)}</p>` : '';
    const description = merged ? (node.id === 'soil' ? '两片沃土合成的连片田地，可蓄积更多肥力。' : '由两座同类蓄水设施合成，储存的水可继续供给附近的植物。') : card.description;
    showDialog(`${card.label} · ${merged ? '同类合并' : card.role}`, facilityName(card.id, node),
      `<div class="entity-portrait">${sprite(card.id)}<p>${description}</p></div>
      ${stats}${node?.id === 'berry' ? `<p class="dialog-text">现存果实 ${node.food} 个。${condition?.harvested ? `本季新结 ${condition.harvested} 个。` : ''}</p>` : ''}
      ${node && recipe && !merged ? `<p class="dialog-text">把另一座同类基础设施拖到旁边，可以合并成「${recipe.name}」。</p>` : ''}
      ${(issue?.message ?? condition?.reason) ? `<p class="dialog-text">${issue?.message ?? condition.reason}</p>` : ''}
      ${recovery ? `<section class="city-panel" aria-label="恢复进度"><ul class="recovery-list">${ecologyRecoveryRow(recovery)}</ul></section>` : ''}
      ${tribeIndex < 0 ? '' : `<button type="button" class="button neutral" data-action="tribe" data-index="${tribeIndex}">查看${tribeName(state.tribes[tribeIndex])}</button>`}
      <div class="dialog-actions">
        ${level && node.population === 0 && state.camp ? `<button type="button" class="button primary" data-action="revive" data-index="${index}"${state.camp.wood ? '' : ' disabled'}>补充种群 · 1 木</button>` : ''}
        <button type="button" class="button neutral" data-action="return" data-index="${index}">收回手中</button></div>`);
  }

  function reviveCampNode(index) {
    const node = state.nodes[index];
    if (!state.camp?.wood || !node || node.population > 0 || !cards[node.id].trophic) return;
    state.camp = { ...state.camp, wood: state.camp.wood - 1 };
    state.nodes[index] = life.initialize({ ...node, population: 1, wilted: false });
    dialog.close();
    commit(`${cards[node.id].name}重新扎根。过季前，先看看附近的食物和水够不够。`, true);
  }

  function placementResult(source, point) {
    const patches = island.patches(state.lands);
    if (isLand(source.id)) return { issue: island.canExpand(patches, source.id, point), merge: null };
    const occupied = occupiedSites(source.uid);
    const merge = mergeRules.find({ patches, occupied, source, point });
    if (merge) return { issue: merge.issue, merge };
    return { issue: scale.blocked(patches, occupied, { ...source, ...point }), merge: null };
  }

  function finishMerge(plan, source, handIndex = null) {
    const target = state.nodes.find((node) => node.uid === plan.target.uid);
    if (!target || plan.issue) return false;
    const moved = source?.id ? source : life.initialize({ id: target.id });
    const combined = {
      ...target, ...plan.result,
      water: target.water + moved.water,
      waterReserve: Math.min(1, (target.waterReserve ?? 0) + (moved.waterReserve ?? 0)),
      fertility: target.fertility + moved.fertility,
    };
    if (target.id === 'soil') {
      const recoverySites = [target, moved].filter((node) => node.recovery?.kind === 'soil');
      const missing = recoverySites.reduce((sum, node) => sum + Math.max(0, node.recovery.target - node.fertility), 0);
      if (missing) combined.recovery = {
        kind: 'soil',
        since: Math.min(...recoverySites.map((node) => node.recovery.since)),
        target: Math.min(life.storageCapacity(combined), combined.fertility + missing),
        progress: Math.min(...recoverySites.map((node) => node.recovery.progress ?? 0)),
      };
      else delete combined.recovery;
    }
    const facility = life.initialize(combined);
    state.nodes = state.nodes.flatMap((node) => node.uid === target.uid ? [facility]
      : handIndex === null && node.uid === moved.uid ? [] : [node]);
    if (handIndex !== null) state.hand.splice(handIndex, 1);
    selected = null;
    const tip = `已合并成${plan.name}，${capacityText(facility)}。`;
    commit(tip, true);
    $('drag-feedback').textContent = tip;
    sceneEngine?.effect('merge', facility);
    islandAudio?.play('place');
    return true;
  }

  function placementError(issue) {
    $('scene-tip').textContent = message = issue;
    $('scene-tip').classList.add('map-error');
    $('drag-feedback').textContent = issue;
    if (state.firstSession) updateSessionFeedback(issue, 'error');
  }

  function sessionPlacementFeedback(id, uid, point, verb) {
    if (!state.firstSession || !cards[id].trophic) return;
    const links = previewConnections(id, uid, point);
    const reached = links.filter(({ linked }) => linked);
    const missed = links.filter(({ linked }) => !linked);
    const detail = missed.length ? missed.map(({ label, peer }) => `${label}${peer ? '太远' : '还没就位'}`).join('、')
      : reached.length ? reached.map(({ label }) => `${label}可达`).join('、') : '';
    updateSessionFeedback(`${cards[id].name}${verb}${detail ? ` · ${detail}` : ''}。`, missed.length ? 'advice' : 'ok');
  }

  function placeOnIsland(point, index = selected) {
    const entry = state.hand[index];
    const id = entry?.id;
    if (!point || (!isEntity(id) && !isLand(id))) return;
    const { issue, merge } = placementResult({ id, mergeLevel: entry.resident?.mergeLevel }, { x: point.x, y: point.y });
    if (issue) {
      placementError(issue);
      return;
    }
    if (merge) {
      finishMerge(merge, entry.resident, index);
      return;
    }
    const position = { id, x: point.x, y: point.y };
    sessionPlacementFeedback(id, null, position, '已放下');
    if (isLand(id)) state.lands.push(position);
    else state.nodes.push(life.initialize({ ...(entry.resident ?? { uid: state.nextUid++ }), ...position }));
    state.hand.splice(index, 1);
    selected = null;
    commit(isLand(id) ? `${cards[id].name}接上了岛岸。新地现在可以摆放生灵与造物。`
      : `${facilityName(id, entry.resident)}已落地。轻点它可查看当前状态。`, true);
    sceneEngine?.effect('place', position);
    islandAudio?.play('place');
  }

  function placeWeather(index = selected) {
    const id = state.hand[index]?.id;
    if (isWeather(id)) {
      state.hand.splice(index, 1);
      if (state.climate) state.hand.push({ id: state.climate });
      state.climate = id;
      selected = null;
      commit(`${cards[id].name}已入气候位，将按季降雨。`, true);
      islandAudio?.play('place');
    } else if (state.climate) {
      details(cards[state.climate], -1);
    } else {
      message = '拿到天气牌后，把它拖到这个气候位。';
      $('scene-tip').textContent = message;
    }
  }

  const inRect = ({ x, y }, rect) => x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom;

  function beginPlacement(source, origin) {
    if (dialog.open || view !== 'map') return false;
    const node = source.kind === 'node' ? state.nodes.find(({ uid }) => String(uid) === source.uid) : null;
    const entry = state.hand[source.index];
    const id = node?.id ?? entry?.id;
    if (!isEntity(id) && !isLand(id) && !isWeather(id)) return false;
    stopWorldCamera();
    const rect = $('board').getBoundingClientRect();
    const element = node && $('board').querySelector(`[data-drag-node="${node.uid}"]`);
    const anchor = element?.getBoundingClientRect();
    const ground = node && (worldEngine?.project(worldEngine.getPose(node.uid) ?? node) ?? orbit.toClient(node, camera, rect));
    const mergeLevel = (node ?? entry?.resident)?.mergeLevel;
    const profile = scale.profile(id, mergeLevel);
    const offset = node ? {
      x: (!worldEngine && anchor ? anchor.left + anchor.width / 2 : ground.x) - origin.x,
      y: (!worldEngine && anchor ? anchor.top + anchor.height * profile.anchor : ground.y) - origin.y,
    } : { x: 0, y: 0 };
    dragging = { ...source, id, uid: node?.uid ?? null, mergeLevel, offset, targetUid: null };
    document.body.classList.add('is-placing');
    $('climate').classList.toggle('drag-ready', isWeather(id));
    $('drag-feedback').textContent = '';
    const ghost = $('drag-ghost');
    ghost.querySelector('.drag-art').innerHTML = sprite(id, undefined, isEntity(id));
    ghost.querySelector('.drag-label').textContent = facilityName(id, node ?? entry?.resident);
    renderBoard();
    const marked = source.kind === 'node' ? $('board').querySelector(`[data-drag-node="${node.uid}"]`)
      : $('hand-cards').querySelector(`[data-drag-card="${source.index}"]`);
    marked?.classList.add('drag-source');
    return true;
  }

  function checkDrop(client) {
    const { id, offset, uid, mergeLevel } = dragging;
    const screen = { x: client.x + offset.x, y: client.y + offset.y };
    const rect = $('board').getBoundingClientRect();
    if (isWeather(id)) {
      const over = inRect(client, $('climate').getBoundingClientRect());
      return { screen, rect, issue: over ? '' : '拖到右上角气候位', short: '拖到气候位' };
    }
    const over = rect.width && rect.height && inRect(client, $('scene').getBoundingClientRect()) && inRect(screen, rect);
    if (!over) return { screen, rect, issue: '请把造物拖到岛面再松手。', short: '拖到岛面' };
    const hit = worldEngine?.pick(screen, isLand(id));
    if (hit?.issue) return { screen, rect, issue: hit.issue, short: hit.surface === 'wall' ? '移到地表' : '拖到岛面' };
    const point = hit?.point ?? orbit.toWorld(screen, camera, rect);
    const { issue, merge } = placementResult({ id, uid, mergeLevel }, point);
    const preview = merge && !issue ? worldEngine?.project(merge.result) ?? orbit.toClient(merge.result, camera, rect) : screen;
    return { screen: preview, rect, point, issue, merge,
      short: merge && issue ? '合并后占地不足' : issue.includes('间距') ? '与已有造物重叠' : isLand(id) ? '接到岛岸外侧' : '移到岛面空处' };
  }

  function previewConnections(id, uid, point) {
    if (!firstStep() && !state.firstSession && !needsCampPlacement().length) return [];
    const range = window.Ecology.reach;
    const rule = {
      grass: [['water', '水', ['pond', 'marsh'], range('water', id)], ['fertility', '肥力', ['soil'], range('fertility', id)]],
      sedge: [['water', '水', ['pond', 'marsh'], range('water', id)], ['fertility', '肥力', ['soil'], range('fertility', id)]],
      berry: [['water', '水', ['pond', 'marsh'], range('water', id)], ['fertility', '肥力', ['soil'], range('fertility', id)]],
      rabbit: [['grass', '青草', ['grass', 'sedge'], 220]], marten: [['fruit', '青果', ['berry'], 220]],
      fungus: [['waste', '食余', ['rabbit', 'marten', 'fox'], 162], ['nutrient', '回肥', ['soil'], 162]],
      pond: [['water', '供草', ['grass'], range('water', 'grass')]],
      soil: [['fertility', '养草', ['grass'], range('fertility', 'grass')], ['nutrient', '回肥', ['fungus'], 162]],
    };
    const own = ['pond', 'soil'].includes(id);
    return (rule[id] ?? []).flatMap(([kind, label, ids, reach]) => {
      const peer = state.nodes.filter((node) => node.uid !== uid && ids.includes(node.id)
        && (!cards[node.id].trophic || node.population > 0))
        .reduce((best, node) => !best || island.distance(point, node) < island.distance(point, best) ? node : best, null);
      if (!peer && own) return [];
      return [{ kind, label, peer, linked: Boolean(peer && island.distance(point, peer) <= reach) }];
    });
  }

  function renderDropStatus({ point, issue, short, merge }) {
    const readout = $('placement-readout');
    if (merge && !issue) {
      mapLayer('placement-links').innerHTML = '';
      readout.hidden = false;
      readout.dataset.tone = 'merge';
      readout.textContent = `合并成${merge.name} · ${capacityText(merge.result)}`;
      return;
    }
    const links = point && !issue ? previewConnections(dragging.id, dragging.uid, point) : [];
    mapLayer('placement-links').innerHTML = links.filter(({ peer }) => peer).map(({ kind, peer, linked }) =>
      `<path d="M${peer.x} ${peer.y} L${point.x} ${point.y}" data-kind="${kind}" data-linked="${linked}"/>`).join('');
    const tooFar = links.some(({ linked }) => !linked);
    readout.hidden = false;
    readout.dataset.tone = issue ? 'error' : tooFar ? 'advice' : 'valid';
    readout.textContent = issue ? short : ['可放下', ...links.map(({ label, linked, peer }) =>
      `${label}${linked ? '可达' : peer ? '太远' : '未就位'}`)].join(' · ');
  }

  function movePlacement(client) {
    if (!dragging) return;
    const drop = checkDrop(client);
    const { screen, rect, point, issue, short, merge } = drop;
    renderDropStatus(drop);
    const ghost = $('drag-ghost');
    const footprint = $('drop-footprint');
    const ready = Boolean(merge && !issue);
    const targetUid = ready ? merge.target.uid : null;
    if (targetUid !== dragging.targetUid) {
      if (dragging.targetUid !== null) $('board').querySelector(`[data-drag-node="${dragging.targetUid}"]`)?.classList.remove('merge-target');
      if (targetUid !== null) $('board').querySelector(`[data-drag-node="${targetUid}"]`)?.classList.add('merge-target');
      dragging.targetUid = targetUid;
    }
    if (ready) {
      ghost.dataset.merge = 'ready';
      footprint.dataset.merge = 'ready';
    } else {
      delete ghost.dataset.merge;
      delete footprint.dataset.merge;
    }
    const profile = scale.profile(dragging.id, ready ? merge.result.mergeLevel : dragging.mergeLevel);
    const land = island.landTypes[dragging.id];
    const threePreview = worldEngine && point;
    worldEngine?.preview(threePreview ? { ...(ready ? merge.result : point), id: dragging.id,
      mergeLevel: ready ? merge.result.mergeLevel : dragging.mergeLevel, issue } : null);
    ghost.toggleAttribute('data-three-preview', Boolean(threePreview));
    ghost.hidden = false;
    ghost.style.setProperty('--drag-x', `${screen.x}px`);
    ghost.style.setProperty('--drag-y', `${screen.y}px`);
    ghost.style.setProperty('--unit-preview-w', `${(land ? land.rx * 2 : profile.width) * rect.width / camera.width}px`);
    ghost.style.setProperty('--unit-preview-h', `${(land ? land.ry * 2 : profile.height) * rect.height / camera.height}px`);
    ghost.style.setProperty('--unit-anchor', `${land ? 50 : profile.anchor * 100}%`);
    ghost.dataset.valid = String(!issue);
    ghost.querySelector('.drag-label').textContent = issue ? short : ready ? '松手合并' : '松手放下';
    footprint.hidden = !point || Boolean(threePreview);
    if (!footprint.hidden) {
      const size = orbit.ellipse({ ...point, rx: (land ?? profile).rx, ry: (land ?? profile).ry }, camera.angle);
      footprint.style.setProperty('--drop-x', `${screen.x}px`);
      footprint.style.setProperty('--drop-y', `${screen.y}px`);
      footprint.style.setProperty('--drop-w', `${size.rx * 2 * rect.width / camera.width}px`);
      footprint.style.setProperty('--drop-h', `${size.ry * 2 * rect.height / camera.height}px`);
      footprint.dataset.valid = String(!issue);
    }
  }

  function clearPlacement() {
    dragging = null;
    $('drag-ghost').hidden = true;
    $('drag-ghost').removeAttribute('data-three-preview');
    worldEngine?.preview(null);
    $('drop-footprint').hidden = true;
    delete $('drop-footprint').dataset.merge;
    delete $('drag-ghost').dataset.merge;
    $('placement-readout').hidden = true;
    mapLayer('placement-links').innerHTML = '';
    $('climate').classList.remove('drag-ready');
    document.body.classList.remove('is-placing');
    document.querySelectorAll('.drag-source').forEach((element) => element.classList.remove('drag-source'));
    document.querySelectorAll('.merge-target').forEach((element) => element.classList.remove('merge-target'));
    pauseWorld();
  }

  function cancelPlacement() {
    if (!dragging) return;
    clearPlacement();
    renderBoard();
    schedule();
  }

  function finishPlacement(client) {
    if (!dragging) return;
    const { kind, index, uid, id } = dragging;
    const { issue, point, merge } = checkDrop(client);
    clearPlacement();
    if (issue) {
      renderBoard();
      placementError(issue);
      schedule();
      return;
    }
    if (merge) {
      const resident = kind === 'node' ? state.nodes.find((entry) => entry.uid === uid) : state.hand[index]?.resident;
      finishMerge(merge, resident, kind === 'node' ? null : index);
      schedule();
      return;
    }
    if (kind === 'node') {
      const node = state.nodes.find((entry) => entry.uid === uid);
      if (node) {
        Object.assign(node, point);
        sessionPlacementFeedback(id, uid, point, '已移动');
        selected = null;
        commit(`${facilityName(id, node)}已移动。`, true);
        sceneEngine?.effect('move', node);
        islandAudio?.play('move');
      }
    } else if (isWeather(id)) {
      placeWeather(index);
    } else {
      placeOnIsland(point, index);
    }
    if (kind === 'node') {
      const node = state.nodes.find((entry) => entry.uid === uid);
      $('drag-feedback').textContent = `${facilityName(id, node)}已移动`;
    } else $('drag-feedback').textContent = message;
    schedule();
  }

  function returnCard(index) {
    const node = state.nodes[index];
    const id = index === -1 ? state.climate : node?.id;
    if (!id) return;
    if (index === -1) state.climate = null;
    else state.nodes.splice(index, 1);
    state.hand.push(node ? { id, resident: node } : { id });
    selected = state.hand.length - 1;
    dialog.close();
    commit(`${facilityName(id, node)}已收回，可以重新放置。`, true);
    $('hand-cards').scrollLeft = $('hand-cards').scrollWidth;
  }

  function schedule() {
    clearTimeout(timer);
    if (state.running && !document.hidden && !dragging) timer = setTimeout(advanceSeason, seasonMs);
  }

  function advanceSeason() {
    const step = firstStep();
    if (dragging || (step > 0 && step < 8)) return;
    if (!canAdvance()) {
      state.running = false;
      save();
      render();
      schedule();
      return;
    }
    const patches = island.patches(state.lands);
    const cityEffects = cities.effects(state.cities, state.tribes, state.nodes);
    const hazard = currentHazard();
    const intactFederalWorks = federation.effects(state.federation, state.tribes, state.nodes, patches);
    const federalWorks = hazard ? federation.effects(state.federation, state.tribes, state.nodes, patches, hazard) : intactFederalWorks;
    const adaptations = adaptation.effects(state.adaptation, state.tribes, state.nodes, patches);
    const campEvent = state.camp ? campRules.forecast(state.camp, state.season + 1) : null;
    const campEffects = state.camp ? campRules.effects(state.camp) : null;
    const { nodes, round } = life.step({ ...state, cityEffects, federalWorks, intactFederalWorks, adaptations, hazard, campEvent, campEffects });
    if (state.firstSession && state.camp) {
      const stagedFirst = state.openingIssued !== null && round.season === state.camp.foundedTurn + 1;
      const issue = round.issues.find((item) => Number.isSafeInteger(item.index))
        ?? round.issues.find((item) => !stagedFirst || !item.message.startsWith('本季没有养分回流。'));
      state.firstRecap = {
        season: round.season, fed: round.flows.some(({ kind }) => kind === 'grass' || kind === 'fruit'),
        returned: round.returned > 0, issue: issue?.message ?? '',
        uid: Number.isSafeInteger(issue?.index) ? state.nodes[issue.index]?.uid ?? null : null,
      };
      sessionFeedback = '';
    }
    if (step === 8) {
      const links = [
        ['water', '池水到了露草', '让蓄雨池靠近露草'],
        ['fertility', '沃土滋养了露草', '让沃土靠近露草'],
        ['grass', '团角兔吃到了草', '让团角兔靠近露草'],
        ['waste', '腐殖菌收到了食余', '让腐殖菌靠近团角兔'],
        ['nutrient', '养分回到了沃土', '让腐殖菌靠近沃土'],
      ];
      const connected = links.filter(([kind]) => round.flows.some((flow) => flow.kind === kind));
      const gap = links.find(([kind]) => !round.flows.some((flow) => flow.kind === kind));
      const lesson = connected.map(([, success]) => success).join('、');
      starterResult = gap
        ? { title: '第一季 · 食物网还有断点', copy: `${lesson ? `已看到${lesson}。 ` : ''}先试着拖动岛上的造物，${gap[2]}；下一季再观察。` }
        : { title: '第一季 · 养分绕回了起点', copy: `${lesson}。现在可以抽新牌，继续丰富这座岛。` };
    } else {
      starterResult = null;
    }
    round.adaptationResults = adaptationResults(round, adaptations);
    round.federalWorksActive = federalWorks.length > 0;
    const reserved = [...stations(), ...(state.camp ? Object.values(campSites) : [])];
    const evolved = wisdom.advance(nodes, round, state.improvements, patches, [...homes(), ...reserved]);
    const assisted = diplomacy.aid(state.relations, evolved.nodes, round);
    const civicPlans = new Map();
    for (const tribe of state.tribes) {
      const city = cityByOwner(tribe.owner);
      const plan = cities.inspect({ tribe, nodes: evolved.nodes, round, patches, city });
      if (plan.eligible && plan.cost) civicPlans.set(tribe.owner, plan.cost);
    }
    if (state.federation?.works.some(({ repair }) => repair)) {
      const projects = federation.inspect({ ...state, nodes: evolved.nodes, round, patches, hazard }).repairs;
      for (const { a, b, status } of projects) {
        if (status !== 'ready' && status !== 'materials') continue;
        for (const owner of [a, b]) civicPlans.set(owner, { stores: 0, materials: 1 });
      }
    }
    if (!hazard && state.adaptation.some(({ built }) => !built)) {
      const plans = adaptation.inspect({ ...state, nodes: evolved.nodes, round, patches });
      for (const { owner, kind, status } of plans) {
        if (!civicPlans.has(owner) && (status === 'ready' || status === 'materials')) civicPlans.set(owner, adaptation.projects[kind]);
      }
    }
    const tribeResult = tribes.advance({
      nodes: evolved.nodes, round, tribes: state.tribes, patches, improvements: evolved.improvements, reserved, assisted, civicPlans,
    });
    const dealings = diplomacy.advance({
      tribes: tribeResult.tribes, relations: state.relations, nodes: tribeResult.nodes, round,
      patches, improvements: evolved.improvements, pressures: tribeResult.pressures, buff: state.pendingBuff, cities: state.cities,
    });
    const civic = cities.advance({ cities: dealings.cities, tribes: dealings.tribes, nodes: tribeResult.nodes, round, patches });
    const truces = dealings.buffResult?.id === 'buff_mediation'
      ? new Set(dealings.buffResult.outcomes.filter(({ applied }) => applied).map(relationKey)) : new Set();
    const pressures = tribeResult.pressures.filter(({ a, b }) => !truces.has(`${Math.min(a, b)}-${Math.max(a, b)}`));
    const coalition = federation.advance({
      federation: state.federation, tribes: civic.tribes, cities: civic.cities, relations: dealings.relations,
      nodes: tribeResult.nodes, round, patches, pressures,
    });
    const resilience = adaptation.advance({
      adaptation: state.adaptation, tribes: coalition.tribes, cities: civic.cities, federation: coalition.federation,
      relations: dealings.relations, nodes: tribeResult.nodes, round, patches, pressures,
    });
    const impactByOwner = new Map(round.cityImpact.byOwner.map((entry) => [entry.owner, entry]));
    const activeCities = [...new Set(cityEffects.map(({ owner }) => owner))];
    state.nodes = tribeResult.nodes;
    state.improvements = evolved.improvements;
    state.tribes = resilience.tribes;
    state.cities = civic.cities;
    state.federation = coalition.federation;
    state.adaptation = resilience.adaptation;
    for (const result of round.adaptationResults) {
      state.adaptationReports = state.adaptationReports.filter(({ owner, kind }) => owner !== result.owner || kind !== result.kind);
      state.adaptationReports.push(result);
    }
    state.lastFederalImpact = round.federalWorksActive
      ? { season: round.season, ...round.federationImpact, working: true } : null;
    state.lastCityImpact = activeCities.length ? { season: round.season, byOwner: activeCities.map((owner) =>
      impactByOwner.get(owner) ?? { owner, cistern: 0, pantry: 0 }) } : null;
    state.relations = dealings.relations;
    if (dealings.buffResult) {
      state.lastBuff = dealings.buffResult;
      state.pendingBuff = null;
    }
    state.season = round.season;
    if (state.camp) state.camp = campRules.advance(state.camp, round);
    supplyCampOpening(state);
    state.onboarding = false;
    state.preparedTurn = null;
    round.disasterResult = disasterSummary(round, coalition);
    if (round.disasterResult) state.lastDisaster = round.disasterResult;
    const recovered = round.recovery.filter(({ status }) => status === 'completed')
      .map(({ index }) => cards[state.nodes[index].id].name);
    if (recovered.length) state.lastEcologyRecovery = { season: round.season, names: recovered };
    const recoveryEvents = recovered.length ? [{ kind: 'recovery', message: `${recovered.join('、')}恢复到灾前水平。` }] : [];
    round.events = [...evolved.events, ...tribeResult.events, ...dealings.events, ...civic.events, ...coalition.events, ...resilience.events, ...recoveryEvents];
    liveRounds = [...liveRounds, round].slice(-selfSustainSeasons);
    report = { mode: 'live', rounds: liveRounds };
    roundIndex = liveRounds.length - 1;
    if (liveRounds.length === selfSustainSeasons && liveRounds.every((entry) => entry.returned > 0 && !entry.issues.length)) {
      state.achieved = true;
    }
    if (!canAdvance() || nextDisaster()) state.running = false;
    const build = round.events.find(({ kind }) => kind === 'build');
    message = !hasLife() ? '岛上已没有活着的种群。查看季报后，可以抽牌重新引入。'
      : dealings.buffResult ? `${cards[dealings.buffResult.id].name}已获回应。${buffSummary(dealings.buffResult)}，详见「往来录」。`
        : round.disaster ? `${seasonLabel(round.season)}遇到${round.disaster.name}。到「食物网」看灾情和联邦救援。`
          : round.issues.length ? `${seasonLabel(round.season)}有断供。点岛上「！」或查看食物网。`
        : recoveryEvents[0]?.message ?? resilience.events.at(-1)?.message ?? civic.events.at(-1)?.message ?? coalition.events.at(-1)?.message ?? dealings.events.at(-1)?.message ?? tribeResult.events.at(-1)?.message
          ?? build?.message ?? `${seasonLabel(round.season)}已结算，岛上的生灵继续生息。`;
    save();
    render();
    playSeason(round);
    islandAudio?.play('season');
    schedule();
  }

  function toggleRun() {
    if (state.onboarding || state.awaitingClan || state.camp || dragging) return;
    if (state.running) {
      state.running = false;
      message = '演化暂停，当前种群和库存已保留。';
      save();
      render();
      schedule();
    } else if (hasLife() && (!nextDisaster() || isPrepared())) {
      state.running = true;
      advanceSeason();
    }
  }

  function inspect(full) {
    selected = null;
    let nodes = state.nodes;
    const patches = island.patches(state.lands);
    const hazard = currentHazard();
    const intactFederalWorks = federation.effects(state.federation, state.tribes, nodes, patches);
    const offline = new Set();
    if (hazard) {
      const during = new Set(federation.effects(state.federation, state.tribes, nodes, patches, hazard).map(({ kind }) => kind));
      for (const { kind } of intactFederalWorks) {
        if (!during.has(kind)) offline.add(kind);
      }
    }
    const rounds = [];
    for (let offset = 0; offset < (full ? selfSustainSeasons : 1); offset += 1) {
      const cityEffects = cities.effects(state.cities, state.tribes, nodes);
      const federalWorks = federation.effects(state.federation, state.tribes, nodes, patches).filter(({ kind }) => !offline.has(kind));
      const adaptations = adaptation.effects(state.adaptation, state.tribes, nodes, patches);
      const season = state.season + offset;
      const campEvent = state.camp ? campRules.forecast(state.camp, season + 1) : null;
      const campEffects = state.camp ? campRules.effects(state.camp) : null;
      const next = life.step({ ...state, nodes, cityEffects, federalWorks, intactFederalWorks, adaptations, hazard: offset === 0 ? hazard : null, season, campEvent, campEffects });
      next.round.federalWorksActive = federalWorks.length > 0;
      next.round.adaptationResults = adaptationResults(next.round, adaptations);
      nodes = next.nodes;
      if (!next.round.returned && !next.round.issues.length) {
        next.round.issues.push({ index: null, message: '这一季没有养分回到沃土。检查取食、腐殖菌和沃土是否接通。' });
      }
      rounds.push(next.round);
    }
    const firstIssue = rounds.findIndex((round) => round.issues.length);
    report = { mode: full ? 'test' : 'preview', passed: firstIssue === -1, rounds };
    roundIndex = Math.max(0, firstIssue);
    message = full ? (report.passed ? '照当前布局，未来两年有望自持。' : `预计${seasonLabel(rounds[roundIndex].season)}断供，详见食物网。`)
      : '预演了一季，当前种群和库存保持原样。';
    living.clear();
    render();
  }

  function guide() {
    showDialog('初醒须知', '布岛章法', `<ol class="guide-list">
      <li>按住手牌拖进岛上，在任意空处松手。红色占地表示重叠或越界。天气牌拖到气候位。</li>
      <li>拖岛上造物可以调整位置，轻点看详情。两座基础蓄雨池、浅泽，或两片沃土靠在一起，可预览合并；看到「松手合并」再放下。</li>
      <li>${worldEngine ? '在岛上空白处左右拖动转岛，上下拖动调整俯仰，双指开合缩放。' : '拖空白处移动地图，双指开合缩放。'}</li>
      <li>土地牌要接在岛岸外侧，铺好后能在新地上自由摆放。这一卷最多接四片土地。</li>
      <li>水、食物和养分只在够得着的范围内流动。点岛上的生灵可看食谱或收回重摆。</li>
      <li>每年依次经过春、夏、秋、冬。点「过一季」手动推进，也可开始自动演化，每 8 秒推进一季。下一季的预期降雨显示在气候位。</li>
      <li>从第二年起，春季可能洪水、夏季可能旱灾、冬季可能寒潮。预警提前一季出现并暂停自动演化。可在三选一里拿到对应的备灾卡，部署后下季生效。</li>
      <li>洪水过后，沃土要重新收到养分。受灾减员的种群先休养再恢复。未备灾时，洪水或旱灾会损坏水渠，寒潮会损坏粮仓。到「联邦志」看修缮进度和材料缺口。</li>
      <li>城邦会从附近的灾害风险选址，修护土堤、蓄水池护槽或储粮窖。点开「部落志」的城邦详情看选址和花费。「联邦志」记共同出资，「食物网」记下次同类灾害的实际减损。</li>
      <li>秋季健康的植物会多产粮，冬季动物暂停繁殖，觅食和捕猎照常。预演一季或检验未来两年的供需。生灵累计健康季后，会从初生、繁盛、适应进化到启智。</li>
      <li>扩岛到 ${tribes.minArea} 方后，健康的启智植物和动物会采集、建聚落并扩张自己的领地。用「领地」和「部落志」查看行动。</li>
      <li>邻近部落会交换水露和枝材，熟悉后也可能共建补给站。采集或扩张碰上邻居时会起争执，去「往来录」看原因和信任变化。</li>
      <li>建成两座聚落后可抽到全岛 Buff 卡。每季打出一张，下一季各对部落会分别接受或拒绝。「往来录」会展示理由与效果。</li>
      <li>扩岛到 ${cities.minArea} 方后，拥有四处领地、且创立种群健康繁盛的部落可自主研究并筹建城邦。点开「部落志」查看所缺条件。异文化的盟友城邦可互传技术，「食物网」会记下实际保住的水和存粮。</li>
      <li>至少两座城邦保持正式盟约和陆路往来后，可自行组成联邦。成员调剂库存，合建水渠和粮仓，灾后为有缺口的城邦送补给。到「食物网」看灾情回执，到「联邦志」看支援账目。</li>
      </ol>
      <div class="guide-example"><b>先养活一条链</b><br>让蓄雨池和沃土靠近露草，团角兔靠近露草，腐殖菌靠近团角兔和沃土。天气用甘霖。<br>也可以用浅泽配雾雨，或用青果树配果狸。</div>
      <p class="dialog-text">云狐会消耗真实猎物。启智种群有合适的空地时会自主改造领土，分别建起根庭、小径或菌丝沃带。</p>`);
  }

  document.addEventListener('click', (event) => {
    const button = event.target.closest('button[data-action]');
    if (!button || button.disabled) return;
    const index = Number(button.dataset.index);
    switch (button.dataset.action) {
      case 'draw': draw(); break;
      case 'founder-draw':
        founderOffer();
        islandAudio?.play('draw');
        break;
      case 'founder-choice': founderOffer(button.dataset.clan); break;
      case 'founder-confirm': foundCamp(); break;
      case 'skip-first-session': skipFirstSession(); break;
      case 'camp-upgrade': showCampUpgrade(button.dataset.kind); break;
      case 'confirm-camp-upgrade': upgradeCamp(button.dataset.kind); break;
      case 'switch-island': switchIsland(); break;
      case 'first-task': {
        const step = firstStep();
        if (step === 1) {
          state.starterStarted = true;
          commit('第一张造物牌已在手中。按住它向上拖。');
          $('hand-cards').querySelector('.tutorial-card')?.focus({ preventScroll: true });
        }
        if (step === 8) advanceSeason();
        break;
      }
      case 'replay-life':
        if (realRound() && !selectedId()) playSeason(realRound(), true);
        break;
      case 'focus-offer': focusOffer(index); break;
      case 'take': {
        const id = state.offer[index];
        if (!id || index !== offerFocus || dialog.dataset.mode !== 'draw') break;
        const firstDraft = firstDraftPending();
        state.hand.push({ id });
        state.offer = [];
        if (firstDraft) {
          state.firstSession = false;
          state.firstRecap = null;
          sessionFeedback = '';
        }
        selected = null;
        dialog.close();
        commit(isPreparation(id) ? `${cards[id].name}已入手。可在灾害预警或手牌里使用。`
          : isBuff(id) ? `${cards[id].name}已入手。点手牌上的 Buff 卡可以查看并打出。` : placingTip(id));
        $('hand-cards').scrollLeft = $('hand-cards').scrollWidth;
        if (firstDraft) {
          const newest = $('hand-cards').lastElementChild;
          newest?.focus({ preventScroll: true });
          newest?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
        }
        break;
      }
      case 'select': select(index); break;
      case 'cancel-placement':
        selected = null;
        message = '已取消摆放，牌还在手中。';
        render();
        break;
      case 'view': showView(button.dataset.view); break;
      case 'show-map': showView('map'); break;
      case 'settlement-tab': showView('settlement', button.dataset.panel); break;
      case 'zoom-in': zoomMap(.82); break;
      case 'zoom-out': zoomMap(1 / .82); break;
      case 'map-home':
        if (worldEngine) {
          focusWorldCamera('overview');
          break;
        }
        stopWorldCamera();
        if (worldView) {
          showWorldFocus('overview');
          worldAngle = 0;
        }
        customCamera = null;
        reframeBoard();
        break;
      case 'cinema':
        if (dialog.open) dialog.close();
        cinema(!document.body.hasAttribute('data-cinema'));
        break;
      case 'sound':
        if (dialog.open) dialog.close();
        void toggleSceneSound();
        break;
      case 'sample': startSample(); break;
      case 'replay-tutorial': replayTutorial(); break;
      case 'exit-sample': exitSample(); break;
      case 'play-buff': playBuff(index); break;
      case 'prepare-disaster': prepareDisaster(index); break;
      case 'buff-result': showBuffResult(); break;
      case 'entity': {
        const node = state.nodes[index];
        if (node) details(cards[node.id], index);
        break;
      }
      case 'feature': {
        const feature = state.improvements[index];
        if (feature) {
          const detail = wisdom.features[feature.kind];
          showDialog('智慧领土', detail.name, `<p class="dialog-text">${detail.description}</p>`);
        }
        break;
      }
      case 'tribe': showTribe(index); break;
      case 'relation': showRelation(index); break;
      case 'federal-work': showFederalWork(button.dataset.kind); break;
      case 'federal-journal':
        dialog.close();
        showView('settlement', 'federation');
        break;
      case 'territory': {
        state.showTerritory = !state.showTerritory;
        save();
        const patches = island.patches(state.lands);
        renderTribeMap(patches);
        renderRelationsMap(patches);
        renderFederalMap(patches);
        if (worldEngine) frameWorld3D();
        break;
      }
      case 'suggestion':
        if (!event.detail) placeOnIsland(suggestions[index]);
        break;
      case 'climate': placeWeather(); break;
      case 'return': returnCard(index); break;
      case 'revive': reviveCampNode(index); break;
      case 'preview': inspect(false); break;
      case 'starter-report': showView('ecology'); break;
      case 'test': inspect(true); break;
      case 'run': toggleRun(); break;
      case 'advance': advanceSeason(); break;
      case 'round':
        roundIndex = index;
        living.clear();
        renderBoard();
        renderJournal();
        document.querySelector(`[data-action="round"][data-index="${index}"]`)?.focus();
        break;
      case 'guide': guide(); break;
      case 'menu':
        showDialog('卡牌大陆', '游戏菜单', `<div class="menu-actions">
          ${state.firstSession && state.camp ? '<button type="button" class="button neutral" data-action="skip-first-session">跳过首局引导</button>' : ''}
          ${worldView ? `<button type="button" class="button neutral" data-action="cinema">沉浸观岛</button><button type="button" class="button neutral" data-action="sound">${islandAudio?.enabled ? '关闭声音' : '开启声音'}</button>` : ''}
          ${alternateIsland() || (!state.camp && !state.awaitingClan) ? `<button type="button" class="button primary" data-action="switch-island">${state.camp || state.awaitingClan ? '返回旧岛' : '开启新营地'}</button>` : ''}
          <button type="button" class="button neutral" data-action="replay-tutorial">试选其他种族</button>
          <button type="button" class="button neutral" data-action="guide">游玩指南</button><button type="button" class="button neutral" data-action="sample">逛样岛</button><button type="button" class="button neutral" data-action="reset">重开神国</button>
          </div><p class="dialog-text">试选和样岛里的操作不会写入你的岛屿存档。</p>`);
        break;
      case 'catalog':
        showCatalog();
        break;
      case 'catalog-card': showCatalogCard(button.dataset.id); break;
      case 'catalog-back': showCatalog(true); break;
      case 'reset':
        showDialog('另开一卷', '重开神国？', '<p class="dialog-text">重开会清除这个浏览器里的当前岛屿、手牌与进度。</p><div class="dialog-actions"><button type="button" class="button neutral" data-action="close">保留</button><button type="button" class="button primary" data-action="confirm-reset">确认重开</button></div>');
        break;
      case 'confirm-reset':
        state = startingState();
        resetView();
        commit('新的一方天地正在等你。', true);
        break;
      case 'close': dialog.close(); break;
    }
  });

  document.addEventListener('visibilitychange', schedule);
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && !dialog.open && document.body.hasAttribute('data-cinema')) cinema(false);
    if (event.key === 'Escape' && !dialog.open && view !== 'map') showView('map');
    if (dialog.open && dialog.dataset.mode === 'draw' && event.target.closest?.('[data-action="focus-offer"]')
      && (event.key === 'ArrowLeft' || event.key === 'ArrowRight')) {
      event.preventDefault();
      const previous = offerFocus ?? (event.key === 'ArrowLeft' ? 0 : -1);
      focusOffer((previous + (event.key === 'ArrowLeft' ? 2 : 1)) % 3);
      $(`offer-card-${offerFocus}`)?.focus({ preventScroll: true });
    }
  });
  window.MapInput.bind({
    scene: $('scene'), board: $('board'), getCamera: () => camera, updateCamera,
    updateOrbit: worldView ? setWorldAngle : null,
    getView3D: () => worldEngine?.getView(),
    updateView3D: adjustWorldView,
    getPlacing: () => Boolean(dragging),
    panOutsideBoard: () => worldView || document.body.hasAttribute('data-cinema'),
  });
  window.PlacementInput.bind({
    board: $('board'), hand: $('hand-cards'), climate: $('climate'),
    onStart: beginPlacement, onMove: movePlacement, onDrop: finishPlacement, onCancel: cancelPlacement,
  });
  dialog.addEventListener('close', pauseWorld);
  document.addEventListener('visibilitychange', pauseWorld);
  if (persistNewSeed) save();
  if (worldView) bindWorldControls();
  render();
  schedule();
})();
