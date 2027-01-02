(() => {
  'use strict';

  const rules = window.FrontierRules;
  const trees = window.FrontierTech.trees;
  const { careers, traits } = window.FrontierCareers;
  const { regions: mist } = window.FrontierMist;
  const { regions: expeditionRegions } = window.FrontierExpeditionRegions;
  const expeditionRules = window.FrontierExpedition;
  // 仓库物资图标：手绘水粉小画，和卡面同一套画风。
  const itemIcon = (id) => `<img class="frontier-item-icon" src="assets/item-icons/${id}.webp" alt="" loading="lazy" decoding="async">`;
  const island = window.FrontierIsland;
  const orbit = window.IslandOrbit;
  const $ = (id) => document.getElementById(id);
  const scene = $('scene');
  const board = $('board');
  const hand = $('frontier-hand');
  const dialog = $('frontier-dialog');
  const ghost = $('frontier-ghost');
  const hint = $('frontier-hint');
  const guide = $('frontier-guide');
  const guideCopy = $('frontier-guide-copy');
  const guideAction = $('frontier-guide-action');
  const unlockBar = $('frontier-unlock');
  const shoreGuides = $('frontier-shore-guides');
  const mistSites = $('frontier-mist-sites');
  const ALTAR_SITE = { x: 365, y: 265 };
  const expedition = $('frontier-expedition');
  const islandShell = document.querySelector('.frontier-shell');
  // A single, derived world goal keeps the existing island systems legible without
  // becoming another saved quest list. It deliberately lives in the scene, not the dock.
  const continentLead = document.createElement('button');
  continentLead.type = 'button';
  continentLead.id = 'frontier-continent-lead';
  continentLead.className = 'frontier-continent-lead';
  continentLead.hidden = true;
  scene.append(continentLead);
  let enteredRuinFor = null;
  let expeditionUid = null;
  let formation = [];
  let expeditionKey = '';
  let expeditionAuto = 0;
  let expeditionSpeed = 1;
  let expeditionTimer = null;
  let expeditionAutoBusy = false;
  // 布阵选择与突袭播放：兵种放下后由规则层推演，界面只负责按时间轴演出。
  let deploySelected = null;
  let raidPlayback = null;
  let raidPaused = false;
  let raid3D = null;
  // 战场 DOM 与每个单位的位置；战斗中只增量更新，单位才能平滑走位。
  let battleDom = null;
  const arenaThemes = new Set(['tide', 'moss', 'forest', 'ridge', 'ruin', 'ocean']);
  const arenaArt = (theme) => `assets/arenas/${arenaThemes.has(theme) ? theme : 'moss'}.webp`;
  const moments = window.FrontierMoments.create($('frontier-moment'));
  const params = new URLSearchParams(location.search);
  const previewingPrologue = params.get('prologue') === '1';
  const showcaseMode = params.get('creatures') === '1';
  const campMode = !showcaseMode && params.get('camp') === '1';
  const landsMode = !showcaseMode && !campMode && params.get('lands') === '1';
  const previewMode = showcaseMode || campMode || landsMode;
  const featuredCreatures = new Set(['frog', 'settler-moth', 'berry']);
  // 有独立竖版插画的 id：卡面、图鉴、岛上节点共用同一套。
  const illustrated = new Set([
    'deer', 'ibex', 'pheasant', 'hedgehog', 'egret', 'fox', 'marten', 'frog', 'beaver', 'bee', 'beetle', 'owl',
    'sapling', 'berry', 'workshop', 'granary', 'campfire', 'shoal', 'terrace', 'meadowland', 'ruinland',
    'mist-bell', 'mist-moss', 'mist-stele', 'mist-lens', 'mist-current',
    'orc', 'elf', 'human', 'dryad', 'fungi', 'river', 'settler-moth',
  ]);
  const saveKey = previewingPrologue ? 'card-continent-frontier-prologue-preview-v1' : 'card-continent-frontier-v1';
  const makeSeed = () => crypto.getRandomValues(new Uint32Array(1))[0];
  const { dayMs } = rules;

  let lastRaw;
  let state = showcaseMode ? rules.showcase(Date.now())
    : campMode ? rules.campShowcase(Date.now())
    : landsMode ? rules.landsShowcase(Date.now())
    : read() ?? rules.create(makeSeed());
  let patches = island.patches(state.lands);
  let fallbackView = { ...window.IslandIsoMain.home };
  let fallbackCamera = { x: 196, y: 107, width: 608, height: 395 };
  let fallbackPan = { x: 0, y: 0 };
  let chosenUid = null;
  let selectedBuildVariant = null;
  const presentIslandClans = () => {
    const list = [];
    if (state?.clan) list.push(state.clan);
    for (const n of (state?.nodes ?? [])) {
      const c = rules.cards[n.id]?.clan;
      if (c && !list.includes(c)) list.push(c);
    }
    return list;
  };
  let dragging = null;
  let introActive = false;
  let introFrame = 0;
  let arrivalUntil = 0;
  let leaderSpeaking = false;
  let leaderTimer = 0;
  let visibleMinute;
  let visibleWeatherDay = '';
  let weatherNoticeTimer = 0;
  let sceneKey = '';
  let readout = '';
  let journalKey = '';
  let activeJobs = [];
  let councilKey = '';
  // 教程进度落盘：刷新不该把「教过的」再教一遍。
  const guideOf = () => state.guide ?? { gesture: 0, relocated: false };
  function setGuide(patch) {
    state = { ...state, guide: { ...guideOf(), ...patch } };
    write();
  }
  let packView = null;
  let founderStage = null;
  let openingDraw = false;
  // 沉浸式全屏新手教程：序章结束后激活，到首张牌落下为止。
  let tutorialActive = false;
  let tutorialStep = ''; // 'discover-altar' | 'first-draw' | 'place-card' | 'altar-dormant-wait' | ''
  let storyDialogueAckedStep = '';
  let placeBreathUntil = 0;
  let placeBreathTimer = 0;
  let founderCandidates = []; // 祭坛首抽展示的同行者 clan id（不写进 state.offer）
  const announcedFull = new Set();

  let engine = window.IslandIsoMain
    ? window.IslandIsoMain.create({
      scene, layer: $('engine-layer'), onFrame: frameNodes,
      onLoss() {
        engine = null;
        scene.dataset.renderer = 'dom';
        if (dragging) clearDrag();
        syncScene();
      },
    })
    : null;
  if (!engine) scene.dataset.renderer = 'dom';

  function read() {
    if (previewMode) return null;
    try {
      const raw = localStorage.getItem(saveKey);
      if (raw === lastRaw && raw) return state;
      lastRaw = raw;
      return raw ? rules.restore(JSON.parse(raw)) : null;
    } catch {
      return null;
    }
  }

  function write() {
    if (previewMode) return;
    try {
      const raw = JSON.stringify(state);
      localStorage.setItem(saveKey, raw);
      lastRaw = raw;
    } catch {
      // Play can continue in this tab if private browsing blocks storage.
    }
  }

  function transact(action = (current) => current) {
    const run = () => {
      const stored = read() ?? state;
      const advanced = rules.advance(stored, Date.now());
      const current = rules.autoDevelop ? rules.autoDevelop(advanced) : advanced;
      const next = action(current);
      const previous = state;
      state = next ?? current;
      if (!lastRaw || state !== stored) write();
      if (state !== previous) {
        render();
        presentChanges(previous);
      }
      return Boolean(next && next !== current);
    };
    return !previewMode && navigator.locks?.request ? navigator.locks.request(saveKey, run) : Promise.resolve(run());
  }

  const cardArt = {
    deer: '<path fill="#a7815f" d="M20 42q10-12 24-8l19 1 6-21 13 2 5 10-13 7-5 17-10 6-2 15h-5l-1-15H33l-5 15h-5l1-17-8-4z"/><path fill="#e8dbbd" d="M59 41l8-21 10 10-9 19-10 7z"/><path d="M73 19l-2-12-4-4m4 9-7-3m14 10 5-12 4-4m-4 9 7-3" fill="none" stroke="#665846" stroke-width="2" stroke-linecap="round"/><circle fill="#2e3530" cx="79" cy="23" r="1.6"/>',
    ibex: '<path fill="#8b7c67" d="M17 43q8-15 32-12l16 1 7-15 13 4 3 13-13 6-8 13-8 1-2 18h-5l-1-16H32l-4 16h-5l-1-21-8-3z"/><path fill="#524b41" d="M72 23C61 23 55 11 63 5c-2 10 8 10 16 13zm7 1c-3-8 1-16 10-18-4 6-5 11-4 17z"/><path fill="#e0c8a1" d="M68 38l9-16 7 11-12 9-5 8z"/><circle cx="81" cy="28" r="1.5" fill="#26342e"/>',
    pheasant: '<path fill="#947549" d="M46 42 6 28l28 26-21-8 24 18z"/><path fill="#a46545" d="M28 58c1-12 21-21 37-16l5-13 10-4 10 7-9 5-8 17C68 70 39 73 28 58z"/><path fill="#345d51" d="M67 44l3-15 9-4 7 7-7 8-4 8z"/><path fill="#cf7855" d="m81 29 7 2-3 6-6-1z"/><path d="m53 65-3 9m13-9 2 9" stroke="#665543" stroke-width="3" stroke-linecap="round"/>',
    hedgehog: '<path fill="#7f6950" d="m16 57-3-12 7 1-1-10 9 2 3-11 7 6 8-10 5 9 11-4 1 9 9 2-4 22-15 10-27-4z"/><path fill="#c6ad89" d="m60 40 13 2 15 15-7 9-24 2-6-10z"/><circle cx="75" cy="53" r="2" fill="#362f29"/><circle cx="86" cy="57" r="3" fill="#40372e"/>',
    egret: '<path d="m51 57-5 15-9 3m24-17 4 13 8 3" fill="none" stroke="#645d4a" stroke-width="2.6" stroke-linecap="round"/><path fill="#eee8d8" d="M25 47c20 2 26 6 35 2 9-7-8-14-4-26 3-11 18-12 23-2l-3 8-9-5c-4 6 9 12 9 23-1 14-20 18-35 12z"/><path fill="#bb9556" d="m76 19 17 4-17 4z"/><path d="M42 50q13 6 25-3" fill="none" stroke="#b9c2b0" stroke-width="2"/><circle cx="73" cy="21" r="1.6" fill="#303a31"/>',
    fox: '<path fill="#b66a42" d="M43 44C25 46 23 61 7 57c10 15 30 14 45 0l14-1 2 11h5l2-17 14-12-13-4-1-13-10 8-10-8 1 19z"/><path fill="#ecdec0" d="M7 57c7 3 12 2 20-4-1 5-3 9-7 12-6-2-9-5-13-8zm65-23 17 4-11 9-7-3z"/><circle cx="77" cy="37" r="1.4" fill="#38332c"/>',
    marten: '<path fill="#8e6846" d="M15 57c14-4 15-12 33-13l12 1 4-11 8-4 10 3 6 12-10 7-6 12h-5v-9l-16 3-8 9h-6l2-10c-8 8-22 11-30 4z"/><path fill="#e9d0a3" d="m70 39 12-1 5 6-11 9-9 2z"/><circle cx="80" cy="42" r="1.5" fill="#38332c"/>',
    sapling: '<path d="M48 70c1-20 0-32 13-49M48 57 34 43m18 2 18-8" fill="none" stroke="#785d44" stroke-width="5" stroke-linecap="round"/><path fill="#739258" d="M38 48C23 50 17 38 17 30c13-2 23 4 21 18zm20-12C48 20 60 11 74 10c2 12-2 22-16 26zm5 9c6-11 14-11 26-8-5 13-14 17-26 8z"/><path fill="#a0ac64" d="M42 37C31 33 28 24 31 17c12 2 18 10 11 20z"/>',
    berry: '<path fill="#795e47" d="m46 71 1-34 7-8 1 42z"/><path fill="#66845a" d="M21 53c-11-13 0-27 12-28 4-19 27-22 36-5 16-2 28 16 16 29-7 8-15 11-28 8-11 7-26 4-36-4z"/><path fill="#90a66c" d="M25 38c0-10 10-13 15-10 5-11 18-13 24-3 7 3 9 8 6 15-18-10-28 7-45-2z"/><g fill="#bd6c57"><circle cx="36" cy="44" r="4"/><circle cx="55" cy="36" r="4"/><circle cx="69" cy="49" r="4"/></g>',
    campfire: '<ellipse cx="50" cy="62" rx="29" ry="10" fill="#62574c"/><path d="m35 59 29 7m-26 0 25-10" stroke="#9f7453" stroke-width="6" stroke-linecap="round"/><g fill="#ac9d81"><ellipse cx="26" cy="62" rx="6" ry="4"/><ellipse cx="37" cy="69" rx="7" ry="4"/><ellipse cx="55" cy="71" rx="7" ry="4"/><ellipse cx="73" cy="64" rx="7" ry="4"/></g><path fill="#d67c48" d="M46 62C25 56 38 39 44 31c-1 12 7 9 5 0-3-10 5-17 10-24-4 17 14 26 13 39-1 12-11 17-26 16z"/><path fill="#f7bd64" d="M45 56c-5-7 2-15 7-21 0 7 6 11 7 3 9 9 7 20-3 22z"/><circle cx="36" cy="22" r="2" fill="#d9995d"/><circle cx="72" cy="24" r="1.5" fill="#d9995d"/>',
    workshop: '<path fill="#b2946b" d="m20 38 32-15 28 12v24L50 72 20 58z"/><path fill="#847352" d="m50 48 30-13v24L50 72z"/><path fill="#556d63" d="m13 40 17-21 29-9 29 26-36 15-18-19z"/><path fill="#d0b083" d="m24 47 8-4 7 3v16l-15-6zm32 6 11-5v13l-11 4z"/>',
    granary: '<path fill="#99784e" d="m23 36 28-14 28 14v23L51 72 23 59z"/><path fill="#d3ae70" d="m23 36 28 14v22L23 59z"/><path fill="#69785c" d="m17 38 34-23 35 23-35 16z"/><path fill="#8b9a69" d="m17 38 34-23v39z"/><path d="m33 54 8 4v11m20-16 8-4" fill="none" stroke="#775a42" stroke-width="3"/>',
    shoal: '<path fill="#807259" d="m12 39 33-19 37 15 6 15-16 18-27 5-27-12z"/><path fill="#a89a70" d="m14 43 31-20 36 13 7 14-22 11-27-3z"/><path fill="#83a275" d="m14 39 31-19 37 15 6 12-21 10-27-3z"/><ellipse cx="58" cy="45" rx="14" ry="8" fill="#5d94a3"/><ellipse cx="56" cy="44" rx="9" ry="5" fill="#89bcc8"/>',
    terrace: '<path fill="#78684c" d="m12 34 37-15 35 11 6 20-17 16-35 5-23-12z"/><path fill="#a99061" d="m12 41 37-14 35 11 6 12-22 10-30-3z"/><path fill="#82955b" d="m12 34 37-15 35 11 6 15-22 9-30-3z"/><path d="m34 36 15-7 17 4m-22 9 13-5 14 3" fill="none" stroke="#bac293" stroke-width="3"/>',
    meadowland: '<path fill="#7c6d4f" d="m12 39 33-19 37 15 6 15-16 18-27 5-27-12z"/><path fill="#a9986b" d="m14 43 31-20 36 13 7 14-22 11-27-3z"/><path fill="#95b064" d="m14 39 31-19 37 15 6 12-21 10-27-3z"/><circle cx="34" cy="41" r="3" fill="#e8c96c"/><circle cx="48" cy="48" r="2.6" fill="#df8b78"/><circle cx="62" cy="40" r="3" fill="#f2e4a2"/>',
    ruinland: '<path fill="#6d6456" d="m12 36 35-17 37 13 6 18-17 16-33 5-24-12z"/><path fill="#9b8d75" d="m13 41 34-16 37 13 6 12-22 10-30-3z"/><path fill="#8b9676" d="m13 36 34-16 37 13 6 14-22 9-30-3z"/><path fill="#cfc5ae" d="M30 27h8v16h-8zm12 4h7v12h-7z"/><ellipse cx="62" cy="45" rx="11" ry="6" fill="#5e96a6" stroke="#b9b09a" stroke-width="2"/>',
  };
  const kindNames = { animal: '生灵', plant: '草木', building: '建筑', land: '扩地', person: '智慧伙伴' };
  const leaders = {
    orc: { name: '砾牙', letter: '我的船搁浅了，斧头还在。岛上有活儿，就算我一个。', landing: '岩羊跟了我一路。它大概也闻到草的味道了。' },
    elf: { name: '岚汐', letter: '白鹿在雾里停了三次。第三次，它望着这座岛。', landing: '白鹿认得这里的风。我看见它竖起了耳朵。' },
    human: { name: '阿舟', letter: '我给许多地方画过地图。这回想给自己留个住处。', landing: '一路上锦雉比我还吵。奇怪，脚一沾岛，它倒不叫了。' },
    dryad: { name: '青朔', letter: '我醒来时，老树只剩一粒种子。它可以在这里重新长大。', landing: '老树留下的这枝青芽，在雾里也一直攒着一口绿。' },
    fungi: { name: '伞灯', letter: '林下的灯一盏盏熄了。我收了最后一簇火，想带它去能生根的地方。', landing: '这株青果树还没见过天光。雾散时，它的叶子动了一下。' },
    river: { name: '桨牙', letter: '旧河道已经没有水了。白鹭仍往北飞，我跟着它穿过雾海。', landing: '白鹭累了，可听见水声，又把翅膀收得很紧。' },
  };
  function siteAt(uid) {
    if (uid === -1 && state.clan) return { ...state.leader, uid, id: 'camp-resident', clan: state.clan };
    if (uid === -2 && state.shelter) return { ...state.shelter, kind: rules.homePlan(state).kind, uid, id: 'shelter' };
    return state.nodes.find((entry) => entry.uid === uid);
  }
  const escapeHtml = (value) => String(value).replace(/[&<>"']/g, (character) =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character]);
  const portrait = (className = '', attrs = '') => `<span class="frontier-clan-art ${className}" aria-hidden="true" ${attrs}></span>`;
  const art = (id) => `<svg viewBox="0 0 100 80" aria-hidden="true"><ellipse cx="50" cy="71" rx="34" ry="4" fill="#354a37" opacity=".13"/>${cardArt[id] ?? ''}</svg>`;
  const paintedArt = (id, className = '', attrs = '') =>
    `<span class="frontier-painted-art ${className}" data-illustration="${id}" data-card-art="${id}" aria-hidden="true" ${attrs}></span>`;
  const cardFace = (id) => `<span class="frontier-card-art frontier-card-paint" data-card-art="${id}" data-card-grip aria-hidden="true"></span>`;
  // 3D 抽卡轮盘：牌框按卡牌类别取兽/植/筑/地浮雕，插画直接沿用卡面 CSS 里的 --f-art。
  const frameByKind = {
    animal: 'beast', plant: 'plant', building: 'build', land: 'land', mist: 'land', person: 'build',
  };
  const artProbe = document.createElement('i');
  artProbe.hidden = true;
  function cardArtUrl(id) {
    if (!artProbe.isConnected) document.body.appendChild(artProbe);
    artProbe.dataset.cardArt = id;
    const value = getComputedStyle(artProbe).getPropertyValue('--f-art').trim();
    const match = /^url\(["']?(.+?)["']?\)$/.exec(value);
    return match ? match[1] : '';
  }
  // 卡面铭牌只有一行小字，长描述会被压扁；完整描述放到轮盘下方那行。
  const clipDesc = (text) => (!text || text.length <= 12 ? text || '' : `${text.slice(0, 11)}…`);
  function modelCard(id) {
    const card = rules.cards[id];
    const region = mist[id];
    const kind = region ? 'mist' : card?.kind;
    const note = region?.clue ?? card?.description ?? '';
    // 智慧伙伴的插画是族群肖像，规则同 cardMarkup。
    const artId = card?.kind === 'person' && id !== 'settler-moth' ? card.clan : id;
    return {
      id,
      name: region ? region.terrainName : cardName(id),
      type: frameByKind[kind] || 'land',
      desc: clipDesc(note),
      note,
      kindLabel: region ? '雾域' : (kindNames[kind] || ''),
      cost: card?.cost ?? '',
      art: cardArtUrl(artId),
    };
  }
  const resourceLabels = { wood: '木', food: '食', stone: '石' };
  const categoryNames = { material: '材料', food: '食物', fiber: '纤维' };
  const stock = $('frontier-stock');
  const agenda = $('frontier-agenda');
  const indexCells = Object.fromEntries(
    Array.from(stock.querySelectorAll('.frontier-index'), (button) => [button.dataset.index, button]));
  const costLabel = (costs) => Object.keys(resourceLabels).filter((id) => costs[id] > 0)
    .map((id) => `${costs[id]} ${resourceLabels[id]}`).join(' + ');
  const canAfford = (costs) => costs.wood <= rules.availableWood(state) && costs.food <= state.food && costs.stone <= state.stone;

  const warehouseSite = () => state.nodes.find(({ id }) => id === 'granary');
  const homeName = () => rules.homePlan(state).name;
  const storagePlan = (variant = state.clan) => (trees[variant] ?? trees.human).storage;
  const clanBuildingPlan = (id, variant = state.clan) => {
    const tree = trees[variant] ?? trees.human;
    if (id === 'granary') return tree.storage;
    if (id === 'workshop') return tree.workshop ?? rules.cards.workshop;
    if (id === 'campfire') return tree.campfire ?? rules.cards.campfire;
    return rules.cards[id];
  };
  const cardName = (id, variant = state.clan) => clanBuildingPlan(id, variant)?.name ?? rules.cards[id]?.name;
  const storageState = (count, cap) => count > cap ? 'overflow' : count === cap ? 'full' : 'open';
  const itemName = (id) => rules.items[id]?.name ?? id;
  const itemNames = (list) => (list ?? []).map(itemName).join(' / ');
  const levelOf = (rows) => {
    const active = rows.filter(({ level }) => level !== 'calm');
    return active.some(({ level }) => level === 'crisis') ? 'crisis' : active.length ? 'tense' : 'calm';
  };
  // 两个指数都是百分制：危机记 0、紧张记一半、正常记满，再按物种数平均。
  const scoreOf = (rows) => rows.length ? Math.round(rows.reduce((sum, { level }) =>
    sum + (level === 'calm' ? 1 : level === 'tense' ? .5 : 0), 0) / rows.length * 100) : null;

  // 顶栏三格既是入口也是读数：色阶 + 百分制，明细留给各自的弹层。
  function storeView() {
    const capacity = rules.storageCapacity(state);
    const carried = rules.categoryStock(state);
    const rows = Object.keys(categoryNames).map((category) => {
      const count = carried[category];
      const cap = capacity[category];
      const level = count > cap ? 'crisis' : count >= cap || (cap > 0 && count / cap >= .8) ? 'tense' : 'calm';
      return { category, count, cap, level };
    });
    return {
      level: levelOf(rows),
      rows,
      // 百分数是「已用掉多少仓格」：三条容量里最紧的那条说了算。
      fill: Math.round(Math.min(1, Math.max(...rows.map(({ count, cap }) => (cap > 0 ? count / cap : 0)))) * 100),
      title: `仓库容量 · ${rows.map(({ category, count, cap }) => `${categoryNames[category]} ${count}/${cap}`).join(' · ')}`,
    };
  }

  // 还留在岛上的种群：生存栏与幸福栏共用这份状态，避免两边各算一遍。
  const livingSpecies = () => rules.speciesIds
    .map((id) => rules.speciesStatus(state, id))
    .filter((status) => status && status.count > 0);

  function survivalView() {
    const rows = [];
    for (const status of livingSpecies()) {
      const diet = itemNames(status.diet);
      const add = (level, issue, fix) => rows.push({
        id: status.id, name: status.name, count: status.count, level, issue, fix,
      });
      if (status.hungry) {
        const outputs = status.actions.map(({ label }) => label).join('、');
        add('crisis', outputs ? `今天黎明没喂饱，${outputs}全停了。` : '今天黎明没喂饱，整群都蔫着。',
          `仓里得备足${diet}，今日还缺 ${status.feed.due} 份口粮，够数后明日黎明会自动喂。`);
      } else if (status.adults === 0) {
        add('crisis', '只剩幼崽，一只成体都没有。', `等它们长大，或者再放一张「${status.name}」牌。`);
      } else if (status.daysLeft <= 2) {
        add('crisis', `最近的一只还能活 ${status.daysLeft} 日。`,
          status.breeding ? `再等 ${status.breedIn} 日就有新生。` : '凑齐成对成体才会繁殖，先别再宰。');
      } else if (status.sluggish) {
        add('tense', '整群都是老体，产出间隔翻倍。', '留一只能生的成体，别把壮年那只也宰了。');
      } else if (status.feed.short > 0) {
        add('tense', `仓里的口粮还差 ${status.feed.short} 份。`, `今天先补${diet}，饿一天就停产一天。`);
      } else {
        add('calm', `口粮够，${status.actions.length ? '产出照常' : '安静地待着'}。`, '');
      }
    }
    const problems = rows.filter(({ level }) => level !== 'calm');
    return {
      level: levelOf(rows), rows, problems, score: scoreOf(rows),
      title: problems.length ? `生物生存指数 · ${problems.map(({ name }) => name).join('、')} 需要照看` : '生物生存指数 · 都还撑得住',
    };
  }

  function wellbeingView() {
    const rows = [];
    for (const status of livingSpecies()) {
      const add = (issue, fix) => rows.push({
        id: status.id, name: status.name, count: status.count, level: 'tense', issue, fix,
      });
      const blocked = status.actions.find(({ room }) => !room);
      const favorite = status.favorite ? itemName(status.favorite) : '';
      if (status.favorite && !status.favored && !status.hungry) {
        add(`今天没吃到${favorite}。`, `仓里留一份${favorite}，黎明会算作优待：每种产出各加一份。`);
      } else if (status.adults < status.entry.breed.min) {
        add(`成体只有 ${status.adults} 只，凑不成对。`,
          `再放一张「${status.name}」牌，凑到 ${status.entry.breed.min} 只成体就会自己添丁。`);
      } else if (blocked) {
        add(`「${blocked.label}」有收获，仓里却没地方放。`, `先腾出仓格（用掉一些或升仓），再回来${blocked.label}。`);
      } else if (status.hungry) {
        rows.push({
          id: status.id, name: status.name, count: status.count, level: 'tense',
          issue: '今天饿着，先去生存那栏看看。', fix: '',
        });
      } else rows.push({
        id: status.id, name: status.name, count: status.count, level: 'calm',
        issue: status.favored ? `今天吃到了${favorite}。` : '有伴，也不缺什么。',
        fix: '',
      });
    }
    const problems = rows.filter(({ level }) => level !== 'calm');
    return {
      level: levelOf(rows), rows, problems, score: scoreOf(rows),
      title: problems.length ? `生物幸福指数 · ${problems.map(({ name }) => name).join('、')} 还差一点` : '生物幸福指数 · 都过得不错',
    };
  }

  function renderIndexes() {
    stock.hidden = !state.clan;
    if (!state.clan) return;
    for (const [name, view] of [['store', storeView()], ['survival', survivalView()], ['wellbeing', wellbeingView()]]) {
      const cell = indexCells[name];
      if (!cell) continue;
      cell.dataset.state = view.level;
      cell.title = view.title;
      cell.setAttribute('aria-label', view.title);
      // 首页只留图标：图标下面是进度条和百分数，名字只出现在点开的弹层标题里。
      const raw = view.fill ?? view.score;
      const empty = raw == null;
      cell.toggleAttribute('data-empty', empty);
      const fill = empty ? 0 : Math.max(0, Math.min(100, Math.round(raw)));
      // 进度条已移除：数字直接用百分制，色阶仍由 data-state 驱动图标与数字。
      const number = cell.querySelector('b');
      if (number) {
        const label = empty ? '-' : String(fill);
        if (number.textContent !== label) number.textContent = label;
      }
    }
    if (dialog.open && dialog.dataset.mode === 'storage') refreshStorageDetails();
    if (dialog.open && dialog.dataset.mode === 'island') refreshIslandDetails();
  }

  function showStorage() {
    showDialog('仓库容量', '<div id="frontier-storage-details"></div>', 'storage');
    refreshStorageDetails();
  }

  let selectedWarehouseItem = '';
  let recycleSelection = {};
  let handCollapsed = false;

  function refreshStorageDetails() {
    const details = $('frontier-storage-details');
    const warehouse = warehouseSite();
    const capacity = rules.storageCapacity(state);
    const carried = rules.categoryStock(state);
    const caps = ['material', 'food', 'fiber'].map((category) => {
      const count = carried[category];
      const cap = capacity[category];
      const status = storageState(count, cap);
      const label = status === 'overflow' ? ' · 超出' : status === 'full' ? ' · 已满' : '';
      return `<li data-storage-category="${category}" data-state="${status}"><span>${categoryNames[category]}${label}</span><b>${count} / ${cap}</b>
        <meter min="0" max="${cap}" value="${Math.min(count, cap)}" aria-label="${categoryNames[category]}"></meter></li>`;
    }).join('');
    const owned = rules.itemIds.filter((id) => rules.itemCount(state, id) > 0);
    if (selectedWarehouseItem && !owned.includes(selectedWarehouseItem)) selectedWarehouseItem = '';
    const cells = owned.map((id) => {
      const entry = rules.items[id];
      const category = entry.tags?.[0] ?? 'material';
      const active = selectedWarehouseItem === id;
      return `<li class="frontier-warehouse-slot${active ? ' is-selected' : ''}" data-category="${escapeHtml(category)}" data-action="inspect-warehouse-item" data-item="${escapeHtml(id)}" role="button" tabindex="0" title="${escapeHtml(entry.name)} · ${escapeHtml(entry.description ?? '')}">
        <b>${rules.itemCount(state, id)}</b><i aria-hidden="true">${itemIcon(id)}</i><span>${escapeHtml(entry.name)}</span></li>`;
    }).join('');
    const slots = Math.max(12, Math.ceil(owned.length / 4) * 4);
    const empty = Array.from({ length: Math.max(0, slots - owned.length) }, () => '<li class="frontier-warehouse-slot is-empty" aria-hidden="true"></li>').join('');
    const selectedSpec = selectedWarehouseItem ? rules.items[selectedWarehouseItem] : null;
    const selectedCount = selectedWarehouseItem ? rules.itemCount(state, selectedWarehouseItem) : 0;
    const canRecycle = Boolean(state.clan && !state.offer.length && selectedSpec && selectedCount > 0);
    const detailBar = selectedSpec ? `<div class="frontier-warehouse-detail">
      <div class="frontier-warehouse-detail-info">
        <i aria-hidden="true">${itemIcon(selectedWarehouseItem)}</i>
        <div><strong>${escapeHtml(selectedSpec.name)} · 库存 ${selectedCount}</strong><small>${escapeHtml(selectedSpec.description ?? '可用于建造或祭坛回收充能')}</small></div>
      </div>
      ${canRecycle ? `<button type="button" class="frontier-quiet frontier-recycle-entry" data-action="open-recycle-from-warehouse" data-item="${escapeHtml(selectedWarehouseItem)}">回收献祭</button>` : ''}
    </div>` : '';
    const costs = warehouse && rules.upgradeCosts(warehouse);
    const plan = warehouse ? storagePlan(warehouse.variant ?? 'human') : storagePlan();
    let instruction = `目前用临时库存。第二次祈愿可领到「${plan.name}」。`;
    if (warehouse) instruction = `${warehouse.level} 级${plan.name}。 ${plan.description}`;
    else if (state.hand.some(({ id }) => id === 'granary')) instruction = `把「${plan.name}」拖到岛上，就能扩容。`;
    else if (state.offer.includes('granary')) instruction = `这次的牌包里有「${plan.name}」。`;
    else if (state.warehouseOfferSeen) instruction = `继续祈愿，还有机会领到「${plan.name}」。`;
    else if (state.draws > 0) instruction = `下次祈愿会出现「${plan.name}」。`;
    const tutNote = tutorialActive && tutorialStep === 'visit-warehouse'
      ? '<p class="frontier-tut-note">这是你的仓库。点击任意物品即可看到「回收献祭」入口，或去石坛点「物资回收」批量充能召唤。</p>'
      : '';
    const content = `${tutNote}<div class="frontier-warehouse">
      <div class="frontier-warehouse-head"><span>仓格 ${owned.length} / ${slots}</span><span>点击物品可查看与回收</span></div>
      <ul class="frontier-storage-list frontier-warehouse-caps">${caps}</ul>
      <ul class="frontier-warehouse-grid">${cells}${empty}</ul>
      ${detailBar}</div>
      <p>所有物资都放在同一张仓格里；材料、食物、纤维三类分别计算容量，装满后暂停入库，已有物资照常使用。</p><p>${instruction}</p>
      ${costs ? `<button type="button" class="frontier-primary" data-action="upgrade" data-uid="${warehouse.uid}"${canAfford(costs) ? '' : ' disabled'}>${plan.name}升到 ${warehouse.level + 1} 级 · ${costLabel(costs)}</button>` : ''}`;
    if (details.dataset.content !== content) {
      details.dataset.content = content;
      details.innerHTML = content;
    }
  }

  const islandTitle = (survival) => survival ? '生物生存指数' : '生物幸福指数';

  function showIsland(kind) {
    const survival = kind === 'survival';
    showDialog(islandTitle(survival),
      `<div id="frontier-island-details" data-kind="${kind}"></div>`, 'island');
    refreshIslandDetails();
  }

  function refreshIslandDetails() {
    const details = $('frontier-island-details');
    if (!details) return;
    const survival = details.dataset.kind === 'survival';
    const view = survival ? survivalView() : wellbeingView();
    const lede = survival
      ? '饿着肚子、缺少成体，或是寿命快到头，这些到了黎明都会变成实打实的损失。'
      : '没吃到最爱的口粮、凑不成对，或者收获了却装不进仓，眼下虽不出事，却会一直拖累产出。';
    // 名单按轻重排：出事的物种先摆上来，没出事的也留着——这一栏日后要逐种补齐。
    const order = { crisis: 0, tense: 1, calm: 2 };
    const rows = view.rows.slice().sort((a, b) => order[a.level] - order[b.level]);
    const list = rows.length
      ? `<ul class="frontier-island-list">${rows.map((row) => `<li data-state="${row.level}">
          <p class="frontier-island-head"><b>${escapeHtml(row.name)}</b><span>${row.count} 只</span></p>
          <p>${escapeHtml(row.issue)}</p>
          ${row.fix ? `<p class="frontier-island-fix">怎么办 · ${escapeHtml(row.fix)}</p>` : ''}
        </li>`).join('')}</ul>`
      : `<p class="frontier-island-clear">${survival ? '岛上还没有需要照看的生物。' : '眼下没有谁在受委屈。'}</p>`;
    const content = `<p class="frontier-island-lede">${lede}</p>${list}`;
    if (details.dataset.content !== content) {
      details.dataset.content = content;
      details.innerHTML = content;
    }
  }

  // ── 岛上正在发生的事 ──────────────────────────────────────────────
  // 参考图 HUD 下面那一排方块原来摆的是材料，现在换成「浮岛上正在发生的事」：
  // 一次排序，绿色勾=可收获、问号=等你决定、转圈=还在进行。
  // 参考图那排卡片槽里是彩色贴纸插画（白描边 + 投影），不是单色线条 icon。
  const agendaIcons = {
    gather: '<svg viewBox="0 0 32 32" aria-hidden="true"><path d="M16 26V15" fill="none" stroke="#8a5330" stroke-width="1.8" stroke-linecap="round"/><circle cx="12" cy="18" r="3.4" fill="#c0573f"/><circle cx="20" cy="17" r="3.4" fill="#c0573f"/><circle cx="16" cy="21.5" r="3.4" fill="#c0573f"/><path d="M16 13c-3 0-5-2-5-4 2.5 0 4.5 1.5 5 4Zm0 0c3 0 5-2 5-4-2.5 0-4.5 1.5-5 4Z" fill="#5c7a56"/></svg>',
    council: '<svg viewBox="0 0 32 32" aria-hidden="true"><path d="M5 8h22v13H14l-5 4v-4H5z" fill="#c98a3b"/><path d="M10 13h12M10 17h8" fill="none" stroke="#fbf4e2" stroke-width="1.6" stroke-linecap="round"/></svg>',
    mist: '<svg viewBox="0 0 32 32" aria-hidden="true"><path d="M10 22a4 4 0 0 1 0-8 5 5 0 0 1 9.6-1.3A3.6 3.6 0 0 1 23 20a3.5 3.5 0 0 1-1 6.9H10z" fill="#8aa6ad"/><path d="M8 24h16M6 27h20" fill="none" stroke="#fbf4e2" stroke-width="1.4" stroke-linecap="round" opacity=".8"/></svg>',
    expedition: '<svg viewBox="0 0 32 32" aria-hidden="true"><path d="M9 4v24" fill="none" stroke="#8a5330" stroke-width="2" stroke-linecap="round"/><path d="M9 5h12l-2.5 4L21 13H9z" fill="#5c7a56"/></svg>',
    ritual: '<svg viewBox="0 0 32 32" aria-hidden="true"><path d="M16 3l3 9 9 3-9 3-3 9-3-9-9-3 9-3z" fill="#d9a93f"/><circle cx="24" cy="9" r="1.4" fill="#f0cf7e"/><circle cx="8" cy="23" r="1.1" fill="#f0cf7e"/></svg>',
  };
  const readyHarvests = (snapshot) => rules.speciesIds
    .map((id) => ({ id, status: rules.speciesStatus(snapshot, id) }))
    .filter(({ status }) => status && status.count > 0)
    .flatMap(({ id, status }) => status.actions.filter(({ can }) => can).map((action) => ({ id, action })));

  function agendaItems() {
    if (!state.clan || showcaseMode) return [];
    const items = [];
    const add = (item) => items.push(item);
    const ready = readyHarvests(state);
    if (ready.length) {
      add({ id: 'harvest', kind: 'gather', affects: 'store', state: 'claim', group: 0, order: 0, sort: 0,
        label: '可以收获了', note: ready.map(({ action }) => gainLabel(action.gains)).join('、') });
    } else {
      const waiting = livingSpecies()
        .flatMap((status) => status.actions.filter(({ wait }) => wait > 0).map((action) => ({ status, action })))
        .sort((a, b) => a.action.wait - b.action.wait)[0];
      if (waiting) {
        add({ id: 'harvest-wait', kind: 'gather', affects: 'store', state: 'doing', group: 2, order: 0, sort: waiting.action.wait,
          label: `${waiting.status.name} · ${waiting.action.label}`, note: `还要 ${waiting.action.wait} 日` });
      }
    }
    const proposals = rules.assembleCouncil(state).length + rules.familyProposals(state).length;
    if (proposals) {
      add({ id: 'council', kind: 'council', affects: 'wellbeing', state: 'ask', group: 1, order: 1, sort: 0,
        label: '议事', note: `${proposals} 件等你答复` });
    }
    if (state.offer.length) {
      add({ id: 'ritual', kind: 'ritual', affects: 'store', state: 'ask', group: 1, order: 2, sort: 0, label: '祈愿', note: `${state.offer.length} 张待选` });
    } else if (rules.canRitual(state)) {
      add({ id: 'ritual', kind: 'ritual', affects: 'store', state: 'ask', group: 1, order: 2, sort: 0, label: '祈愿', note: '今日赐物可领' });
    }
    for (const region of rules.mistRegions(state)) {
      const claimable = region.expeditionOutcome?.victory && Object.values(region.expeditionOutcome.remaining ?? {}).some(Boolean);
      if (claimable) {
        add({ id: `mist-${region.uid}`, kind: 'expedition', affects: 'store', state: 'claim', group: 0, order: 3, sort: 0,
          uid: region.uid, label: '远征归来', note: '还有补给等你领取' });
      } else if (region.phase === 'battle') {
        add({ id: `mist-${region.uid}`, kind: 'expedition', affects: 'survival', state: 'doing', group: 2, order: 3, sort: 60,
          uid: region.uid, label: '石环之战', note: '守军在等你们' });
      } else if (['ready', 'puzzle'].includes(region.phase)) {
        add({ id: `mist-${region.uid}`, kind: 'mist', affects: 'survival', state: 'ask', group: 1, order: 3, sort: 0,
          uid: region.uid, label: mist[region.id]?.name ?? '雾域', note: region.phase === 'puzzle' ? '石门上的符印还没解' : '可以去看看' });
      }
    }
    const run = activeExpedition();
    if (run && expeditionUid == null) {
      add({ id: `run-${run.uid}`, kind: 'expedition', affects: 'survival', state: 'doing', group: 2, order: 4, sort: 30,
        uid: run.uid, label: '远征进行中', note: '队伍还没回来' });
    }
    // 只有一套排序口径：可收获 → 等决定 → 进行中，组内按剩余时间。
    return items.sort((a, b) => a.group - b.group || a.sort - b.sort || a.order - b.order);
  }

  let agendaKey = '';
  function renderAgenda() {
    const items = agendaItems();
    agenda.hidden = !items.length;
    const key = JSON.stringify(items.map(({ id, state, label, note }) => [id, state, label, note]));
    if (key === agendaKey) return;
    agendaKey = key;
    agenda.innerHTML = items.map(({ id, kind, state, affects, label, note }) => `<button type="button"
      class="frontier-agenda-item" data-action="agenda" data-agenda="${escapeHtml(id)}" data-kind="${kind}" data-affects="${affects || ''}" data-state="${state}"
      title="${escapeHtml(`${label} · ${note}`)}" aria-label="${escapeHtml(`${label}，${note}`)}">
      <i class="frontier-agenda-icon" aria-hidden="true">${agendaIcons[kind]}</i>
      <i class="frontier-agenda-mark" aria-hidden="true"></i>
    </button>`).join('');
  }

  async function collectAgenda(id) {
    const item = agendaItems().find((entry) => entry.id === id);
    if (!item) return;
    if (item.kind === 'council') { showCouncil(); return; }
    if (item.kind === 'ritual') { if (state.offer.length) showOffer(); else await beginRitual(); return; }
    if (item.kind === 'mist') { showMist(item.uid); return; }
    if (item.kind === 'expedition') {
      if (item.state === 'claim') showExpeditionResult(item.uid);
      else setExpeditionOpen(item.uid);
      return;
    }
    if (item.state !== 'claim') {
      signalMoment(item.label, item.note, 'start', warehouseSite() ?? state.leader, true);
      return;
    }
    const gains = [];
    const changed = await transact((current) => {
      let next = current;
      for (const { id: speciesId, action } of readyHarvests(current)) {
        const result = rules.gatherSpecies(next, speciesId, action.id);
        if (result) { next = result; gains.push(action.gains); }
      }
      return next === current ? null : next;
    });
    if (changed && gains.length) signalMoment('收成了', `收下 ${gains.map(gainLabel).join('、')}。`, 'success', warehouseSite() ?? state.leader, true);
  }

  function cardMarkup(entry, attrs, face = 'classic') {
    const { id } = entry;
    const card = rules.cards[id];
    const region = mist[id];
    const name = region ? `雾域 · ${region.terrainName}` : (card.isLeaderCard ? (leaders[card.clan]?.name || cardName(id)) : cardName(id));
    const payment = costLabel(rules.handCosts(entry));
    const label = payment || '免费落地';
    const person = card.kind === 'person';
    const descendant = person && entry.uid != null && rules.residentGrowth(state, entry.uid)?.parents.length > 0;
    const artwork = cardFace(person && id !== 'settler-moth' ? card.clan : id);
    const kindLabel = region ? '雾域' : (card.isLeaderCard ? '同行者' : (descendant ? '后辈' : kindNames[card.kind]));
    if (face === 'f') {
      const detail = region?.clue ?? card.description;
      return `<button type="button" class="frontier-card frontier-card-f" ${attrs}
        data-card-kind="${region ? 'mist' : card.kind}"
        ${person ? `data-clan="${card.clan}"` : ''} aria-label="${name}，${payment ? `落地需要${payment}` : label}">
        ${artwork}
        <span class="frontier-card-f-veil" aria-hidden="true"></span>
        <span class="frontier-card-f-nameveil" aria-hidden="true"></span>
        <span class="frontier-card-f-kind">${kindLabel}</span>
        <b class="frontier-card-f-name" style="--len:${name.length}">${name}</b>
        <span class="frontier-card-f-info">
          <span class="frontier-card-f-desc">${escapeHtml(detail)}</span>
          <span class="frontier-card-f-cost">${payment || '免'}</span>
        </span></button>`;
    }
    return `<button type="button" class="frontier-card${person ? ' frontier-founder-card' : ''}" ${attrs}
      data-card-kind="${region ? 'mist' : card.kind}"
      ${person ? `data-clan="${card.clan}"` : ''} aria-label="${name}，${payment ? `落地需要${payment}` : label}">
      ${artwork}<b>${name}</b><small>${region?.clue ?? (descendant ? '后辈' : kindNames[card.kind])} · ${label}</small></button>`;
  }

  const lightStops = [
    [0, [40, 66, 112], [76, 108, 152], [136, 174, 236], [188, 212, 255], 1.15, .86, .88],
    [290, [66, 94, 146], [136, 152, 186], [160, 186, 240], [214, 216, 248], 1.28, .98, .62],
    [360, [166, 204, 242], [255, 224, 198], [246, 226, 220], [255, 212, 168], 1.68, 1.82, .12],
    [480, [154, 214, 252], [238, 249, 255], [244, 250, 255], [255, 236, 196], 1.95, 2.35, 0],
    [930, [154, 214, 252], [238, 249, 255], [244, 250, 255], [255, 236, 196], 1.95, 2.35, 0],
    [1050, [188, 174, 224], [255, 204, 158], [242, 210, 226], [255, 186, 132], 1.52, 1.82, .16],
    [1170, [68, 96, 148], [136, 150, 188], [160, 184, 236], [198, 212, 250], 1.24, 1.02, .68],
    [1240, [40, 66, 112], [76, 108, 152], [136, 174, 236], [188, 212, 255], 1.15, .86, .88],
    [1440, [40, 66, 112], [76, 108, 152], [136, 174, 236], [188, 212, 255], 1.15, .86, .88],
  ];
  const mix = (a, b, t) => a + (b - a) * t;
  const mixRgb = (a, b, t) => a.map((part, i) => mix(part, b[i], t));
  const rgb = (parts) => `rgb(${parts.map(Math.round).join(' ')})`;

  const previewMinuteParam = new URLSearchParams(location.search).get('previewMinute');
  function drawClock(clock) {
    const rawPreview = window.__frontierPreviewMinute ?? (previewMinuteParam !== null ? Number(previewMinuteParam) : null);
    const minute = Number.isFinite(rawPreview) ? ((Math.floor(rawPreview) % 1440) + 1440) % 1440 : Math.floor(clock.minute);
    const display = `${String(Math.floor(minute / 60)).padStart(2, '0')}:${String(minute % 60).padStart(2, '0')}`;
    $('frontier-clock').textContent = `第 ${clock.day} 日 · ${display}`;
    $('frontier-clock').dataset.day = clock.day;
    $('frontier-clock').dataset.minute = minute;
    $('frontier-season').textContent = `${clock.season.name} · ${clock.seasonDay}/7`;
    $('frontier-weather').textContent = clock.weather.name;
    const key = `${minute}:${clock.weather.id}`;
    if (visibleMinute === key) return;
    visibleMinute = key;
    scene.dataset.weather = clock.weather.id;
    scene.dataset.worldWind = clock.weather.wind;
    engine?.setWeather?.(clock.weather);
    const weatherDay = `${clock.day}:${clock.weather.id}`;
    if (visibleWeatherDay !== weatherDay) {
      visibleWeatherDay = weatherDay;
      const effect = rules.weatherEffect?.(state, clock.day);
      scene.dataset.weatherNotice = effect ? `${clock.weather.name} · ${effect.label}` : clock.weather.name;
      scene.dataset.weatherNoticeAt = weatherDay;
      // The notice is an arrival/result, not a permanent HUD row.  Removing
      // it after its animation also releases the mainland-goal scene slot,
      // including for reduced-motion users where CSS animation does not end.
      clearTimeout(weatherNoticeTimer);
      weatherNoticeTimer = setTimeout(() => {
        if (scene.dataset.weatherNoticeAt !== weatherDay) return;
        delete scene.dataset.weatherNotice;
        delete scene.dataset.weatherNoticeAt;
      }, 2100);
    }
    const end = lightStops.findIndex(([at]) => at > minute);
    const [a, top, bottom, sky, sun, skyPower, sunPower, dark] = lightStops[end - 1];
    const [b, toTop, toBottom, toSky, toSun, toSkyPower, toSunPower, toDark] = lightStops[end];
    const t = (minute - a) / (b - a);
    const overcast = { cloudy: .22, rain: .42, snow: .31, storm: .54 }[clock.weather.id] ?? 0;
    const night = mix(dark, toDark, t);
    const cloud = mixRgb([214, 232, 245], [88, 114, 150], night);
    const cloudTint = mixRgb([255, 255, 255], [156, 184, 224], night);
    const tone = (from, to) => rgb(mixRgb(mixRgb(from, to, t), cloud, overcast));
    const clamp01 = (v) => Math.max(0, Math.min(1, v));
    const sunProg = clamp01((minute - 320) / (1160 - 320));
    const sunArc = minute >= 320 && minute <= 1160 ? Math.sin(sunProg * Math.PI) : 0;
    const sunX = 14 + sunProg * 72;
    const sunY = 44 - sunArc * 30;
    const sunOpacity = sunArc > 0.04 ? Math.min(1, sunArc * 1.45) * (1 - overcast * 0.65) : 0;
    const moonRaw = minute >= 1120 ? minute - 1120 : minute <= 360 ? minute + 320 : -1;
    const moonProg = moonRaw >= 0 ? clamp01(moonRaw / 680) : 0;
    const moonArc = moonRaw >= 0 ? Math.sin(moonProg * Math.PI) : 0;
    const moonX = 16 + moonProg * 68;
    const moonY = 42 - moonArc * 28;
    const moonOpacity = moonArc > 0.04 ? Math.min(0.95, moonArc * 1.5) * (1 - overcast * 0.7) : 0;
    const starOpacity = clamp01((night - 0.34) * 1.65) * (1 - overcast * 0.8);
    scene.style.setProperty('--frontier-sky-top', tone(top, toTop));
    scene.style.setProperty('--frontier-sky-bottom', tone(bottom, toBottom));
    scene.style.setProperty('--frontier-cloud-tint', `rgba(${cloudTint.map(Math.round).join(' ')}, ${(.84 - overcast * 0.2).toFixed(2)})`);
    scene.style.setProperty('--frontier-sun-x', `${sunX.toFixed(1)}%`);
    scene.style.setProperty('--frontier-sun-y', `${sunY.toFixed(1)}%`);
    scene.style.setProperty('--frontier-sun-opacity', sunOpacity.toFixed(3));
    scene.style.setProperty('--frontier-moon-x', `${moonX.toFixed(1)}%`);
    scene.style.setProperty('--frontier-moon-y', `${moonY.toFixed(1)}%`);
    scene.style.setProperty('--frontier-moon-opacity', moonOpacity.toFixed(3));
    scene.style.setProperty('--frontier-star-opacity', starOpacity.toFixed(3));
    scene.style.setProperty('--frontier-night', night.toFixed(3));
    document.body.style.setProperty('--frontier-night', night.toFixed(3));
    document.body.toggleAttribute('data-frontier-dark', night > .57);
    window.FrontierAudio?.setPhase(introActive ? 'intro' : (night > .57 ? 'night' : 'day'));
    window.FrontierAudio?.setWeather(clock.weather.id);
    engine?.setLighting({
      sky: mixRgb(sky, toSky, t).map((value) => value / 255),
      sun: mixRgb(sun, toSun, t).map((value) => value / 255),
      skyPower: mix(skyPower, toSkyPower, t),
      sunPower: mix(sunPower, toSunPower, t) * (1 - overcast),
    });
  }

  const getView = () => engine?.getView() ?? fallbackView;
  function cellCorners({ x, y }) {
    const rx = island.cellWidth / 2;
    const ry = island.cellDepth / 2;
    return [{ x: x - rx, y: y - ry }, { x: x + rx, y: y - ry }, { x: x + rx, y: y + ry }, { x: x - rx, y: y + ry }];
  }

  function frameFallback(context) {
    const projected = patches.flatMap(cellCorners).map((point) => orbit.project(point, fallbackView.angle));
    const left = Math.min(...projected.map(({ x }) => x));
    const right = Math.max(...projected.map(({ x }) => x));
    const top = Math.min(...projected.map(({ y }) => y));
    const bottom = Math.max(...projected.map(({ y }) => y)) + 145;
    const width = Math.max(608, right - left + 90, (bottom - top + 60) / .65) / fallbackView.zoom;
    const height = width * .65;
    const x = (left + right - width) / 2;
    const y = (top + bottom - height) / 2;
    const map = $('frontier-map');
    if (context?.anchor) {
      const rect = map.getBoundingClientRect();
      const aim = orbit.project(context.anchor, fallbackView.angle);
      fallbackPan = {
        x: aim.x - x - (context.client.x - rect.left) * width / rect.width,
        y: aim.y - y - (context.client.y - rect.top) * height / rect.height,
      };
    }
    fallbackCamera = { x: x + fallbackPan.x, y: y + fallbackPan.y, width, height, angle: fallbackView.angle };
    map.setAttribute('viewBox', [fallbackCamera.x, fallbackCamera.y, width, height].join(' '));
    scene.dataset.worldAngle = String(fallbackView.angle);
    scene.dataset.worldZoom = String(fallbackView.zoom);
    window.Landscape.orient($('frontier-land'), patches, fallbackView.angle);
    frameNodes();
  }

  const getAnchor = (client) => engine ? engine.zoomAnchor(client)
    : orbit.toWorld(client, fallbackCamera, $('frontier-map').getBoundingClientRect());

  function resetToHome() {
    const homeTarget = state?.shelter ?? state?.leader ?? { x: 500, y: 295 };
    const homePan = engine?.worldPanFor?.(homeTarget) ?? null;
    const baseHome = window.IslandIsoMain?.home ?? { angle: 0.72, pitch: 0.44, zoom: 1 };
    if (engine?.setView) {
      engine.setView({ ...baseHome, pan: homePan }, { animate: true, durationMs: 280 });
    } else {
      adjustView(baseHome);
    }
  }

  let minimapMetric = null;
  let minimapPanning = false;
  function savePtToWorld(pt) {
    const u = ((pt.x - 270) / 460) * 3;
    const v = ((pt.y - 166.2) / 257.6) * 3;
    return { wx: (u - 1.5) * 16, wz: (v - 1.5) * 16 };
  }
  function worldToMini(wx, wz, angle) {
    const c = Math.cos(angle), s = Math.sin(angle);
    return { mx: wx * c - wz * s, my: wx * s + wz * c };
  }
  function miniToWorld(mx, my, angle) {
    const c = Math.cos(angle), s = Math.sin(angle);
    return { wx: mx * c + my * s, wz: -mx * s + my * c };
  }

  function renderMinimap() {
    const wrap = $('frontier-minimap');
    const canvas = $('frontier-minimap-canvas');
    if (!wrap || !canvas || !patches?.length) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const cssW = wrap.clientWidth || 156;
    const cssH = wrap.clientHeight || 112;
    const targetW = Math.round(cssW * dpr);
    const targetH = Math.round(cssH * dpr);
    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
    }
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.save();
    ctx.scale(dpr, dpr);
    ctx.clearRect(0, 0, cssW, cssH);

    // 深色半透明罗盘底，贴合《AFK 启程》圆形小地图
    ctx.fillStyle = 'rgba(28, 36, 40, 0.85)';
    ctx.fillRect(0, 0, cssW, cssH);

    const view = getView();
    const angle = view.angle ?? 0.72;
    const pitch = view.pitch ?? 0.44;
    const zoom = view.zoom ?? 1;

    // 收集全岛角点计算旋转后包围盒
    const miniPatches = patches.map((p) => {
      const corners = cellCorners(p).map((cp) => {
        const { wx, wz } = savePtToWorld(cp);
        return worldToMini(wx, wz, angle);
      });
      return { p, corners };
    });
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    for (const { corners } of miniPatches) {
      for (const c of corners) {
        if (c.mx < minX) minX = c.mx;
        if (c.mx > maxX) maxX = c.mx;
        if (c.my < minY) minY = c.my;
        if (c.my > maxY) maxY = c.my;
      }
    }
    const pad = 12;
    const spanX = Math.max(24, maxX - minX);
    const spanY = Math.max(24, maxY - minY);
    const scale = Math.min((cssW - pad * 2) / spanX, (cssH - pad * 2) / spanY);
    const midX = (minX + maxX) * 0.5;
    const midY = (minY + maxY) * 0.5;
    const toPx = (mx, my) => ({
      px: cssW * 0.5 + (mx - midX) * scale,
      py: cssH * 0.5 + (my - midY) * scale,
    });
    minimapMetric = { cssW, cssH, midX, midY, scale, angle };

    const patchColor = (id) => ({
      shoal: '#8fc2b5',
      terrace: '#88a378',
      ruinland: '#9aa896',
      meadowland: '#acc278',
    }[id] || '#9db570');

    // 绘制地块轮廓
    for (const { p, corners } of miniPatches) {
      ctx.beginPath();
      corners.forEach((c, idx) => {
        const { px, py } = toPx(c.mx, c.my);
        if (idx === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      });
      ctx.closePath();
      ctx.fillStyle = patchColor(p.id);
      ctx.fill();
      ctx.strokeStyle = 'rgba(72, 62, 42, 0.28)';
      ctx.lineWidth = 1;
      ctx.stroke();
    }

    // 绘制关键地标与设施
    const drawDot = (pt, color, r = 2.6, stroke = '#2f261c') => {
      if (!pt || !Number.isFinite(pt.x) || !Number.isFinite(pt.y)) return;
      const { wx, wz } = savePtToWorld(pt);
      const { mx, my } = worldToMini(wx, wz, angle);
      const { px, py } = toPx(mx, my);
      ctx.beginPath();
      ctx.arc(px, py, r, 0, Math.PI * 2);
      ctx.fillStyle = color;
      ctx.fill();
      if (stroke) {
        ctx.strokeStyle = stroke;
        ctx.lineWidth = 1;
        ctx.stroke();
      }
    };
    for (const n of (state?.nodes ?? [])) {
      if (n.id === 'granary') drawDot(n, '#d98a3c', 2.6);
      else if (n.id === 'workshop') drawDot(n, '#5a82b5', 2.6);
      else if (n.id === 'campfire') drawDot(n, '#e85d35', 2.2);
    }
    // 祭坛点
    drawDot({ x: 365, y: 265 }, '#58c9b9', 2.8);
    // 主住居（家）醒目小房标
    if (state?.shelter) {
      const { wx, wz } = savePtToWorld(state.shelter);
      const { mx, my } = worldToMini(wx, wz, angle);
      const { px, py } = toPx(mx, my);
      ctx.fillStyle = '#f2b844';
      ctx.strokeStyle = '#4a3219';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(px, py - 4.8);
      ctx.lineTo(px + 4.4, py - 0.6);
      ctx.lineTo(px + 3.0, py - 0.6);
      ctx.lineTo(px + 3.0, py + 3.6);
      ctx.lineTo(px - 3.0, py + 3.6);
      ctx.lineTo(px - 3.0, py - 0.6);
      ctx.lineTo(px - 4.4, py - 0.6);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    } else if (state?.leader) {
      drawDot(state.leader, '#f2b844', 3.2);
    }

    // 绘制当前主屏视口框（Viewport Box）
    const camWx = (view.pan?.x ?? 0) * 0.08;
    const camWz = (view.pan?.z ?? 0) * 0.08;
    const camMini = worldToMini(camWx, camWz, angle);
    const camPx = toPx(camMini.mx, camMini.my);
    const mapRect = board.getBoundingClientRect();
    const aspect = Math.max(0.6, (mapRect.width || 1280) / Math.max(1, mapRect.height || 800));
    const tanHalf = Math.tan((17 * Math.PI) / 180);
    const d = 112 / Math.max(0.32, zoom);
    const visW = 2 * d * tanHalf * aspect;
    const visH = (2 * d * tanHalf) / Math.max(0.42, Math.sin(pitch));
    const boxW = Math.min(cssW - 4, Math.max(10, visW * scale));
    const boxH = Math.min(cssH - 4, Math.max(8, visH * scale));

    ctx.strokeStyle = 'rgba(255, 250, 232, 0.96)';
    ctx.lineWidth = 1.6;
    ctx.fillStyle = 'rgba(255, 244, 200, 0.14)';
    ctx.fillRect(camPx.px - boxW * 0.5, camPx.py - boxH * 0.5, boxW, boxH);
    ctx.strokeRect(camPx.px - boxW * 0.5, camPx.py - boxH * 0.5, boxW, boxH);
    ctx.restore();
  }

  function panFromMinimapEvent(event, animate = false) {
    if (!minimapMetric || !engine?.setView) return;
    const canvas = $('frontier-minimap-canvas');
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const px = event.clientX - rect.left;
    const py = event.clientY - rect.top;
    const { cssW, cssH, midX, midY, scale, angle } = minimapMetric;
    const mx = midX + (px - cssW * 0.5) / scale;
    const my = midY + (py - cssH * 0.5) / scale;
    const { wx, wz } = miniToWorld(mx, my, angle);
    engine.setView(
      { pan: { x: wx / 0.08, z: wz / 0.08 } },
      animate ? { animate: true, durationMs: 240 } : undefined
    );
  }

  const minimapCanvas = $('frontier-minimap-canvas');
  minimapCanvas?.addEventListener('pointerdown', (event) => {
    event.preventDefault();
    event.stopPropagation();
    minimapPanning = true;
    $('frontier-minimap')?.classList.add('is-panning');
    minimapCanvas.setPointerCapture?.(event.pointerId);
    panFromMinimapEvent(event, true);
  });
  minimapCanvas?.addEventListener('pointermove', (event) => {
    if (!minimapPanning) return;
    event.preventDefault();
    panFromMinimapEvent(event, false);
  });
  const endMinimapPan = () => {
    if (!minimapPanning) return;
    minimapPanning = false;
    $('frontier-minimap')?.classList.remove('is-panning');
  };
  minimapCanvas?.addEventListener('pointerup', endMinimapPan);
  minimapCanvas?.addEventListener('pointercancel', endMinimapPan);

  function adjustView(next, context) {
    if (dragging) return;
    if (introActive) return;
    if (engine) engine.setView(next, context);
    else {
      if (next === window.IslandIsoMain.home) fallbackPan = { x: 0, y: 0 };
      fallbackView = { ...fallbackView, ...next, zoom: Math.min(2.65, Math.max(.62, next.zoom ?? fallbackView.zoom)) };
      frameFallback(context);
    }
    frameNodes();
  }

  // 领队与住居的可点圆是 44 和 36，两个方框要互不相交，至少得有一根轴上拉开 40。
  // 这里沿差距较大的那根轴各退一半补到 42，配合 CSS 把图标与名字气泡等量补偿回去——
  // 画面不动，只有看不见的命中圆让开。只在需要时让，最多各退 16。
  function separateCampNodes(placed) {
    const find = (uid) => placed.find((entry) => entry.uid === uid);
    const leader = find(-1);
    const shelter = find(-2);
    if (!leader || !shelter || leader.hidden || shelter.hidden) return;
    const dx = shelter.x - leader.x;
    const dy = shelter.y - leader.y;
    const want = 42;
    const alongX = Math.abs(dx) >= Math.abs(dy);
    const gap = alongX ? Math.abs(dx) : Math.abs(dy);
    if (gap >= want) return;
    const half = Math.min(want - gap, 32) / 2;
    const sign = Math.sign((alongX ? dx : dy) || 1);
    const [tx, ty] = alongX ? [sign * half, 0] : [0, sign * half];
    // 领队退到一侧，住居退到另一侧；nudge 是给图标用的反向补偿。
    leader.x -= tx; leader.y -= ty;
    shelter.x += tx; shelter.y += ty;
    leader.nudge = [tx, ty];
    shelter.nudge = [-tx, -ty];
  }

  function frameNodes() {
    const bounds = board.getBoundingClientRect();
    const fallbackRect = !engine && $('frontier-map').getBoundingClientRect();
    const placed = [];
    for (const item of $('frontier-nodes').children) {
      const node = siteAt(Number(item.dataset.dragNode));
      if (!node) continue;
      const { uid } = node;
      const point = engine?.getPose(uid) ?? node;
      const projected = engine?.project(point, engine.hitHeight(node)) ?? orbit.toClient(point, fallbackCamera, fallbackRect);
      const x = projected.x - bounds.left;
      const y = projected.y - bounds.top;
      const hidden = projected.visible === false || x < 0 || y < 0 || x > bounds.width || y > bounds.height || dragging?.uid === uid;
      item.hidden = hidden;
      placed.push({ uid, item, x, y, hidden, nudge: [0, 0] });
    }
    separateCampNodes(placed);
    for (const entry of placed) {
      const { item, x, y } = entry;
      item.style.setProperty('--camp-nudge-x', `${entry.nudge[0].toFixed(2)}px`);
      item.style.setProperty('--camp-nudge-y', `${entry.nudge[1].toFixed(2)}px`);
      item.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) translate(-50%, -50%)`;
    }
    for (const slot of shoreGuides.children) {
      const sx = Number(slot.dataset.x);
      const sy = Number(slot.dataset.y);
      const corners = cellCorners({ x: sx, y: sy }).map((point) => {
        if (engine) return engine.projectGround(point, true);
        const { x, y } = orbit.toClient(point, fallbackCamera, fallbackRect);
        return { x: x - bounds.left, y: y - bounds.top };
      });
      const visible = corners.every((c) => Number.isFinite(c.x) && Number.isFinite(c.y) && c.visible !== false);
      const topPoly = slot.querySelector('.frontier-shore-guide');
      const skirtA = slot.querySelector('.frontier-shore-skirt-a');
      const skirtB = slot.querySelector('.frontier-shore-skirt-b');
      const seamLine = slot.querySelector('.frontier-shore-seam');
      if (!visible) {
        topPoly?.setAttribute('points', '');
        skirtA?.setAttribute('points', '');
        skirtB?.setAttribute('points', '');
        seamLine?.setAttribute('x1', '0');
        seamLine?.setAttribute('y1', '0');
        seamLine?.setAttribute('x2', '0');
        seamLine?.setAttribute('y2', '0');
        continue;
      }
      topPoly?.setAttribute('points', corners.map(({ x, y }) => `${x.toFixed(1)},${y.toFixed(1)}`).join(' '));
      const minY = Math.min(...corners.map((c) => c.y));
      const maxY = Math.max(...corners.map((c) => c.y));
      const skirtH = Math.max(14, (maxY - minY) * 0.24);
      const edges = [0, 1, 2, 3].map((i) => {
        const a = corners[i];
        const b = corners[(i + 1) % 4];
        return { i, a, b, midY: (a.y + b.y) * 0.5 };
      });
      const frontEdges = [...edges].sort((u, v) => v.midY - u.midY).slice(0, 2);
      const skirtPts = (e) => `${e.a.x.toFixed(1)},${e.a.y.toFixed(1)} ${e.b.x.toFixed(1)},${e.b.y.toFixed(1)} ${e.b.x.toFixed(1)},${(e.b.y + skirtH).toFixed(1)} ${e.a.x.toFixed(1)},${(e.a.y + skirtH).toFixed(1)}`;
      skirtA?.setAttribute('points', skirtPts(frontEdges[0]));
      skirtB?.setAttribute('points', skirtPts(frontEdges[1]));

      // 寻找与已有地块接壤的公共边并绘制发光接驳线
      const neighborChecks = [
        { edgeIdx: 0, nx: sx, ny: sy - island.cellDepth },
        { edgeIdx: 1, nx: sx + island.cellWidth, ny: sy },
        { edgeIdx: 2, nx: sx, ny: sy + island.cellDepth },
        { edgeIdx: 3, nx: sx - island.cellWidth, ny: sy },
      ];
      const hitNeighbor = neighborChecks.find(({ nx, ny }) =>
        patches.some((p) => Math.abs(p.x - nx) < 2 && Math.abs(p.y - ny) < 2));
      if (seamLine && hitNeighbor) {
        const e = edges[hitNeighbor.edgeIdx];
        seamLine.setAttribute('x1', e.a.x.toFixed(1));
        seamLine.setAttribute('y1', e.a.y.toFixed(1));
        seamLine.setAttribute('x2', e.b.x.toFixed(1));
        seamLine.setAttribute('y2', e.b.y.toFixed(1));
      } else if (seamLine) {
        seamLine.setAttribute('x1', '0');
        seamLine.setAttribute('y1', '0');
        seamLine.setAttribute('x2', '0');
        seamLine.setAttribute('y2', '0');
      }
    }
    for (const marker of mistSites.children) {
      const point = { x: Number(marker.dataset.x), y: Number(marker.dataset.y) };
      const projected = engine?.project(point, 23) ?? orbit.toClient(point, fallbackCamera, fallbackRect);
      const x = projected.x - bounds.left;
      const y = projected.y - bounds.top;
      marker.hidden = projected.visible === false || x < 0 || y < 0 || x > bounds.width || y > bounds.height;
      marker.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) translate(-50%, -100%)`;
    }
    frameAgeRings();
    renderMinimap();
    const mapAltar = $('frontier-map-altar');
    if (mapAltar) {
      const ritualReady = rules.canRitual(state);
      const hasOffer = (state.offer?.length ?? 0) > 0;
      const altarBroken = !previewMode && state.clan && (state.altarSummons ?? 0) === 0;
      // 沉浸式教程第一步：没建族前也要让祭坛按钮可见可点；建族后石坛常驻可点以便随时献祭或查看充能进度。
      const discoverAltar = tutorialStep === 'discover-altar';
      const active = scene.dataset.renderer === 'iso' && !showcaseMode && Boolean(engine)
        && (discoverAltar || (!previewMode && Boolean(state.clan)));
      if (active) {
        const sceneBounds = scene.getBoundingClientRect();
        const projected = engine.project(ALTAR_SITE, 32);
        const x = projected.x - sceneBounds.left;
        const y = projected.y - sceneBounds.top;
        const visible = projected.visible !== false && x >= 0 && y >= 0 && x <= sceneBounds.width && y <= sceneBounds.height;
        mapAltar.hidden = !visible;
        mapAltar.dataset.ready = discoverAltar || altarBroken ? 'broken' : (ritualReady || hasOffer ? 'true' : 'idle');
        const altarTextEl = mapAltar.querySelector('span:last-child');
        if (altarTextEl) altarTextEl.textContent = discoverAltar ? '点燃微光' : '祈愿';
        mapAltar.setAttribute('aria-label', discoverAltar ? '点燃引路石坛微光' : '祈愿祭坛');
        mapAltar.style.position = 'absolute';
        mapAltar.style.left = '0px';
        mapAltar.style.top = '0px';
        mapAltar.style.zIndex = '18';
        mapAltar.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
      } else {
        mapAltar.hidden = true;
        delete mapAltar.dataset.ready;
      }
    }
  }

  function renderMistSites() {
    mistSites.innerHTML = rules.mistRegions(state).map((region) => {
      const { x, y } = island.mistPoints(region).marker;
      const definition = mist[region.id];
      const label = region.phase === 'surveying' ? `踏勘${definition.terrainName}` : definition.name;
      return `<button type="button" class="frontier-mist-site" data-action="mist-open" data-map-control data-uid="${region.uid}"
        data-x="${x}" data-y="${y}" data-phase="${region.phase}" aria-haspopup="dialog"><span>${label}</span></button>`;
    }).join('');
  }

  const LAND_DRAG_THEMES = {
    meadowland: { top: '#b8c47a', seam: '#d4f59a', yield: '自带青果、白鹿' },
    terrace:    { top: '#95a887', seam: '#b9ff8a', yield: '自带松林、岩羊' },
    shoal:      { top: '#97c29f', seam: '#a8f0e8', yield: '自带泉池、湖岸蛙' },
    ruinland:   { top: '#9fb0a2', seam: '#ffe28a', yield: '自带古泉、云狐' },
  };
  const landDragTheme = (id) => LAND_DRAG_THEMES[id] || { top: '#6e8599', seam: '#b8dcff', yield: '拓展新地块' };

  function renderShore() {
    const id = dragging?.id ?? state.hand.find(({ uid }) => uid === chosenUid)?.id;
    const expanding = rules.cards[id]?.kind === 'land';
    const key = expanding ? JSON.stringify([id, state.lands]) : '';
    if (shoreGuides.dataset.key === key) return;
    shoreGuides.dataset.key = key;
    const hints = expanding ? rules.landHints(state, id) : [];
    const theme = landDragTheme(id);
    shoreGuides.toggleAttribute('hidden', !hints.length);
    shoreGuides.innerHTML = hints.map(({ x, y }) =>
      `<g class="frontier-shore-slot" data-x="${x}" data-y="${y}" data-active="false" style="--land-ghost-top:${theme.top};--land-ghost-seam:${theme.seam};">
        <polygon class="frontier-shore-skirt-a"></polygon>
        <polygon class="frontier-shore-skirt-b"></polygon>
        <polygon class="frontier-shore-guide"></polygon>
        <line class="frontier-shore-seam"></line>
      </g>`).join('');
    if (hints.length) frameNodes();
  }

  function syncScene() {
    patches = island.patches(state.lands);
    const day = Math.floor(state.elapsedMs / dayMs) + 1;
    // 阶段不落盘：渲染时按出生日现算，给 3D 缩放与老兽角标共用。
    const creatureByUid = new Map(rules.creaturesOf(state).map((creature) => [creature.uid, creature]));
    const stageOfNode = (node) => {
      const creature = node.creatureUid == null ? null : creatureByUid.get(node.creatureUid);
      const entry = creature && rules.species[node.id];
      if (!entry) return node;
      const age = Math.max(0, day - creature.bornDay);
      return {
        ...node,
        stage: rules.stageOf(creature, day),
        daysLeft: entry.lifespan - age,
        sick: Boolean(creature.sickSince),
        morphed: Boolean(creature.morphed),
        tame: creature.tame ?? 0,
      };
    };
    const nodes = [...state.nodes.filter((node) => !rules.species[node.id]), ...(state.creatureNodes ?? [])]
      .filter(({ uid }) => uid !== dragging?.uid && !dispatched(uid))
      .map((node) => {
        const base = node.id === 'berry' ? { ...node, fruitStage: rules.fruitStage(node, day) } : stageOfNode(node);
        const person = rules.cards[node.id]?.kind === 'person';
        if (!person) return { ...base, level: node.level, lit: node.lit };
        const growth = rules.residentGrowth(state, node.uid);
        return {
          ...base,
          level: node.level,
          lit: node.lit,
          stage: 'adult',
          appearance: rules.residentAppearance(state, node.uid),
          career: growth?.career ?? null,
          rank: growth?.rank ?? 0,
        };
      });
    const animals = Object.fromEntries(rules.speciesIds.map((id) => [id, rules.speciesStatus(state, id).count]));
    const ecology = rules.ecologyStatus(state);
    if (engine) engine.sync({
      patches, nodes, animals, ecology,
      felledTrees: (state.felledTrees ?? []).map((entry) => ({
        ...entry,
        stage: rules.treeStage ? rules.treeStage(state, entry) : 'stump',
      })),
      ritualReady: rules.canRitual(state) || tutorialStep === 'discover-altar' || tutorialStep === 'awaken-altar',
      guidePlace: Boolean(state.clan && state.hand.some((c) => c.free)),
      // 教程期间（建族前）也要把祭坛摆出来，否则「发现祭坛」只剩一个悬空按钮。
      altarPlaced: Boolean(previewMode || state.clan || tutorialActive),
      altarBroken: Boolean(!previewMode && state.clan && (state.altarSummons ?? 0) === 0),
      camp: state.clan ? {
        clan: state.clan, sites: {}, shelterKind: rules.homePlan(state).kind,
        shelter: state.shelter && { ...state.shelter, kind: rules.homePlan(state).kind, hidden: dragging?.uid === -2 },
        leader: state.leader ? {
          ...siteAt(-1),
          arriving: performance.now() < arrivalUntil,
          hidden: dragging?.uid === -1 || dispatched(-1),
          stage: 'adult',
          appearance: rules.residentAppearance(state, -1),
          career: rules.residentGrowth(state, -1)?.career ?? null,
          rank: rules.residentGrowth(state, -1)?.rank ?? 0,
        } : null,
      } : null,
    });
    else {
      $('frontier-land').innerHTML = window.Landscape.render(patches, { worldView: true });
      frameFallback();
    }
    syncAgeRings(nodes);
    syncCareBubbles(nodes);
    frameNodes();
  }

  // 老兽的环是 DOM 覆盖层：3D 模型缩放看得出来，但角标要一直朝着屏幕，
  // 跟着投影每帧挪位置。阶段变了才重建，位置每帧更新。
  function syncAgeRings(nodes) {
    const host = $('frontier-age-rings');
    if (!host) return;
    host.hidden = !engine;
    if (!engine) return;
    const rings = nodes.filter((node) => node.creatureUid != null && node.stage === 'old')
      .map((node) => `<i class="frontier-age-ring" data-uid="${node.creatureUid}"${node.daysLeft <= 2 ? ' data-dying="true"' : ''}></i>`)
      .join('');
    if (host.dataset.key !== rings) {
      host.dataset.key = rings;
      host.innerHTML = rings;
    }
    frameAgeRings();
    renderMinimap();
    frameCareBubbles();
  }

  function frameAgeRings() {
    const host = $('frontier-age-rings');
    if (!host || !engine || host.hidden) return;
    const bounds = board.getBoundingClientRect();
    const byUid = new Map((state.creatureNodes ?? []).map((node) => [node.creatureUid, node]));
    for (const ring of host.children) {
      const node = byUid.get(Number(ring.dataset.uid));
      if (!node) { ring.hidden = true; continue; }
      const projected = engine.project(engine.getPose(node.uid) ?? node, engine.hitHeight(node));
      ring.hidden = projected.visible === false;
      ring.style.transform = `translate(${(projected.x - bounds.left + 15).toFixed(1)}px, ${(projected.y - bounds.top - 16).toFixed(1)}px)`;
    }
  }

  function careIconSvg(care, action = '') {
    if (care === 'feed') {
      return '<svg viewBox="0 0 20 20" aria-hidden="true"><path fill="#c4483a" d="M8.2 3.5h3.6v4.7h4.7v3.6h-4.7v4.7H8.2v-4.7H3.5V8.2h4.7z"/></svg>';
    }
    if (care === 'gather') {
      if (action === 'milk') return '<svg viewBox="0 0 20 20" aria-hidden="true"><path fill="#5d88a8" d="M10 3.2C7.4 6.9 5.2 9.9 5.2 12.6a4.8 4.8 0 0 0 9.6 0c0-2.7-2.2-5.7-4.8-9.4z"/></svg>';
      if (action === 'hook') return '<svg viewBox="0 0 20 20" aria-hidden="true"><path fill="#4b7b96" d="M3.5 10c2.6-3.4 6.2-4.6 9.8-3l3.2-2.2-1.1 5.2 1.1 5.2-3.2-2.2c-3.6 1.6-7.2.4-9.8-3z"/></svg>';
      if (action === 'plume') return '<svg viewBox="0 0 20 20" aria-hidden="true"><path fill="#8e6c42" d="M15.6 4.2c-4.7.3-8.5 3.1-10.3 7.5l-1.5 3.9 1.6.6 1.3-3.2c3.9-.8 7.5-3.9 8.9-8.8z"/></svg>';
      if (action === 'glean') return '<svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="7.4" cy="12.4" r="3.3" fill="#c4483a"/><circle cx="12.8" cy="11.6" r="3.1" fill="#b73f33"/><path fill="#587b44" d="M9.8 4.5c2.2 0 3.8 1.2 4.3 2.8-2 .4-3.7-.3-4.6-1.8-.8 1.2-2 2-3.5 2.1.6-1.8 2-3.1 3.8-3.1z"/></svg>';
      return '<svg viewBox="0 0 20 20" aria-hidden="true"><path fill="#6d8759" d="M10 3.3l1.9 4.2 4.6.5-3.4 3.1.9 4.6-4-2.3-4 2.3.9-4.6-3.4-3.1 4.6-.5z"/></svg>';
    }
    return '<svg viewBox="0 0 20 20" aria-hidden="true"><path fill="#d8645a" d="M10 16.4l-1.2-1.1C4.6 11.6 2.4 9.5 2.4 6.8a3.8 3.8 0 0 1 3.9-3.8c1.5 0 2.9.8 3.7 2 .8-1.2 2.2-2 3.7-2a3.8 3.8 0 0 1 3.9 3.8c0 2.7-2.2 4.8-6.4 8.5z"/></svg>';
  }

  function syncCareBubbles(nodes) {
    const host = $('frontier-care-bubbles');
    if (!host) return;
    host.hidden = !engine || !state.clan;
    if (host.hidden) return;
    const day = Math.floor(state.elapsedMs / dayMs) + 1;
    const byId = new Map(rules.creaturesOf(state).map((c) => [c.uid, c]));
    const picked = [];
    const seenSpecies = new Set();
    const candidates = nodes.filter((n) => n.creatureUid != null && rules.species[n.id]);
    for (const node of candidates) {
      if (picked.length >= 3 || seenSpecies.has(node.id)) continue;
      const c = byId.get(node.creatureUid);
      const sp = rules.species[node.id];
      const hasDiet = sp.diet.some((id) => (state.items?.[id] ?? 0) > 0);
      if (c?.sickSince && hasDiet) {
        seenSpecies.add(node.id);
        picked.push({ uid: node.creatureUid, id: node.id, care: 'feed', urgent: 'sick', label: '喂食治病' });
      }
    }
    for (const node of candidates) {
      if (picked.length >= 3 || seenSpecies.has(node.id)) continue;
      const st = rules.speciesStatus(state, node.id, day);
      const act = st.actions.find((a) => a.ready);
      if (act) {
        seenSpecies.add(node.id);
        picked.push({ uid: node.creatureUid, id: node.id, care: 'gather', action: act.id, urgent: 'harvest', label: act.label });
      }
    }
    const pettedSpecies = new Set(rules.creaturesOf(state).filter((c) => c.lastPetDay === day).map((c) => c.id));
    for (const node of candidates) {
      if (picked.length >= 3 || seenSpecies.has(node.id) || pettedSpecies.has(node.id)) continue;
      const c = byId.get(node.creatureUid);
      if (c && c.lastPetDay !== day && (c.tame ?? 0) < 100) {
        seenSpecies.add(node.id);
        picked.push({ uid: node.creatureUid, id: node.id, care: 'pet', urgent: 'pet', label: '轻抚' });
      }
    }
    const html = picked.map((b) =>
      `<button type="button" class="frontier-care-bubble" data-uid="${b.uid}" data-species="${b.id}" data-care="${b.care}" data-urgent="${b.urgent}"${b.action ? ` data-species-action="${b.action}"` : ''} aria-label="${escapeHtml(b.label)}">${careIconSvg(b.care, b.action)}</button>`
    ).join('');
    if (host.dataset.key !== html) {
      host.dataset.key = html;
      host.innerHTML = html;
    }
    frameCareBubbles();
  }

  function frameCareBubbles() {
    const host = $('frontier-care-bubbles');
    if (!host || !engine || host.hidden) return;
    const bounds = board.getBoundingClientRect();
    const byUid = new Map((state.creatureNodes ?? []).map((node) => [node.creatureUid, node]));
    const placed = [];
    for (const btn of host.children) {
      const node = byUid.get(Number(btn.dataset.uid));
      if (!node) { btn.hidden = true; continue; }
      const projected = engine.project(engine.getPose(node.uid) ?? node, 5.5);
      btn.hidden = projected.visible === false;
      if (btn.hidden) continue;
      let px = Math.max(44, Math.min(bounds.width - 44, projected.x - bounds.left));
      let py = Math.max(82, Math.min(bounds.height - 96, projected.y - bounds.top - 10));
      while (placed.some((p) => Math.abs(p.px - px) < 56 && Math.abs(p.py - py) < 28)) py -= 30;
      placed.push({ px, py });
      btn.style.transform = `translate(${px.toFixed(1)}px, ${py.toFixed(1)}px) translate(-50%, -100%)`;
    }
  }

  function spawnCareFloat(rect, text) {
    const bounds = board.getBoundingClientRect();
    const el = document.createElement('span');
    el.className = 'frontier-care-float';
    el.textContent = text;
    el.style.left = `${(rect.left + rect.width * 0.5 - bounds.left).toFixed(1)}px`;
    el.style.top = `${(rect.top - bounds.top).toFixed(1)}px`;
    board.appendChild(el);
    setTimeout(() => el.remove(), 980);
  }

  const BUILD_OVERLAY_KINDS = new Set(['build', 'shelter-upgrade', 'auto-build', 'auto-upgrade', 'fire-build']);
  function ensureBuildBubblesHost() {
    let host = $('frontier-build-bubbles');
    if (!host && board) {
      host = document.createElement('div');
      host.id = 'frontier-build-bubbles';
      host.className = 'frontier-build-bubbles';
      board.appendChild(host);
      host.addEventListener('click', async (event) => {
        const btn = event.target.closest('.frontier-build-bubble');
        if (!btn) return;
        event.stopPropagation();
        const rect = btn.getBoundingClientRect();
        const targetUid = Number(btn.dataset.targetUid);
        const changed = await transact((current) => rules.assistBuild(current, Number.isFinite(targetUid) ? targetUid : -2, Date.now()));
        if (changed) {
          window.FrontierAudio?.play('buildTap');
          spawnCareFloat(rect, '搭把手 +加速');
          engine?.effect('place', { x: Number(btn.dataset.x), y: Number(btn.dataset.y) }, 'warm');
        }
      });
    }
    return host;
  }

  function formatBuildRemain(ms) {
    const sec = Math.max(1, Math.ceil(ms / 1000));
    if (sec < 60) return `${sec}s`;
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${m}:${String(s).padStart(2, '0')}`;
  }

  function frameBuildBubbles(clock = rules.clock(state, Date.now())) {
    const host = ensureBuildBubblesHost();
    if (!host) return;
    const jobs = (activeJobs || []).filter((j) => BUILD_OVERLAY_KINDS.has(j.kind));
    host.hidden = !engine || !state.clan || !jobs.length || showcaseMode || previewMode;
    if (host.hidden) {
      if (host.innerHTML) host.innerHTML = '';
      return;
    }
    const key = jobs.map((j) => `${j.id}:${j.kind}:${j.targetUid ?? -2}`).join('|');
    if (host.dataset.key !== key) {
      host.dataset.key = key;
      host.innerHTML = jobs.map((j) => {
        const tUid = j.targetUid ?? -2;
        const nextLvl = j.targetLevel ?? ((tUid === -2 ? (state.shelter?.level ?? 1) : (siteAt(tUid)?.level ?? 1)) + 1);
        const label = j.kind === 'shelter-upgrade' || j.kind === 'auto-upgrade'
          ? `升至 ${nextLvl} 级`
          : j.kind === 'fire-build' ? '搭营火' : '施工中';
        return `<button type="button" class="frontier-build-bubble" data-job-id="${j.id}" data-target-uid="${tUid}" data-x="${j.x}" data-y="${j.y}" aria-label="${label}，点击搭把手加速">
          <span class="build-bar"><i></i></span>
          <span class="build-text">🔨 ${label} · <b></b></span>
        </button>`;
      }).join('');
    }
    const bounds = board.getBoundingClientRect();
    for (const btn of host.children) {
      const job = jobs.find((j) => String(j.id) === btn.dataset.jobId);
      if (!job) { btn.hidden = true; continue; }
      const projected = engine.project({ x: job.x, y: job.y }, 16);
      btn.hidden = projected.visible === false;
      if (btn.hidden) continue;
      const span = Math.max(1, (job.end ?? 1) - (job.start ?? 0));
      const pct = Math.max(0, Math.min(100, Math.round(((clock.elapsedMs - (job.start ?? 0)) / span) * 100)));
      const remain = Math.max(0, (job.end ?? 0) - clock.elapsedMs);
      const fill = btn.querySelector('.build-bar > i');
      const timeEl = btn.querySelector('.build-text > b');
      if (fill) fill.style.width = `${pct}%`;
      if (timeEl) timeEl.textContent = formatBuildRemain(remain);
      const px = Math.max(64, Math.min(bounds.width - 64, projected.x - bounds.left));
      const py = Math.max(76, Math.min(bounds.height - 96, projected.y - bounds.top));
      btn.style.transform = `translate(${px.toFixed(1)}px, ${py.toFixed(1)}px) translate(-50%, -100%)`;
    }
  }

  let careOverlayRaf = 0;
  function startCareOverlayLoop() {
    if (careOverlayRaf) return;
    const tick = () => {
      if (engine) {
        frameAgeRings();
    renderMinimap();
        frameCareBubbles();
        frameBuildBubbles();
      }
      careOverlayRaf = requestAnimationFrame(tick);
    };
    careOverlayRaf = requestAnimationFrame(tick);
  }
  startCareOverlayLoop();

  $('frontier-care-bubbles')?.addEventListener('click', async (event) => {
    const btn = event.target.closest('.frontier-care-bubble');
    if (!btn) return;
    event.stopPropagation();
    const btnRect = btn.getBoundingClientRect();
    const uid = Number(btn.dataset.uid);
    const sp = btn.dataset.species;
    const care = btn.dataset.care;
    const dayNow = Math.floor(state.elapsedMs / dayMs) + 1;
    let label = '';
    const changed = await transact((current) => {
      if (care === 'pet') {
        const res = rules.petCreature(current, Number.isFinite(uid) ? uid : sp, dayNow);
        if (!res) return null;
        label = '♥ +15';
        return res.state;
      }
      if (care === 'feed') {
        const res = rules.handFeedCreature(current, Number.isFinite(uid) ? uid : sp, dayNow);
        if (!res) return null;
        label = res.cured ? '✚ ✓' : '♥ +25';
        return res.state;
      }
      if (care === 'gather') {
        const next = rules.gatherSpecies(current, sp, btn.dataset.speciesAction, dayNow);
        if (!next) return null;
        label = '✦ +1';
        return next;
      }
      return null;
    });
    if (!changed || !label) return;
    engine?.pingStandee?.('node', sp);
    spawnCareFloat(btnRect, label);
  });

  function actorName(uid) {
    const custom = state.names?.[String(uid)];
    if (custom) return custom;
    if (uid === -1) return leaders[state.clan]?.name ?? '领队';
    const node = state.nodes.find((entry) => entry.uid === uid);
    return rules.cards[node?.id]?.name ?? '岛民';
  }

  function actorLabel(uid) {
    const growth = rules.residentGrowth(state, uid);
    return growth?.career ? `${actorName(uid)} · ${careers[growth.career].name}` : actorName(uid);
  }

  const workNames = {
    inspect: '察看', feed: '喂食', tend: '照料', greet: '迎接',
    chop: '采木', build: '搭棚', survey: '踏勘', rest: '歇脚',
    craft: '制工具', fish: '钓鱼', sleep: '睡觉', toilet: '解手',
    social: '交朋友', hunt: '捕猎', mine: '采石', forage: '采果', patrol: '提灯巡岸',
    'fire-build': '搭营火', 'fire-light': '点营火', 'fire-tend': '添木',
    'fire-forage': '采野果', 'shelter-upgrade': '扩建住居',
    'auto-build': '清林建屋', 'auto-upgrade': '修缮升级',
    'mist-survey': '踏勘雾域', 'mist-work': '处理雾域',
  };

  const proposalCopy = {
    morning: {
      title: '祭坛晨议',
      line: '今天这座岛按什么方针走？晨议每日至多一次，会影响今日赐物与来客。',
      choices: { growth: '偏重草木与营地', scouts: '偏重生灵线索', rest: '休整，省下一份木料' },
    },
    encounter: {
      title: '有生灵上门',
      line: '它自己走到了营地边。',
      choices: { welcome: '收留它', release: '送它走 · 换 1 食' },
    },
    weather: {
      title: '天时有变',
      line: '岛民看见天气转向，提议顺手做点准备。',
      choices: { accept: '顺势准备', decline: '照旧做工' },
    },
    tools: {
      title: '做一件趁手的工具',
      line: '能给我一块木料吗？工具做好后，采木能多带回一份。',
      choices: { allow: '制作工具', gather: '改去采木', decline: '先留着木料' },
    },
    lakeside: {
      title: '湖边有鱼影',
      line: '我想去湖边下竿，带点食物回来。',
      choices: { allow: '去湖边钓鱼', decline: '今天不去' },
    },
    hunting: {
      title: '林间出现陌生足迹',
      line: '林地深处有野物出没。我想沿足迹寻猎，给营地添些食物。',
      choices: { allow: '同意寻猎', decline: '留在营地' },
    },
  };

  function workLine(event, active = false) {
    const actor = actorName(event.actorUid);
    const target = event.targetUid === -1 || rules.cards[event.targetId]?.kind === 'person'
      ? actorName(event.targetUid) : cardName(event.targetId, event.targetId === 'granary'
        ? state.nodes.find(({ uid }) => uid === event.targetUid)?.variant ?? 'human' : state.clan) ?? '新落下的卡牌';
    const now = active ? '正在' : '';
    const food = event.foodDelta > 0 ? `食物 +${event.foodDelta}。` : '';
    const stone = event.stoneDelta > 0 ? `石料 +${event.stoneDelta}。` : '';
    // 六族专精与主产物品、兽人额外生皮都记在 itemGains 里，日志要说出来。
    const itemsGained = Object.entries(event.itemGains ?? {})
      .map(([id, count]) => `${rules.items[id]?.name ?? id} +${count}。`).join('');
    switch (event.kind) {
      case 'feed': {
        const action = event.targetId === 'pheasant' ? '撒了一把谷粒' : '放下了食物';
        if (active) return `${actor}正在给${target}${event.targetId === 'pheasant' ? '撒谷粒' : '喂食'}。`;
        return `${actor}给${target}${action}。${event.familiarity ? `熟悉度 ${event.familiarity}/5。` : ''}`;
      }
      case 'tend': return `${actor}${now}给${target}松土。`;
      case 'greet': return `${actor}${now}去迎接${target}。`;
      case 'chop': return active ? `${actor}正在林边砍木。` : `${actor}从林边带回木料。${event.woodDelta > 0 ? `木材 +${event.woodDelta}。` : ''}`;
      case 'mine': return active ? `${actor}正在敲取石料。`
        : `${event.days ? '离岛期间，岛民采回了石料。' : `${actor}收起了采石工具。`}${stone}`;
      case 'forage': return active ? `${actor}正在${event.targetId === 'berry' ? '青果树旁' : '草坡上'}采果。`
        : event.targetId === 'berry' && !event.days && event.foodDelta > 0 ? `${actor}从青果树上摘下熟果。${food}${itemsGained}`
        : event.targetId === 'berry' && !event.days ? `${actor}查看了树上的果子，留待下次采收。${itemsGained}`
        : `${event.days ? '离岛期间，岛民采回了果子。' : `${actor}把采好的果子带回营地。`}${food}${itemsGained}`;
      case 'patrol': return active ? `${actor}提着灯沿浅湾巡岸。` : `${actor}巡完湖岸，记下了新的线索。`;
      case 'build': return active ? `${actor}正在搭建${homeName()}。`
        : `${actor}搭好了${homeName()}。${event.woodDelta < 0 ? `木材 ${event.woodDelta}。` : ''}`;
      case 'fire-build': return active ? `${actor}正在围石、架木。` : `${actor}搭好了营火，准备点火。`;
      case 'fire-light': return active ? `${actor}正在拨开引火的细枝。` : `${actor}点亮了营火，发现火光边有一丛野果。`;
      case 'fire-tend': return active ? `${actor}带着木料去照看营火。` : `${actor}添了一根木柴，火光亮起来了。`;
      case 'fire-forage': return active ? `${actor}正在采火光边的野果。` : `${actor}把野果带回营地。${food}`;
      case 'shelter-upgrade': return active ? `${actor}正在扩建${homeName()}。`
        : `${actor}在原地把${homeName()}升到了 ${event.targetLevel ?? state.shelter?.level ?? 2} 级。`;
      case 'auto-build': return active ? `${actor}正在清理林地，准备搭建${target}。`
        : `${actor}清出一块空地，自发搭起了${target}。`;
      case 'auto-upgrade': return active ? `${actor}正在修缮升级${target}。`
        : `${actor}把${target}修缮升到了 ${event.targetLevel ?? 2} 级。`;
      case 'survey': return `${actor}${now}到${event.targetId ? target : '岛边'}踏勘。`;
      case 'rest': return `${actor}${now}在${event.targetId === 'shelter' ? `${homeName()}旁` : '草地上'}歇脚。`;
      case 'craft': return active ? `${actor}正在打磨工具。` : `${actor}做成了新工具，采木更顺手了。`;
      case 'fish': return active ? `${actor}在湖边等鱼咬钩。` : `${actor}收竿回岛，带回了湖边的鱼获。${food}`;
      case 'sleep': return active ? `${actor}已经躺下睡了。` : `${actor}睡醒了，准备起身。`;
      case 'toilet': return active ? `${actor}去了树丛后的隐蔽处。` : `${actor}从树丛后回来了。`;
      case 'social': return active ? `${actor}去找${event.targetUid == null ? '岛上的伙伴' : target}作伴。`
        : `${actor}和${event.targetUid == null ? '岛上的伙伴' : target}熟络了一点。`;
      case 'shear': return `${actor}按住羊剪下羊毛。羊毛 +${event.itemGains?.wool ?? 1}。`;
      case 'milk': return `${actor}挤了一罐羊奶。羊奶 +${event.itemGains?.milk ?? 1}。`;
      case 'butcher': return `${actor}宰了一只羊，取回羊肉 +${event.itemGains?.mutton ?? 2}。`;
      case 'birth': return '草甸上添了一只羊羔，养到 3 日就能剪毛挤奶。';
      // 老死必须有这一句：没有它，玩家只会觉得羊莫名其妙消失了。
      case 'old-death': return event.itemGains?.hide
        ? `一只老羊在草甸上走了，留下生皮 +${event.itemGains.hide}。`
        : '一只老羊在草甸上走了，草甸安静下来。';
      case 'hunt': {
        const hide = event.itemGains?.hide ? `生皮 +${event.itemGains.hide}。` : '';
        return active ? `${actor}沿着林间的野外足迹寻猎。`
          : event.result === 'game' ? `${actor}寻到了野物，带回了晚饭。${food}${hide}` : `${actor}从林边寻猎回来。${hide}`;
      }
      case 'research': return `掌握了「${trees[state.clan]?.nodes.find(({ id }) => id === event.techId)?.name ?? '族群工艺'}」。`;
      case 'mist-survey': return active ? `${actor}正在雾边踏勘。` : `${actor}摸清了雾里的地形。`;
      case 'mist-work': return active ? `${actor}正在完成雾域议事。` : `${actor}完成了雾域工程。`;
      case 'mist-decision': return `营地决定处理「${mist[event.targetId]?.name ?? '雾域'}」。`;
      case 'mist-puzzle': return `${actor}解开了沉钟室的符印。`;
      case 'mist-joined': return `${mist[event.targetId]?.name ?? '雾域'}已并入版图。`;
      case 'expedition-return': return `小队从${mist[event.targetId]?.name ?? '雾域'}返回营地。`;
      case 'expedition-claim': return `岛民取回了${mist[event.targetId]?.name ?? '雾域'}暂存的补给。`;
      case 'mist-travel': return `${actor}从${mist[event.targetId]?.name ?? '雾域'}到了对岸。`;
      case 'mist-trade': return `和守渡人交换了补给。${stone}`;
      case 'weather-bonus': {
        const reason = {
          clear: '晴光晒干枝材', cloudy: '云下采集顺手', rain: '雨润林地', storm: '雨后岩缝显露', snow: '飘雪冻裂岩层',
        }[event.weatherId] ?? '天气带来额外收获';
        const received = costLabel({ wood: event.woodDelta, food: event.foodDelta, stone: event.stoneDelta });
        return received ? `${reason}，天气奖赏：${received}。` : `${reason}，但库存暂时放不下这份天气收获。`;
      }
      case 'career': return `${actor}完成「${careers[event.career].nodes[event.rank - 1].name}」训练。`;
      case 'lineage': return `${event.parents.map(actorName).join('和')}的后辈加入了手牌。`;
      case 'decision': {
        const proposal = proposalCopy[event.proposalKind];
        const choice = proposal?.choices[event.optionId] ?? '已处理';
        const cost = event.woodDelta < 0 ? ` 木材 ${event.woodDelta}。` : '';
        return `你回应了${actor}的提议「${proposal?.title ?? '岛上安排'}」，选择「${choice}」。${cost}`;
      }
      default: return `${actor}${now}去查看${target}。`;
    }
  }

  function journalLine(event) {
    const experience = event.experience
      ? `${event.experience.career === 'smith' ? '锻造' : '巡猎'}经验 +${event.experience.xp}。` : '';
    if (!event.storageBlocked) return workLine(event) + experience;
    const received = costLabel({ wood: event.woodDelta, food: event.foodDelta, stone: event.stoneDelta });
    const prefix = event.kind === 'weather-bonus' ? `${workLine(event)} ` : '';
    return `${prefix}${received ? `已入库 ${received}。` : ''}库存已满，${costLabel(event.storageBlocked)}未入库。${experience}`;
  }

  function signalMoment(title, detail, tone, point, priority = false) {
    if (showcaseMode || introActive) return;
    if (priority) moments.clear();
    moments.show({ title, detail, tone });
    if (point) engine?.effect('milestone', point, tone);
  }

  function presentChanges(previous) {
    if (showcaseMode || !state.clan || state.seed !== previous.seed || state.elapsedMs < previous.elapsedMs) return;
    const capacity = rules.storageCapacity(state);
    const carried = rules.categoryStock(state);
    for (const category of Object.keys(capacity)) if (carried[category] < capacity[category]) announcedFull.delete(category);
    const prevDisc = new Set(previous.discoveries ?? []);
    const newDisc = (state.discoveries ?? []).find((id) => !prevDisc.has(id));
    if (newDisc && rules.discoverySpecs[newDisc]) {
      const spec = rules.discoverySpecs[newDisc];
      window.FrontierAudio?.play('discovery');
      window.FrontierHaptics?.impact('medium');
      setHint(`✦ 发现生态连携「${spec.name}」：${spec.detail}`);
    }
    const seen = new Set(previous.journal.map(({ id }) => id));
    const added = state.journal.filter(({ id }) => !seen.has(id));
    const recent = added.filter(({ at }) => state.elapsedMs - at < 12000);
    const chopEv = recent.find(({ kind }) => kind === 'chop');
    const buildEv = recent.find(({ kind }) => kind === 'build' || kind === 'auto-build' || kind === 'auto-upgrade' || kind === 'shelter-upgrade' || kind === 'fire-light');
    if (chopEv) {
      window.FrontierAudio?.play('treeFall');
      window.FrontierHaptics?.impact('medium');
      engine?.effect('place', siteAt(chopEv.targetUid) ?? chopEv, 'warm');
    } else if (buildEv) {
      window.FrontierAudio?.play('buildComplete');
      window.FrontierHaptics?.impact('medium');
      engine?.effect('place', siteAt(buildEv.targetUid) ?? buildEv, 'warm');
    } else if (recent.some(({ kind }) => kind === 'mine' || kind === 'craft')) {
      window.FrontierAudio?.play('mine');
      window.FrontierHaptics?.impact('light');
    } else if (recent.some(({ kind }) => kind === 'patrol')) {
      window.FrontierAudio?.play('waterSplash');
    } else if (recent.some(({ kind }) => kind === 'forage' || kind === 'feed' || kind === 'tend')) {
      window.FrontierAudio?.play('forage');
    }
    const completionCopy = {
      build: [`${homeName()}搭好了`, '点领队查看科技和成长。'],
      'fire-light': ['营火点亮了', '火光照见一丛野果。'],
      'fire-tend': ['营火续上了', '添进一根新的木柴。'],
      'shelter-upgrade': [`${homeName()}扩建完成`, `住居现为 ${state.shelter?.level ?? 1} 级。`],
      'mist-survey': ['雾域已踏勘', '点岛上的雾域，或打开议事。'],
      'mist-work': ['雾域工程已完成', '点现场查看结果。'],
      'mist-joined': ['雾域已并入版图', '可以从开放的外沿继续扩地。'],
      birth: ['羊群添了一只幼崽', '养到 3 日就能剪毛挤奶。'],
      'old-death': ['一只老羊不在了', '草甸上安静了一会儿。'],
    };
    const completed = added.findLast(({ kind, at }) => completionCopy[kind] && state.elapsedMs - at < 12000);
    if (completed) {
      signalMoment(...completionCopy[completed.kind], 'success', siteAt(completed.targetUid) ?? completed, true);
      return;
    }
    if (dialog.open) return;
    if (state.friendships !== previous.friendships) {
      const knownFamilies = new Set(rules.familyProposals(previous).map(({ parents }) => parents.join(',')));
      if (rules.familyProposals(state).some(({ parents }) => !knownFamilies.has(parents.join(',')))) {
        signalMoment('家系有了新消息', '点议事看看能否接纳后辈。', 'start');
        return;
      }
    }
    const previousProposals = new Set(rules.assembleCouncil(previous).map(({ id }) => id));
    if (rules.assembleCouncil(state).some(({ id }) => !previousProposals.has(id))) {
      signalMoment('祭坛有事要议', '点议事决定今天的方针。', 'start');
      return;
    }
    // 满载提示按类别说：木材满了其实是「材料」满了，别让玩家以为石料还有地方。
    const blocked = Object.keys(capacity).filter((category) => !announcedFull.has(category)
      && carried[category] >= capacity[category]
      && added.some((entry) => entry.storageBlocked
        && Object.keys(entry.storageBlocked).some((id) => rules.itemCategory(id) === category)));
    if (blocked.length) {
      for (const category of blocked) announcedFull.add(category);
      signalMoment('库存已满', `${blocked.map((category) => categoryNames[category]).join('、')}暂缓入库。`, 'warn',
        warehouseSite() ?? state.shelter ?? state.leader);
    }
  }

  function logTime(at) {
    const day = Math.floor(at / dayMs) + 1;
    const minute = Math.floor((360 + at % dayMs * 1440 / dayMs) % 1440);
    const time = `${String(Math.floor(minute / 60)).padStart(2, '0')}:${String(minute % 60).padStart(2, '0')}`;
    return `第 ${day} 日 · ${time}`;
  }

  function renderActivity(clock) {
    activeJobs = rules.activity(state, clock.elapsedMs);
    engine?.setActivity({ jobs: activeJobs, elapsedMs: clock.elapsedMs, minute: clock.minute, weather: clock.weather.id });
    for (const badge of $('frontier-nodes').querySelectorAll('.frontier-activity')) {
      const uid = Number(badge.parentElement.dataset.actorUid);
      const job = activeJobs.find(({ actorUid }) => actorUid === uid);
      const label = job?.kind === 'feed' && job.targetId === 'pheasant' ? '撒谷' : workNames[job?.kind];
      badge.hidden = !label;
      if (label && badge.textContent !== label) badge.textContent = label;
    }
    frameBuildBubbles(clock);
    const journal = $('frontier-journal');
    const events = state.journal;
    journal.hidden = !events.length && !activeJobs.length;
    if (journal.hidden) journal.open = false;
    const latest = activeJobs[0];
    const caption = latest ? workLine(latest, true) : events.length ? journalLine(events.at(-1)) : '';
    const summary = $('frontier-journal-latest');
    if (summary.textContent !== caption) summary.textContent = caption;
    const key = JSON.stringify([events, activeJobs, state.names]);
    if (key === journalKey) return;
    journalKey = key;
    const log = [
      ...activeJobs.map((job) => ({ event: job, at: job.start, active: true })),
      ...events.slice(-16).reverse().map((event) => ({ event, at: event.at, active: false })),
    ];
    const rows = log.map(({ event, at, active }) => {
      const row = document.createElement('li');
      row.dataset.kind = event.kind;
      const time = document.createElement('time');
      time.textContent = logTime(at);
      const copy = document.createElement('span');
      copy.textContent = active ? workLine(event, true) : journalLine(event);
      row.append(time, copy);
      return row;
    });
    $('frontier-journal-list').replaceChildren(...rows);
  }

  function setHint(text = '', tone = '') {
    readout = text;
    hint.dataset.tone = tone;
    renderHint();
  }

  function renderHint() {
    if (showcaseMode) {
      hint.hidden = false;
      hint.textContent = readout || '默认镜头可观察蛙跳水、提灯巡岸和采果。';
      return;
    }
    hint.hidden = !state.clan;
    if (!state.clan) {
      hint.textContent = '';
      return;
    }
    const first = state.hand.find(({ free }) => free);
    hint.textContent = readout || (campMode && state.hand.some(({ id }) => id === 'campfire') && !chosenUid
      ? `拖下营火牌，或点${homeName()}试试原址升级。`
      : first && guide.hidden ? `把「${rules.cards[first.id].name}」拖到任一块空地` : '');
  }

  function renderStoryTutorial() {
    const root = $('frontier-story-tutorial');
    if (!root) return;
    const founderBtn = $('frontier-founder');
    const handEl = $('frontier-hand');
    const mapAltarEl = $('frontier-map-altar');
    const warehouseBtn = document.querySelector('#frontier-stock [data-action="storage"]');
    const holeEl = $('frontier-story-hole');
    const handPtrEl = $('frontier-story-hand');
    const dropRingEl = $('frontier-story-drop');
    const arcSvgEl = $('frontier-story-arc');
    const arcPathEl = $('frontier-story-arc-path');
    const dragBannerEl = $('frontier-story-drag-banner');
    const portraitEl = $('frontier-story-portrait');
    const actEl = $('frontier-story-act');
    const textEl = $('frontier-story-text');

    // 阶段迁移（幂等，由当前阶段 + 真实状态守卫）：
    //   创始人落岛 → 进入「清点仓库」；扩地牌落岛 → 教程结束。
    if (tutorialActive) {
      if (tutorialStep === 'place-card' && state.clan && state.leader && !state.hand.some((c) => c.free)) {
        tutorialStep = 'altar-dormant-wait';
        placeBreathUntil = performance.now() + 2500;
        if (!placeBreathTimer) {
          placeBreathTimer = window.setTimeout(() => {
            placeBreathTimer = 0;
            renderStoryTutorial();
          }, 2550);
        }
      }
      if (tutorialStep === 'altar-dormant-wait' && performance.now() >= placeBreathUntil) {
        tutorialStep = 'camera-view';
      }
      if (tutorialStep === 'place-land' && state.clan && !state.hand.some((c) => rules.cards[c.id]?.kind === 'land')) {
        tutorialActive = false;
        tutorialStep = '';
      }
    }

    // 显示步：对话框打开时收起浮层（对话框盖在浮层之上，改由行内标记引导），
    // 但 tutorialStep 保留为权威阶段，对话框关闭后据此恢复。
    let step = '';
    if (!previewMode && !dialog.open && tutorialActive) {
      if (!state.clan && !founderCandidates.length) step = 'discover-altar';
      else if (tutorialStep === 'place-card' && state.clan && state.hand.some((c) => c.free)) step = 'place-card';
      else if (tutorialStep === 'camera-view') step = 'camera-view';
      else if (tutorialStep === 'visit-warehouse') step = 'visit-warehouse';
      else if (tutorialStep === 'awaken-altar') step = 'awaken-altar';
      else if (tutorialStep === 'place-land') step = 'place-land';
    }
    tutorialStep = step || tutorialStep;

    if (!root.dataset.phaseBound) {
      root.dataset.phaseBound = 'true';
      root.addEventListener('click', (event) => {
        if (root.dataset.phase !== 'dialogue') return;
        event.preventDefault();
        event.stopPropagation();
        if (tutorialStep === 'camera-view') {
          tutorialStep = 'visit-warehouse';
          setGuide({ gesture: 3, relocated: true });
        } else {
          storyDialogueAckedStep = tutorialStep;
        }
        renderStoryTutorial();
      });
    }

    if (!step) {
      if (!tutorialActive) storyDialogueAckedStep = '';
      founderBtn?.removeAttribute('data-story-spotlight');
      mapAltarEl?.removeAttribute('data-story-spotlight');
      handEl?.removeAttribute('data-story-spotlight');
      warehouseBtn?.removeAttribute('data-story-spotlight');
      if (handEl) handEl.dataset.dragHint = 'false';
      root.hidden = true;
      delete root.dataset.step;
      delete root.dataset.phase;
      delete root.dataset.dragClear;
      delete root.dataset.softSpot;
      delete root.dataset.immersion;
      if (holeEl) holeEl.hidden = true;
      if (handPtrEl) handPtrEl.hidden = true;
      if (dropRingEl) dropRingEl.hidden = true;
      if (arcSvgEl) arcSvgEl.hidden = true;
      if (dragBannerEl) dragBannerEl.hidden = true;
      return;
    }

    const phase = step === storyDialogueAckedStep ? 'guide' : 'dialogue';
    const showGuide = phase === 'guide';

    founderBtn?.removeAttribute('data-story-spotlight');
    mapAltarEl?.toggleAttribute('data-story-spotlight', showGuide && (step === 'discover-altar' || step === 'awaken-altar'));
    handEl?.toggleAttribute('data-story-spotlight', showGuide && (step === 'place-card' || step === 'place-land'));
    warehouseBtn?.toggleAttribute('data-story-spotlight', showGuide && step === 'visit-warehouse');
    if (handEl) handEl.dataset.dragHint = (showGuide && (step === 'place-card' || step === 'place-land')) ? 'true' : 'false';

    root.hidden = false;
    root.dataset.step = step;
    root.dataset.phase = phase;
    root.dataset.immersion = 'true';
    const hasCompanion = Boolean(state.clan && leaders[state.clan]);
    if (hasCompanion) delete root.dataset.narrator;
    else root.dataset.narrator = 'ember';
    if (portraitEl) {
      if (hasCompanion) {
        portraitEl.src = `assets/guide-sprites/${state.clan}.webp?v=3`;
        portraitEl.alt = leaders[state.clan].name || '同行者';
      } else {
        portraitEl.removeAttribute('src');
        portraitEl.alt = '';
      }
    }
    const guideSpeaker = hasCompanion
      ? `${actorName(-1)} · ${rules.clans[state.clan].name}`
      : '岛心余烬';
    let target = null;
    if (step === 'discover-altar') {
      actEl.textContent = guideSpeaker;
      textEl.textContent = '这座石坛曾是云海里的引路灯塔，如今只剩最后一点余温。轻点它，重新点亮微光，为云海中的旅人指路。';
      target = mapAltarEl && !mapAltarEl.hidden ? mapAltarEl : null;
    } else if (step === 'place-card') {
      const freeCards = state.hand.filter((c) => c.free);
      const leaderCard = freeCards.find((c) => rules.cards[c.id]?.isLeaderCard);
      const firstCard = leaderCard || freeCards[0];
      const firstCardName = firstCard ? (rules.cards[firstCard.id]?.isLeaderCard ? leaders[state.clan]?.name : rules.cards[firstCard.id]?.name) : '生灵';
      actEl.textContent = guideSpeaker;
      textEl.textContent = leaderCard
        ? `多谢你点亮石坛！我是${firstCardName}，带着伴生生灵在云海寻了很久的落脚处。先把「${firstCardName}」拖到岛上空地安顿下来吧。`
        : `「${firstCardName}」认得这里的风，按住它，拖到岛上的空地上吧！`;
      target = handEl;
    } else if (step === 'camera-view') {
      actEl.textContent = guideSpeaker;
      textEl.textContent = '安顿好了！试着用单指或左键横拖旋转浮岛，再用双指或滚轮放大缩小，看看四周的风景吧。';
      target = null;
    } else if (step === 'visit-warehouse') {
      actEl.textContent = guideSpeaker;
      textEl.textContent = '石坛刚把我们引来，微光又暗下去了……等它聚起灵气就能再引路。先点开仓库看看现有物资吧。';
      target = warehouseBtn;
    } else if (step === 'awaken-altar') {
      actEl.textContent = guideSpeaker;
      textEl.textContent = '点开石坛，去「物资回收充能」里投入多余物资吧。';
      target = mapAltarEl && !mapAltarEl.hidden ? mapAltarEl : null;
    } else if (step === 'place-land') {
      actEl.textContent = guideSpeaker;
      textEl.textContent = '把扩地牌拖到岛边发亮的方格，看到亮起再松手。单指或左键横拖可旋转浮岛，双指或滚轮可放大缩小。';
      target = handEl;
    }

    const rect = showGuide && target && !target.hidden ? target.getBoundingClientRect() : null;
    const isPlaceCardGuide = showGuide && step === 'place-card';
    root.dataset.dragClear = (showGuide && (step === 'place-card' || step === 'place-land')) ? 'true' : 'false';
    root.dataset.softSpot = (showGuide && step === 'visit-warehouse') ? 'true' : 'false';

    if (holeEl && rect && rect.width > 0 && rect.height > 0) {
      const pad = 8;
      holeEl.hidden = false;
      holeEl.style.left = `${rect.left - pad}px`;
      holeEl.style.top = `${rect.top - pad}px`;
      holeEl.style.width = `${rect.width + pad * 2}px`;
      holeEl.style.height = `${rect.height + pad * 2}px`;
    } else if (holeEl) {
      holeEl.hidden = true;
    }

    let dropClient = null;
    if (isPlaceCardGuide) {
      const freeCards = state.hand.filter((c) => c.free);
      const firstCard = freeCards.find((c) => rules.cards[c.id]?.isLeaderCard) || freeCards[0];
      const candidates = [
        { x: 500, y: 315 },
        { x: 430, y: 335 },
        { x: 565, y: 295 },
        { x: 465, y: 255 },
        { x: 545, y: 365 },
        { x: 395, y: 290 },
      ];
      const validPt = firstCard
        ? candidates.find((pt) => rules.canPlace?.(state, firstCard.id, pt) !== false)
        : candidates[0];
      const projected = validPt && engine?.project ? engine.project(validPt, 0) : null;
      if (projected && projected.visible !== false) {
        dropClient = { x: projected.x, y: projected.y };
      } else {
        const sceneRect = scene?.getBoundingClientRect();
        if (sceneRect && sceneRect.width > 0) {
          dropClient = {
            x: sceneRect.left + sceneRect.width * 0.5,
            y: sceneRect.top + sceneRect.height * 0.48,
          };
        }
      }
    }

    if (dropRingEl && dropClient) {
      dropRingEl.hidden = false;
      dropRingEl.style.left = `${dropClient.x}px`;
      dropRingEl.style.top = `${dropClient.y}px`;
    } else if (dropRingEl) {
      dropRingEl.hidden = true;
    }

    if (dragBannerEl) {
      if (isPlaceCardGuide) {
        const freeCards = state.hand.filter((c) => c.free);
        const firstCard = freeCards.find((c) => rules.cards[c.id]?.isLeaderCard) || freeCards[0];
        const firstCardName = firstCard ? (rules.cards[firstCard.id]?.isLeaderCard ? leaders[state.clan]?.name : rules.cards[firstCard.id]?.name) : '生灵';
        dragBannerEl.hidden = false;
        dragBannerEl.textContent = `按住「${firstCardName}」拖到岛上亮起的空地`;
      } else {
        dragBannerEl.hidden = true;
      }
    }

    if (handPtrEl && rect && rect.width > 0 && rect.height > 0) {
      const sx = rect.left + rect.width * 0.5;
      const sy = rect.top + rect.height * 0.5;
      handPtrEl.hidden = false;
      handPtrEl.dataset.mode = (step === 'place-card' || step === 'place-land') ? 'drag' : 'tap';
      handPtrEl.style.left = `${sx}px`;
      handPtrEl.style.top = `${sy}px`;
      if (isPlaceCardGuide && dropClient) {
        handPtrEl.style.setProperty('--drag-dx', `${Math.round(dropClient.x - sx)}px`);
        handPtrEl.style.setProperty('--drag-dy', `${Math.round(dropClient.y - sy)}px`);
        if (arcSvgEl && arcPathEl) {
          arcSvgEl.hidden = false;
          arcSvgEl.removeAttribute('hidden');
          arcSvgEl.style.display = 'block';
          arcSvgEl.setAttribute('viewBox', `0 0 ${window.innerWidth} ${window.innerHeight}`);
          const cx = (sx + dropClient.x) * 0.5 - 32;
          const cy = (sy + dropClient.y) * 0.5;
          arcPathEl.setAttribute('d', `M ${Math.round(sx)} ${Math.round(sy - 10)} Q ${Math.round(cx)} ${Math.round(cy)} ${Math.round(dropClient.x)} ${Math.round(dropClient.y + 18)}`);
        }
      } else {
        handPtrEl.style.removeProperty('--drag-dx');
        handPtrEl.style.removeProperty('--drag-dy');
        if (arcSvgEl) {
          arcSvgEl.hidden = true;
          arcSvgEl.style.display = 'none';
        }
      }
    } else if (handPtrEl) {
      handPtrEl.hidden = true;
      if (arcSvgEl) {
        arcSvgEl.hidden = true;
        arcSvgEl.style.display = 'none';
      }
    }
  }

  function renderGuide(clock = rules.clock(state, Date.now())) {
    renderStoryTutorial();
    if (previewMode) return;
    const first = state.hand.find(({ free }) => free);
    const canJump = rules.canFastForward(state);
    let step = '';
    if (state.clan) {
      if (first) step = 'place';
      else if (state.draws === 0) step = rules.morningCouncil(state) && clock.day === 1 ? 'council' : canJump ? 'dawn' : clock.day >= 2 ? 'ritual' : '';
    }
    const content = {
      place: [first && `按住「${rules.cards[first.id].name}」，拖到岛上任一块空地。`],
      council: ['祭坛旁的晨议在等你。定下今天的方针。', '去晨议', 'ritual-council'],
      dawn: ['首夜交给岛民。去次日黎明，到祭坛领今日赐物。', '前往第 2 日', 'fast-forward'],
      ritual: ['雾散了。到祭坛领今日赐物，三选一。', '前往祈愿', 'ritual'],
    }[step];
    const hidden = !content || dialog.open;
    guide.hidden = hidden;
    guide.dataset.step = step;
    // 新手教程有几步：落脚 → 晨议 → 认岛。数字只用来告诉玩家「还有多久」，不锁操作。
    const stop = { place: '1 / 3', council: '2 / 3', dawn: '2 / 3', ritual: '2 / 3', orbit: '3 / 3', zoom: '3 / 3', relocate: '3 / 3' }[step] ?? '';
    guide.dataset.stop = stop;
    $('frontier-map-altar')?.toggleAttribute('data-guide-target', !hidden && step === 'ritual');
    if (!content) return;
    const [copy, label, action] = content;
    if (guideCopy.textContent !== copy) guideCopy.textContent = copy;
    guideCopy.dataset.stop = stop;
    guideAction.hidden = !action;
    if (action) {
      guideAction.dataset.action = action;
      if (guideAction.textContent !== label) guideAction.textContent = label;
    }
  }

  // 「新解锁」条：一次只讲一条，讲过的写进存档。它不是教程的唯一入口，
  // 而是把「这个系统为什么现在才出现」说清楚。
  let unlockTimer = 0;
  let unlockShownFor = '';
  function renderUnlocks() {
    if (tutorialActive && (tutorialStep === 'place-card' || tutorialStep === 'altar-dormant-wait')) return;
    if (previewMode) return;
    // 面板是模态的：底下的提示条让位，不跟面板里的按钮打架。
    const pending = dialog.open ? [] : rules.pendingUnlocks(state);
    if (!pending.length) {
      if (!unlockBar.hidden) unlockBar.hidden = true;
      unlockShownFor = '';
      clearTimeout(unlockTimer);
      return;
    }
    const track = pending[0];
    if (unlockShownFor !== track.id) {
      unlockShownFor = track.id;
      unlockBar.innerHTML = `<span class="frontier-unlock-kicker">新解锁${pending.length > 1 ? ` · 还有 ${pending.length - 1} 条` : ''}</span>`
        + `<b>${escapeHtml(track.name)}</b><p>${escapeHtml(track.hint)}</p>`
        + `<button type="button" data-action="ack-unlock" data-track="${escapeHtml(track.id)}">知道了</button>`;
      clearTimeout(unlockTimer);
      unlockTimer = setTimeout(() => ackUnlock(track.id), 9000);
    }
    unlockBar.hidden = false;
  }
  function ackUnlock(id) {
    clearTimeout(unlockTimer);
    unlockShownFor = '';
    unlockBar.hidden = true;
    void transact((current) => rules.ackUnlock(current, id));
  }

  function continentLeadFor(clock) {
    if (!state.clan) return { stage: '1 / 3 · 落脚', copy: '从三封来信里选一位同行者', action: 'continent-founder' };
    const first = state.hand.find(({ free }) => free);
    if (first) return { stage: '1 / 3 · 落脚', copy: `把「${rules.cards[first.id].name}」拖到岛上`, action: 'continent-hand' };
    if (rules.morningCouncil(state)) return { stage: '1 / 3 · 落脚', copy: '到祭坛晨议，定下今天的方针', action: 'ritual-council' };
    if (state.draws === 0 && rules.canFastForward(state)) return { stage: '2 / 3 · 找到雾域', copy: '去次日黎明，到祭坛领第一份赐物', action: 'fast-forward' };
    if (rules.canRitual(state) && !state.offer.length) {
      const copy = state.visits < 3
        ? `到祭坛祈愿；见过 ${3 - state.visits} 只上门生灵后打开雾域`
        : '到祭坛祈愿，领取今日发展补给';
      return { stage: '2 / 3 · 找到雾域', copy, action: 'ritual' };
    }
    const regions = rules.mistRegions(state);
    const unresolved = regions.find((region) => !region.expedition && !region.expeditionOutcome && !rules.expeditionAccess(state, region.uid));
    if (unresolved) return { stage: '3 / 3 · 改变大陆', copy: `踏勘「${mist[unresolved.id].name}」，决定它带来的通路或产出`, action: 'continent-mist', uid: unresolved.uid };
    const ready = regions.find((region) => rules.expeditionAccess(state, region.uid) && !region.expedition && !region.expeditionOutcome);
    if (ready) return { stage: '3 / 3 · 改变大陆', copy: `为「${mist[ready.id].name}」整队，带回新的通路与见闻`, action: 'continent-expedition', uid: ready.uid };
    const changed = regions.find((region) => region.expeditionOutcome?.victory || Object.values(region.expeditionOutcome?.remaining ?? {}).some(Boolean));
    if (changed) return { stage: '大陆已改变', copy: `查看「${mist[changed.id].name}」新开的通路、物资与后续线索`, action: 'continent-result', uid: changed.uid };
    return { stage: '静候来客', copy: '等下一只生灵上门，线索会自己找来', action: 'ritual-council' };
  }

  function renderContinentLead(clock) {
    const lead = continentLeadFor(clock);
    const hidden = previewMode || !lead || expeditionUid != null || dialog.open;
    continentLead.hidden = hidden;
    if (hidden) return;
    continentLead.dataset.action = lead.action;
    continentLead.dataset.uid = lead.uid == null ? '' : lead.uid;
    const text = JSON.stringify([lead.stage, lead.copy]);
    if (continentLead.dataset.content !== text) {
      continentLead.dataset.content = text;
      continentLead.innerHTML = `<span class="frontier-continent-kicker">大陆线索</span><b class="frontier-continent-step">${escapeHtml(lead.stage ?? '下一步')}</b><span class="frontier-continent-copy">${escapeHtml(lead.copy)}</span>`;
    }
  }

  function renderStory(clock = rules.clock(state, Date.now())) {
    const reveal = $('frontier-reveal');
    if (previewMode) return;
    const leader = leaders[state.clan];
    const name = actorName(-1);
    const first = state.hand.find(({ free }) => free);
    const line = !leader ? '' : first ? leaderSpeaking
      ? `「${rules.cards[first.id].name}」就在你手里。按住牌，拖到岛上再松手。` : leader.landing
      : state.draws === 0 && clock.day === 1 ? leaderSpeaking
        ? '岛上的动静都记在日志里。'
        : state.shelter ? `${homeName()}搭好了，今夜有个歇脚处。` : `我先去看看新来的伙伴，再找些木料搭${homeName()}。`
      : state.draws === 0 ? '雾里露出一条小路。点「祈愿」领今日赐物，岛上来了生灵就去议事看看。'
      : leaderSpeaking ? '有生灵自己找上门来，去议事里定夺。' : '';
    reveal.hidden = !line;
    if (!line) return;
    const key = JSON.stringify([state.clan, name, line]);
    if (reveal.dataset.key === key) return;
    reveal.dataset.key = key;
    reveal.dataset.clan = state.clan;
    reveal.innerHTML = `${portrait()}<b>${escapeHtml(name)} · ${rules.clans[state.clan].name}</b><small>${line}</small>`;
  }

  function speakLeader() {
    leaderSpeaking = true;
    if (hint.dataset.tone === 'error') setHint();
    clearTimeout(leaderTimer);
    renderStory();
    leaderTimer = setTimeout(() => {
      leaderSpeaking = false;
      renderStory();
    }, 5500);
  }

  function updateStage() {
    document.body.dataset.frontierStage = introActive ? 'intro' : !state.clan
      ? dialog.open && dialog.dataset.mode === 'founders' ? 'choice' : 'arrival'
      : state.hand.some(({ free }) => free) ? 'place' : 'play';
    if (tutorialActive) document.body.dataset.tutorial = tutorialStep || 'on';
    else delete document.body.dataset.tutorial;
    $('frontier-founder').hidden = introActive || Boolean(state.clan) || tutorialActive;
    $('frontier-intro').hidden = !introActive;
    if (state.clan) {
      clearTimeout(wakeTimer);
      const eyelids = $('frontier-eyelids');
      if (eyelids) {
        eyelids.classList.remove('is-waking');
        eyelids.hidden = true;
      }
    }
  }

  function render() {
    const clock = rules.clock(state, Date.now());
    if (state.clan && dialog.open && dialog.dataset.mode === 'founders') dialog.close();
    if (!state.offer.length && !founderCandidates.length && dialog.open && ['offer', 'pack'].includes(dialog.dataset.mode)) dialog.close();
    // 首抽包被关掉却没选同行者：清空候选，回到「发现祭坛」让玩家重开。
    if (!dialog.open && founderCandidates.length && !state.clan) {
      founderCandidates = [];
      if (tutorialActive) tutorialStep = 'discover-altar';
    }
    updateStage();
    renderIndexes();
    renderAgenda();
    $('frontier-creature-tools').hidden = !showcaseMode;
    $('frontier-codex').hidden = !rules.unlockOpen(state, 'codex');
    const handKey = JSON.stringify([state.hand, chosenUid]);
    if (hand.dataset.key !== handKey) {
      hand.dataset.key = handKey;
      hand.innerHTML = state.hand.map((entry, index) => cardMarkup(entry,
        `data-action="card" data-uid="${entry.uid}" data-drag-card="${index}" aria-pressed="${entry.uid === chosenUid}"`)).join('');
    }
    const dock = hand.closest('.frontier-dock');
    const handBar = $('frontier-hand-bar');
    const handCountEl = $('frontier-hand-count');
    const handToggleBtn = $('frontier-hand-toggle');
    const tutForceExpand = tutorialActive && (tutorialStep === 'place-card' || tutorialStep === 'place-land');
    const effectiveCollapsed = !tutForceExpand && handCollapsed && state.hand.length > 0;
    if (handBar) handBar.hidden = state.hand.length === 0;
    if (handCountEl) handCountEl.textContent = `准备卡槽 · ${state.hand.length} 张`;
    if (handToggleBtn) {
      handToggleBtn.textContent = effectiveCollapsed ? '展开 ▲' : '收起 ⌄';
      handToggleBtn.setAttribute('aria-expanded', String(!effectiveCollapsed));
    }
    if (dock) {
      if (effectiveCollapsed) dock.dataset.handCollapsed = 'true';
      else delete dock.dataset.handCollapsed;
    }
    const roles = Object.entries(state.residentsGrowth).filter(([, growth]) => growth.career).map(([uid, growth]) => [uid, growth.career]);
    const lands = state.lands.map(({ expedition: run, ...land }) => [land, run?.party.map(({ uid }) => uid)]);
    // 教程阶段会改变 3D 场景（祭坛显隐、光环是否点亮），必须纳入 sceneKey；
    // 否则 render 判定「场景没变」就跳过 syncScene，建族前祭坛永远同步不到引擎。
    const key = JSON.stringify([state.clan, state.nodes, lands, state.leader, state.shelter, state.names, roles, Math.floor(state.elapsedMs / dayMs), state.creatureNodes, tutorialActive, tutorialStep]);
    if (key !== sceneKey) {
      sceneKey = key;
      const nodes = state.nodes.filter(({ uid }) => !dispatched(uid)).map((node) => {
        const card = rules.cards[node.id];
        const name = `${cardName(node.id, node.variant ?? 'human')}${card.kind === 'building' && node.id !== 'campfire' ? ` · ${node.level}级` : ''}`;
        if (card.kind === 'person') {
          const personName = escapeHtml(actorLabel(node.uid));
          const illustration = featuredCreatures.has(node.id) ? paintedArt(node.id, 'frontier-clan-art') : portrait();
          return `<button type="button" class="frontier-node frontier-leader" data-action="node" data-drag-node="${node.uid}" data-actor-uid="${node.uid}" data-clan="${card.clan}" aria-label="${personName}">${illustration}<span class="frontier-leader-name">${personName}</span><small class="frontier-activity" hidden></small></button>`;
        }
        const illustration = illustrated.has(node.id) ? paintedArt(node.id) : art(node.id);
        return `<button type="button" class="frontier-node" data-action="node" data-drag-node="${node.uid}" aria-label="${name}" title="${name}">${illustration}</button>`;
      }).join('');
      const leader = leaders[state.clan];
      const leaderName = escapeHtml(actorLabel(-1));
      $('frontier-nodes').innerHTML = nodes + (leader && state.leader && !dispatched(-1)
        ? `<button type="button" class="frontier-node frontier-leader" data-action="leader" data-drag-node="-1" data-actor-uid="-1" data-clan="${state.clan}" aria-label="和${leaderName}说话">${portrait()}<span class="frontier-leader-name">${leaderName}</span><small class="frontier-activity" hidden></small></button>` : '')
        + (state.shelter ? `<button type="button" class="frontier-node frontier-shelter" data-action="shelter" data-drag-node="-2" aria-label="${homeName()} · ${state.shelter.level ?? 1}级">${paintedArt('workshop')}</button>` : '');
      renderMistSites();
      syncScene();
    }
    drawClock(clock);
    renderActivity(clock);
    renderCouncil();
    renderGuide(clock);
    renderUnlocks();
    renderContinentLead(clock);
    renderShore();
    renderHint();
    renderStory(clock);
    refreshCampDetails();
    if (dialog.open && dialog.dataset.mode === 'tech') refreshTechDetails();
    if (dialog.open && dialog.dataset.mode === 'growth') refreshGrowthDetails();
    if (dialog.open && dialog.dataset.mode === 'mist') refreshMistDetails();
    if (dialog.open && dialog.dataset.mode === 'expedition-formation') refreshFormation();
    if (dialog.open && dialog.dataset.mode === 'expedition-result') refreshExpeditionResult();
    if (expeditionUid != null) renderExpedition();
  }

  function dropAt(screen, id) {
    const expanding = rules.cards[id]?.kind === 'land';
    if (engine) return engine.pick(screen, expanding ? 'square' : false);
    const rect = $('frontier-map').getBoundingClientRect();
    const limits = expanding ? board.getBoundingClientRect() : rect;
    if (screen.x < limits.left || screen.x > limits.right || screen.y < limits.top || screen.y > limits.bottom) {
      return { point: null, issue: '把牌拖到岛面。' };
    }
    const point = orbit.toWorld(screen, fallbackCamera, rect);
    const land = island.contains(patches, point);
    return land || expanding ? { point, issue: '' } : { point: null, issue: '把牌拖到岛面。' };
  }

  let placementPreView = null;
  function enterPlacementView(entry) {
    if (!entry || !engine?.fitPoints) return;
    const kind = rules.cards[entry.id]?.kind;
    if (!kind) return;
    const cur = getView();
    if (!placementPreView) placementPreView = { zoom: cur.zoom ?? 1, pitch: cur.pitch ?? 0.66, pan: cur.pan ? { ...cur.pan } : { x: 0, z: 0 } };
    const isLand = kind === 'land';
    const pts = isLand ? [...patches, ...rules.landHints(state, entry.id)] : patches;
    const fit = engine.fitPoints(pts, isLand ? { maxZoom: 0.78, minPitch: 0.72, pad: 1.36 } : { maxZoom: 0.85, minPitch: 0.66, pad: 1.30 });
    if (!fit) return;
    // 只要当前视角不是远景（比目标全岛远景更近），就自动平滑缩放成远景视角
    if ((cur.zoom ?? 1) > fit.zoom + 0.03) {
      engine.setView(fit, { animate: true, durationMs: 280 });
    }
  }
  function exitPlacementView(placedPoint = null) {
    const pre = placementPreView;
    placementPreView = null;
    if (!pre || !engine?.setView) return;
    if (placedPoint && engine.worldPanFor) {
      const targetPan = engine.worldPanFor(placedPoint);
      const focusZoom = Math.min(1.16, Math.max(0.86, pre.zoom ?? 1));
      engine.setView({
        zoom: focusZoom,
        pitch: pre.pitch ?? 0.66,
        pan: targetPan ?? pre.pan,
      }, { animate: true, durationMs: 340 });
      return;
    }
    engine.setView(pre, { animate: true, durationMs: 260 });
  }

  function startDrag(source, origin) {
    if (dialog.open) return false;
    const node = source.kind === 'node' ? siteAt(Number(source.uid)) : null;
    const entry = node ?? state.hand[source.index];
    if (!entry) return false;
    if (hint.dataset.tone === 'error') setHint();
    const world = node && (engine?.getPose(node.uid) ?? node);
    const ground = world && (engine?.project(world) ?? orbit.toClient(world, fallbackCamera, $('frontier-map').getBoundingClientRect()));
    const expanding = rules.cards[entry.id]?.kind === 'land';
    dragging = {
      ...source, uid: entry.uid, id: entry.id, seed: state.seed,
      clan: node?.clan, level: node?.level, modelKind: node?.kind,
      variant: entry.id === 'granary' ? (node ? node.variant ?? 'human' : state.clan) : undefined,
      offset: ground ? { x: ground.x - origin.x, y: ground.y - origin.y } : { x: 0, y: 0 },
      lastX: origin.x,
    };
    if (source.kind === 'card') enterPlacementView(entry);
    window.FrontierAudio?.play('cardPickup');
    window.FrontierHaptics?.impact('light');
    document.body.classList.add('frontier-dragging');
    if (source.kind === 'card' && entry.free) setHint(`正在放置「${rules.cards[entry.id].name}」：拖到亮起的位置后松手。`);
    if (node) syncScene();
    renderShore();
    return true;
  }

  function dropPreview(source, client) {
    const expanding = rules.cards[source.id]?.kind === 'land';
    const liftY = expanding && dragging && (source.offset.y !== 0 || window.matchMedia?.('(pointer: coarse)').matches) ? 32 : 0;
    const screen = { x: client.x + source.offset.x, y: client.y + source.offset.y - liftY };
    const hit = dropAt(screen, source.id);
    const point = expanding && hit.point ? rules.snapLand(state, source.id, hit.point) ?? hit.point : hit.point;
    const issue = hit.issue || rules.checkPlacement(state, source.kind === 'card' ? source.uid : null, point,
      source.kind === 'node' ? source.uid : undefined);
    return { screen, point, issue, expanding };
  }

  const SINGLE_CREATURE_SPRITES = new Set(['beaver', 'bee', 'beetle', 'owl']);
  const CREATURE_GHOST_SCALE = {
    deer: 1, ibex: 0.92, fox: 0.84, egret: 0.88, pheasant: 0.78, marten: 0.78,
    beaver: 0.88, owl: 0.84, bee: 0.72, frog: 0.7, hedgehog: 0.7, beetle: 0.7,
  };

  function ghostSpriteSpec(source) {
    const id = source?.id;
    if (!id) return null;
    const card = rules.cards[id];
    if (card?.kind === 'land') return null;
    if (rules.species?.[id] || card?.kind === 'animal') {
      return { url: `assets/iso/creatures/${id}.png`, sheet: !SINGLE_CREATURE_SPRITES.has(id), scale: CREATURE_GHOST_SCALE[id] || 0.85 };
    }
    if (id === 'berry') return { url: 'assets/iso/plants/berry_ripe.png', sheet: false, scale: 0.95 };
    if (id === 'sapling' || id === 'grove') return { url: 'assets/iso/plants/sapling.png', sheet: false, scale: 0.95 };
    if (id === 'campfire') return { url: 'assets/iso/buildings/campfire_unlit.png', sheet: false, scale: 0.95 };
    if (id === 'granary') return { url: 'assets/iso/buildings/granary_1.png', sheet: false, scale: 1 };
    if (id === 'workshop') return { url: 'assets/iso/buildings/workshop_1.png', sheet: false, scale: 1 };
    if (id === 'shelter') return { url: 'assets/iso/buildings/shelter_1.png', sheet: false, scale: 1 };
    if (card?.kind === 'person' || source.kind === 'node') {
      const clan = source.clan || card?.clan;
      if (clan) {
        const url = window.FrontierPuppet
          ? window.FrontierPuppet.buildPuppetDataUrl({
            race: clan,
            stage: 'adult',
            appearance: source.uid != null && rules.residentGrowth(state, source.uid) ? rules.residentAppearance(state, source.uid) : null,
            uid: source.uid ?? -1,
            seed: state?.seed ?? 1,
            outline: true,
          })
          : `assets/iso/leaders/${clan}.png`;
        return { url, sheet: false, scale: 1 };
      }
      return { url: 'assets/iso/people/adult_resident.png', sheet: false, scale: 0.9 };
    }
    return null;
  }

  const PREVIEW_3D_IDS = new Set(['sapling', 'berry', 'grove', 'campfire', 'granary', 'workshop', 'shelter']);
  const LAND_SPAN2_IDS = new Set(['shoal', 'terrace', 'meadowland', 'ruinland']);

  function moveDrag(client) {
    if (!dragging) return;
    const { screen, point, issue, expanding } = dropPreview(dragging, client);
    const span = LAND_SPAN2_IDS.has(dragging.id) ? 2 : 1;
    const preview3d = point && expanding
      ? { ...point, id: dragging.id, rx: (island.cellWidth * span) / 2, ry: (island.cellDepth * span) / 2, expanding: true, issue }
      : (point && PREVIEW_3D_IDS.has(dragging.id)
        ? { ...point, id: dragging.id, clan: dragging.clan, level: dragging.level, kind: dragging.modelKind, variant: dragging.variant, issue }
        : null);
    engine?.preview(preview3d);
    const snapped = Boolean(expanding && point && !issue);
    for (const slot of shoreGuides.children) {
      const active = snapped && point.x === Number(slot.dataset.x) && point.y === Number(slot.dataset.y);
      slot.dataset.active = String(active);
      slot.dataset.dim = String(snapped && !active);
    }
    ghost.hidden = Boolean(preview3d);
    const snapPos = snapped && engine ? engine.project(point, 0) : null;
    if (snapped) window.FrontierAudio?.play('cardHoverSnap');
    const dx = client.x - (dragging.lastX ?? client.x);
    dragging.lastX = client.x;
    const tiltDeg = Math.max(-10, Math.min(10, dx * 0.45));
    ghost.style.setProperty('--frontier-ghost-tilt', `${tiltDeg.toFixed(1)}deg`);
    ghost.style.setProperty('--frontier-ghost-x', `${snapPos && snapPos.visible !== false ? snapPos.x : screen.x}px`);
    ghost.style.setProperty('--frontier-ghost-y', `${snapPos && snapPos.visible !== false ? snapPos.y - 24 : screen.y}px`);
    ghost.dataset.valid = String(!issue);
    ghost.dataset.tone = issue ? 'error' : 'ready';
    const spriteEl = ghost.querySelector('.frontier-ghost-sprite');
    const landEl = ghost.querySelector('.frontier-ghost-land');
    const spriteSpec = !expanding ? ghostSpriteSpec(dragging) : null;
    if (spriteEl && spriteSpec) {
      ghost.dataset.hasSprite = 'true';
      spriteEl.hidden = false;
      spriteEl.classList.toggle('is-sheet', spriteSpec.sheet);
      spriteEl.classList.toggle('is-single', !spriteSpec.sheet);
      spriteEl.style.backgroundImage = `url("${spriteSpec.url}")`;
      const sizePx = Math.round(72 * (spriteSpec.scale ?? 1));
      spriteEl.style.width = `${sizePx}px`;
      spriteEl.style.height = `${sizePx}px`;
    } else if (spriteEl) {
      delete ghost.dataset.hasSprite;
      spriteEl.hidden = true;
      spriteEl.style.backgroundImage = '';
    }
    const theme = expanding ? landDragTheme(dragging.id) : null;
    if (landEl && expanding && !snapped) {
      ghost.dataset.hasLand = 'true';
      delete ghost.dataset.hasLandSnap;
      landEl.hidden = false;
      landEl.style.setProperty('--land-ghost-top', theme.top);
    } else if (landEl) {
      delete ghost.dataset.hasLand;
      landEl.hidden = true;
      if (snapped) ghost.dataset.hasLandSnap = 'true';
      else delete ghost.dataset.hasLandSnap;
    }
    const name = rules.cards[dragging.id]?.isLeaderCard
      ? (leaders[rules.cards[dragging.id].clan]?.name ?? '同行者')
      : (rules.cards[dragging.id]?.name ?? '这张牌');
    const synergyMap = {
      fox: ['pheasant', 'hedgehog'], marten: ['berry', 'granary'], deer: ['sapling'],
      pheasant: ['berry'], hedgehog: ['sapling', 'berry'], egret: ['frog', 'beaver'], frog: ['egret', 'beaver'],
      beaver: ['egret', 'frog', 'shelter'], bee: ['berry', 'sapling'],
      beetle: ['hedgehog', 'sapling', 'berry'], owl: ['marten', 'hedgehog', 'sapling'],
      berry: ['marten', 'pheasant', 'bee'], sapling: ['deer', 'hedgehog', 'bee', 'owl'],
    };
    const targets = synergyMap[dragging.id] ?? [];
    const matchNode = !issue && point && !expanding && targets.length
      ? [...state.nodes, ...(state.creatureNodes ?? [])].find((n) => targets.includes(n.id))
      : null;
    ghost.querySelector('.frontier-ghost-label').textContent = expanding
      ? (snapped ? `松手拼接「${name}」· ${theme.yield}` : (issue && !/空|边|岛/.test(issue) ? issue : `拖到岛边空框拼接「${name}」`))
      : (issue || (matchNode
        ? `松手放置「${name}」 · ✦ 契合「${rules.cards[matchNode.id]?.name ?? matchNode.id}」`
        : `松手放置「${name}」`));
  }

  function clearDrag(willPlace = false) {
    dragging = null;
    if (!willPlace) exitPlacementView(null);
    ghost.hidden = true;
    ghost.removeAttribute('data-tone');
    ghost.removeAttribute('data-has-land');
    ghost.removeAttribute('data-has-land-snap');
    const landEl = ghost.querySelector('.frontier-ghost-land');
    if (landEl) landEl.hidden = true;
    document.body.classList.remove('frontier-dragging');
    engine?.preview(null);
    syncScene();
    renderShore();
    for (const slot of shoreGuides.children) {
      slot.removeAttribute('data-active');
      slot.removeAttribute('data-dim');
    }
  }

  async function place(source, { point, issue }) {
    if (issue || !point) {
      exitPlacementView(null);
      window.FrontierAudio?.play('cardCancel');
      setHint(issue || '找一处岛面空地。', 'error');
      return;
    }
    const changed = await transact((current) => {
      if (source.seed !== current.seed) return null;
      return source.kind === 'node'
        ? rules.move(current, source.uid, point)
        : rules.place(current, source.uid, point, { variant: selectedBuildVariant });
    });
    if (changed && rules.cards[source.id]?.isLeaderCard) arrivalUntil = performance.now() + 1800;
    if (!changed) {
      exitPlacementView(null);
      setHint('手牌或物资有变化，再试一次。', 'error');
      return;
    }
    chosenUid = null;
    selectedBuildVariant = null;
    if (source.kind === 'card') exitPlacementView(point);
    if (source.kind === 'node') setGuide({ relocated: true });
    render();
    const name = source.uid === -1 ? actorName(-1) : source.uid === -2 ? homeName() : cardName(source.id, source.variant);
    engine?.effect('place', point);
    if (source.kind === 'node') {
      setHint(`${name}已移动`, 'ok');
      return;
    }
    const card = rules.cards[source.id];
    window.FrontierAudio?.play(card?.kind === 'land' ? 'buildComplete' : 'cardPlace');
    window.FrontierHaptics?.impact(card?.kind === 'land' ? 'heavy' : 'medium');
    if (source.id === 'granary') signalMoment(`${name}已建成`, '三类物资容量已扩大。', 'success', point, true);
    else if (source.id === 'campfire') signalMoment('营火开始搭建', '岛民会过来围石、架木。', 'start', point, true);
    else if (mist[source.id]) signalMoment('雾域接上了', '岛民将到近岸踏勘。', 'start', point, true);
    else if (card.kind === 'land') signalMoment('浮岛扩大了', '岛岸接上了一块新地。', 'success', point, true);
    else if (source.uid === 1) signalMoment('首张牌已上岛', `${name}在这里安顿下来了。`, 'success', point, true);
    else {
      setHint(`${name}已落地`, 'ok');
      return;
    }
    setHint();
  }

  function finishDrag(client) {
    if (!dragging) return;
    const source = dragging;
    const drop = dropPreview(source, client);
    const canPlace = Boolean(drop.point && !drop.issue);
    clearDrag(canPlace);
    void place(source, drop);
  }

  const menuDrawer = $('frontier-menu-drawer');
  const menuBackdrop = $('frontier-menu-backdrop');
  const menuBtn = $('frontier-menu');
  let menuSwipeStartX = null;

  function renderMenuDrawer() {
    const head = $('frontier-drawer-head');
    const list = $('frontier-drawer-list');
    const help = $('frontier-drawer-help');
    if (!head || !list) return;
    if (help) help.hidden = true;
    const dayNow = Math.floor(state.elapsedMs / dayMs) + 1;
    const clanInfo = state.clan ? rules.clans[state.clan] : null;
    const leaderName = state.clan ? actorName(-1) : '未定同行者';
    head.innerHTML = `
      <div class="frontier-drawer-avatar">${state.clan ? `<img src="assets/iso/leaders/${state.clan}.png?v=6" alt="">` : '🏝️'}</div>
      <h2 class="frontier-drawer-title">${escapeHtml(state.clan ? `${leaderName}的浮岛` : '这座浮岛')}</h2>
      <p class="frontier-drawer-sub">${clanInfo ? `${escapeHtml(clanInfo.name)} · 第 ${dayNow} 日` : `第 ${dayNow} 日`}</p>
    `;
    const rows = [
      ...(state.clan ? [
        { action: 'tech', icon: '🌿', label: '族群科技' },
        { action: 'codex', icon: '📖', label: '生灵图鉴' },
      ] : []),
      { action: 'journal', icon: '📜', label: '岛上见闻' },
      { action: 'toggle-menu-help', icon: '❓', label: '浮岛操作指南' },
      { action: campMode ? 'camp-replay' : 'reset-ask', icon: '🔄', label: campMode ? '重看营地' : '另开一座岛' },
    ];
    list.innerHTML = rows.map((r) => `
      <button type="button" class="frontier-drawer-item" role="menuitem" data-action="${r.action}">
        <span class="frontier-drawer-icon" aria-hidden="true">${r.icon}</span>
        <span>${r.label}</span>
      </button>
    `).join('');
  }

  function openMenuDrawer() {
    if (!menuDrawer || !menuBackdrop) return;
    renderMenuDrawer();
    menuDrawer.hidden = false;
    menuBackdrop.hidden = false;
    menuBtn?.setAttribute('aria-expanded', 'true');
    requestAnimationFrame(() => {
      menuDrawer.classList.add('is-open');
      menuBackdrop.classList.add('is-open');
    });
  }

  function closeMenuDrawer(immediate = false) {
    if (!menuDrawer || !menuBackdrop || menuDrawer.hidden) return;
    menuBtn?.setAttribute('aria-expanded', 'false');
    menuDrawer.classList.remove('is-open');
    menuBackdrop.classList.remove('is-open');
    if (immediate) {
      menuDrawer.hidden = true;
      menuBackdrop.hidden = true;
      return;
    }
    setTimeout(() => {
      if (!menuDrawer.classList.contains('is-open')) {
        menuDrawer.hidden = true;
        menuBackdrop.hidden = true;
      }
    }, 300);
  }

  function toggleMenuDrawer() {
    if (menuDrawer?.classList.contains('is-open')) closeMenuDrawer();
    else openMenuDrawer();
  }

  menuBackdrop?.addEventListener('click', () => closeMenuDrawer());
  menuDrawer?.addEventListener('pointerdown', (e) => { menuSwipeStartX = e.clientX; });
  menuDrawer?.addEventListener('pointerup', (e) => {
    if (menuSwipeStartX !== null && e.clientX - menuSwipeStartX > 48) closeMenuDrawer();
    menuSwipeStartX = null;
  });
  menuDrawer?.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-action]');
    if (!btn) return;
    const act = btn.dataset.action;
    if (act === 'toggle-menu-help' || act === 'close-menu') return;
    closeMenuDrawer(true);
  });

  function showDialog(title, body, mode = '') {
    closeMenuDrawer(true);
    packView?.destroy();
    packView = null;
    founderStage?.dispose();
    founderStage = null;
    $('frontier-dialog-title').textContent = title;
    $('frontier-dialog-body').innerHTML = body;
    dialog.dataset.mode = mode;
    if (!dialog.open) {
      dialog.showModal();
      window.FrontierAudio?.play(mode === 'pack' || mode === 'altar-gacha' ? 'altarPray' : 'dialogOpen');
    }
    updateStage();
    renderGuide();
  }

  function showOffer(openPack = false) {
    if (!state.offer.length) return;
    // 教程「召唤拿土地卡」：高亮 offer 里的土地卡。
    const tutPickLand = tutorialActive && tutorialStep === 'pick-land';
    const tutLandId = tutPickLand ? state.offer.find((id) => rules.cards[id]?.kind === 'land') : null;
    const rec = tutPickLand ? null : rules.recommendOffer(state, state.offer);
    const cards = state.offer.map((id) => cardMarkup({ id },
      `data-action="take" data-id="${id}"${tutLandId === id ? ' data-tut-land="true"' : ''}${rec?.id === id ? ` data-recommended="true" data-recommend-reason="${escapeHtml(rec.reason)}"` : ''}`, 'f')).join('');
    if (openPack) moments.clear();
    if (!openPack || reducedMotion.matches) {
      const recBanner = rec ? `<p class="frontier-offer-rec-banner">✦ 造物契合「${escapeHtml(rules.cards[rec.id]?.name ?? rec.id)}」：${escapeHtml(rec.reason)}</p>` : '';
      showDialog(openPack ? '旅人归来 · 留下一张' : '留下其中一张', `${recBanner}<div class="frontier-offer">${cards}</div>`, 'offer');
      return;
    }
    showDialog(tutPickLand ? '召唤来了 · 三选一' : '今日赐物 · 三选一', '', 'pack');
    packView = window.FrontierPack.mount({
      body: $('frontier-dialog-body'), cards,
      items: state.offer.map((id) => ({
        ...modelCard(id),
        tutLand: tutLandId === id,
        recommended: rec?.id === id,
        recommendReason: rec?.id === id ? rec.reason : '',
        tags: rules.cardTags(id),
      })),
      onReveal() { $('frontier-dialog-title').textContent = tutPickLand ? '选这块土地，把岛扩大' : '留下其中一张'; },
    });
  }

  // 祭坛首抽：三选一同行者。复用 FrontierPack 动画，但卡面是创始人（不写进 state.offer）。
  function founderCardMarkup(clan) {
    const leader = leaders[clan];
    const clanSpec = rules.clans[clan];
    const name = leader?.name ?? clanSpec.name;
    return `<button type="button" class="frontier-card frontier-card-f frontier-founder-card"
      data-action="take-founder" data-clan="${escapeHtml(clan)}" data-card-kind="person"
      aria-label="${escapeHtml(name)}，${escapeHtml(clanSpec.name)}">
      ${cardFace(clan)}
      <span class="frontier-card-f-veil" aria-hidden="true"></span>
      <span class="frontier-card-f-nameveil" aria-hidden="true"></span>
      <span class="frontier-card-f-kind">同行者</span>
      <b class="frontier-card-f-name" style="--len:${name.length}">${escapeHtml(name)}</b>
      <span class="frontier-card-f-info">
        <span class="frontier-card-f-desc">${escapeHtml(clanSpec.description)}</span>
        <span class="frontier-card-f-cost">免</span>
      </span></button>`;
  }

  function founderModelCard(clan) {
    const clanSpec = rules.clans[clan];
    const note = clanSpec.description ?? '';
    return {
      id: clan,
      name: leaders[clan]?.name ?? clanSpec.name,
      type: frameByKind.person,
      desc: clipDesc(note),
      note,
      kindLabel: '同行者',
      cost: '',
      art: cardArtUrl(clan),
    };
  }

  function openFounderPack() {
    const offer = rules.founderOffer(state);
    if (!offer.length) return;
    founderCandidates = offer;
    const cards = offer.map(founderCardMarkup).join('');
    engine?.effect('ritual', { x: 365, y: 265 }, 'warm');
    showDialog('孤岛的召唤', '', 'pack');
    packView = window.FrontierPack.mount({
      body: $('frontier-dialog-body'), cards, items: offer.map(founderModelCard),
      onReveal() { $('frontier-dialog-title').textContent = '选一位同行者，一起落脚'; },
    });
    tutorialStep = 'first-draw';
    updateStage();
  }

  function showAltar() {
    if (state.offer.length) { showOffer(); return; }
    const broken = (state.altarSummons ?? 0) === 0;
    const cost = rules.altarOfferingCost(state);
    const energy = state.altarEnergy ?? 0;
    const used = rules.altarDailyUsed(state);
    const cap = rules.altarDailyCap;
    const capped = !broken && used >= cap;
    const canDaily = rules.canRitual(state);
    const tutOffer = tutorialActive && (tutorialStep === 'visit-warehouse' || tutorialStep === 'awaken-altar');
    const chargePct = Math.min(100, Math.round((energy / cost) * 100));
    const statusText = canDaily
      ? '今日免费赐物已就绪 · 直接开启不消耗献祭次数'
      : broken
        ? '破败石坛尚未苏醒 · 回收 1 份物资即可唤醒召唤'
        : capped
          ? `今日献祭已圆满（${used}/${cap}）· 明日 0 点重置`
          : `今日第 ${used + 1}/${cap} 次献祭 · 共鸣充能 ${energy} / ${cost}`;
    const primaryBtn = canDaily
      ? `<button type="button" class="frontier-primary frontier-gacha-draw" data-action="ritual-draw">开启今日赐物（免费）</button>`
      : capped
        ? `<button type="button" class="frontier-primary frontier-gacha-recycle" disabled>今日献祭已满（${used}/${cap}）</button>`
        : `<button type="button" class="frontier-primary frontier-gacha-recycle${tutOffer ? ' is-tut-target' : ''}" data-action="open-recycle-warehouse"${tutOffer ? ' data-tut-offer="true"' : ''}>${broken ? '回收 1 份物资唤醒石坛' : `献祭充能召唤（今日 ${used}/${cap}）`}</button>`;
    const gachaMarkup = `<section class="frontier-gacha-stage">
      <div class="frontier-gacha-scroll${canDaily ? ' is-ready' : ''}">
        <img src="assets/pack/scroll-pack.webp?v=1" alt="小小旷野 · 和纸秘卷">
      </div>
      <p class="frontier-gacha-status">${statusText}</p>
      <div class="frontier-gacha-meter" aria-label="石坛充能进度">
        <span style="width:${chargePct}%"></span>
        <b>${capped ? `今日已满 ${used}/${cap}` : `充能 ${energy} / ${cost}`}</b>
      </div>
      <div class="frontier-gacha-actions">${primaryBtn}</div>
    </section>`;
    showDialog(broken ? '破败石坛 · 祈愿台' : '古老石坛 · 祈愿台', gachaMarkup, 'altar-gacha');
  }

  function showRecycleWarehouse(preselectId = '') {
    if (preselectId && rules.itemCount(state, preselectId) > 0 && !recycleSelection[preselectId]) {
      recycleSelection[preselectId] = 1;
    }
    const broken = (state.altarSummons ?? 0) === 0;
    const used = rules.altarDailyUsed(state);
    const cap = rules.altarDailyCap;
    const capped = !broken && used >= cap;
    const cost = rules.altarOfferingCost(state);
    const energy = state.altarEnergy ?? 0;
    const owned = rules.itemIds.filter((id) => rules.itemCount(state, id) > 0);
    Object.keys(recycleSelection).forEach((id) => {
      const max = rules.itemCount(state, id);
      if (max <= 0) delete recycleSelection[id];
      else if (recycleSelection[id] > max) recycleSelection[id] = max;
    });
    const selectedEntries = Object.entries(recycleSelection).filter(([, count]) => count > 0);
    const selectedTotal = selectedEntries.reduce((sum, [, count]) => sum + count, 0);
    const projectedEnergy = energy + selectedTotal;
    const willSummon = projectedEnergy >= cost;
    const pct = Math.min(100, Math.round((projectedEnergy / cost) * 100));
    const cells = owned.map((id) => {
      const entry = rules.items[id];
      const stock = rules.itemCount(state, id);
      const pickedCount = recycleSelection[id] || 0;
      const category = entry.tags?.[0] ?? 'material';
      return `<li class="frontier-warehouse-slot frontier-recycle-slot${pickedCount > 0 ? ' is-selected' : ''}" data-category="${escapeHtml(category)}" data-action="recycle-toggle" data-item="${escapeHtml(id)}" role="button" tabindex="0">
        <b>${stock}</b>
        ${pickedCount > 0 ? `<em class="frontier-recycle-badge">选 ${pickedCount}</em><button type="button" class="frontier-recycle-minus" data-action="recycle-dec" data-item="${escapeHtml(id)}" aria-label="减少${escapeHtml(entry.name)}">−</button>` : ''}
        <i aria-hidden="true">${itemIcon(id)}</i>
        <span>${escapeHtml(entry.name)}</span>
      </li>`;
    }).join('');
    const slots = Math.max(8, Math.ceil(owned.length / 4) * 4);
    const empty = Array.from({ length: Math.max(0, slots - owned.length) }, () => '<li class="frontier-warehouse-slot is-empty" aria-hidden="true"></li>').join('');
    const markup = `<section class="frontier-recycle-page">
      <div class="frontier-recycle-top">
        <button type="button" class="frontier-quiet frontier-recycle-back" data-action="ritual">← 返回祈愿台</button>
        <span class="frontier-recycle-need">${capped ? `今日献祭已满（${used}/${cap}）· 明日 0 点重置` : willSummon ? '已满能 · 确认即可开启秘卷' : `还差 ${Math.max(0, cost - projectedEnergy)} 份满能`}</span>
      </div>
      <div class="frontier-gacha-meter">
        <span style="width:${pct}%"></span>
        <b>充能 ${energy}${selectedTotal > 0 ? ` + ${selectedTotal}` : ''} / ${cost}</b>
      </div>
      ${owned.length ? `<ul class="frontier-warehouse-grid frontier-recycle-grid">${cells}${empty}</ul>` : '<p class="frontier-muted">仓库空空如也，先让岛民采集些物资再来回收吧。</p>'}
      <div class="frontier-recycle-footer">
        <div class="frontier-recycle-summary">
          <strong>已选 ${selectedTotal} 份</strong>
          <small>点击格子多选累加，点左上角 − 减少</small>
        </div>
        <div class="frontier-recycle-btns">
          <button type="button" class="frontier-quiet" data-action="recycle-clear"${selectedTotal > 0 ? '' : ' disabled'}>清空</button>
          <button type="button" class="frontier-primary" data-action="recycle-confirm"${selectedTotal > 0 && !capped ? '' : ' disabled'}>${capped ? '今日献祭已满' : willSummon ? '确认回收 · 开启秘卷' : `确认回收（+${selectedTotal}）`}</button>
        </div>
      </div>
    </section>`;
    showDialog('仓库 · 物资回收', markup, 'warehouse-recycle');
  }

  async function beginRitual() {
    if (openingDraw || dialog.open) return;
    if (tutorialStep === 'discover-altar' && !state.clan) { openFounderPack(); return; }
    if (state.offer.length) { showOffer(); return; }
    showAltar();
  }

  function renderCouncil() {
    const proposals = rules.assembleCouncil(state);
    const families = rules.familyProposals(state);
    const regions = rules.mistRegions(state).filter(({ phase, canExpedition, expeditionOutcome }) =>
      ['ready', 'puzzle', 'battle'].includes(phase) || (canExpedition && !expeditionOutcome?.victory));
    const pending = proposals.length + families.length + regions.length;
    const wood = rules.availableWood(state);
    if (!dialog.open || dialog.dataset.mode !== 'council') return;
    const recent = state.journal.filter(({ kind }) => kind === 'decision').at(-1);
    const returnToIsland = !pending && state.draws === 0 && rules.canFastForward(state);
    const key = JSON.stringify([proposals, families, regions, wood, state.names, recent, returnToIsland]);
    if (key === councilKey) return;
    councilKey = key;
    const ordinary = proposals.map((proposal) => {
      const { title, line, choices } = proposalCopy[proposal.kind];
      const guest = proposal.kind === 'encounter' ? cardName(proposal.animal) : '';
      const heading = guest ? `${guest}上门` : title;
      const copy = guest
        ? `${guest}自己走到了营地边。收留它能添一张生灵牌，送它走会留下 1 份食物；两种都会记下一条线索。`
        : line;
      return `<article class="frontier-proposal" data-kind="${proposal.kind}">
        <h3>${heading}</h3><p class="frontier-proposal-speaker">${escapeHtml(guest ? '营地边界' : actorName(proposal.actorUid))}</p><p>${copy}</p>
        <div class="frontier-proposal-actions">${proposal.options.map((option, index) =>
          `<button type="button" class="${index === 0 ? 'frontier-primary' : 'frontier-quiet'}"
            data-action="decide-proposal" data-proposal-id="${proposal.id}" data-option-id="${option.id}"
            ${option.cost > wood ? ' disabled' : ''}>
            ${choices[option.id]}${option.cost ? ` · ${option.cost} 木` : ''}</button>`).join('')}</div>
      </article>`;
    }).join('');
    const lineage = families.map(({ parents: [a, b] }) => {
      const family = `${escapeHtml(actorName(a))}与${escapeHtml(actorName(b))}`;
      return `<article class="frontier-proposal" data-kind="lineage">
        <p class="frontier-section-label">人事议</p>
        <h3>${family}的家系</h3>
        <p>接纳后辈会得到一张旅伴牌。后辈有机会继承双亲的天赋，上岛需要 1 食。</p>
        <div class="frontier-proposal-actions"><button type="button" class="frontier-primary" data-action="welcome-descendant"
          data-parent-a="${a}" data-parent-b="${b}">接纳后辈</button></div>
      </article>`;
    }).join('');
    const discoveries = regions.map(({ id, uid, phase }) => `<article class="frontier-proposal" data-kind="mist">
      <p class="frontier-section-label">疆域议</p>
      <h3>${mist[id].name}</h3><p>${phase === 'ready' ? mist[id].discovery : expeditionRegions[id]?.invitation ?? '石环开启了，可以进入沉钟室。'}</p>
      <div class="frontier-proposal-actions"><button type="button" class="frontier-primary" data-action="mist-open" data-uid="${uid}">查看雾域</button></div>
    </article>`).join('');
    const body = pending ? `<div class="frontier-proposals">${ordinary}${lineage}${discoveries}</div>`
      : '<p>岛民眼下在忙。有人提出想法时，会来这里等你答复。</p>';
    $('frontier-dialog-body').innerHTML = body + (recent
      ? `<p class="frontier-proposal-receipt">${escapeHtml(workLine(recent))}</p>` : '')
      + (returnToIsland ? '<button type="button" class="frontier-primary" data-action="close">回到岛上</button>' : '')
      + '<p class="frontier-form-message" role="status"></p>';
  }

  function showCouncil() {
    councilKey = '';
    showDialog('祭坛议事', '', 'council');
    renderCouncil();
  }

  function mistByUid(uid) {
    return rules.mistRegions(state).find((region) => region.uid === uid);
  }

  function expeditionEntry(region) {
    const destination = expeditionRegions[region.id];
    const entering = region.expedition ? '继续这趟远征' : region.expeditionOutcome?.victory ? '整队重访' : '整队出发';
    if (destination) return `<div class="expedition-invitation"><b>${destination.title}</b><p>${destination.invitation}</p>
      <button type="button" class="frontier-primary frontier-expedition-entry" data-action="${region.expedition ? 'expedition-resume' : 'expedition-formation'}"
        data-uid="${region.uid}">${entering}</button></div>`;
    return `<button type="button" class="frontier-primary frontier-expedition-entry" data-action="${region.expedition ? 'expedition-resume' : 'expedition-formation'}"
      data-uid="${region.uid}">${entering}</button>`;
  }

  const expeditionRole = (member) => careers[member.career]?.name ?? '岛民';
  function expeditionPortrait(uid) {
    const node = uid === -1 ? null : state.nodes.find((entry) => entry.uid === uid);
    const clan = uid === -1 ? state.clan : rules.cards[node?.id]?.clan;
    const illustration = node?.id === 'settler-moth' ? paintedArt(node.id, 'frontier-clan-art') : portrait();
    return `<span class="expedition-portrait" data-clan="${clan ?? ''}" aria-hidden="true">${illustration}</span>`;
  }
  const expeditionGear = (id) => expeditionRules.gear[id];
  const expeditionEnding = (region, ending) => expeditionRegions[region.id]?.outcomes[ending];
  function expeditionLandLine(region) {
    const outcome = region.expeditionOutcome;
    return expeditionEnding(region, outcome.ending)?.detail ?? (outcome.hasEnemies
      ? '石守卫已经退去。海图打开了雾铃渡外沿，石环可往返两岸。'
      : '旧藏被找到了。海图标出了安全水道，石环可往返两岸，外沿也可继续扩地。');
  }

  function combatStatsLine(stats) {
    return `生命 ${stats.hp} · 攻击 ${stats.attack} · 防护 ${stats.defense}`;
  }

  function showFormation(uid) {
    if (!rules.expeditionAccess(state, uid)) return;
    formation = [];
    showDialog('远征小队', `<div id="frontier-expedition-formation" data-uid="${uid}"></div>
      <p id="frontier-expedition-form-message" class="frontier-form-message" role="status"></p>`, 'expedition-formation');
    refreshFormation();
  }

  function refreshFormation() {
    const details = $('frontier-expedition-formation');
    const uid = Number(details.dataset.uid);
    const region = mistByUid(uid);
    if (!region) { dialog.close(); return; }
    const roster = rules.expeditionRoster(state, uid);
    const rosterByUid = new Map(roster.map((member) => [member.uid, member]));
    const totalPower = formation.reduce((total, entry) => total + expeditionRules.stats({ ...rosterByUid.get(entry.uid), row: entry.row }).power, 0);
    const threat = expeditionRules.threat(region.id, formation.length || 1);
    const tile = (member) => `<span class="expedition-formation-token"><b>${escapeHtml(actorName(member.uid))}</b><small>${expeditionRole(member)}</small></span>`;
    const row = (id, name, copy) => {
      const members = formation.filter((entry) => entry.row === id);
      return `<div class="expedition-formation-row" data-row="${id}"><span><b>${name}</b><small>${copy}</small></span><div>${members.map(tile).join('') || '<i>空位</i>'}</div></div>`;
    };
    const options = roster.map((member) => {
      const chosen = formation.find(({ uid: id }) => id === member.uid);
      const gear = expeditionGear(member.gear);
      const stats = expeditionRules.stats({ ...member, row: chosen?.row ?? 'front' });
      return `<div class="expedition-recruit" data-chosen="${Boolean(chosen)}">
        <button type="button" data-action="expedition-select" data-uid="${member.uid}" aria-pressed="${Boolean(chosen)}"
          ${!chosen && (!member.available || formation.length === 3) ? ' disabled' : ''}>
          ${expeditionPortrait(member.uid)}
          <span><b>${escapeHtml(actorName(member.uid))}</b><small>${escapeHtml(member.available ? `${expeditionRole(member)}${member.rank ? ` · ${member.rank}阶` : ''}${gear ? ` · ${gear.name}` : ''}` : member.reason ?? '暂不能出发')}</small>
          <small class="expedition-recruit-stats" title="${chosen ? rowLabel(chosen.row) : '前排基准'}">${combatStatsLine(stats)} · 战力 ${stats.power}</small></span>
          <span class="expedition-recruit-mark" aria-hidden="true">${chosen ? '✓' : '＋'}</span></button>
        ${chosen ? `<div class="expedition-row-choice" role="group" aria-label="${escapeHtml(actorName(member.uid))}的站位">
          ${[['front', '前排'], ['back', '后排']].map(([id, label]) => `<button type="button" data-action="expedition-row" data-uid="${member.uid}"
            data-row="${id}" aria-pressed="${chosen.row === id}">${label}</button>`).join('')}</div>` : ''}</div>`;
    }).join('');
    const preparation = threat.power && totalPower < threat.power
      ? '<p class="frontier-form-message"><b>准备建议</b> · 当前战力低于预警。回岛打开「个人成长」，安排锻造或巡猎；岛民完成对应日常行动会积累经验，再回来整队。</p>'
      : '<p class="frontier-form-message">此行会改变这片大陆的通路、资源或可追寻的故事；返航后会在远征见闻中说明。</p>';
    const html = `<p class="expedition-kicker">${mist[region.id].name} · ${expeditionRegions[region.id]?.title ?? '石环远征'}</p><p>选 1–3 名岛民。前排优先接敌，后排照样能出牌。</p>${preparation}
      <div class="expedition-powerline"><div><small>队伍战力</small><b data-expedition-power="${totalPower}">${totalPower}</b></div>
      <div><small>${escapeHtml(threat.label)}</small><b data-expedition-threat="${threat.power}">${threat.power ? `约 ${threat.power}` : '无战斗预警'}</b></div></div>
      <div class="expedition-formation-board">${row('back', '后排', '支援')}${row('front', '前排', '接敌')}</div>
      <div class="expedition-recruits" role="group" aria-label="可选岛民">${options || '<p>目前没有可出发的岛民。</p>'}</div>
      <button type="button" class="frontier-primary frontier-expedition-entry" data-action="expedition-start" data-uid="${uid}"
        ${formation.length ? '' : ' disabled'}>进入${expeditionRegions[region.id]?.title ?? '石环'} <span>${formation.length}/3</span></button>`;
    if (details.dataset.content !== html) {
      const rosterScroll = details.querySelector('.expedition-recruits')?.scrollTop ?? 0;
      details.dataset.content = html;
      details.innerHTML = html;
      details.querySelector('.expedition-recruits').scrollTop = rosterScroll;
    }
  }

  function showExpeditionResult(uid) {
    showDialog('远征见闻', `<div id="frontier-expedition-report" data-uid="${uid}"></div>
      <p id="frontier-expedition-report-message" class="frontier-form-message" role="status"></p>`, 'expedition-result');
    refreshExpeditionResult();
  }

  function refreshExpeditionResult() {
    const details = $('frontier-expedition-report');
    const uid = Number(details.dataset.uid);
    const region = mistByUid(uid);
    const outcome = region?.expeditionOutcome;
    if (!outcome) { dialog.close(); return; }
    const regionName = mist[region.id].name;
    const ending = expeditionEnding(region, outcome.ending);
    const deposited = costLabel(outcome.deposited ?? {});
    const remaining = costLabel(outcome.remaining ?? {});
    const items = (outcome.gear ?? []).map((id) => {
      const info = expeditionGear(id);
      const owned = state.expeditionGear?.find((item) => item.id === id);
      if (!info || !owned) return '';
      const candidates = rules.expeditionRoster(state, uid);
      return `<div class="expedition-item"><strong>${escapeHtml(info.name)}</strong><p>${escapeHtml(info.description)}</p>
        ${owned.owner != null ? `<small>${escapeHtml(actorName(owned.owner))}已装备</small>` : '<small>尚未装备</small>'}
        <div class="expedition-equip-options">${candidates.map((member) => `<button type="button" class="frontier-quiet" data-action="expedition-equip" data-uid="${uid}"
          data-gear="${id}" data-owner="${member.uid}" ${owned.owner === member.uid || dispatched(member.uid) ? ' disabled' : ''}>给${escapeHtml(actorName(member.uid))}</button>`).join('')}</div></div>`;
    }).join('');
    const html = `<div class="frontier-ruin-stage"><b>${outcome.victory ? ending?.label ?? (outcome.hasEnemies ? '守卫退去' : '旧藏见光') : '小队回到岛上'}</b>
      <span>${outcome.victory ? expeditionLandLine(region) : '这趟没有带回战利品。调整队伍后可以再出发。'}</span></div>
      ${deposited ? `<p>已入仓 · ${deposited}</p>` : ''}
      ${remaining ? `<p>仓位不足。${regionName}暂存了 ${remaining}。</p><button type="button" class="frontier-primary" data-action="expedition-claim" data-uid="${uid}">从${regionName}领取</button>` : ''}
      ${items}<button type="button" class="frontier-quiet" data-action="mist-open" data-uid="${uid}">查看${regionName}</button>`;
    if (details.dataset.content !== html) {
      details.dataset.content = html;
      details.innerHTML = html;
    }
  }

  function activeExpedition() {
    return state.lands.find((land) => land.expedition);
  }

  function dispatched(uid) {
    return Boolean(activeExpedition()?.expedition.party.some((member) => member.uid === uid));
  }

  function setExpeditionOpen(uid) {
    if (uid !== expeditionUid) stopExpeditionAuto(false);
    expeditionUid = uid;
    expeditionKey = '';
    expedition.hidden = uid == null;
    islandShell.inert = uid != null;
    document.body.toggleAttribute('data-expedition-open', uid != null);
    if (uid == null) {
      stopRaidPlayback();
      disposeRaid3D();
      deploySelected = null;
      return;
    }
    if (dialog.open) dialog.close();
    clearDrag();
    expedition.scrollTop = 0;
    renderExpedition();
    expedition.querySelector('h1')?.focus({ preventScroll: true });
  }

  const rowLabel = (row) => row === 'front' ? '前排' : '后排';
  const expTag = (row) => row === 'front' ? 'front' : 'back';

  const raidEnemyArt = (enemy) => `assets/enemies/${enemy.kind === 'tower' ? 'tower' : 'sentinel'}.webp`;

  function raidUnitHtml(side, key, unit) {
    const enemy = side === 'enemy';
    const pct = Math.max(0, Math.min(100, 100 * unit.hp / unit.maxHp));
    const token = enemy
      ? `<span class="expedition-unit-token"><img src="${raidEnemyArt(unit)}" alt=""></span>`
      : `<span class="expedition-unit-token">${expeditionPortrait(unit.uid)}</span>`;
    const name = enemy ? unit.name : actorName(unit.uid);
    const kind = enemy ? ` is-${unit.kind}` : '';
    return `<article class="expedition-unit ${enemy ? 'is-enemy' : 'is-ally'}${kind}" data-key="${key}" data-alive="${unit.hp > 0}"
      style="left:${unit.x}%;top:${unit.y}%">
      ${token}
      <span class="expedition-unit-plate"><strong>${escapeHtml(name)}</strong>
        <span class="expedition-unit-hp"><i style="--hp:${pct}%"></i></span><small>${unit.hp}/${unit.maxHp}</small></span>
    </article>`;
  }

  const raidTroops = (raid) => raid.troops.filter(({ deployed }) => deployed)
    .map((troop) => raidUnitHtml('ally', `a:${troop.uid}`, troop)).join('');
  const raidEnemies = (raid) => raid.enemies
    .map((enemy) => raidUnitHtml('enemy', `e:${enemy.id}`, enemy)).join('');
  const raidMode = (run) => run.bossPhase ? `首领战 ${run.bossPhase}/${run.bossPhases}` : '遭遇战';
  const troopNameMap = (run) => Object.fromEntries(run.party.map(({ uid }) => {
    const node = uid === -1 ? null : state.nodes.find((entry) => entry.uid === uid);
    const clan = uid === -1 ? state.clan : rules.cards[node?.id]?.clan ?? state.clan;
    return [uid, { name: actorName(uid), clan: clan ?? 'human', leader: uid === -1 }];
  }));

  function disposeRaid3D() {
    raid3D?.dispose?.();
    raid3D = null;
  }

  function ensureRaid3D(run, mode) {
    const host = expedition.querySelector('[data-raid-stage]');
    const field = host?.closest('.expedition-raid-field');
    if (!host || !window.FrontierRaid3D) { disposeRaid3D(); return null; }
    if (!raid3D) {
      raid3D = window.FrontierRaid3D.create({
        host, theme: run.theme, troopNames: troopNameMap(run),
        onPick: (point) => {
          const current = activeExpedition()?.expedition;
          if (current?.status !== 'deploy' || deploySelected == null) return;
          if (point.x < 10 || point.x > 90 || point.y < 78 || point.y > 94) {
            const feedback = $('expedition-feedback');
            if (feedback) feedback.textContent = '兵种只能放在岛南侧的虚线部署区。';
            return;
          }
          actExpedition({ type: 'deploy', uid: deploySelected, x: point.x, y: point.y });
        },
      });
    }
    if (!raid3D) return null;
    field?.classList.add('is-three');
    raid3D.attach(host);
    raid3D.setTheme(run.theme);
    raid3D.setMode(mode);
    raid3D.setPaused(mode === 'battle' ? raidPaused : false);
    raid3D.sync(run.raid, troopNameMap(run));
    raid3D.setSelected(deploySelected);
    return raid3D;
  }

  function expeditionDeploy(run) {
    const raid = run.raid;
    const deployed = raid.troops.filter((troop) => troop.deployed).length;
    const cards = raid.troops.map((troop) => {
      const melee = troop.career === 'warrior' || troop.career === 'smith';
      const selected = deploySelected === troop.uid;
      return `<button type="button" class="expedition-deploy-card" data-action="expedition-deploy-select"
        data-uid="${troop.uid}" data-selected="${selected}" data-deployed="${troop.deployed}"
        data-down="${troop.hp <= 0}" aria-pressed="${selected}"${troop.hp > 0 ? '' : ' disabled'}>
        <span class="expedition-deploy-face">${expeditionPortrait(troop.uid)}</span>
        <b>${escapeHtml(actorName(troop.uid))}</b>
        <small>${melee ? '近战' : '投掷'} · ${troop.damage} 伤</small>
        <em>${troop.deployed ? '已布阵' : troop.hp > 0 ? `${troop.hp}/${troop.maxHp}` : '倒地'}</em>
      </button>`;
    }).join('');
    return `<section class="expedition-battle expedition-raid is-deploy has-raid3d" data-theme="${escapeHtml(run.theme)}"
      ${run.bossPhase ? `data-boss-phase="${run.bossPhase}"` : ''} style="--arena:url('${arenaArt(run.theme)}')">
      <div class="expedition-battle-scene">
        <div class="expedition-battle-hud"><span class="expedition-round-seal">布阵</span>
          <span class="expedition-battle-mode">${raidMode(run)} · 点兵种，再点岛面落点</span>
          <span class="expedition-raid-zoom"><button type="button" data-action="raid-zoom-out" aria-label="缩小">−</button><button type="button" data-action="raid-zoom-in" aria-label="放大">+</button></span></div>
        <div class="expedition-battle-field expedition-deploy-field expedition-raid-field" data-deploy-field data-raid-field>
          <div class="expedition-raid-stage" data-raid-stage></div>
          <div class="expedition-raid-dom">${raidEnemies(raid)}${raidTroops(raid)}</div>
          <div class="expedition-deploy-zone" aria-hidden="true"><span>部署区</span></div>
          <span class="expedition-raid-zone-hint">部署区 · 点岛面落兵</span>
        </div>
        <ol class="expedition-battle-feed" aria-label="布阵提示"><li>${deploySelected == null
          ? '点选一名兵种，再把兵放在岛南侧虚线里。' : `已选中 ${escapeHtml(actorName(deploySelected))}，点岛面落点。`}</li></ol>
      </div>
      <div class="expedition-deploy-cards" role="group" aria-label="待命兵种">${cards}</div>
      <div class="expedition-deploy-actions"><span>已部署 <b>${deployed}</b> / ${raid.troops.length}</span>
        <button type="button" class="expedition-go" data-action="expedition-start-raid"${deployed ? '' : ' disabled'}>开始进攻</button></div>
    </section>`;
  }

  function expeditionFight(run) {
    const raid = run.raid;
    const deployed = raid.troops.filter((troop) => troop.deployed);
    return `<section class="expedition-battle expedition-raid is-battle has-raid3d" data-theme="${escapeHtml(run.theme)}"
      ${run.bossPhase ? `data-boss-phase="${run.bossPhase}"` : ''} style="--arena:url('${arenaArt(run.theme)}')">
      <div class="expedition-battle-scene">
        <div class="expedition-battle-hud"><span class="expedition-round-seal">突袭</span>
          <span class="expedition-battle-mode" data-raid-state>${raidMode(run)} · 兵种推进中</span>
          <span class="expedition-raid-zoom"><button type="button" data-action="raid-zoom-out" aria-label="缩小">−</button><button type="button" data-action="raid-zoom-in" aria-label="放大">+</button></span></div>
        <div class="expedition-battle-field expedition-raid-field" data-raid-field>
          <div class="expedition-raid-stage" data-raid-stage></div>
          <div class="expedition-raid-dom">${raidEnemies(raid)}${deployed.map((troop) => raidUnitHtml('ally', `a:${troop.uid}`, troop)).join('')}</div>
        </div>
        <ol class="expedition-battle-feed" aria-label="战斗战报"><li>兵种开始自主推进。</li></ol>
      </div></section>`;
  }

  function stopRaidPlayback() {
    if (raidPlayback?.timer) window.clearTimeout(raidPlayback.timer);
    raidPlayback = null;
    raidPaused = false;
    battleDom = null;
  }

  function bindRaidPlayback(run) {
    stopRaidPlayback();
    const node = expedition.querySelector('.expedition-battle');
    if (!node || !run.raid?.timeline) return;
    const field = node.querySelector('[data-raid-field]');
    const units = new Map();
    field?.querySelectorAll('.expedition-unit').forEach((root) => {
      units.set(root.dataset.key, {
        root,
        token: root.querySelector('.expedition-unit-token'),
        hp: root.querySelector('.expedition-unit-hp i'),
        note: root.querySelector('.expedition-unit-plate small'),
      });
    });
    battleDom = { node, field, units, feed: node.querySelector('.expedition-battle-feed'),
      state: node.querySelector('[data-raid-state]'), names: new Map() };
    run.party.forEach((member) => battleDom.names.set(`a:${member.uid}`, actorName(member.uid)));
    run.raid.enemies.forEach((enemy) => battleDom.names.set(`e:${enemy.id}`, enemy.name));
    battleDom.three = ensureRaid3D(run, 'battle');
    const timeline = run.raid.timeline;
    const playback = { revision: run.revision, timeline, index: 0, timer: null, settling: false, lines: ['兵种开始推进。'] };
    raidPlayback = playback;
    if (battleDom.feed) battleDom.feed.innerHTML = `<li>${playback.lines[0]}</li>`;
    applyRaidFrame(playback, timeline.frames[0], []);
    scheduleRaidFrame();
  }

  function applyRaidFrame(playback, frame, events) {
    if (!battleDom) return;
    const three = battleDom.three;
    if (three) {
      three.applyFrame(frame);
      three.playEvents(events);
    } else {
      const paint = (key, unit) => {
        const ref = battleDom.units.get(key);
        if (!ref) return;
        ref.root.style.left = `${unit.x}%`;
        ref.root.style.top = `${unit.y}%`;
        ref.root.dataset.alive = String(unit.hp > 0);
        ref.hp?.style.setProperty('--hp', `${Math.max(0, Math.min(100, 100 * unit.hp / unit.maxHp))}%`);
        if (ref.note) ref.note.textContent = `${unit.hp}/${unit.maxHp}`;
      };
      frame.troops.forEach((troop) => paint(`a:${troop.uid}`, troop));
      frame.enemies.forEach((enemy) => paint(`e:${enemy.id}`, enemy));
    }
    const left = frame.enemies.filter((enemy) => enemy.hp > 0).length;
    if (battleDom.state) battleDom.state.textContent = `${Math.round(frame.t / 1000)} 秒 · 剩 ${left} 个目标`;
    for (const event of events) {
      const label = (key) => battleDom?.names?.get(key) ?? key;
      const tag = event.blocked ? '（格挡）' : event.armorBreak ? '（破甲）' : '';
      const text = event.type === 'death' ? `${label(event.from)}倒下了`
        : event.damage ? `${label(event.from)}${event.type === 'shot' ? '射击' : '挥击'}${label(event.to)}${tag}，-${event.damage}` : event.text;
      if (text) {
        playback.lines = [...playback.lines, text].slice(-2);
        if (battleDom.feed) battleDom.feed.innerHTML = playback.lines.map((line) => `<li>${escapeHtml(line)}</li>`).join('');
      }
      if (three) continue;
      const from = battleDom.units.get(event.from);
      const to = battleDom.units.get(event.to);
      if (event.type === 'shot' && from && to) battleShot(from, to, event.side === 'enemy');
      if (event.type === 'melee' && from && to) {
        battleLunge(from, event.side === 'enemy');
        window.setTimeout(() => {
          const at = battleCenter(to.token);
          if (at) battleBurst(at.x, at.y);
        }, 80);
      }
      if (event.side && event.to && event.type !== 'death') battleFloat(event.to, -event.damage);
    }
  }

  function scheduleRaidFrame() {
    const playback = raidPlayback;
    if (!playback || playback.settling || raidPaused) return;
    if (playback.timer) window.clearTimeout(playback.timer);
    const delay = Math.max(16, playback.timeline.tickMs / expeditionSpeed);
    playback.timer = window.setTimeout(() => {
      if (!raidPlayback) return;
      playback.timer = null;
      stepRaidPlayback();
    }, delay);
  }

  function stepRaidPlayback() {
    const playback = raidPlayback;
    if (!playback) return;
    const frames = playback.timeline.frames;
    if (playback.index >= frames.length - 1) { finishRaidPlayback(playback); return; }
    const before = frames[playback.index].t;
    playback.index += 1;
    const frame = frames[playback.index];
    const events = playback.timeline.events.filter((event) => event.t > before && event.t <= frame.t);
    applyRaidFrame(playback, frame, events);
    scheduleRaidFrame();
  }

  async function finishRaidPlayback(playback) {
    if (playback.settling) return;
    playback.settling = true;
    if (playback.timer) window.clearTimeout(playback.timer);
    if (raidPlayback === playback) { raidPlayback = null; battleDom = null; }
    await actExpedition({ type: 'settleRaid' });
    if (expeditionAuto) scheduleExpeditionAuto();
  }

  function setRaidPaused(paused) {
    raidPaused = Boolean(paused);
    const button = expedition.querySelector('[data-action="expedition-auto"]');
    if (button) {
      button.classList.toggle('is-on', !raidPaused);
      button.setAttribute('aria-pressed', String(!raidPaused));
      button.textContent = raidPaused ? '继续' : '暂停';
    }
    const stateLabel = expedition.querySelector('.expedition-auto-state');
    if (stateLabel) stateLabel.textContent = raidPaused ? '已暂停 · 点击继续' : '兵种推进中';
    raid3D?.setPaused?.(raidPaused);
    if (raidPlayback && !raidPaused) scheduleRaidFrame();
    if (raidPlayback?.timer && raidPaused) { window.clearTimeout(raidPlayback.timer); raidPlayback.timer = null; }
  }

  function battleCenter(el) {
    if (!battleDom?.field || !el) return null;
    const rect = el.getBoundingClientRect();
    const frame = battleDom.field.getBoundingClientRect();
    return { x: rect.left + rect.width / 2 - frame.left, y: rect.top + rect.height / 2 - frame.top };
  }

  function battleLunge(unit, enemy) {
    if (!unit?.token) return;
    unit.token.animate([
      { transform: 'translateY(0) scale(1)' },
      { transform: `translateY(${enemy ? 14 : -14}px) scale(1.06)`, offset: 0.35 },
      { transform: 'translateY(0) scale(1)' },
    ], { duration: 520, easing: 'ease-out' });
  }

  function battleBurst(x, y) {
    if (!battleDom?.field) return;
    const burst = document.createElement('i');
    burst.className = 'expedition-burst';
    burst.style.left = `${x}px`;
    burst.style.top = `${y}px`;
    battleDom.field.append(burst);
    const motion = burst.animate([
      { opacity: 0.9, transform: 'translate(-50%, -50%) scale(.35)' },
      { opacity: 0, transform: 'translate(-50%, -50%) scale(1.7)' },
    ], { duration: 340, easing: 'ease-out' });
    motion.onfinish = () => burst.remove();
  }

  function battleShot(actor, target, enemy) {
    const from = battleCenter(actor?.token);
    const to = battleCenter(target?.token);
    if (!from || !to) return;
    const shot = document.createElement('i');
    shot.className = `expedition-shot${enemy ? ' is-enemy' : ''}`;
    shot.style.left = `${from.x}px`;
    shot.style.top = `${from.y}px`;
    battleDom.field.append(shot);
    const dx = to.x - from.x;
    const dy = to.y - from.y;
    const motion = shot.animate([
      { transform: 'translate(-50%, -50%) scale(.55)' },
      { transform: `translate(calc(-50% + ${dx * 0.5}px), calc(-50% + ${dy * 0.5 - 34}px)) scale(1)`, offset: 0.5 },
      { transform: `translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px)) scale(.9)` },
    ], { duration: 500, easing: 'cubic-bezier(.32,.06,.5,1)' });
    motion.onfinish = () => {
      shot.remove();
      battleBurst(to.x, to.y);
    };
  }

  function battleFloat(key, delta) {
    const unit = battleDom?.units.get(key);
    const at = battleCenter(unit?.token);
    if (!at) return;
    const float = document.createElement('b');
    float.className = 'expedition-float';
    float.dataset.kind = delta > 0 ? 'heal' : 'damage';
    float.textContent = `${delta > 0 ? '+' : ''}${delta}`;
    float.style.left = `${at.x}px`;
    float.style.top = `${at.y}px`;
    battleDom.field.append(float);
    const motion = float.animate([
      { opacity: 0, transform: 'translate(-50%, -50%) scale(.7)' },
      { opacity: 1, transform: 'translate(-50%, -90%) scale(1.05)', offset: 0.25 },
      { opacity: 0, transform: 'translate(-50%, -170%) scale(1.15)' },
    ], { duration: 780, easing: 'ease-out' });
    motion.onfinish = () => float.remove();
  }

  function renderExpedition() {
    const region = state.lands.find(({ uid }) => uid === expeditionUid);
    const run = region?.expedition;
    if (!run) { setExpeditionOpen(null); return; }
    const key = JSON.stringify([run.revision, state.seed, state.names, expeditionAuto, expeditionSpeed]);
    if (key === expeditionKey) return;
    const oldScene = expedition.dataset.scene;
    expedition.dataset.scene = run.status;
    const room = run.rooms.find(({ id }) => id === run.roomId);
    const done = run.status === 'complete';
    const defeated = run.status === 'defeated';
    const deploy = run.status === 'deploy';
    const fight = run.status === 'fighting';
    // 播放时间轴时不整块重绘，避免打断走位和投掷。
    if (fight && raidPlayback?.revision === run.revision && battleDom?.node.isConnected) {
      expeditionKey = key;
      return;
    }
    if (!fight) stopRaidPlayback();
    if (!deploy && !fight) raidPaused = false;
    if (deploy) {
      if (!run.raid?.troops.some(({ uid, hp }) => uid === deploySelected && hp > 0)) {
        deploySelected = run.raid?.troops.find(({ deployed, hp }) => !deployed && hp > 0)?.uid
          ?? run.raid?.troops.find(({ hp }) => hp > 0)?.uid ?? null;
      }
    }
    if (expeditionAuto && (done || defeated)) {
      expeditionAuto = 0;
      if (expeditionTimer) { clearTimeout(expeditionTimer); expeditionTimer = null; }
    }
    const supplies = costLabel(run.rewards.supplies);
    const gear = run.rewards.gear.map((id) => expeditionGear(id)?.name).filter(Boolean).join('、');
    const replay = region.expeditionOutcome?.victory;
    const ending = expeditionEnding(region, run.ending);
    const regionName = mist[region.id].name;
    const finishedText = ending?.detail ?? '海图会指明雾铃渡的安全航线。把这趟找到的东西带回营地。';
    const lastLine = run.log[run.log.length - 1] ?? '';
    const main = deploy ? expeditionDeploy(run) : fight ? expeditionFight(run) : done || defeated ? `<article class="expedition-ending" data-victory="${done}">
      <span class="expedition-ending-sigil" aria-hidden="true"></span>
      <h2>${done ? ending?.label ?? '远方的岛，有了坐标' : '这次先回去吧'}</h2>
      <p>${defeated ? '队员已经退到入口。回岛后还能重新整队。' : replay ? `${regionName}保留第一次返航时留下的结果。` : finishedText}</p>
      ${done && !replay ? `<p class="expedition-haul">${[supplies, gear].filter(Boolean).map(escapeHtml).join(' · ')}</p>` : ''}
      <button type="button" class="expedition-go" data-action="expedition-return">${done && !replay && !ending ? '带着海图返岛' : '返回岛上'}</button></article>`
      : `<div class="expedition-march"><p class="expedition-march-kicker">队伍正在接近</p>
      <h2>${escapeHtml(room.name)}</h2><p>${escapeHtml(room.description)}</p>
      <p class="expedition-march-status">${escapeHtml(lastLine && lastLine !== room.description ? lastLine : '沿雾中小路前进…')}</p></div>`;
    const log = done || defeated ? run.log.slice(-4).reverse() : [];
    const wasLogOpen = false;
    const autoLabel = deploy ? (expeditionAuto ? '暂停自动布阵' : '自动布阵')
      : fight ? (raidPaused ? '继续' : '暂停')
        : (expeditionAuto ? '暂停推演' : '自动推演');
    const autoOn = deploy || fight ? (deploy ? Boolean(expeditionAuto) : !raidPaused) : Boolean(expeditionAuto);
    const autoState = deploy ? (expeditionAuto ? '自动布阵中…' : '点选兵种，再点战场落点')
      : fight ? (raidPaused ? '已暂停 · 点击继续' : '兵种推进中')
        : (expeditionAuto ? lastLine || '推演中…' : '队伍正在接近');
    const autoBar = done || defeated ? '' : `<div class="expedition-auto-bar">
      <button type="button" class="expedition-auto${autoOn ? ' is-on' : ''}" data-action="expedition-auto" aria-pressed="${autoOn}">${autoLabel}</button>
      <button type="button" class="expedition-speed" data-action="expedition-speed" aria-label="推演速度，当前 ${expeditionSpeed} 倍">${expeditionSpeed}×</button>
      <span class="expedition-auto-state" role="status">${escapeHtml(autoState)}</span>
    </div>`;
    const partyHud = done || defeated || deploy || fight ? '' : `<div class="expedition-party-hud">${run.party.map((member) => `<span data-down="${member.hp <= 0}"><b>${escapeHtml(actorName(member.uid))}</b><small>${member.hp}/${member.maxHp}</small><i style="--hp:${Math.max(0, Math.min(100, 100 * member.hp / member.maxHp))}%"></i></span>`).join('')}</div>`;
    expedition.dataset.auto = expeditionAuto ? 'true' : 'false';
    expedition.innerHTML = `<div class="expedition-frame" data-theme="${escapeHtml(run.theme)}"><header class="expedition-header"><div>
      <p class="expedition-kicker">${regionName} · ${replay ? '重访' : '远征'}</p><h1 tabindex="-1">${escapeHtml(run.title)}</h1></div>
      ${done || defeated ? '' : '<button type="button" class="expedition-retreat" data-action="expedition-retreat">撤回</button>'}</header>
      ${autoBar}${partyHud}${main}${log.length ? `<details class="expedition-field-log" ${wasLogOpen ? 'open' : ''}><summary>${escapeHtml(log[0])}</summary><ol>${log.map((line) => `<li>${escapeHtml(line)}</li>`).join('')}</ol></details>` : ''}
      <p id="expedition-feedback" class="expedition-feedback" role="status"></p></div>`;
    if (oldScene !== run.status) expedition.scrollTop = 0;
    if (deploy) { battleDom = null; ensureRaid3D(run, 'deploy'); }
    else if (fight) bindRaidPlayback(run);
    else { stopRaidPlayback(); disposeRaid3D(); }
    expeditionKey = key;
    if (expeditionAuto && deploy && !expeditionTimer) scheduleExpeditionAuto();
  }

  async function expeditionMutation(mutate, feedback) {
    let issue;
    const seed = state.seed;
    const changed = await transact((current) => {
      if (current.seed !== seed) return null;
      const result = mutate(current);
      if (!result?.ok) { issue = result?.reason; return null; }
      return result.state;
    });
    if (!changed && $(feedback)) $(feedback).textContent = issue ?? '局势变了，请根据当前情况再试。';
    return changed;
  }

  async function actExpedition(action) {
    const uid = expeditionUid;
    const revision = activeExpedition()?.expedition.revision;
    const changed = await expeditionMutation((current) => current.lands.find((land) => land.uid === uid)?.expedition?.revision === revision
      ? rules.actExpedition(current, uid, action) : null, 'expedition-feedback');
    if (changed) renderExpedition();
  }

  function stopExpeditionAuto(refresh = true) {
    expeditionAuto = 0;
    expeditionAutoBusy = false;
    if (expeditionTimer) { clearTimeout(expeditionTimer); expeditionTimer = null; }
    if (refresh && expeditionUid != null) { expeditionKey = ''; renderExpedition(); }
  }

  function scheduleExpeditionAuto() {
    if (expeditionTimer) { clearTimeout(expeditionTimer); expeditionTimer = null; }
    if (!expeditionAuto) return;
    expeditionTimer = setTimeout(autoExpeditionTick, expeditionSpeed === 2 ? 380 : 720);
  }

  function startExpeditionAuto() {
    if (expeditionAuto) return;
    expeditionAuto = 1;
    expeditionKey = '';
    renderExpedition();
    scheduleExpeditionAuto();
  }

  function expeditionAutoAction(run) {
    if (run.status === 'deploy') {
      const undeployed = run.raid.troops.find(({ deployed, hp }) => !deployed && hp > 0);
      if (!undeployed) return { type: 'startRaid' };
      const index = run.raid.troops.findIndex(({ uid }) => uid === undeployed.uid);
      return { type: 'deploy', uid: undeployed.uid, x: [30, 50, 70][index] ?? 50, y: 86 };
    }
    if (run.status !== 'exploring') return null;
    const room = run.rooms.find(({ id }) => id === run.roomId);
    if (room?.kind === 'loot' && !room.cleared) return { type: 'gather' };
    const choice = expeditionRules.choices(run).find(({ available }) => available);
    if (choice) return { type: 'choose', choiceId: choice.id };
    const moves = run.rooms.filter(({ id }) => id !== run.roomId && expeditionRules.canMove(run, id));
    const pick = moves.find(({ id, visited }) => id === 'cache' && !visited)
      ?? moves.find(({ id, cleared }) => id === 'ward' && !cleared)
      ?? moves.find(({ id }) => id === 'exit')
      ?? moves[0];
    return pick ? { type: 'move', roomId: pick.id } : null;
  }

  async function autoExpeditionTick() {
    expeditionTimer = null;
    if (!expeditionAuto || expeditionUid == null || expeditionAutoBusy) return;
    const run = activeExpedition()?.expedition;
    if (!run) { stopExpeditionAuto(); return; }
    if (run.status === 'complete' || run.status === 'defeated') { stopExpeditionAuto(); return; }
    // 突袭时间轴由播放器接管，自动推演等它结束。
    if (run.status === 'fighting') return;
    const action = expeditionAutoAction(run);
    if (!action) { stopExpeditionAuto(); return; }
    const before = run.revision;
    expeditionAutoBusy = true;
    try { await actExpedition(action); } finally { expeditionAutoBusy = false; }
    const next = activeExpedition()?.expedition;
    if (!next || next.revision === before) { stopExpeditionAuto(); return; }
    if (next.status === 'complete' || next.status === 'defeated') { stopExpeditionAuto(); return; }
    if (next.status !== 'fighting') scheduleExpeditionAuto();
  }

  function showMist(uid) {
    if (!mistByUid(uid)) return;
    enteredRuinFor = null;
    showDialog('雾域', `<div id="frontier-mist-details" data-uid="${uid}"></div>
      <p id="frontier-mist-feedback" class="frontier-form-message" role="status"></p>`, 'mist');
    refreshMistDetails();
  }

  function refreshMistDetails() {
    const details = $('frontier-mist-details');
    const uid = Number(details.dataset.uid);
    const region = mistByUid(uid);
    if (!region) {
      dialog.close();
      return;
    }
    const definition = mist[region.id];
    const chosen = definition.options.find(({ id }) => id === region.choice);
    const inside = enteredRuinFor === uid && Boolean(chosen?.puzzle);
    $('frontier-dialog-title').textContent = inside ? chosen.puzzle.title
      : region.phase === 'surveying' ? `雾域 · ${definition.terrainName}` : definition.name;
    const enter = `<button type="button" class="frontier-primary" data-action="mist-enter" data-uid="${uid}">
      ${region.phase === 'joined' ? '重访' : '进入'}${chosen?.puzzle?.title ?? '遗迹'}</button>`;
    let content;
    switch (region.phase === 'puzzle' && !inside ? 'entrance' : region.phase) {
      case 'entrance':
        content = `<div class="frontier-ruin-stage"><b>石环已点亮</b><span>雾后是一扇通往沉钟室的门。</span></div>
          <div class="frontier-mist-choices">${enter}</div>`;
        break;
      case 'surveying':
        content = `<p>${definition.clue}。岛民正到入口踏勘。</p>`;
        break;
      case 'ready':
        content = `<p>${definition.discovery}</p><p class="frontier-mist-impact"><b>大陆影响</b> · 选择后会固定这片区域的产出、通路或后续探索方向。</p>${region.attitude ? `<p>居民态度 · ${region.attitude}</p>` : ''}
          <div class="frontier-mist-choices">${definition.options.map((option) => `<div class="frontier-mist-choice">
            <p>${option.detail}</p><small>近期收益 · ${option.yield ? `每天带来 1 ${option.yield === 'wood' ? '木' : option.yield === 'food' ? '食' : '石'}` : option.travel ? '开通新的通路' : option.hint ? '影响后续探索方向' : '改变区域故事'}</small>
            <button type="button" class="frontier-primary" data-action="mist-decide" data-uid="${uid}"
              data-choice="${option.id}"${canAfford(option.costs) ? '' : ' disabled'}>${option.label} · ${costLabel(option.costs)}</button></div>`).join('')}</div>`;
        break;
      case 'working':
        content = `<p>岛民正在执行「${chosen.label}」。完工后回来查看。</p>`;
        break;
      case 'puzzle':
        content = `<div class="frontier-ruin-stage"><b>石门符印</b><span>${chosen.puzzle.prompt}</span></div>
          <div class="frontier-battle-actions">${chosen.puzzle.choices.map(({ id, label }) =>
            `<button type="button" class="frontier-quiet" data-action="mist-answer" data-uid="${uid}" data-answer="${id}">${label}</button>`).join('')}</div>`;
        break;
      case 'battle':
        content = `<div class="frontier-ruin-stage"><b>石环通向另一片大陆</b><span>派最多三名岛民出发。带回的海图会让雾铃渡真正开放。</span></div>
          ${expeditionEntry(region)}`;
        break;
      case 'joined':
        content = inside ? `<div class="frontier-ruin-stage"><b>石守卫已沉寂</b><span>石门旁还刻着潮起潮落的纹路。</span></div>
          <p>海图已带回营地。你可以从石环返回岛上。</p><button type="button" class="frontier-primary" data-action="mist-exit">返回岛上</button>`
          : `<p>${definition.name}已并入版图，可以从开放的外沿继续扩地。</p>
          ${region.attitude ? `<p>居民态度 · ${region.attitude}</p>` : ''}
          ${region.expeditionOutcome?.victory ? `<p>${expeditionLandLine(region)}</p>
            <button type="button" class="frontier-quiet" data-action="expedition-report" data-uid="${uid}">查看远征见闻与战利品</button>`
            : region.battle?.status === 'won' ? '<p>石守卫已经沉寂。石环深处出现了一条新的路。</p>' : ''}
          <p>${chosen.detail}</p><div class="frontier-mist-choices">
          ${region.canExpedition ? expeditionEntry(region) : ''}
          ${chosen.travel ? `<button type="button" class="frontier-primary" data-action="mist-travel" data-uid="${uid}"
            ${region.canTravel ? '' : ' disabled'}>${chosen.travel === 'portal' ? '使用石环' : '乘船去对岸'}</button>
            ${region.canTravel ? '' : `<p>${region.travelReason}</p>`}` : ''}
          ${region.trade ? `<button type="button" class="frontier-quiet" data-action="mist-trade" data-uid="${uid}"
            ${region.canTrade ? '' : ' disabled'}>交换补给 · ${costLabel(region.trade.costs)} 换 ${costLabel(region.trade.reward)}</button>
            ${region.canTrade ? '' : `<p>${region.tradeReason}</p>`}` : ''}</div>`;
        break;
      default:
        content = '';
    }
    if (details.dataset.content !== content) {
      details.dataset.content = content;
      details.innerHTML = content;
      $('frontier-mist-feedback').textContent = '';
    }
  }

  function nameForm(uid) {
    const name = escapeHtml(actorName(uid));
    return `<form class="frontier-name-form" data-actor-uid="${uid}">
      <label class="frontier-name-field" for="frontier-resident-name">名字
        <input id="frontier-resident-name" name="resident-name" type="text" maxlength="24" autocomplete="off" value="${name}">
      </label>
      <button type="submit" class="frontier-primary">保存名字</button>
      <p class="frontier-form-message" role="status"></p>
    </form>`;
  }

  function residentDetails(uid) {
    const job = activeJobs.find(({ actorUid }) => actorUid === uid);
    const links = (state.friendships ?? []).filter(({ actorUid, targetUid }) => actorUid === uid || targetUid === uid);
    const ties = links.map(({ actorUid, targetUid, closeness }) => {
      const friend = actorUid === uid ? targetUid : actorUid;
      return `<p>和${escapeHtml(actorName(friend))}的熟络度 ${closeness}</p>`;
    }).join('');
    const tools = uid === -1 && state.toolLevel ? `<p>营地工具 ${state.toolLevel} 级，采木能多带回 ${state.toolLevel} 份。</p>` : '';
    const profile = rules.residentGrowth(state, uid);
    const equipment = state.expeditionGear?.find(({ owner }) => owner === uid);
    const gear = equipment && expeditionGear(equipment.id);
    const entry = !showcaseMode && profile
      ? `<button type="button" class="frontier-quiet frontier-growth-entry" data-action="growth" data-uid="${uid}">
        个人成长<span>${traits[profile.trait].name}${profile.career ? ` · ${careers[profile.career].name}` : ''}</span></button>` : '';
    return entry + (gear ? `<p>远征装备 · ${escapeHtml(gear.name)}<br><small>${escapeHtml(gear.description)}</small></p>` : '')
      + (job ? `<p>${escapeHtml(workLine(job, true))}</p>` : '') + ties + tools + nameForm(uid);
  }

  function inspectLeader() {
    speakLeader();
    const line = $('frontier-reveal').querySelector('small')?.textContent;
    const dialogue = line ? `<p>${escapeHtml(line)}</p>` : '';
    showDialog(actorName(-1), `<p>岛上领队 · ${rules.clans[state.clan].name}</p>${dialogue}
      ${!showcaseMode && rules.unlockOpen(state, 'tech') ? '<button type="button" class="frontier-primary frontier-tech-entry" data-action="tech">族群科技</button>' : ''}
      ${residentDetails(-1)}`, 'resident');
  }

  function showGrowth(uid) {
    if (!rules.residentGrowth(state, uid)) return;
    showDialog(`${actorName(uid)}的成长`, `<div id="frontier-growth-details" data-uid="${uid}"></div>
      <p id="frontier-growth-receipt" class="frontier-form-message" role="status"></p>`, 'growth');
    refreshGrowthDetails();
  }

  function refreshGrowthDetails() {
    const details = $('frontier-growth-details');
    const uid = Number(details.dataset.uid);
    const profile = rules.residentGrowth(state, uid);
    if (!profile) {
      dialog.close();
      return;
    }
    const trait = traits[profile.trait];
    const equipped = state.expeditionGear.find(({ owner }) => owner === uid);
    const power = expeditionRules.stats({ ...profile, gear: equipped?.id });
    const gearList = state.expeditionGear.map(({ id, owner }) => {
      const info = expeditionGear(id);
      const alreadyEquipped = owner === uid;
      return `<div class="expedition-item"><strong>${info.name}</strong><p>${info.description}</p>
        ${owner == null ? '' : `<small>${escapeHtml(actorName(owner))}已装备</small>`}
        <button type="button" class="frontier-quiet" data-action="expedition-growth-equip" data-uid="${uid}" data-gear="${id}"
          ${alreadyEquipped ? 'data-remove="true"' : ''}${dispatched(uid) || dispatched(owner) ? ' disabled' : ''}>${alreadyEquipped ? '卸下' : '穿戴'}</button></div>`;
    }).join('');
    const branches = rules.careerStatus(state, uid).map((branch) => {
      const { career, rank, nextRank, xp, threshold, canTrain, issue } = branch;
      const definition = careers[career];
      const skill = definition.nodes[(nextRank ?? rank) - 1];
      const current = definition.nodes[rank - 1];
      const progress = nextRank ? `经验 ${xp} / ${threshold}` : `经验 ${xp} · 已进阶`;
      return `<li class="frontier-tech-node" data-career="${career}" data-rank="${rank}"
        ${rank ? 'data-tech-status="researched"' : ''}>
        <h3>${current?.name ?? definition.name}</h3>
        <small>${progress}</small>
        ${rank ? '' : `<p>${definition.description}</p>`}<p>${current?.description ?? skill.description}</p>
        ${current && nextRank ? `<p>进阶后，${skill.description}</p>` : ''}
        ${issue && nextRank ? `<small class="frontier-growth-issue">${escapeHtml(issue)}</small>` : ''}
        ${nextRank ? `<button type="button" class="frontier-quiet" data-action="train-career" data-uid="${uid}"
          data-career="${career}" data-next-rank="${nextRank}"${canTrain ? '' : ' disabled'}>${rank ? '进阶' : `成为${definition.name}`}</button>` : ''}
      </li>`;
    }).join('');
    const parents = profile.parents.length
      ? `<p class="frontier-growth-lineage">双亲 ${profile.parents.map((id) => escapeHtml(actorName(id))).join('、')}</p>` : '';
    const order = rules.careerOrderStatus(state, uid);
    const cost = order && costLabel(order.costs);
    const app = rules.residentAppearance ? rules.residentAppearance(state, uid) : null;
    const outfitNames = ['原色装束', '青石蓝装', '绯红绒装', '林苔绿装', '暮光紫装', '琥珀金装'];
    const buildText = app ? (app.widthScale > 1.03 ? '敦实' : app.widthScale < 0.96 ? '纤瘦' : '匀称') : '';
    const appTag = app ? `${buildText} · ${outfitNames[(app.outfitHue || 0) % outfitNames.length]}` : '';
    const content = `<div class="frontier-tech-root"><strong>${trait.name}</strong><small>天赋${appTag ? ` · ${appTag}` : ''}</small></div>
      <div class="expedition-growth-power"><b>远征战力 ${power.power}</b><small>${combatStatsLine(power)} · 前排基准</small>
      ${equipped ? `<small>${expeditionGear(equipped.id).name}</small>` : ''}</div>
      ${gearList ? `<details class="expedition-growth-gear"><summary>更换远征装备</summary>${gearList}</details>` : ''}
      <ol class="frontier-tech-branches frontier-growth-branches">${branches}</ol>
      <p class="frontier-growth-trait">${trait.description}</p>${parents}
      ${order ? `<div class="frontier-growth-order">
        <button type="button" class="frontier-primary" data-action="career-order" data-uid="${uid}"${order.canOrder ? '' : ' disabled'}>
          ${order.label}${cost ? ` · ${cost}` : ''}</button>${order.issue ? `<small>${escapeHtml(order.issue)}</small>` : ''}</div>` : ''}`;
    if (details.dataset.content !== content) {
      const gearOpen = details.querySelector('.expedition-growth-gear')?.open;
      details.dataset.content = content;
      details.innerHTML = content;
      if (gearOpen) details.querySelector('.expedition-growth-gear')?.setAttribute('open', '');
    }
  }

  function showTech() {
    const tree = trees[state.clan];
    if (!tree) return;
    showDialog(`${tree.name}科技`, '<div id="frontier-tech-details"></div><p id="frontier-tech-receipt" class="frontier-form-message" role="status"></p>', 'tech');
    refreshTechDetails();
  }

  function refreshTechDetails() {
    const details = $('frontier-tech-details');
    const nodes = rules.techStatus(state);
    const home = state.shelter ? `${state.shelter.level ?? 1} 级`
      : state.tasks.some(({ kind }) => kind === 'build') ? '待岛民搭建' : '放下首牌后建造';
    const branches = nodes.map((node) => {
      const mastered = node.status === 'researched';
      const need = node.missingPrerequisites?.map((id) => nodes.find((item) => item.id === id)?.name ?? id);
      const requirement = need?.length ? `先掌握${need.join('、')}` : `住居 ${node.requiresHomeLevel} 级`;
      const status = mastered ? '已掌握' : node.status === 'locked' ? `需要${requirement}`
        : !node.canResearch ? `还缺 ${costLabel(node.missing)}` : '可研习';
      return `<li class="frontier-tech-node" data-tech-id="${node.id}" data-tech-status="${node.status}">
        <h3>${node.name}<em class="frontier-tech-tag">${categoryNames[rules.techEffectTag(node)]}</em></h3><small>${node.tier} 阶 · ${node.track} · ${status}</small><p>${node.description}</p>
        ${mastered ? '' : `<button type="button" class="frontier-quiet" data-action="research-tech" data-tech-id="${node.id}"${node.canResearch ? '' : ' disabled'}>研习 · ${costLabel(node.costs)}</button>`}
      </li>`;
    }).join('');
    const content = `<div class="frontier-tech-root"><strong>${homeName()}</strong><small>${home}</small></div>
      <ol class="frontier-tech-branches">${branches}</ol>`;
    if (details.dataset.content !== content) {
      details.dataset.content = content;
      details.innerHTML = content;
    }
  }

  // 图鉴里的羊群卡直接读物种表：寿命、产出、掉落都从数据来，不把数字抄进
  // 文案里，改数值时不会留下一句对不上的话。
  function flockCodexStats() {
    const status = rules.flockStatus(state);
    const species = rules.species.ibex;
    // 老羊算在成体里（规则上照样能剪能挤），但展示时要拆开，否则三个数字加起来对不上总数。
    const prime = status.adults - status.old;
    const stages = [`成体 ${prime}`, `幼崽 ${status.young}`];
    if (status.old) stages.push(`老羊 ${status.old}`);
    const timing = [];
    if (status.count) timing.push(`最近一只还能活 ${status.daysLeft} 日`);
    if (status.breeding) timing.push(status.breedIn === 1 ? '明日添一只幼崽' : `${status.breedIn} 日后添一只幼崽`);
    if (status.sluggish) timing.push('只剩老羊，出产慢一半');
    const shear = status.actions.find(({ id }) => id === 'shear');
    const milk = status.actions.find(({ id }) => id === 'milk');
    const yieldLine = [
      // 份数随成体数走，图鉴也得读当日实际值，不能写死 ×1。
      `剪毛 每 ${shear.every} 日羊毛 ×${shear.gains.wool}`,
      `挤奶 每 ${milk.every} 日羊奶 ×${milk.gains.milk}`,
      `宰杀 羊肉 ×${species.butcher.mutton} · 生皮 ×${species.butcher.hide}`,
      `寿命 ${species.lifespan} 日 · 上限 ${species.breed.max} 只`,
    ].join(' · ');
    return `<small class="frontier-codex-stats">${stages.join(' · ')}${timing.length ? ` · ${timing.join('；')}` : ''}</small>
      <p class="frontier-codex-yield">${yieldLine}</p>`;
  }

  function showCodex() {
    if (!state.clan) return;
    // 图鉴不预告没见过的生灵：条目按「见过」逐条翻开，未知的只留一个问号，
    // 不露名字、产出和来历。
    const entries = rules.codexEntries(state);
    const known = entries.filter((entry) => entry.known);
    const rows = entries.map((entry) => {
      if (!entry.known) {
        return `<li class="frontier-codex-item" data-locked="true">
          <div class="frontier-codex-unknown" aria-hidden="true">?</div>
          <div><h3>？？？</h3><small>还没在岛上遇见</small></div></li>`;
      }
      // 有物种表的按个体数说话：一只牌放下带来的是一对，不是图上一个点。
      const count = entry.speciesId
        ? rules.speciesStatus(state, entry.speciesId).count
        : state.nodes.filter((node) => node.id === entry.id).length;
      const artworkId = entry.flock ? 'ibex' : entry.id;
      const artwork = `<div class="frontier-object-art">${paintedArt(artworkId, 'frontier-codex-art')}</div>`;
      const action = entry.speciesId
        ? `<button type="button" class="frontier-quiet" data-action="species-open" data-species="${entry.speciesId}">照看${escapeHtml(entry.name)}</button>` : '';
      const alias = entry.alias ? `<em class="frontier-codex-alias">${escapeHtml(entry.alias)}</em>` : '';
      const stats = entry.flock ? flockCodexStats() : '';
      return `<li class="frontier-codex-item">${artwork}<div>
        <h3>${escapeHtml(entry.name)}${alias}</h3>
        <small>${escapeHtml(entry.source)} · 岛上 ${count}</small>
        <p>${escapeHtml(entry.description)}</p>${stats}${action}</div></li>`;
    }).join('');
    showDialog('生灵图鉴', `<p class="frontier-form-message">已记录 ${known.length} / ${entries.length} · 岛上见过的生灵会逐条记在这里，没遇见的先留一个问号。</p>
      <ol class="frontier-codex-list">${rows}</ol>
      <p id="frontier-codex-receipt" class="frontier-form-message" role="status"></p>`, 'codex');
  }

  function inspectCamp(mode, uid = -2) {
    const artwork = mode === 'fire' ? paintedArt('campfire', 'frontier-card-art')
      : rules.homePlan(state).kind === 'shelter' ? paintedArt('workshop', 'frontier-card-art') : '';
    showDialog(mode === 'fire' ? '营火' : homeName(),
      `${artwork ? `<div class="frontier-object-art">${artwork}</div>` : ''}
      <div id="frontier-camp-details" data-uid="${uid}" aria-live="polite"></div>`, mode);
    refreshCampDetails();
  }

  function refreshCampDetails() {
    if (!dialog.open || !['fire', 'shelter'].includes(dialog.dataset.mode)) return;
    const details = $('frontier-camp-details');
    const uid = Number(details.dataset.uid);
    let content;
    if (dialog.dataset.mode === 'fire') {
      const fire = rules.campfireStatus(state, uid);
      if (!fire) {
        dialog.close();
        return;
      }
      const status = { building: '岛民正在围石、架木。', unlit: '石圈搭好了，岛民准备点火。',
        lit: '营火亮着。天黑后，火光会照到附近草地。', out: '火已熄灭，添木可以重新点亮。' };
      const tended = fire.refueling || !['lit', 'out'].includes(fire.stage);
      content = `<p>${fire.refueling ? '岛民带着木料来照看营火。' : status[fire.stage]}</p>`
        + (tended ? '' : `<button type="button" class="frontier-primary" data-action="refuel-fire" data-uid="${uid}"${rules.availableWood(state) < 1 ? ' disabled' : ''}>${fire.lit ? '续火' : '重新点火'} · 1 木</button>`);
    } else {
      const level = state.shelter?.level ?? 1;
      const work = state.tasks.find(({ kind }) => kind === 'shelter-upgrade');
      const costs = rules.shelterUpgradeCosts(state);
      const perk = rules.buildingUpgradePerk('shelter', state.clan, level);
      content = `<p>${level} 级${homeName()} · ${work ? `正在原址改建为 ${work.targetLevel} 级。` : '岛民干完活会来这里歇脚。'}</p>`
        + (perk?.current ? `<p class="frontier-muted">${escapeHtml(perk.current)}</p>` : '')
        + (perk?.next ? `<p class="frontier-muted">下级解锁：${escapeHtml(perk.next)}</p>` : '')
        + (costs && !work ? `<button type="button" class="frontier-primary" data-action="shelter-upgrade"${canAfford(costs) ? '' : ' disabled'}>原址升到 ${level + 1} 级 · ${costLabel(costs)}</button>` : '');
    }
    if (details.dataset.content !== content) {
      details.dataset.content = content;
      details.innerHTML = content;
    }
  }

  // 动物不派岛民去放，玩家自己动手。所有物种共用一个底部 sheet：
  // 动作从 speciesStatus 读，面板不再写死羊的剪毛/挤奶。
  let panelSpecies = null;
  const butcherHoldMs = 900;
  let butcherTimer = null;

  function setFlockHint(text, tone = 'info') {
    const hint = $('frontier-flock-hint');
    if (!hint) return;
    hint.dataset.tone = tone;
    hint.textContent = text;
  }

  const gainLabel = (gains) => Object.entries(gains).map(([id, count]) => `${rules.items[id]?.name ?? id} ×${count}`).join(' · ');

  function flockMarkup() {
    const status = rules.speciesStatus(state, panelSpecies ?? 'ibex');
    if (!status) return '<p>这里已经没有能照看的生灵了。</p>';
    const rows = status.actions.map((action) => {
      const note = !status.adults ? `还小，长到 ${status.entry.adultAt} 日才能用`
        : status.hungry ? '今天没吃够，取不了'
          : action.wait ? `还要等 ${action.wait} 日`
            : gainLabel(action.gains) + (action.favored ? ' · 吃到最爱，多一份' : '');
      return `<button type="button" class="frontier-flock-action" data-action="species-${action.id}"${action.can ? '' : ' disabled'}>
        <b>${action.label}</b><small>${note}</small></button>`;
    });
    if (status.butcher) {
      const gains = gainLabel(status.butcher.gains);
      // 窄屏三列里「羊肉 ×2 · 生皮 ×1」会被随机折行、末字落单，主动在两种收获之间换行。
      const note = status.butcher.wait ? `还要等 ${status.butcher.wait} 日` : gains.replace(' · ', '<br>');
      const hold = `${gains} · ${status.name} ${status.count}→${status.count - 1} · 不可撤销`;
      rows.push(`<button type="button" class="frontier-flock-action" data-action="species-butcher" data-hold="${hold}"${status.butcher.can ? '' : ' disabled'}>
        <b>宰杀</b><small>${note}</small></button>`);
    }
    // 数量、年龄构成、最近一次消失的倒计时都摆在动作上面：动物会自己老死，
    // 玩家得能提前看见，而不是某天打开面板发现少了一只。
    const parts = [`岛上还有 ${status.count} 只${status.name}`];
    parts.push(`成体 ${status.adults - status.old}`);
    if (status.young) parts.push(`幼崽 ${status.young}`);
    if (status.old) parts.push(`老${status.name} ${status.old}`);
    const notes = [];
    if (status.count && status.daysLeft > 0) notes.push(`最近一只还能活 ${status.daysLeft} 日`);
    if (status.breeding) notes.push(status.breedIn === 1 ? '明日添一只幼崽' : `${status.breedIn} 日后添一只幼崽`);
    if (status.sluggish) notes.push('只剩老羊，出产慢了一半');
    if (!status.count) notes.push('这里空了，岛上不会再有这一族');
    // 份数随成体数走：玩家宰掉一只后马上去看按钮，就能看到数字从 ×3 变成 ×2。
    const rule = status.actions.length
      ? `<p class="frontier-flock-note">每 ${status.unitPer} 只成体 1 份，最多 ${status.unitCap} 份。</p>` : '';
    const foodName = (id) => rules.items[id]?.name ?? id;
    const dietText = (status.diet ?? []).map(foodName).join('、');
    const favoriteText = status.favorite ? foodName(status.favorite) : '';
    const feed = status.feed?.per
      ? `<p class="frontier-flock-note">每天要吃 ${status.feed.due} 份食物：每 ${status.feed.per} 只成体 1 份，幼崽不另算。只吃${dietText}，不爱别的。</p>`
        + (favoriteText ? `<p class="frontier-flock-note">最爱${favoriteText}：吃到那天，下次取用每种多一份。${status.favored ? '今天就吃到了，取用有加成。' : ''}</p>` : '')
        + (status.hungry ? '<p class="frontier-flock-note">今天没喂饱：取用停一天，明天补上饲料就能取。</p>'
          : status.feed.short ? '<p class="frontier-flock-note">仓里没有它肯吃的余粮，今天没喂上。</p>' : '') : '';
    return `<p class="frontier-flock-lede">${parts.join(' · ')}。它们不会自己走进仓库，得你动手。</p>
      <p class="frontier-flock-note">${notes.join('；')}。</p>${rule}${feed}
      <div class="frontier-flock-actions">${rows.join('')}</div>
      <p id="frontier-flock-hint" class="frontier-form-message" role="status">取用有冷却；宰杀要按住 0.9 秒，且仓库得放得下全部收获。</p>`;
  }

  function refreshFlockDetails() {
    const details = $('frontier-flock-details');
    if (!details) return;
    const content = flockMarkup();
    if (details.dataset.content === content) return;
    details.dataset.content = content;
    details.innerHTML = content;
  }

  function showSpecies(id = 'ibex') {
    if (!state.clan || !rules.species[id]) return;
    panelSpecies = id;
    const status = rules.speciesStatus(state, id);
    showDialog(status.name, '<div id="frontier-flock-details"></div>', 'flock');
    refreshFlockDetails();
  }

  async function flockAction(kind) {
    const id = panelSpecies ?? 'ibex';
    const run = (current) => kind === 'butcher'
      ? rules.butcherSpecies(current, id) : rules.gatherSpecies(current, id, kind);
    const changed = await transact(run);
    if (changed) {
      if (dialog.open && dialog.dataset.mode === 'flock') refreshFlockDetails();
      return true;
    }
    setFlockHint(kind === 'butcher' ? '仓库放不下整份收获，先腾点地方。'
      : '现在取不了：看看是不是还在冷却，或者仓库放不下了。', 'warn');
    return false;
  }

  // 宰杀用长按防误触：v38 已禁居中小窗，所以按住时在按钮下方浮出后果，松手取消。
  function clearButcherHold() {
    if (butcherTimer !== null) clearTimeout(butcherTimer);
    butcherTimer = null;
    for (const button of document.querySelectorAll('[data-action="species-butcher"][data-holding]')) {
      delete button.dataset.holding;
    }
  }

  document.addEventListener('pointerdown', (event) => {
    const button = event.target.closest?.('[data-action="species-butcher"]');
    if (!button || button.disabled) return;
    clearButcherHold();
    button.dataset.holding = 'true';
    setFlockHint(button.dataset.hold, 'warn');
    butcherTimer = setTimeout(() => {
      butcherTimer = null;
      delete button.dataset.holding;
      flockAction('butcher');
    }, butcherHoldMs);
  });

  for (const type of ['pointerup', 'pointercancel', 'pointerleave']) {
    document.addEventListener(type, (event) => {
      if (!butcherTimer) return;
      const holding = document.querySelector('[data-action="species-butcher"][data-holding]');
      if (type === 'pointerleave' && event.target !== holding) return;
      clearButcherHold();
      setFlockHint('松手了，没有宰。要宰就按住不放。');
    });
  }

  function inspectNode(uid) {
    const node = state.nodes.find((entry) => entry.uid === uid);
    if (!node) return;
    if (node.id === 'granary') {
      showStorage();
      return;
    }
    if (node.id === 'campfire') {
      inspectCamp('fire', uid);
      return;
    }
    const card = rules.cards[node.id];
    const costs = rules.upgradeCosts(node);
    const bonds = state.bonds.filter(({ targetUid }) => targetUid === uid);
    const artwork = card.kind === 'person' && node.id !== 'settler-moth'
      ? `<div class="frontier-object-art frontier-founder-card" data-clan="${card.clan}">${portrait('frontier-card-art')}</div>`
      : illustrated.has(node.id)
      ? `<div class="frontier-object-art">${paintedArt(node.id, 'frontier-card-art')}</div>`
      : `<div class="frontier-object-art">${art(node.id)}</div>`;
    const ties = bonds.map(({ actorUid, familiarity }) => `<p>${escapeHtml(actorName(actorUid))} · 熟悉度 ${familiarity}/5</p>`).join('');
    const resident = card.kind === 'person';
    const animalActions = {
      idle: '附近走动', rest: '歇息', feed: '进食', peck: '啄地找吃的', graze: '低头吃草',
      sniff: '嗅闻地面', stalk: '伏在草间', curl: '蜷成一团', probe: '低头探查', follow: '跟着牧人', sleep: '睡觉',
      hop: '跳跃', swim: '在浅湾里划水', 'avoid-fire': '绕开火光', wade: '涉水找食',
    };
    const pose = engine?.getPose(uid)?.kind;
    const action = card.kind !== 'animal' ? '' : node.id === 'egret' && pose === 'probe' ? '低头探水' : animalActions[pose];
    const fruit = node.id === 'berry' ? { ripe: '枝头已挂熟果。', growing: '枝头长出了青果。', bare: '果实刚采完，等待新果长成。' }[rules.fruitStage(node, Math.floor(state.elapsedMs / dayMs) + 1)] : '';
    const spec = rules.species[node.id];
    const dayNow = Math.floor(state.elapsedMs / dayMs) + 1;
    const creature = spec ? rules.creaturesOf(state).find((c) => c.id === node.id) : null;
    const beh = spec?.behavior;
    const favName = spec?.favorite ? (rules.items[spec.favorite]?.name ?? spec.favorite) : '';
    const hasDiet = spec ? spec.diet.some((id) => (state.items?.[id] ?? 0) > 0) : false;
    const pettedToday = creature?.lastPetDay === dayNow;
    const eco = spec ? rules.ecologyStatus(state) : null;
    const ecoBuilds = eco?.constructions?.length ? ` · 生物设施：${eco.constructions.map((c) => c.name).join('、')}` : '';
    const creatureMeta = spec ? `<p>驯化度 ${creature?.tame ?? 0}/100${creature?.morphed && beh?.morph ? ` · 已蜕变「${beh.morph.name}」` : ''} · ${creature?.sickSince ? '生病中（喂食可治愈）' : '健康'}</p>${beh?.terraform?.label ? `<p>生态特性：${escapeHtml(beh.terraform.label)}</p>` : ''}${eco ? `<p>岛屿生态：肥沃 ${eco.fertility}/10 · 湿度 ${eco.humidity}/10 · 养分 ${eco.nutrients}${ecoBuilds}</p>` : ''}` : '';
    const nodeClan = node.variant ?? state.clan;
    const plan = card.kind === 'building' ? clanBuildingPlan(node.id, nodeClan) : null;
    const displayName = resident ? actorName(uid) : (plan?.name ?? card.name);
    const displayDesc = plan?.description ?? card.description;
    const perk = card.kind === 'building' ? rules.buildingUpgradePerk(node.id, nodeClan, node.level) : null;
    showDialog(displayName, `${artwork}<p>${displayDesc}</p>${action ? `<p>正在${action}</p>` : ''}${fruit ? `<p>${fruit}</p>` : ''}${creatureMeta}${ties}${resident ? residentDetails(uid) : ''}${card.kind === 'building' ? `<p>等级 ${node.level}/3${perk?.current ? ` · ${escapeHtml(perk.current)}` : ''}</p>${perk?.next ? `<p class="frontier-muted">下级解锁：${escapeHtml(perk.next)}</p>` : ''}` : ''}
      ${spec ? `<button type="button" class="frontier-quiet" data-action="pet-creature" data-species="${node.id}" data-uid="${uid}"${pettedToday ? ' disabled' : ''}>${pettedToday ? '今日已轻抚' : '轻抚互动 (+驯化)'}</button>` : ''}
      ${spec ? `<button type="button" class="frontier-quiet" data-action="feed-creature" data-species="${node.id}" data-uid="${uid}"${hasDiet ? '' : ' disabled'}>手喂${favName || '食物'}${creature?.sickSince ? '（治病）' : ''}</button>` : ''}
      ${spec ? `<button type="button" class="frontier-primary" data-action="species-open" data-species="${node.id}">照看${card.name} · 产出 / 宰杀</button>` : ''}
      ${costs ? `<button type="button" class="frontier-primary" data-action="upgrade" data-uid="${uid}"${canAfford(costs) ? '' : ' disabled'}>升到 ${(node.level ?? 1) + 1} 级 · ${costLabel(costs)}</button>` : ''}`);
  }

  function showFounders() {
    const offer = rules.founderOffer(state);
    if (!offer.length) return;
    const cards = offer.map((id) => {
      const clan = rules.clans[id];
      const leader = leaders[id];
      const starter = rules.cards[clan.starter].name;
      return {
        id,
        name: leader.name,
        role: `${clan.name} · ${starter}`,
        letter: leader.letter,
      };
    });
    showDialog('你要和谁登岛？', `<p class="frontier-founder-lede">雾海断了旧航路。轻点信封拆开密函，选一位愿意陪你在岛上落脚的同行者。</p>
      <div class="frontier-founder-offer founder-carousel" data-founder-index="0" data-pose="enter" data-flipped="false">
        <canvas class="founder-stage" aria-hidden="true"></canvas>
        <button type="button" class="founder-flip-hit" data-action="flip-founder" aria-label="拆封来信"></button>
      </div>
      <div class="founder-dossier" data-state="sealed">
        <p class="founder-dossier-hint">左右滑动换一封，轻点中间这封拆开。</p>
        <div class="founder-dossier-open" hidden>
          <p class="founder-dossier-letter"></p>
          <button type="button" class="frontier-primary" data-action="choose-founder">选定同行落岛</button>
        </div>
      </div>
      <label class="frontier-name-field" for="frontier-founder-name">给同行者取名（可选）
        <input id="frontier-founder-name" type="text" maxlength="24" autocomplete="off" placeholder="也可以沿用来信署名">
      </label><p class="frontier-form-message" role="status"></p>`, 'founders');
    founderStage = mountFounderStage(dialog.querySelector('.founder-carousel'), cards);
  }

  // Each letter is an extruded card: a rounded plate with real thickness.
  // The render loop writes rotation every frame. Yaw peaks at the halfway
  // point of a slot and keeps moving; it does not hold on the edge.
  function mountFounderStage(carousel, cards) {
    const THREE = window.THREE;
    const canvas = carousel.querySelector('canvas');
    if (!THREE || !canvas) return null;
    const CARD_W = 1.68;
    const CARD_H = CARD_W * (954 / 678);
    const CARD_D = 0.12;
    const SPREAD = CARD_W * 0.7;
    const ENTER_YAW = 84 * Math.PI / 180;
    let disposed = false;
    let raf = 0;
    let index = 0;
    let drag = 0;
    let dragTarget = 0;
    let enter = reducedMotion.matches ? 0 : 1;
    let pointerId = null;
    let startX = 0;
    let originDrag = 0;
    let moved = false;
    let release = null;
    let pointerSamples = [];
    let last = performance.now();
    let viewW = 0;
    let viewH = 0;
    let viewDpr = 0;
    const models = cards.map((card) => ({ ...card, open: false, flip: 0, flipTo: 0, mesh: null, pos: 0 }));
    const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
    renderer.setClearColor(0x000000, 0);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(28, 1, 0.05, 40);
    const geo = cardGeometry(THREE, CARD_W, CARD_H, CARD_D);
    const edgeMat = new THREE.MeshBasicMaterial({ color: 0x5c4034 });
    let backMat = edgeMat;
    const abort = new AbortController();
    const hit = carousel.querySelector('.founder-flip-hit');

    function resize() {
      const w = carousel.clientWidth;
      const h = carousel.clientHeight;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      if (w < 2 || h < 2 || (w === viewW && h === viewH && dpr === viewDpr)) return;
      viewW = w;
      viewH = h;
      viewDpr = dpr;
      renderer.setPixelRatio(dpr);
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      const fov = camera.fov * Math.PI / 180;
      const dist = (CARD_H * 0.5) / Math.tan(fov / 2) / 0.8;
      camera.position.set(0, CARD_H * 0.03, dist);
      camera.lookAt(0, -CARD_H * 0.01, 0);
      camera.updateProjectionMatrix();
    }

    function spreadPx() {
      return Math.max(1, carousel.clientWidth * 0.34);
    }

    function yawMag(t) {
      if (t <= 0.5) return (t / 0.5) * 86;
      return 86 - ((t - 0.5) / 0.5) * 46;
    }

    function restYaw(pos) {
      const t = Math.min(Math.abs(pos), 1);
      const sign = pos < 0 ? -1 : 1;
      return -sign * yawMag(t) * Math.PI / 180;
    }

    function dragFromSamples(now) {
      const shownAt = now;
      if (!pointerSamples.length) return dragTarget;
      const first = pointerSamples[0];
      if (shownAt <= first.t) return first.drag;
      const lastSample = pointerSamples[pointerSamples.length - 1];
      if (shownAt >= lastSample.t) {
        if (pointerSamples.length < 2) return lastSample.drag;
        const prev = pointerSamples[pointerSamples.length - 2];
        const span = Math.max(8, lastSample.t - prev.t);
        const vel = (lastSample.drag - prev.drag) / span;
        return lastSample.drag + vel * Math.min(span, shownAt - lastSample.t);
      }
      for (let i = 1; i < pointerSamples.length; i += 1) {
        const b = pointerSamples[i];
        if (shownAt <= b.t) {
          const a = pointerSamples[i - 1];
          const u = (shownAt - a.t) / Math.max(1, b.t - a.t);
          return a.drag + (b.drag - a.drag) * u;
        }
      }
      return lastSample.drag;
    }

    function place(dt, now) {
      if (pointerId != null) drag = dragFromSamples(now);
      else if (release) {
        const u = Math.min(1, (now - release.t0) / release.dur);
        drag = release.from + (release.to - release.from) * u;
        if (u >= 1) {
          const delta = release.delta;
          release = null;
          if (delta) index = (index + delta + models.length) % models.length;
          drag = 0;
          dragTarget = 0;
        }
      }
      if (!reducedMotion.matches && enter > 0) enter = Math.max(0, enter - dt / 680);
      else enter = 0;
      models.forEach((card) => {
        if (card.flip < card.flipTo) {
          const step = reducedMotion.matches ? Math.PI : (dt / 620) * Math.PI;
          card.flip = Math.min(card.flipTo, card.flip + step);
        }
        let pos = models.indexOf(card) - index + drag / spreadPx();
        const half = models.length / 2;
        while (pos > half) pos -= models.length;
        while (pos < -half) pos += models.length;
        card.pos = pos;
        const t = Math.min(Math.abs(pos), 1);
        const yaw = enter * ENTER_YAW + (1 - enter) * restYaw(pos) + card.flip;
        const x = pos * SPREAD * (1 - enter * 0.82);
        const z = enter * -0.4 - t * CARD_W * 0.95 + (card.flip / Math.PI) * (1 - t) * 0.42;
        card.mesh.position.set(x, 0, z);
        card.mesh.rotation.set(-0.05, yaw, 0);
        card.mesh.renderOrder = 10 - Math.round(t * 5);
      });
      const focus = models[index];
      const pose = enter > 0.02 ? 'enter' : 'rest';
      const flipped = focus.open && pose !== 'enter';
      const signature = `${index}|${flipped}|${pose}|${focus.id}`;
      if (signature !== carousel.dataset.signature) {
        carousel.dataset.signature = signature;
        carousel.dataset.pose = pose;
        carousel.dataset.flipped = flipped ? 'true' : 'false';
        carousel.dataset.founderIndex = String(index);
        carousel.dataset.clan = focus.id;
        carousel.dataset.letter = focus.letter;
        carousel.dataset.leader = focus.name;
        carousel.dataset.role = focus.role;
        if (hit) hit.setAttribute('aria-label', `拆封${focus.name}的来信`);
        syncFounderDossier(carousel);
      }
    }

    function frame(now) {
      if (disposed) return;
      const dt = Math.min(32, now - last);
      last = now;
      resize();
      if (models[0].mesh) place(dt, now);
      if (carousel.dataset.record === '1' && models[0].mesh) {
        const log = carousel._yawLog || (carousel._yawLog = []);
        if (log.length < 8000) {
          const focus = models[index];
          log.push([now, Number((focus.mesh.rotation.y * 180 / Math.PI).toFixed(3))]);
        }
      }
      renderer.render(scene, camera);
      raf = requestAnimationFrame(frame);
    }

    function flip() {
      if (carousel.dataset.suppressClick === 'true') return;
      if (enter > 0.02) return;
      const card = models[index];
      if (!card?.mesh || card.open) return;
      if (Math.abs(card.pos) > 0.45) return;
      card.open = true;
      card.flipTo = Math.PI;
      if (reducedMotion.matches) card.flip = Math.PI;
    }

    carousel.addEventListener('pointerdown', (event) => {
      if (event.button != null && event.button !== 0) return;
      if (event.target.closest('[data-action="choose-founder"]')) return;
      delete carousel.dataset.suppressClick;
      pointerId = event.pointerId;
      startX = event.clientX;
      originDrag = drag;
      dragTarget = drag;
      release = null;
      pointerSamples = [{ t: performance.now(), drag }];
      moved = false;
      enter = 0;
      carousel.setPointerCapture?.(event.pointerId);
    }, { signal: abort.signal });
    carousel.addEventListener('pointermove', (event) => {
      if (event.pointerId !== pointerId) return;
      const dx = event.clientX - startX;
      if (Math.abs(dx) > 8) moved = true;
      dragTarget = originDrag + dx;
      pointerSamples.push({ t: performance.now(), drag: dragTarget });
      if (pointerSamples.length > 16) pointerSamples.shift();
    }, { signal: abort.signal });
    const end = (event) => {
      if (event.pointerId !== pointerId) return;
      pointerId = null;
      const dx = event.clientX - startX;
      if (!moved) flip();
      if (moved) {
        carousel.dataset.suppressClick = 'true';
        setTimeout(() => { delete carousel.dataset.suppressClick; }, 0);
      }
      const threshold = Math.min(56, carousel.clientWidth * 0.14);
      let delta = 0;
      if (moved) {
        if (dx <= -threshold) delta = 1;
        else if (dx >= threshold) delta = -1;
      }
      const to = -delta * spreadPx();
      const from = drag;
      const dist = Math.abs(to - from);
      pointerSamples = [];
      release = {
        from,
        to,
        t0: performance.now(),
        dur: dist < 0.5 ? 1 : Math.max(320, Math.min(560, 340 + dist * 0.9)),
        delta,
      };
    };
    carousel.addEventListener('pointerup', end, { signal: abort.signal });
    carousel.addEventListener('pointercancel', end, { signal: abort.signal });

    resize();
    engine?.setPaused?.(true);
    raf = requestAnimationFrame(frame);
    const observer = new ResizeObserver(() => resize());
    observer.observe(carousel);

    // Group 1 is the +z cap, which faces the camera at yaw 0, so it wears the back.
    function assignMeshes(textures) {
      if (disposed) {
        textures.front.forEach((tex) => tex.dispose());
        textures.back.dispose();
        return;
      }
      backMat = new THREE.MeshBasicMaterial({ map: textures.back });
      models.forEach((card, i) => {
        const frontMat = new THREE.MeshBasicMaterial({
          map: textures.front[i],
          transparent: true,
          alphaTest: 0.5,
        });
        card.mesh = new THREE.Mesh(geo, [edgeMat, backMat, frontMat]);
        scene.add(card.mesh);
      });
    }
    buildCardTextures(THREE, models).then(assignMeshes).catch(() => {});

    return {
      flip,
      dispose() {
        if (disposed) return;
        disposed = true;
        engine?.setPaused?.(false);
        cancelAnimationFrame(raf);
        abort.abort();
        observer.disconnect();
        const dropped = new Set();
        models.forEach((card) => {
          scene.remove(card.mesh);
          const mats = card.mesh?.material;
          if (!Array.isArray(mats)) return;
          mats.forEach((mat) => {
            if (!mat || mat === edgeMat || dropped.has(mat)) return;
            dropped.add(mat);
            mat.map?.dispose();
            mat.dispose();
          });
        });
        edgeMat.dispose();
        geo.dispose();
        renderer.dispose();
        if (founderStage && founderStage.dispose === this.dispose) founderStage = null;
      },
    };
  }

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
      depth: d,
      bevelEnabled: false,
      curveSegments: 8,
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
    const pos = geo.getAttribute('position');
    const uv = geo.getAttribute('uv');
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    for (let i = 0; i < pos.count; i += 1) {
      if (Math.abs(normal.getZ(i)) < 0.5) continue;
      minX = Math.min(minX, pos.getX(i));
      maxX = Math.max(maxX, pos.getX(i));
      minY = Math.min(minY, pos.getY(i));
      maxY = Math.max(maxY, pos.getY(i));
    }
    const spanX = maxX - minX || 1;
    const spanY = maxY - minY || 1;
    for (let i = 0; i < pos.count; i += 1) {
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

  function loadImage(src) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error(src));
      img.src = src;
    });
  }

  function buildCardTextures(THREE, models) {
    const font = '"WenQuanYi Micro Hei", sans-serif';
    return Promise.all([
      loadImage('assets/founder-card-frame.png?v=25'),
      loadImage('assets/founder-card-back.webp'),
      ...models.map((card) => loadImage(`assets/card-art-f/${card.id}.webp${['human', 'orc', 'elf', 'dryad', 'fungi'].includes(card.id) ? '?v=3' : ''}`)),
    ]).then(([frame, back, ...arts]) => {
      const windowBox = interiorWindow(frame);
      const plate = plateBand(frame);
      const front = models.map((card, i) => {
        const canvas = document.createElement('canvas');
        canvas.width = frame.naturalWidth;
        canvas.height = frame.naturalHeight;
        const ctx = canvas.getContext('2d');
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        // The painting runs a few pixels under the gold, so the frame sits on
        // the picture. No sky-colored mat between the gold and the illustration.
        const bleed = 8;
        drawCover(ctx, arts[i], {
          x: windowBox.x - bleed,
          y: windowBox.y - bleed,
          w: windowBox.w + bleed * 2,
          h: windowBox.h + bleed * 2,
        });
        ctx.drawImage(frame, 0, 0, canvas.width, canvas.height);
        ctx.fillStyle = '#4a3218';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        const mid = canvas.width / 2;
        const band = (plate.y1 - plate.y0) * canvas.height;
        ctx.font = `700 ${Math.round(canvas.width * 0.052)}px ${font}`;
        ctx.fillText(`- ${card.name} -`, mid, (plate.y0 + 0.38 * (plate.y1 - plate.y0)) * canvas.height);
        ctx.font = `600 ${Math.round(canvas.width * 0.038)}px ${font}`;
        ctx.fillText(card.role, mid, (plate.y0 + 0.72 * (plate.y1 - plate.y0)) * canvas.height);
        if (band < 8) ctx.fillText(card.role, mid, canvas.height * 0.9);
        return canvasTexture(THREE, canvas);
      });
      const backCanvas = document.createElement('canvas');
      backCanvas.width = back.naturalWidth;
      backCanvas.height = back.naturalHeight;
      const bctx = backCanvas.getContext('2d');
      bctx.drawImage(back, 0, 0);
      bctx.fillStyle = '#2a1224';
      bctx.textAlign = 'center';
      bctx.textBaseline = 'middle';
      bctx.font = `600 ${Math.round(backCanvas.width * 0.072)}px ${font}`;
      if ('letterSpacing' in bctx) bctx.letterSpacing = '0.16em';
      bctx.fillText('云海来信', backCanvas.width / 2, backCanvas.height * 0.63);
      return { front, back: canvasTexture(THREE, backCanvas) };
    });
  }

  function canvasTexture(THREE, canvas) {
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 8;
    tex.needsUpdate = true;
    return tex;
  }

  function drawCover(ctx, img, box) {
    const scale = Math.max(box.w / img.naturalWidth, box.h / img.naturalHeight);
    const dw = img.naturalWidth * scale;
    const dh = img.naturalHeight * scale;
    ctx.drawImage(img, box.x + (box.w - dw) / 2, box.y + (box.h - dh) / 2, dw, dh);
  }

  function imageDataOf(img) {
    const canvas = document.createElement('canvas');
    canvas.width = img.naturalWidth;
    canvas.height = img.naturalHeight;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(img, 0, 0);
    return { canvas, data: ctx.getImageData(0, 0, canvas.width, canvas.height).data };
  }

  function interiorWindow(frame) {
    const { canvas, data } = imageDataOf(frame);
    const w = canvas.width;
    const h = canvas.height;
    const alphaAt = (x, y) => data[(y * w + x) * 4 + 3];
    const seen = new Uint8Array(w * h);
    const qx = [Math.floor(w / 2)];
    const qy = [Math.floor(h / 2)];
    seen[qy[0] * w + qx[0]] = 1;
    let minX = w;
    let maxX = 0;
    let minY = h;
    let maxY = 0;
    for (let head = 0; head < qx.length; head += 1) {
      const x = qx[head];
      const y = qy[head];
      if (alphaAt(x, y) > 16) continue;
      minX = Math.min(minX, x);
      maxX = Math.max(maxX, x);
      minY = Math.min(minY, y);
      maxY = Math.max(maxY, y);
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nx = x + dx;
        const ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
        const k = ny * w + nx;
        if (seen[k]) continue;
        seen[k] = 1;
        qx.push(nx);
        qy.push(ny);
      }
    }
    if (maxX <= minX) return { x: w * 0.1, y: h * 0.1, w: w * 0.8, h: h * 0.68 };
    // Full opening, scallops included. The gold frame is drawn on top.
    return { x: minX, y: minY, w: maxX - minX + 1, h: maxY - minY + 1 };
  }

  function plateBand(frame) {
    const { canvas, data } = imageDataOf(frame);
    const w = canvas.width;
    const h = canvas.height;
    let minY = h;
    let maxY = 0;
    for (let y = Math.floor(h * 0.62); y < h; y += 1) {
      for (let x = Math.floor(w * 0.22); x < w * 0.78; x += 3) {
        const i = (y * w + x) * 4;
        const r = data[i];
        const g = data[i + 1];
        const b = data[i + 2];
        const a = data[i + 3];
        if (a > 210 && r > 190 && g > 165 && b > 120 && r - b < 110) {
          minY = Math.min(minY, y);
          maxY = Math.max(maxY, y);
        }
      }
    }
    if (maxY <= minY) return { y0: 0.84, y1: 0.96 };
    return { y0: minY / h, y1: maxY / h };
  }

  function syncFounderDossier(carousel) {
    const dossier = carousel.parentElement?.querySelector('.founder-dossier');
    if (!dossier) return;
    const open = carousel.dataset.flipped === 'true' && carousel.dataset.pose !== 'enter';
    dossier.dataset.state = open ? 'open' : 'sealed';
    const hint = dossier.querySelector('.founder-dossier-hint');
    const panel = dossier.querySelector('.founder-dossier-open');
    if (hint) hint.hidden = open;
    if (panel) panel.hidden = !open;
    if (!open) return;
    const letter = dossier.querySelector('.founder-dossier-letter');
    if (letter) letter.textContent = carousel.dataset.letter || '';
    const choose = dossier.querySelector('[data-action="choose-founder"]');
    if (choose) choose.dataset.clan = carousel.dataset.clan || '';
  }

  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
  const introLength = 2100;
  let introPanelTimer = 0;
  let introPanel = 0;
  const introPanels = [
    {
      kicker: '序章 · 碎裂的云海',
      line: '昔日的大陆在云灾中碎裂，化作漂浮在天空里的孤岛，生灵也随之四散。',
      btn: '继续 (1/3)',
    },
    {
      kicker: '序章 · 循光降临',
      line: '你是能重聚生机的造物守望者。循着云海里最后一点未熄的余温，你来到了这座沉睡的浮岛。',
      btn: '继续 (2/3)',
    },
    {
      kicker: '序章 · 灯塔与归人',
      line: '岛上的古石坛曾是云海旅人的归巢灯塔。点亮它，流落云海的旅人与伴生生灵便会循光而来。',
      btn: '落到岛上',
    },
  ];

  function renderIntroPanel(index) {
    introPanel = Math.max(0, Math.min(introPanels.length - 1, index));
    const introEl = $('frontier-intro');
    const data = introPanels[introPanel];
    if (!introEl || !data) return;
    introEl.dataset.panel = String(introPanel);
    introEl.classList.remove('is-parting');
    introEl.querySelectorAll('.frontier-story-slide').forEach((el) => {
      el.classList.toggle('is-active', Number(el.dataset.slide) === introPanel);
    });
    introEl.querySelectorAll('.frontier-intro-dots span').forEach((el) => {
      el.classList.toggle('is-active', Number(el.dataset.dot) === introPanel);
    });
    const kickerEl = $('frontier-intro-kicker');
    const lineEl = $('frontier-intro-line');
    const nextBtn = $('frontier-intro-next');
    if (kickerEl) kickerEl.textContent = data.kicker;
    if (lineEl) lineEl.textContent = data.line;
    if (nextBtn) {
      nextBtn.hidden = false;
      nextBtn.textContent = data.btn;
    }
  }

  function startIslandSwoop() {
    clearTimeout(introPanelTimer);
    const introEl = $('frontier-intro');
    if (introEl) introEl.classList.add('is-parting');
    const began = performance.now();
    const home = window.IslandIsoMain.home;
    engine?.setView({ angle: home.angle + .52, pitch: home.pitch - .16, zoom: .66 });
    function frame(now) {
      const progress = Math.min(1, (now - began) / introLength);
      if (reducedMotion.matches || state.clan) {
        finishIntro();
        return;
      }
      if (progress === 1) {
        finishIntro();
        return;
      }
      const remaining = (1 - progress) ** 2.2;
      engine?.setView({ angle: home.angle + .52 * remaining, pitch: home.pitch - .16 * remaining, zoom: 1 - .34 * remaining });
      introFrame = requestAnimationFrame(frame);
    }
    introFrame = requestAnimationFrame(frame);
  }

  function advanceIntroPanel() {
    if (!introActive) return;
    if (introPanel < introPanels.length - 1) {
      renderIntroPanel(introPanel + 1);
    } else {
      startIslandSwoop();
    }
  }

  function finishIntro() {
    if (!introActive) return;
    clearTimeout(introPanelTimer);
    introActive = false;
    cancelAnimationFrame(introFrame);
    const introEl = $('frontier-intro');
    if (introEl) introEl.classList.remove('is-parting');
    const nextButton = $('frontier-intro-next');
    if (nextButton) nextButton.hidden = true;
    engine?.setView(window.IslandIsoMain.home);
    window.FrontierAudio?.play('altarPray');
    window.FrontierAudio?.setPhase('day');
    window.FrontierHaptics?.impact('medium');
    updateStage();
    maybeStartStoryTutorial();
  }

  // 序章过后进入沉浸式全屏教程：发现祭坛 → 首抽同行者 → 落下首张牌。
  function maybeStartStoryTutorial() {
    if (previewMode || introActive || state.clan || tutorialActive) return;
    tutorialActive = true;
    tutorialStep = 'discover-altar';
    updateStage();
    renderGuide();
    // 立即把祭坛同步给 3D 引擎：此时还没放过任何牌，sceneKey 的其余字段都没变，
    // 不等 render 的周期判定，直接 syncScene 让祭坛立牌 + 光环当场出现。
    syncScene();
  }

  let wakeTimer = 0;
  function playWakeIntro() {
    const eyelids = $('frontier-eyelids');
    if (!eyelids) return;
    clearTimeout(wakeTimer);
    if (previewMode || state.clan || reducedMotion.matches) {
      eyelids.classList.remove('is-waking');
      eyelids.hidden = true;
      return;
    }
    eyelids.hidden = false;
    eyelids.classList.remove('is-waking');
    void eyelids.offsetWidth;
    eyelids.classList.add('is-waking');
    wakeTimer = setTimeout(() => {
      eyelids.classList.remove('is-waking');
      eyelids.hidden = true;
    }, 1600);
  }

  function startIntro() {
    if (state.clan || reducedMotion.matches) {
      playWakeIntro();
      return;
    }
    playWakeIntro();
    try {
      const key = `${saveKey}:intro`;
      if (sessionStorage.getItem(key) === String(state.seed)) return;
      sessionStorage.setItem(key, String(state.seed));
    } catch {
      // A session without storage can still play the scene.
    }
    introActive = true;
    updateStage();
    renderIntroPanel(0);
  }

  // 布阵落点：点一下战场就把当前选中的兵种放到部署区。
  expedition.addEventListener('click', (event) => {
    const field = event.target.closest('[data-deploy-field]');
    if (!field || deploySelected == null) return;
    if (field.classList.contains('is-three')) return;
    const run = activeExpedition()?.expedition;
    if (run?.status !== 'deploy') return;
    const rect = field.getBoundingClientRect();
    const x = Math.max(12, Math.min(88, (event.clientX - rect.left) / rect.width * 100));
    const y = Math.max(80, Math.min(92, (event.clientY - rect.top) / rect.height * 100));
    actExpedition({ type: 'deploy', uid: deploySelected, x: Math.round(x * 10) / 10, y: Math.round(y * 10) / 10 });
  });

  function showCardDetail(uid) {
    const entry = state.hand.find((c) => c.uid === uid);
    if (!entry) return;
    const { id } = entry;
    const card = rules.cards[id];
    const region = mist[id];
    const name = region ? `雾域 · ${region.terrainName}` : cardName(id);
    const payment = costLabel(rules.handCosts(entry));
    const costText = payment || '免费落地';
    const person = card.kind === 'person';
    const descendant = person && entry.uid != null && rules.residentGrowth(state, entry.uid)?.parents.length > 0;
    const kindLabel = region ? '雾域' : (descendant ? '后辈' : kindNames[card.kind]);
    const detail = region?.clue ?? card.description ?? '';
    const artId = person && id !== 'settler-moth' ? card.clan : id;
    const artSrc = `assets/card-art-f/${artId}.webp${['human', 'orc', 'elf', 'dryad', 'fungi'].includes(artId) ? '?v=3' : ''}`;
    const sp = rules.species?.[id];
    const tags = [...(rules.cardTags?.(id) || [])].slice(0, 3);
    const stampText = `${kindLabel}${entry.free ? ' · 免费首张' : ''}`;

    const footprintText = card.kind === 'land'
      ? '岛边空位拼接'
      : (card.footprint === 0 ? '自由漫步（不占格）' : `${card.footprint || 1} 格空地`);

    const baseRows = [
      { label: '放置消耗', value: costText },
      { label: '落点需求', value: footprintText },
    ];
    const ecoRows = [];

    if (sp) {
      const periodicEntries = sp.periodic ? Object.values(sp.periodic) : [];
      if (periodicEntries.length) {
        const p = periodicEntries[0];
        const givesText = Object.entries(p.gives || {}).map(([itemId, qty]) => `${rules.items?.[itemId]?.name || itemId}×${qty}`).join('、');
        baseRows.push({ label: '周期产出', value: `每 ${p.every} 天 · ${p.label || '产出'}（${givesText}）` });
      } else if (sp.habitats?.length) {
        baseRows.push({ label: '偏好栖息', value: sp.habitats.join(' / ') });
      }
      if (sp.diet?.length) {
        const dietNames = sp.diet.map((d) => rules.items?.[d]?.name || d).join(' / ');
        const fav = sp.favorite ? `（最爱${rules.items?.[sp.favorite]?.name || sp.favorite}）` : '';
        ecoRows.push({ label: '主要食性', value: `${dietNames}${fav}` });
      }
      if (sp.lifespan) {
        ecoRows.push({ label: '自然寿元', value: `约 ${sp.lifespan} 天（第 ${sp.adultAt || 2} 天成年）` });
      }
      if (sp.butcher) {
        const bText = Object.entries(sp.butcher).map(([itemId, qty]) => `${rules.items?.[itemId]?.name || itemId}×${qty}`).join(' · ');
        ecoRows.push({ label: '屠宰收获', value: bText });
      } else if (sp.habitats?.length) {
        ecoRows.push({ label: '偏好栖息', value: sp.habitats.join(' / ') });
      }
    } else if (person) {
      baseRows.push({ label: '所属部族', value: rules.clans?.[card.clan]?.name || '行者' });
      ecoRows.push({ label: '来历身份', value: descendant ? '岛上新生后辈' : '初登浮岛同行者' });
      ecoRows.push({ label: '日常去向', value: '可于议事、采集与建设中出力' });
      ecoRows.push({ label: '成长特性', value: '随日子增长可培养专长职业' });
    } else if (card.kind === 'plant') {
      baseRows.push({ label: '生态作用', value: id === 'berry' ? '周期结熟果 · 供采摘喂养' : '提供林荫庇护与每日木材' });
      ecoRows.push({ label: '生长特性', value: id === 'berry' ? '熟果采摘后可周期再生' : '提升岛屿林木与绿意' });
      ecoRows.push({ label: '邻近联动', value: '适合放在生灵活动区域旁' });
      ecoRows.push({ label: '放置提示', value: '按住手牌拖到岛上空地即可' });
    } else if (card.kind === 'building') {
      const effectMap = {
        campfire: '聚拢暖意 · 首次点火得野果',
        workshop: '每日随等级额外产出木材',
        granary: '每级 +8木 / +6食 / +6石库容',
      };
      baseRows.push({ label: '建筑效果', value: effectMap[id] || '营地功能设施' });
      const coClans = (id === 'granary' || id === 'workshop') ? presentIslandClans() : [];
      const activeVar = coClans.includes(selectedBuildVariant) ? selectedBuildVariant : (entry.variant ?? state.clan);
      if (coClans.length > 1) {
        const clanLabel = (c) => rules.clans?.[c]?.name ?? c;
        const plan = clanBuildingPlan(id, activeVar);
        baseRows.push({ label: '共居风格', value: `${clanLabel(activeVar)} · ${plan?.name ?? name}` });
      }
      ecoRows.push({ label: '升级方式', value: '点击岛上已建成的设施可升级' });
      ecoRows.push({ label: '营地联动', value: '提升整体聚落运转效率' });
      ecoRows.push({ label: '放置提示', value: '按住手牌拖到岛上空地即可' });
    } else if (card.kind === 'land' || region) {
      baseRows.push({ label: '地形特性', value: region ? '解锁雾域探索与遗迹' : '扩展浮岛边界与资源' });
      ecoRows.push({ label: '附带物产', value: region ? '含未知地形与奇遇' : '自带草木与伴生生灵' });
      ecoRows.push({ label: '拼接规则', value: '拖至岛边发光虚框处即可拼接' });
      ecoRows.push({ label: '生态联动', value: '新地块会融入同一座连续浮岛' });
    }

    const baseLore = sp?.description || detail || '按住底部手牌直接拖到岛上空地即可放置。';
    const ecoLore = sp
      ? `生态定位：${tags.join('、') || '岛屿生灵'}，建议放置在${sp.habitats?.join('或') || '开阔'}附近。`
      : detail || '拖动卡牌到岛上高亮区域即可落位。';

    const renderRowsHtml = (list) => list.slice(0, 3).map((r) => `<div class="frontier-scroll-row">
      <span>${escapeHtml(r.label)}</span><strong>${escapeHtml(r.value)}</strong>
    </div>`).join('');

    const coClans = (id === 'granary' || id === 'workshop') ? presentIslandClans() : [];
    const activeVar = coClans.includes(selectedBuildVariant) ? selectedBuildVariant : (entry.variant ?? state.clan);
    const variantPickerHtml = coClans.length > 1
      ? `<div class="frontier-scroll-tags" style="margin:6px 0 10px;display:flex;flex-wrap:wrap;gap:6px;">${coClans.map((c) => {
          const clanTitle = rules.clans?.[c]?.name ?? c;
          const bName = clanBuildingPlan(id, c)?.name ?? name;
          const isOn = c === activeVar;
          return `<button type="button" class="${isOn ? 'frontier-primary' : 'frontier-quiet'}" data-action="pick-build-variant" data-variant="${escapeHtml(c)}" data-uid="${uid}" style="padding:4px 10px;font-size:12px;">${escapeHtml(clanTitle)} · ${escapeHtml(bName)}</button>`;
        }).join('')}</div>`
      : '';

    const markup = `<section class="frontier-scroll-panel">
      <div class="frontier-scroll-banner">
        <img class="${person ? 'is-person' : 'is-subject'}" src="${escapeHtml(artSrc)}" alt="${escapeHtml(name)}">
        <div class="frontier-scroll-banner-mask"></div>
        <span class="frontier-scroll-stamp">${escapeHtml(stampText)}</span>
        <div class="frontier-scroll-banner-foot">
          <h3>${escapeHtml(name)}</h3>
          ${tags.length ? `<div class="frontier-scroll-tags">${tags.map((t) => `<span>${escapeHtml(t)}</span>`).join('')}</div>` : ''}
        </div>
      </div>
      <div class="frontier-scroll-body">
        <div class="frontier-scroll-tabs" role="tablist">
          <button type="button" class="is-on" data-scroll-tab="base" role="tab" aria-selected="true">基础属性</button>
          <button type="button" data-scroll-tab="eco" role="tab" aria-selected="false">生态与产出</button>
        </div>
        <div class="frontier-scroll-rows" data-scroll-rows>${renderRowsHtml(baseRows)}</div>
        <p class="frontier-scroll-desc" data-scroll-desc>${escapeHtml(baseLore)}</p>
        ${variantPickerHtml}
        <div class="frontier-card-detail-actions">
          <button type="button" class="frontier-primary" data-action="select-for-place" data-uid="${uid}">放置到岛上</button>
          <button type="button" class="frontier-quiet" data-action="close-dialog">关闭</button>
        </div>
      </div>
    </section>`;
    showDialog('卡牌详情', markup, 'card-detail');
    const bodyEl = $('frontier-dialog-body');
    const tabsEl = bodyEl.querySelector('.frontier-scroll-tabs');
    const rowsEl = bodyEl.querySelector('[data-scroll-rows]');
    const descEl = bodyEl.querySelector('[data-scroll-desc]');
    tabsEl?.addEventListener('click', (event) => {
      const btn = event.target.closest('button[data-scroll-tab]');
      if (!btn) return;
      const isEco = btn.dataset.scrollTab === 'eco';
      tabsEl.querySelectorAll('button').forEach((b) => {
        const active = b === btn;
        b.classList.toggle('is-on', active);
        b.setAttribute('aria-selected', active ? 'true' : 'false');
      });
      if (rowsEl) rowsEl.innerHTML = renderRowsHtml(isEco ? ecoRows : baseRows);
      if (descEl) descEl.textContent = isEco ? ecoLore : baseLore;
    });
  }

  function showJournalDialog() {
    const rows = $('frontier-journal-list')?.innerHTML || '';
    const content = rows
      ? `<ol class="frontier-journal-modal-list">${rows}</ol>`
      : '<p class="frontier-muted">岛上暂时风平浪静，还没有新的见闻记录。</p>';
    showDialog('岛上见闻 · 日志', content, 'journal');
  }

  document.addEventListener('click', async (event) => {
    const button = event.target.closest('[data-action]');
    if (!button || button.disabled) return;
    const uid = Number(button.dataset.uid ?? button.dataset.dragNode);
    switch (button.dataset.action) {
      case 'founder':
        showFounders();
        break;
      case 'next-intro-panel':
        window.FrontierAudio?.play('uiClick');
        window.FrontierHaptics?.impact('light');
        advanceIntroPanel();
        break;
      case 'skip-intro':
        window.FrontierAudio?.play('uiClick');
        window.FrontierHaptics?.impact('light');
        finishIntro();
        break;
      case 'flip-founder': {
        const carousel = button.closest('.founder-carousel');
        if (carousel?.dataset.suppressClick === 'true') {
          delete carousel.dataset.suppressClick;
          break;
        }
        founderStage?.flip();
        break;
      }
      case 'choose-founder': {
        const slot = button.closest('.founder-carousel-slot');
        const carousel = button.closest('.founder-carousel');
        if (carousel?.dataset.suppressClick === 'true') {
          delete carousel.dataset.suppressClick;
          break;
        }
        if (slot && slot.dataset.active !== 'true') break;
        const input = $('frontier-founder-name');
        const requestedName = input.value.trim();
        const opened = Array.from(requestedName).length <= 12 && await transact((current) => {
          const next = rules.open(current, Date.now(), button.dataset.clan, { deferLeader: true });
          if (!next) return null;
          const named = requestedName ? rules.rename(next, -1, requestedName) : next;
          if (named) arrivalUntil = performance.now() + 1800;
          return named;
        });
        if (opened) {
          dialog.close();
          setHint();
          hand.querySelector('button')?.focus({ preventScroll: true });
        } else if (!state.clan && dialog.open) {
          $('frontier-dialog-body').querySelector('.frontier-form-message').textContent = '名字请写在 12 个字符以内。';
          input.focus();
        }
        break;
      }
      case 'leader': inspectLeader(); break;
      case 'growth': showGrowth(uid); break;
      case 'train-career': {
        const { career, nextRank } = button.dataset;
        const seed = state.seed;
        const changed = await transact((current) => current.seed === seed
          && rules.careerStatus(current, uid).some((branch) => branch.career === career && branch.nextRank === Number(nextRank))
          ? rules.chooseCareer(current, uid, career) : null);
        const receipt = $('frontier-growth-receipt');
        if (dialog.open && dialog.dataset.mode === 'growth' && receipt) {
          receipt.dataset.result = changed ? 'ok' : 'error';
          receipt.textContent = changed ? `已完成「${careers[career].nodes[Number(nextRank) - 1].name}」训练。` : '训练条件已变化，请查看当前进度。';
        }
        break;
      }
      case 'career-order': {
        const label = rules.careerOrderStatus(state, uid)?.label;
        const seed = state.seed;
        if (await transact((current) => current.seed === seed ? rules.assignCareerWork(current, uid) : null)) {
          dialog.close();
          signalMoment(`${label}已安排`, `${actorName(uid)}会亲自去做。`, 'start', engine?.getPose(uid) ?? siteAt(uid), true);
        }
        break;
      }
      case 'tech': showTech(); break;
      case 'codex': showCodex(); break;
      case 'flock-open': showSpecies('ibex'); break;
      case 'species-open': showSpecies(button.dataset.species ?? 'ibex'); break;
      case 'pet-creature': {
        const sp = button.dataset.species;
        const targetUid = Number(button.dataset.uid);
        const dayNow = Math.floor(state.elapsedMs / dayMs) + 1;
        let tameOut = 0;
        if (await transact((current) => {
          const res = rules.petCreature(current, sp, dayNow);
          if (!res) return null;
          tameOut = res.tame;
          return res.state;
        })) {
          engine?.pingStandee?.('node', sp);
          setHint(`轻抚了它，驯化度提升至 ${tameOut}/100。`, 'ok');
          inspectNode(targetUid);
        }
        break;
      }
      case 'feed-creature': {
        const sp = button.dataset.species;
        const targetUid = Number(button.dataset.uid);
        const dayNow = Math.floor(state.elapsedMs / dayMs) + 1;
        let feedRes = null;
        if (await transact((current) => {
          const res = rules.handFeedCreature(current, sp, dayNow);
          if (!res) return null;
          feedRes = res;
          return res.state;
        })) {
          engine?.pingStandee?.('node', sp);
          setHint(feedRes.cured ? '喂食并照料好了它的病，恢复健康。' : feedRes.morphed ? '喂食后触发了蜕变！' : `手喂了${feedRes.favorite ? '最爱食物' : '食物'}，驯化度 ${feedRes.tame}/100。`, 'ok');
          inspectNode(targetUid);
        }
        break;
      }
      case 'species-butcher':
        // 点一下不宰：先把「按住 0.9 秒」这件事说出来。
        setFlockHint('长按 0.9 秒才会动手，这一步无法撤销。', 'warn');
        break;
      case 'research-tech': {
        const id = button.dataset.techId;
        const seed = state.seed;
        const changed = await transact((current) => current.seed === seed ? rules.research(current, id) : null);
        if (dialog.open && dialog.dataset.mode === 'tech') {
          const tech = rules.techStatus(state).find((node) => node.id === id);
          const receipt = $('frontier-tech-receipt');
          receipt.dataset.result = changed ? 'ok' : 'error';
          receipt.textContent = changed ? `已掌握「${tech.name}」。` : '研习条件已变化，请查看当前进度。';
        }
        break;
      }
      case 'agenda': await collectAgenda(button.dataset.agenda); break;
      case 'storage': showStorage(); break;
      case 'survival': showIsland('survival'); break;
      case 'wellbeing': showIsland('wellbeing'); break;
      case 'mist-open': showMist(uid); break;
      case 'mist-enter':
        enteredRuinFor = uid;
        refreshMistDetails();
        break;
      case 'mist-exit':
        enteredRuinFor = null;
        dialog.close();
        break;
      case 'mist-decide': {
        const { choice } = button.dataset;
        if (!await transact((current) => rules.decideMist(current, uid, choice)) && dialog.dataset.mode === 'mist') {
          $('frontier-mist-feedback').textContent = '条件有变化，请查看当前进度和材料。';
        }
        break;
      }
      case 'mist-answer': {
        const { answer } = button.dataset;
        if (await transact((current) => rules.solveMist(current, uid, answer))) {
          if (mistByUid(uid)?.phase === 'battle') showFormation(uid);
        } else if (dialog.open && dialog.dataset.mode === 'mist') {
          $('frontier-mist-feedback').textContent = '符印没有回应。再看看石门上的字。';
        }
        break;
      }
      case 'expedition-formation': showFormation(uid); break;
      case 'expedition-select': {
        const index = formation.findIndex((member) => member.uid === uid);
        if (index >= 0) formation.splice(index, 1);
        else if (formation.length < 3) {
          const regionUid = Number($('frontier-expedition-formation').dataset.uid);
          const member = rules.expeditionRoster(state, regionUid).find((entry) => entry.uid === uid && entry.available);
          if (member) formation.push({ ...member, row: !formation.some(({ row }) => row === 'front') || member.career === 'warrior' ? 'front' : 'back' });
        }
        refreshFormation();
        break;
      }
      case 'expedition-row': {
        const member = formation.find((entry) => entry.uid === uid);
        if (member) member.row = button.dataset.row;
        refreshFormation();
        break;
      }
      case 'expedition-start': {
        const next = { front: 0, back: 0 };
        const members = formation.map(({ uid: id, row }) => ({ uid: id, row, slot: next[row]++ }));
        if (await expeditionMutation((current) => rules.startExpedition(current, uid, members), 'frontier-expedition-form-message')) {
          setExpeditionOpen(uid);
          startExpeditionAuto();
        }
        break;
      }
      case 'expedition-resume': if (mistByUid(uid)?.expedition) { setExpeditionOpen(uid); stopExpeditionAuto(false); } break;
      case 'raid-zoom-in': raid3D?.zoomBy?.(1.25); break;
      case 'raid-zoom-out': raid3D?.zoomBy?.(.8); break;
      case 'expedition-deploy-select':
        deploySelected = Number(button.dataset.uid);
        expeditionKey = '';
        renderExpedition();
        break;
      case 'expedition-start-raid':
        await actExpedition({ type: 'startRaid' });
        break;
      case 'expedition-auto': {
        const run = activeExpedition()?.expedition;
        if (run?.status === 'fighting') { setRaidPaused(!raidPaused); break; }
        if (run?.status === 'deploy') {
          if (expeditionAuto) stopExpeditionAuto();
          else startExpeditionAuto();
          break;
        }
        if (expeditionAuto) stopExpeditionAuto();
        else startExpeditionAuto();
        break;
      }
      case 'expedition-speed': {
        expeditionSpeed = expeditionSpeed === 1 ? 2 : 1;
        const speedButton = expedition.querySelector('[data-action="expedition-speed"]');
        if (speedButton) {
          speedButton.textContent = `${expeditionSpeed}×`;
          speedButton.setAttribute('aria-label', `推演速度，当前 ${expeditionSpeed} 倍`);
        }
        expeditionKey = '';
        if (raidPlayback) scheduleRaidFrame();
        else renderExpedition();
        if (expeditionAuto && !raidPlayback) scheduleExpeditionAuto();
        break;
      }
      case 'expedition-retreat':
        stopExpeditionAuto(false);
        showDialog('撤回小队？', '<p>这一趟找到的物资会留在原处。下次可以重新整队出发。</p><button type="button" class="frontier-primary" data-action="expedition-return">确认撤回</button> <button type="button" class="frontier-quiet" data-action="close">继续探索</button>', 'expedition-retreat');
        break;
      case 'expedition-return': {
        stopExpeditionAuto(false);
        const region = activeExpedition();
        if (!region || region.uid !== expeditionUid) break;
        const { revision, status } = region.expedition;
        if (await expeditionMutation((current) => current.lands.find((land) => land.uid === region.uid)?.expedition?.revision === revision
          ? rules.returnExpedition(current, region.uid) : null, 'expedition-feedback')) {
          if (dialog.open) dialog.close();
          setExpeditionOpen(null);
          if (region.expeditionOutcome?.victory) showMist(region.uid);
          else {
            if (status === 'complete') {
              const result = mistByUid(region.uid);
              const ending = expeditionEnding(region, result.expeditionOutcome?.ending);
              signalMoment(ending?.label ?? '海图带回来了', ending?.detail ?? '雾铃渡的外沿已开放。', 'success', state.leader, true);
            }
            showExpeditionResult(region.uid);
          }
        }
        break;
      }
      case 'expedition-report': showExpeditionResult(uid); break;
      case 'expedition-claim':
        if (await expeditionMutation((current) => rules.claimExpeditionSupplies(current, uid), 'frontier-expedition-report-message')) {
          $('frontier-expedition-report-message').textContent = '已把能装下的补给搬回仓库。';
        }
        break;
      case 'expedition-equip':
        if (await expeditionMutation((current) => rules.equipExpeditionGear(current, button.dataset.gear, Number(button.dataset.owner)), 'frontier-expedition-report-message')) {
          $('frontier-expedition-report-message').textContent = '装备已交给岛民。';
        }
        break;
      case 'expedition-growth-equip': {
        const remove = button.dataset.remove === 'true';
        if (await expeditionMutation((current) => rules.equipExpeditionGear(current, button.dataset.gear, remove ? null : uid), 'frontier-growth-receipt')) {
          const receipt = $('frontier-growth-receipt');
          if (receipt) receipt.textContent = remove ? '已卸下装备。' : '已穿戴，战力已更新。';
        }
        break;
      }
      case 'mist-travel':
        if (await transact((current) => rules.travelMist(current, uid))) {
          dialog.close();
          signalMoment('已到对岸', '可以在干地摆放或沿边扩地。', 'success', state.leader, true);
        }
        break;
      case 'mist-trade':
        if (await transact((current) => rules.tradeMist(current, uid)) && dialog.dataset.mode === 'mist') {
          $('frontier-mist-feedback').textContent = '补给已交换。';
        }
        break;
      case 'creature-cards': {
        if (!showcaseMode) break;
        const cards = [...featuredCreatures].map((id) => {
          const node = state.nodes.find((entry) => entry.id === id);
          return cardMarkup({ id }, `data-action="node" data-uid="${node?.uid ?? ''}"`);
        });
        showDialog('三种生物的卡面', `<div class="frontier-offer frontier-creature-offer">${cards.join('')}</div>`);
        break;
      }
      case 'creature-replay':
        if (showcaseMode) {
          await transact(() => rules.showcase(Date.now()));
          $('frontier-journal').open = false;
          adjustView(window.IslandIsoMain.home);
          setHint();
        }
        break;
      case 'tutorial-council':
      case 'ritual-council':
      case 'council': showCouncil(); break;
      case 'continent-founder': $('frontier-founder').click(); break;
      case 'continent-hand': {
        const first = state.hand.find(({ free }) => free);
        if (first) {
          chosenUid = first.uid;
          setHint(`按住「${rules.cards[first.id].name}」，拖到岛上任一块空地。`);
          render();
        }
        break;
      }
      case 'continent-council': showCouncil(); break;
      case 'continent-mist': showMist(uid); break;
      case 'continent-expedition': showFormation(uid); break;
      case 'continent-result': showExpeditionResult(uid); break;
      case 'fast-forward':
        if (await transact((current) => rules.fastForward(current, Date.now()))) setHint();
        break;
      case 'dismiss-guide':
        setGuide({ relocated: true, gesture: 3 });
        renderGuide();
        break;
      case 'advance-gesture-lesson':
        setGuide({ gesture: Math.min(3, guideOf().gesture + 1) });
        renderGuide();
        break;
      case 'ack-unlock':
        ackUnlock(button.dataset.track);
        break;
      case 'decide-proposal':
        if (!await transact((current) => rules.decideAssembly(current, button.dataset.proposalId, button.dataset.optionId))) {
          const message = $('frontier-dialog-body').querySelector('.frontier-form-message');
          if (dialog.dataset.mode === 'council' && message) message.textContent = '这件议事已经处理，或条件有变化。';
        }
        break;
      case 'welcome-descendant': {
        const a = Number(button.dataset.parentA);
        const b = Number(button.dataset.parentB);
        const seed = state.seed;
        if (await transact((current) => current.seed === seed ? rules.welcomeDescendant(current, a, b) : null)) {
          dialog.close();
          signalMoment('后辈牌已入手', '拖到空地，让后辈加入营地。', 'success', null, true);
        } else if (dialog.open && dialog.dataset.mode === 'council') {
          $('frontier-dialog-body').querySelector('.frontier-form-message').textContent = '这项家系提议已经处理，或条件有变化。';
        }
        break;
      }
      case 'shelter': inspectCamp('shelter'); break;
      case 'refuel-fire':
        if (await transact((current) => rules.refuelCampfire(current, uid))) {
          dialog.close();
          setHint('岛民带着木料去照看营火了。', 'ok');
        }
        break;
      case 'shelter-upgrade':
        if (await transact(rules.upgradeShelter)) {
          dialog.close();
          setHint();
          signalMoment(`${homeName()}开始扩建`, '岛民会在原地施工。', 'start', state.shelter, true);
        }
        break;
      case 'ritual': await beginRitual(); break;
      case 'ritual-draw':
        if (openingDraw) break;
        openingDraw = true;
        try {
          if (await transact(rules.drawRitual) && state.offer.length) showOffer(true);
        } finally {
          openingDraw = false;
        }
        break;
      case 'open-recycle-warehouse':
        recycleSelection = {};
        showRecycleWarehouse();
        break;
      case 'open-recycle-from-warehouse': {
        const itemId = button.dataset.item || '';
        recycleSelection = {};
        showRecycleWarehouse(itemId);
        break;
      }
      case 'inspect-warehouse-item': {
        const itemId = button.dataset.item || '';
        selectedWarehouseItem = selectedWarehouseItem === itemId ? '' : itemId;
        refreshStorageDetails();
        break;
      }
      case 'recycle-toggle': {
        const itemId = button.dataset.item;
        if (!itemId) break;
        const max = rules.itemCount(state, itemId);
        const cur = recycleSelection[itemId] || 0;
        recycleSelection[itemId] = cur < max ? cur + 1 : 0;
        if (recycleSelection[itemId] === 0) delete recycleSelection[itemId];
        showRecycleWarehouse();
        break;
      }
      case 'recycle-dec': {
        const itemId = button.dataset.item;
        if (!itemId) break;
        const cur = recycleSelection[itemId] || 0;
        if (cur > 1) recycleSelection[itemId] = cur - 1;
        else delete recycleSelection[itemId];
        showRecycleWarehouse();
        break;
      }
      case 'recycle-clear':
        recycleSelection = {};
        showRecycleWarehouse();
        break;
      case 'recycle-confirm': {
        const entries = Object.entries(recycleSelection).filter(([, count]) => count > 0);
        if (!entries.length) break;
        const ensureLand = tutorialActive && (tutorialStep === 'visit-warehouse' || tutorialStep === 'awaken-altar');
        const ok = await transact((current) => {
          let next = current;
          for (const [itemId, count] of entries) {
            if (next.offer?.length > 0) break;
            const res = rules.offerToAltar(next, itemId, count, { ensureLand });
            if (!res) return null;
            next = res;
          }
          return next;
        });
        if (ok) {
          recycleSelection = {};
          if (state.offer.length > 0) {
            engine?.effect('ritual', { x: 365, y: 265 }, 'warm');
            if (tutorialActive) tutorialStep = 'pick-land';
            showOffer(true);
          } else {
            showAltar();
          }
        }
        break;
      }
      case 'offer-altar': {
        const itemId = button.dataset.item;
        if (!itemId) break;
        const ensureLand = tutorialActive && (tutorialStep === 'visit-warehouse' || tutorialStep === 'awaken-altar');
        if (await transact((current) => rules.offerToAltar(current, itemId, 1, { ensureLand }))) {
          if (state.offer.length > 0) {
            engine?.effect('ritual', { x: 365, y: 265 }, 'warm');
            if (tutorialActive) tutorialStep = 'pick-land';
            showOffer(true);
          } else {
            showAltar();
          }
        }
        break;
      }
      case 'take-founder': {
        const clan = button.dataset.clan;
        if (!clan || !founderCandidates.includes(clan)) break;
        const opened = await transact((current) => rules.open(current, Date.now(), clan, { deferLeader: true }));
        if (opened) {
          founderCandidates = [];
          dialog.close();
          setHint();
          tutorialStep = 'place-card';
          signalMoment('同行者入牌', `${leaders[clan].name}和伴生造物已在准备卡槽里。`, 'success', null, true);
          hand.querySelector('button')?.focus({ preventScroll: true });
        }
        break;
      }
      case 'take': {
        const cardId = button.dataset.id;
        const isTutorialLand = tutorialActive && tutorialStep === 'pick-land' && rules.cards[cardId]?.kind === 'land';
        if (await transact((current) => rules.take(current, cardId, isTutorialLand ? { free: true } : {}))) {
          dialog.close();
          const name = cardName(cardId);
          setHint(`「${name}」已入手`);
          signalMoment('新牌已入手', `把「${name}」拖到岛上。`, 'success', null, true);
          if (tutorialActive) {
            // 选了土地卡 → 教扩地；选了别的 → 教程到此收尾，不挡玩家。
            if (isTutorialLand) tutorialStep = 'place-land';
            else { tutorialActive = false; tutorialStep = ''; }
          }
        }
        break;
      }
      case 'toggle-hand':
        if (tutorialActive && (tutorialStep === 'place-card' || tutorialStep === 'place-land')) break;
        handCollapsed = !handCollapsed;
        render();
        break;
      case 'card':
        showCardDetail(uid);
        break;
      case 'pick-build-variant':
        selectedBuildVariant = button?.dataset.variant || null;
        showCardDetail(uid);
        break;
      case 'select-for-place': {
        dialog.close();
        handCollapsed = false;
        chosenUid = uid;
        const selectedEntry = state.hand.find((entry) => entry.uid === uid);
        if (selectedEntry) enterPlacementView(selectedEntry);
        setHint(rules.cards[selectedEntry?.id]?.kind === 'land'
          ? '把牌拖到岛边的空方块，看到亮起后松手。' : '点一处岛面，或按住牌直接拖放。');
        render();
        break;
      }
      case 'close-dialog':
        dialog.close();
        break;
      case 'node': inspectNode(uid); break;
      case 'upgrade':
        if (await transact((current) => rules.upgrade(current, uid))) {
          dialog.close();
          const site = siteAt(uid);
          if (site?.id === 'granary') {
            setHint();
            const name = storagePlan(site.variant ?? 'human').name;
            signalMoment(`${name}扩容完成`, `现为 ${site.level} 级。`, 'success', site, true);
          } else if (site) {
            setHint('建筑升级了', 'ok');
            signalMoment('建筑升级完成', `${rules.cards[site.id].name}现为 ${site.level} 级。`, 'success', site, true);
          }
        }
        break;
      case 'toggle-audio': {
        window.FrontierAudio?.toggleMute();
        window.FrontierHaptics?.impact('light');
        break;
      }
      case 'reset-view': resetToHome(); break;
      case 'toggle-minimap-size': {
        $('frontier-minimap')?.classList.toggle('is-expanded');
        renderMinimap();
        break;
      }
      case 'menu': {
        window.FrontierAudio?.play('uiClick');
        window.FrontierHaptics?.impact('light');
        if (showcaseMode) {
          showDialog('生物观察', '<p>先用默认镜头看三种生物的比例，再双指拉近看动作。点生物可查看状态，也可长按搬迁。</p>');
          break;
        }
        toggleMenuDrawer();
        break;
      }
      case 'close-menu':
        closeMenuDrawer();
        break;
      case 'toggle-menu-help': {
        const help = $('frontier-drawer-help');
        if (help) help.hidden = !help.hidden;
        break;
      }
      case 'journal':
        showJournalDialog();
        break;
      case 'camp-replay':
        if (campMode) {
          moments.clear();
          announcedFull.clear();
          chosenUid = null;
          await transact(() => rules.campShowcase(Date.now()));
          dialog.close();
          $('frontier-journal').open = false;
          adjustView(window.IslandIsoMain.home);
          setHint();
        }
        break;
      case 'reset-ask':
        showDialog('另开一座岛？', '<p>这局新玩法的领队、手牌和岛面会重新开始。</p><button type="button" class="frontier-primary" data-action="restart">重新开局</button>');
        break;
      case 'restart':
        moments.clear();
        announcedFull.clear();
        if (await transact(() => rules.create(makeSeed()))) {
          chosenUid = null;
          leaderSpeaking = false;
          clearTimeout(leaderTimer);
          arrivalUntil = 0;
          dialog.close();
          adjustView(window.IslandIsoMain.home);
          setHint();
          startIntro();
        }
        break;
      case 'close': dialog.close(); break;
      default: {
        if (button.dataset.action.startsWith('species-')) {
          await flockAction(button.dataset.action.slice('species-'.length));
        }
        break;
      }
    }
  });

  document.addEventListener('submit', async (event) => {
    const form = event.target.closest('.frontier-name-form');
    if (!form) return;
    event.preventDefault();
    const uid = Number(form.dataset.actorUid);
    const seed = state.seed;
    const input = form.elements.namedItem('resident-name');
    const name = input.value.trim();
    const changed = Array.from(name).length <= 12
      && await transact((current) => current.seed === seed ? rules.rename(current, uid, name) : null);
    if (changed || (state.seed === seed && name === (state.names?.[String(uid)] ?? ''))) {
      dialog.close();
      setHint(`${actorName(uid)}的名字已保存`, 'ok');
    } else {
      form.querySelector('.frontier-form-message').textContent = '名字请写在 12 个字符以内，清空可以恢复原名。';
      input.focus();
    }
  });

  window.MapInput.bind({
    scene, board, getCamera: () => fallbackCamera, updateCamera: () => {}, getView3D: getView,
    getAnchor3D: getAnchor, updateView3D: adjustView, getPlacing: () => Boolean(dragging),
  });
  window.PlacementInput.bind({ board, hand, nodeHoldMs: 320,
    onStart: startDrag, onMove: moveDrag, onDrop: finishDrag, onCancel: clearDrag });
  // Lesson progress is transient and observes the same gestures the player already
  // uses; it never captures input or becomes a requirement for play.
  const lessonPointers = new Map();
  let lessonMoved = false;
  scene.addEventListener('pointerdown', (event) => {
    if (!state.clan || state.hand.some(({ free }) => free) || dialog.open) return;
    lessonPointers.set(event.pointerId, { x: event.clientX, y: event.clientY, at: performance.now(), node: Boolean(event.target.closest('[data-drag-node]')) });
    if (guideOf().gesture === 1 && lessonPointers.size >= 2) {
      setGuide({ gesture: 2 });
      renderGuide();
    }
  });
  scene.addEventListener('pointermove', (event) => {
    const start = lessonPointers.get(event.pointerId);
    if (!start || guideOf().gesture !== 0 || start.node) return;
    if (Math.hypot(event.clientX - start.x, event.clientY - start.y) > 22) lessonMoved = true;
  });
  scene.addEventListener('pointerup', (event) => {
    const start = lessonPointers.get(event.pointerId);
    lessonPointers.delete(event.pointerId);
    if (!start) return;
    if (guideOf().gesture === 0 && lessonMoved) {
      setGuide({ gesture: 1 });
      lessonMoved = false;
      renderGuide();
    } else if (guideOf().gesture === 2 && start.node && performance.now() - start.at >= 280) {
      setGuide({ gesture: 3 });
      renderGuide();
    }
  });
  let boardTapOrigin = null;
  board.addEventListener('pointerdown', (event) => {
    boardTapOrigin = { x: event.clientX, y: event.clientY };
  });
  board.addEventListener('click', (event) => {
    const tapOrigin = boardTapOrigin;
    boardTapOrigin = null;
    if (event.target.closest('button')) return;
    if (chosenUid) {
      const entry = state.hand.find(({ uid }) => uid === chosenUid);
      if (!entry) return;
      const client = { x: event.clientX, y: event.clientY };
      const source = { kind: 'card', ...entry, seed: state.seed, offset: { x: 0, y: 0 } };
      void place(source, dropPreview(source, client));
      return;
    }
    const moved = tapOrigin ? Math.hypot(event.clientX - tapOrigin.x, event.clientY - tapOrigin.y) : 0;
    if (moved > 10 || dragging || introActive || showcaseMode || previewMode) return;
    if (tutorialStep === 'visit-warehouse' || !engine?.project) return;
    if (!state.clan && tutorialStep !== 'discover-altar') return;
    const altarCenter = engine.project(ALTAR_SITE, 12);
    if (altarCenter?.visible !== false && Math.hypot(event.clientX - altarCenter.x, event.clientY - altarCenter.y) <= 46) {
      void beginRitual();
    }
  });
  scene.addEventListener('wheel', (event) => {
    if (introActive || dragging || !event.deltaY || event.target.closest('button:not([data-drag-node])')) return;
    event.preventDefault();
    const client = { x: event.clientX, y: event.clientY };
    adjustView({ zoom: getView().zoom * Math.exp(-Math.sign(event.deltaY) * .13) }, { anchor: getAnchor(client), client });
  }, { passive: false });

  function tick() {
    if (document.hidden) return;
    const clock = rules.clock(state, Date.now());
    drawClock(clock);
    const nextActivity = rules.nextActivityAt(state);
    if (state.clan && (Math.floor(clock.elapsedMs / dayMs) !== Math.floor(state.elapsedMs / dayMs)
      || clock.elapsedMs - state.elapsedMs >= 12000
      || (nextActivity !== null && clock.elapsedMs >= nextActivity))) void transact();
    else renderActivity(clock);
  }
  document.addEventListener('visibilitychange', () => { if (!document.hidden) void transact(); });
  dialog.addEventListener('close', () => {
    if (!dialog.open) {
      packView?.destroy();
      packView = null;
      founderStage?.dispose();
      founderStage = null;
    }
    // 教程：仓库看完关掉 → 进入「献祭石坛」。
    if (tutorialActive && tutorialStep === 'visit-warehouse' && dialog.dataset.mode === 'storage') {
      tutorialStep = 'awaken-altar';
    }
    updateStage();
    renderGuide();
  });
  window.addEventListener('storage', (event) => {
    if (previewMode || event.key !== saveKey) return;
    const stored = read();
    if (!stored || stored === state) return;
    const previous = state;
    state = stored;
    render();
    presentChanges(previous);
  });
  dialog.addEventListener('pointermove', (event) => {
    if (dialog.dataset.mode !== 'founders' || event.target.closest('.founder-carousel')) return;
    const card = event.target.closest('.founder-holo-card');
    if (!card) return;
    const bounds = card.getBoundingClientRect();
    const nx = ((event.clientX - bounds.left) / Math.max(1, bounds.width)) * 2 - 1;
    const ny = ((event.clientY - bounds.top) / Math.max(1, bounds.height)) * 2 - 1;
    card.style.setProperty('--rx', `${(-ny * 7).toFixed(2)}deg`);
    card.style.setProperty('--ry', `${(nx * 9).toFixed(2)}deg`);
  });
  dialog.addEventListener('pointerout', (event) => {
    const card = event.target.closest('.founder-holo-card');
    if (card && !card.contains(event.relatedTarget)) {
      card.style.removeProperty('--rx');
      card.style.removeProperty('--ry');
    }
  });
  window.addEventListener('resize', () => {
    renderStoryTutorial();
  });
  function runPreloader() {
    const preloader = $('frontier-preloader');
    if (!preloader || previewMode) {
      if (preloader) preloader.hidden = true;
      return Promise.resolve();
    }
    const bar = $('frontier-preload-bar');
    const pct = $('frontier-preload-pct');
    const urls = [
      'assets/intro/story-1.webp?v=1',
      'assets/intro/story-2.webp?v=1',
      'assets/intro/story-3.webp?v=1',
      'assets/pack/scroll-pack.webp?v=1',
      'assets/pack/card-back.webp?v=2',
      'assets/guide-sprites/elf.webp?v=3',
      'assets/guide-sprites/orc.webp?v=3',
      'assets/guide-sprites/river.webp',
      'assets/guide-sprites/human.webp?v=3',
      'assets/guide-sprites/dryad.webp?v=3',
      'assets/guide-sprites/fungi.webp?v=3',
      'assets/card-art-f/elf.webp?v=3',
      'assets/card-art-f/orc.webp?v=3',
      'assets/card-art-f/river.webp',
      'assets/card-art-f/human.webp?v=3',
      'assets/card-art-f/dryad.webp?v=3',
      'assets/card-art-f/fungi.webp?v=3',
      'assets/card-art-f/deer.webp',
      'assets/card-art-f/ibex.webp',
      'assets/card-art-f/egret.webp',
      'assets/card-art-f/pheasant.webp',
      'assets/card-art-f/sapling.webp',
      'assets/card-art-f/berry.webp',
      'assets/card-art-f/meadowland.webp',
      'assets/card-art-f/shoal.webp',
      'assets/card-art-f/terrace.webp',
      'assets/card-art-f/ruinland.webp',
    ];
    let loaded = 0;
    const total = urls.length;
    const updateProgress = () => {
      const ratio = Math.min(100, Math.round((loaded / total) * 100));
      if (bar) bar.style.width = `${ratio}%`;
      if (pct) pct.textContent = `${ratio}%`;
    };
    return new Promise((resolve) => {
      let finished = false;
      const done = () => {
        if (finished) return;
        finished = true;
        if (bar) bar.style.width = '100%';
        if (pct) pct.textContent = '100%';
        preloader.classList.add('is-done');
        setTimeout(() => { preloader.hidden = true; }, 460);
        resolve();
      };
      const capTimer = setTimeout(done, 8000);
      for (const url of urls) {
        const step = () => {
          loaded += 1;
          updateProgress();
          if (loaded >= total) {
            clearTimeout(capTimer);
            done();
          }
        };
        if (window.CardModel?.preload) {
          window.CardModel.preload([url]).then(step, step);
        } else {
          const img = new Image();
          img.onload = step;
          img.onerror = step;
          img.src = url;
        }
      }
    });
  }

  render();
  if (activeExpedition()) setExpeditionOpen(activeExpedition().uid);
  void transact();
  runPreloader().then(() => {
    startIntro();
    maybeStartStoryTutorial();
  });
  setInterval(tick, 420);
})();
