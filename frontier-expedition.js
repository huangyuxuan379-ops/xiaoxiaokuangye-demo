(() => {
  'use strict';

  const version = 3;
  const bellId = 'mist-bell';
  const commonJS = typeof module !== 'undefined' && module.exports;
  const catalogue = commonJS ? require('./frontier-expedition-regions.js') : window.FrontierExpeditionRegions;
  const raidRules = commonJS ? require('./frontier-raid.js') : window.FrontierRaid;
  const { regions } = catalogue;
  const supplies = ['wood', 'food', 'stone'];
  const gear = Object.freeze({
    'tide-guard': Object.freeze({ id: 'tide-guard', name: '潮纹护腕', description: '下次远征生命上限 +2', maxHp: 2 }),
    'bell-edge': Object.freeze({ id: 'bell-edge', name: '沉钟短刃', description: '下次远征出击、重斩伤害 +1', damage: 1 }),
    ...catalogue.gear,
  });
  const themes = {
    tide: {
      title: '回潮岸',
      gate: ['潮门石滩', '石环把你送到潮水退去的另一侧。'],
      fork: ['旧渡分岔', '半沉的石路分作两股，尽头亮着同一座信标。'],
      cache: ['漂木滩', '潮线堆满绳结、旧木和裹了油布的干粮。'],
      ward: ['沉钟台', '碎钟斜靠在石阶上，空心钟腹藏着旧箱。'],
      exit: ['回潮信标', '信标能指引归途，也能唤醒雾铃渡的石环。'],
    },
    moss: {
      title: '苔灯洲',
      gate: ['苔灯渡口', '石环另一侧，风从长满苔藓的台阶吹过。'],
      fork: ['石藤岔路', '藤蔓爬过断桥，两条小径绕向高处的灯。'],
      cache: ['蕨叶藏窖', '低矮的石窖里还有捆紧的木材和贮粮。'],
      ward: ['苔柱庭', '旧石柱围住一座露天石库。'],
      exit: ['雾外信标', '点亮信标，雾铃渡就能沿灯火找到这条路。'],
    },
  };
  const towerNames = {
    tide: '潮羽哨', moss: '苔羽哨', forest: '林羽哨', ridge: '岩羽哨', ruin: '镜羽哨', ocean: '礁羽哨',
  };

  const validInt = (value, lo, hi) => Number.isSafeInteger(value) && value >= lo && value <= hi;
  const validSeed = (seed) => validInt(seed, 0, 0xffffffff);
  const validUid = (uid) => uid === -1 || validInt(uid, 1, Number.MAX_SAFE_INTEGER);
  const fail = (run, reason) => ({ ok: false, run, reason });
  const pass = (run) => ({ ok: true, run: { ...run, revision: run.revision + 1 } });
  const addLog = (run, entry) => [...run.log, entry].slice(-6);
  const currentRoom = (run) => run.rooms.find((room) => room.id === run.roomId);
  const wardRoom = (run) => run.rooms.find((room) => room.id === 'ward');
  const regionFor = (regionId) => (Object.hasOwn(regions, regionId) ? regions[regionId] : null);
  const selectedGear = (value) => (typeof value === 'string' && Object.hasOwn(gear, value) ? value : null);
  const careerRank = (career, rank) => (['smith', 'warrior'].includes(career) && validInt(rank, 1, 2) ? rank : 0);

  function stats(member = {}) {
    const rank = careerRank(member.career, member.rank);
    const equipped = gear[selectedGear(member.gear)];
    const hp = 10 + (member.career === 'warrior' ? 1 + rank : Number(rank === 2)) + (equipped?.maxHp ?? 0);
    const attack = (member.row === 'back' ? 2 : 3) + Number(rank === 2) + (equipped?.damage ?? 0);
    const defense = Number(rank === 2) + (equipped?.defense ?? 0);
    return { hp, attack, defense, power: hp + 2 * attack + 3 * defense + rank };
  }

  function threat(regionId, partySize) {
    const extra = validInt(partySize, 1, 3) ? partySize - 1 : 0;
    const mode = regionFor(regionId)?.mode;
    if (mode === 'peace') return { power: 0, label: '协商' };
    if (mode === 'puzzle') return { power: 0, label: '机关' };
    if (mode === 'boss') return { power: 19 + extra * 11, label: '首领' };
    if (mode === 'mixed' || regionId === bellId) return { power: 16 + extra * 11, label: '可能遭遇敌人' };
    return { power: 0, label: '未知' };
  }

  function roll(seed, uid, stream) {
    let value = seed ^ Math.imul(uid, 0x9e3779b9) ^ Math.imul(Math.floor(uid / 0x100000000), 0x85ebca6b) ^ stream;
    value = Math.imul(value ^ (value >>> 16), 0x21f0aaad);
    value = Math.imul(value ^ (value >>> 15), 0x735a2d97);
    return (value ^ (value >>> 15)) >>> 0;
  }

  function makeParty(source) {
    if (!Array.isArray(source) || source.length < 1 || source.length > 3) return null;
    const uids = new Set();
    const seats = new Set();
    const party = [];
    for (const member of source) {
      if (!validUid(member?.uid) || !['front', 'back'].includes(member.row) || !validInt(member.slot, 0, 2)) return null;
      const seat = `${member.row}:${member.slot}`;
      if (uids.has(member.uid) || seats.has(seat)) return null;
      uids.add(member.uid);
      seats.add(seat);
      const career = member.career === 'warrior' || member.career === 'smith' ? member.career : null;
      const rank = careerRank(career, member.rank);
      const equipped = selectedGear(member.gear);
      const trait = typeof member.trait === 'string' ? member.trait.slice(0, 24) : null;
      const profile = { uid: member.uid, row: member.row, slot: member.slot, career, rank, trait, gear: equipped };
      const { hp, attack, defense } = stats(profile);
      party.push({ ...profile, maxHp: hp, hp, attack, defense });
    }
    return party.sort((a, b) => a.row === b.row ? a.slot - b.slot : a.row === 'front' ? -1 : 1);
  }

  function create(seed, uid, members, regionId = bellId) {
    if (!validSeed(seed) || !validInt(uid, 1, Number.MAX_SAFE_INTEGER)) return null;
    const party = makeParty(members);
    if (!party) return null;
    const region = regionFor(regionId);
    if (!region && regionId !== bellId) return null;
    const isBell = regionId === bellId;
    const battleWard = (isBell || region.mode === 'mixed') && roll(seed, uid, 0x6ae5c633) % 100 < 58;
    const theme = isBell ? roll(seed, uid, 0x0d91e3c1) % 2 ? 'moss' : 'tide' : region.theme;
    const mirrored = roll(seed, uid, 0xb8e941c3) % 2 !== 0;
    const terrain = isBell ? themes[theme] : region.rooms;
    const needsWard = !isBell || battleWard;
    const wardKind = battleWard ? 'fight' : isBell ? 'loot' : 'encounter';
    function room(id, kind, x, y, links) {
      const [name, description] = terrain[id];
      return { id, name, description, kind, x: mirrored ? 100 - x : x, y, links,
        visited: id === 'gate', cleared: kind === 'gate' };
    }
    const rooms = [
      room('gate', 'gate', 22, 78, ['fork']),
      room('fork', 'gate', 44, 58, ['gate', 'cache', 'ward']),
      room('cache', 'loot', 27, 32, needsWard ? ['fork', 'ward'] : ['fork', 'ward', 'exit']),
      room('ward', wardKind, 65, 51, ['fork', 'cache', 'exit']),
      room('exit', 'exit', 76, 24, needsWard ? ['ward'] : ['cache', 'ward']),
    ];
    return {
      version, revision: 0, seed, regionUid: uid, regionId, title: isBell ? terrain.title : region.title, theme, party, rooms,
      roomId: 'gate', status: 'exploring', hasEnemies: isBell && battleWard, ending: null, choiceId: null,
      bossPhase: 0, bossPhases: region?.mode === 'boss' ? 2 : 0,
      rewards: { supplies: { wood: 0, food: 0, stone: 0 }, gear: [] },
      log: [terrain.gate[1]],
    };
  }

  function bounty(run, room) {
    const variation = roll(run.seed, run.regionUid, 0xc3ae211f) % 3;
    const region = regionFor(run.regionId);
    if (region && room.id === 'ward') {
      const reward = region.options.find((option) => option.id === run.choiceId)?.reward;
      return { supplies: reward ?? (run.hasEnemies ? { stone: 3 } : {}), gear: [] };
    }
    switch (room.id) {
      case 'cache': return { supplies: { wood: 2 + variation, food: 2, stone: 0 }, gear: [] };
      case 'ward': return run.hasEnemies
        ? { supplies: { wood: 0, food: 0, stone: 3 }, gear: [] }
        : { supplies: { wood: 0, food: 2 + variation, stone: 3 }, gear: [] };
      case 'exit': return {
        supplies: { wood: 1, food: 1, stone: 1 },
        gear: [region?.gear ?? (run.hasEnemies ? 'bell-edge' : 'tide-guard')],
      };
      default: return { supplies: {}, gear: [] };
    }
  }

  function rewardsFor(run) {
    const total = { supplies: { wood: 0, food: 0, stone: 0 }, gear: [] };
    for (const room of run.rooms.filter((entry) => entry.cleared)) {
      const reward = bounty(run, room);
      for (const key of supplies) total.supplies[key] += reward.supplies[key] ?? 0;
      for (const id of reward.gear) if (!total.gear.includes(id)) total.gear.push(id);
    }
    return total;
  }

  function battleNames(run, bossPhase) {
    const region = regionFor(run.regionId);
    return {
      tower: region?.towerName ?? towerNames[run.theme] ?? '苔羽哨',
      guard: region?.enemyName ?? (run.regionId === bellId ? '沉钟雾兽' : '雾域野兽'),
      boss: bossPhase === 2 ? region?.bossPhaseName ?? '裂纹巨像' : region?.bossName ?? '镇界石像',
    };
  }

  function beginBattle(run, bossPhase = 0) {
    const party = run.party.map((member) => ({
      uid: member.uid, career: member.career, row: member.row, maxHp: member.maxHp, hp: member.hp,
      attack: member.attack ?? stats(member).attack, defense: member.defense ?? stats(member).defense,
    }));
    const raid = raidRules?.create({ seed: run.seed, regionId: run.regionId, bossPhase, party, names: battleNames(run, bossPhase) });
    if (!raid) return null;
    return { ...run, status: 'deploy', hasEnemies: true, bossPhase, raid };
  }

  function updateRoom(run, id, patch) {
    return { ...run, rooms: run.rooms.map((room) => (room.id === id ? { ...room, ...patch } : room)) };
  }

  function movementIssue(run, id) {
    if (run?.status !== 'exploring') return '眼下无法离开这里。';
    if (!currentRoom(run)?.links.includes(id)) return '请沿相邻的路标前进。';
    if (id === 'exit' && run.regionId !== bellId && !wardRoom(run)?.cleared) return '先完成这处遭遇，再去信标。';
    return '';
  }

  const canMove = (run, id) => !movementIssue(run, id);

  function move(run, id) {
    const issue = movementIssue(run, id);
    if (issue) return fail(run, issue);
    let next = updateRoom({ ...run, roomId: id }, id, { visited: true });
    const room = currentRoom(next);
    next.log = addLog(run, room.name);
    if (room.kind === 'fight' && !room.cleared) {
      const entry = run.regionId === bellId ? '雾兽从破钟后站了起来。' : '前路被拦住了，队伍进入战斗。';
      next = beginBattle({ ...next, log: addLog(next, entry) }) ?? { ...next, log: addLog(next, '这里无法布阵。') };
    } else if (room.kind === 'exit') {
      next = updateRoom({ ...next, status: 'complete' }, id, { cleared: true });
      next.rewards = rewardsFor(next);
      next.log = addLog(next, '信标亮了。现在可以带上战利品回岛。');
    }
    return pass(next);
  }

  function gather(run) {
    const room = currentRoom(run);
    if (run.status !== 'exploring' || room?.kind !== 'loot' || room.cleared) return fail(run, '这里没有可收取的物资。');
    const next = updateRoom(run, room.id, { cleared: true });
    next.rewards = rewardsFor(next);
    next.log = addLog(run, `收下${room.name}的物资。`);
    return pass(next);
  }

  function choices(run) {
    if (run?.status !== 'exploring') return [];
    const room = currentRoom(run);
    if (room?.kind !== 'encounter' || room.cleared) return [];
    return (regionFor(run.regionId)?.options ?? []).map(({ id, label, detail, requiresRoom }) => {
      const requirement = requiresRoom && run.rooms.find((entry) => entry.id === requiresRoom);
      const available = !requiresRoom || Boolean(requirement?.cleared);
      return { id, label, detail, available, ...(available ? {} : { reason: `先到${requirement?.name ?? '补给点'}收取物资。` }) };
    });
  }

  function choose(run, choiceId) {
    const choice = choices(run).find((option) => option.id === choiceId);
    if (!choice?.available) return fail(run, choice?.reason ?? '这里没有可作出的选择。');
    const option = regionFor(run.regionId).options.find(({ id }) => id === choiceId);
    const next = { ...run, choiceId, ending: option.ending, log: addLog(run, option.label) };
    if (option.fight) {
      const battling = beginBattle(next, 1);
      return battling ? pass({ ...battling, log: addLog(next, '石像裂开外壳，兵种进入战场。') })
        : fail(run, '这里无法布阵。');
    }
    const settled = updateRoom(next, run.roomId, { cleared: true });
    settled.rewards = rewardsFor(settled);
    return pass(settled);
  }

  function deploy(run, action) {
    if (run.status !== 'deploy' || !run.raid) return fail(run, '现在不是布阵的时候。');
    const raid = raidRules?.deploy(run.raid, action.uid, Number(action.x), Number(action.y));
    if (!raid) return fail(run, '兵种只能放在下方虚线部署区。');
    return pass({ ...run, raid });
  }

  function startRaid(run) {
    if (run.status !== 'deploy' || !run.raid) return fail(run, '现在没有待命的小队。');
    const raid = raidRules?.start(run.raid);
    if (!raid) return fail(run, '至少放下一名兵种再开始进攻。');
    return pass({ ...run, status: 'fighting', raid,
      log: addLog(run, `${raid.troops.filter((troop) => troop.deployed).length} 名兵种开始推进。`) });
  }

  function settleRaid(run) {
    if (run.status !== 'fighting' || !run.raid?.timeline) return fail(run, '突袭还没有结束。');
    const timeline = run.raid.timeline;
    const victory = timeline.outcome === 'victory';
    const survivors = new Map(timeline.survivors.map(({ uid, hp }) => [uid, hp]));
    const party = run.party.map((member) => ({ ...member,
      hp: survivors.has(member.uid) ? Math.max(0, Math.min(member.maxHp, survivors.get(member.uid))) : member.hp }));
    if (victory && run.bossPhase === 1 && run.bossPhases === 2) {
      const phaseName = regionFor(run.regionId)?.bossPhaseName ?? '裂纹巨像';
      // 两阶段之间给幸存兵种一次喘息，第二阶段仍是同一支队伍。
      const rested = party.map((member) => (member.hp > 0
        ? { ...member, hp: Math.min(member.maxHp, member.hp + Math.ceil(member.maxHp * .4)) } : member));
      const next = { ...run, party: rested, log: addLog(run, `${phaseName}现身，首领进入第二阶段。`) };
      const battling = beginBattle(next, 2);
      return battling ? pass(battling) : fail(run, '首领第二阶段无法开始。');
    }
    const { raid, ...rest } = run;
    if (!victory) {
      return pass({ ...rest, party, status: 'defeated', log: addLog(run, '兵种全部退场，队伍撤回入口。') });
    }
    const ending = run.ending ?? (regionFor(run.regionId)?.mode === 'mixed' ? 'salvage' : null);
    let next = updateRoom({ ...rest, party, status: 'exploring', ending }, run.roomId, { cleared: true });
    next.rewards = rewardsFor(next);
    next.log = addLog(run, run.regionId === bellId ? '雾兽退去，通往信标的路开了。' : '战斗结束，通往信标的路开了。');
    return pass(next);
  }

  function step(run, action) {
    if (!run || !action) return fail(run, '远征尚未开始。');
    if (run.status === 'complete' || run.status === 'defeated') return fail(run, '这趟远征已经结束。');
    switch (action.type) {
      case 'move': return move(run, action.roomId);
      case 'gather': return gather(run);
      case 'choose': return choose(run, action.choiceId);
      case 'deploy': return deploy(run, action);
      case 'startRaid': return startRaid(run);
      case 'settleRaid': return settleRaid(run);
      default: return fail(run, '没有这样的远征行动。');
    }
  }

  function restore(saved, seed, uid, regionId = bellId) {
    if (!saved || saved.version !== version || saved.regionId !== regionId || saved.seed !== seed || saved.regionUid !== uid
      || !validInt(saved.revision, 0, Number.MAX_SAFE_INTEGER - 1)
      || !['exploring', 'deploy', 'fighting', 'complete', 'defeated'].includes(saved.status)) return null;
    const run = create(seed, uid, saved.party, regionId);
    if (!run || !Array.isArray(saved.rooms) || saved.rooms.length !== run.rooms.length) return null;
    const savedRoom = (id) => saved.rooms.find((room) => room?.id === id);
    if (!run.rooms.every((room) => {
      const entry = savedRoom(room.id);
      return typeof entry?.visited === 'boolean' && typeof entry.cleared === 'boolean'
        && (room.kind === 'gate' ? entry.cleared : !entry.cleared || entry.visited);
    })) return null;
    run.rooms = run.rooms.map((room) => ({ ...room, visited: savedRoom(room.id).visited, cleared: savedRoom(room.id).cleared }));
    const room = run.rooms.find((entry) => entry.id === saved.roomId);
    const [gate, fork, cache, ward, exit] = run.rooms;
    const finished = saved.status === 'complete';
    const raiding = saved.status === 'deploy' || saved.status === 'fighting';
    const defeated = saved.status === 'defeated';
    const needsWard = regionId !== bellId || ward.kind === 'fight';
    if (!room?.visited || !gate.visited || (!fork.visited && (cache.visited || ward.visited || exit.visited))
      || (room.id === 'exit') !== finished || exit.cleared !== finished
      || (finished && (needsWard ? !ward.cleared : !ward.visited && !cache.visited))
      || (raiding && (room.id !== 'ward' || !ward.visited || ward.cleared))
      || (defeated && (room.id !== 'ward' || !ward.visited || ward.cleared))
      || (ward.kind === 'fight' && ward.visited && !ward.cleared && !raiding && !defeated)) return null;
    const region = regionFor(regionId);
    const phase = Number.isSafeInteger(saved.bossPhase) ? saved.bossPhase : 0;
    if (run.bossPhases) {
      if (!validInt(phase, 0, 2)) return null;
      if (phase > 0 && saved.choiceId !== 'challenge') return null;
      if (saved.choiceId === 'challenge' && phase === 0) return null;
      if (phase === 1 && !raiding && !defeated) return null;
    } else if (phase !== 0) return null;
    if (region?.options && ward.kind === 'encounter') {
      const option = region.options.find(({ id }) => id === saved.choiceId);
      if (saved.choiceId != null && !option) return null;
      if (option) {
        if (saved.ending !== option.ending) return null;
        run.choiceId = option.id;
        run.ending = option.ending;
        if (!option.fight && !ward.cleared) return null;
      } else if (ward.cleared) return null;
      if (option?.fight && !raiding && !defeated && !ward.cleared) return null;
    } else {
      if (saved.choiceId != null) return null;
      if (region?.mode === 'mixed' && ward.kind === 'fight' && ward.cleared) run.ending = 'salvage';
    }
    const expectedEnemies = region?.mode === 'boss'
      ? Boolean(run.choiceId === 'challenge')
      : regionId === bellId ? run.hasEnemies : Boolean(ward.kind === 'fight' && ward.visited);
    if (saved.hasEnemies !== expectedEnemies) return null;
    run.hasEnemies = expectedEnemies;
    for (const member of run.party) {
      const previous = saved.party.find((entry) => entry.uid === member.uid);
      if (!previous || !validInt(previous.hp, 0, member.maxHp)) return null;
      member.hp = previous.hp;
    }
    run.roomId = saved.roomId;
    run.status = saved.status;
    run.revision = saved.revision;
    run.bossPhase = phase;
    run.rewards = rewardsFor(run);
    if (Array.isArray(saved.log)) run.log = saved.log.filter((line) => typeof line === 'string')
      .map((line) => line.slice(0, 96)).slice(-6);
    if (raiding) {
      const raid = raidRules?.restore(saved.raid, { seed, regionId, bossPhase: phase, party: run.party,
        names: battleNames(run, phase) });
      if (!raid) return null;
      if ((saved.status === 'deploy') !== (raid.status === 'deploy')) return null;
      run.raid = raid;
    } else if (saved.raid !== undefined) return null;
    return run;
  }

  const FrontierExpedition = Object.freeze({ create, step, choices, canMove, restore, stats, threat, gear });
  if (typeof window !== 'undefined') window.FrontierExpedition = FrontierExpedition;
  if (typeof module !== 'undefined' && module.exports) module.exports = FrontierExpedition;
})();
