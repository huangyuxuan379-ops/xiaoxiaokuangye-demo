(() => {
  'use strict';

  // 部落冲突式突袭规则：先布兵，再让兵种自主寻路、投掷、拆塔。
  const version = 1;
  const TICK = 120;
  const TIMEOUT = 90000;
  const zone = Object.freeze({ minX: 10, maxX: 90, minY: 78, maxY: 94 });

  const round2 = (value) => Math.round(value * 100) / 100;
  const alive = (unit) => unit.hp > 0;
  const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
  const validInt = (value, lo, hi) => Number.isSafeInteger(value) && value >= lo && value <= hi;

  function makeRng(seed, salt) {
    let state = (seed ^ salt) >>> 0;
    return () => {
      state = (state + 0x6d2b79f5) >>> 0;
      let value = state;
      value = Math.imul(value ^ (value >>> 15), value | 1);
      value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
      return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
    };
  }

  function hashText(text) {
    let hash = 2166136261;
    for (const character of String(text)) {
      hash ^= character.charCodeAt(0);
      hash = Math.imul(hash, 16777619);
    }
    return hash >>> 0;
  }

  function troopSpec(member) {
    const melee = member.career === 'warrior' || member.career === 'smith';
    const attack = Number.isFinite(member.attack) ? member.attack : 3;
    return melee
      ? { range: member.career === 'warrior' ? 11 : 10, speed: member.career === 'warrior' ? 17 : 15, interval: 900,
        damage: Math.max(2, attack + (member.career === 'warrior' ? 2 : 1)) }
      : { range: 42, speed: 13, interval: 1200, damage: Math.max(2, attack + 1) };
  }

  function makeEnemies(seed, regionId, bossPhase, size, names) {
    const rng = makeRng(seed, hashText(regionId) ^ Math.imul(bossPhase + 3, 0x9e3779b9));
    const jitter = (amount) => round2((rng() * 2 - 1) * amount);
    const result = [];
    const pushTower = (index, x, y, hp, damage, interval, range) => {
      result.push({ id: `tower-${index}`, kind: 'tower', name: names.tower,
        x: round2(x + jitter(2.4)), y: round2(y + jitter(2)), hp, maxHp: hp,
        damage, interval, range, speed: 0, defense: 0 });
    };
    const pushGuard = (index, x, y, hp, damage, interval, range, speed) => {
      result.push({ id: `guard-${index}`, kind: 'guard', name: names.guard,
        x: round2(x + jitter(3)), y: round2(y + jitter(2.4)), hp, maxHp: hp,
        damage, interval, range, speed, defense: 0 });
    };
    if (bossPhase) {
      const second = bossPhase === 2;
      if (size > 1) {
        const hp = second ? 15 : 14;
        pushTower(1, 27, 23, hp, 1, second ? 1500 : 1600, 46);
      }
      if (size > 2) pushTower(2, 73, 26, second ? 15 : 13, 1, second ? 1500 : 1600, 46);
      const bossHp = size === 1 ? 16 : (second ? 30 : 26) + (second ? 4 : 6) * (size - 1);
      result.push({ id: 'boss', kind: 'boss', name: names.boss, x: 50, y: 30,
        hp: bossHp, maxHp: bossHp, damage: size === 1 ? 1 : 2,
        interval: second ? 1300 : 1500, range: second ? 17 : 15, speed: second ? 11 : 9, defense: second ? 1 : 0 });
      if (size > 1) pushGuard(1, 41, 56, second ? 8 : 6 + (size - 1) * 2, 1, 1600, 11, 10);
      return result;
    }
    const towerCount = size > 1 ? 2 : 1;
    const towerHp = 12 + (size - 1) * 3;
    const towerDamage = size > 1 ? 2 : 1;
    for (let index = 1; index <= towerCount; index += 1) {
      const x = towerCount === 1 ? 50 : index === 1 ? 28 : 72;
      pushTower(index, x, index === 1 ? 23 : 27, towerHp, towerDamage, 1600, 46);
    }
    const guardCount = size > 2 ? 2 : 1;
    for (let index = 1; index <= guardCount; index += 1) {
      pushGuard(index, guardCount === 1 ? 50 : index === 1 ? 40 : 61, 56 + (index - 1) * 5,
        6 + (size - 1) * 2, size > 2 ? 2 : 1, 1500, 11, 10);
    }
    return result;
  }

  function create(config = {}) {
    const seed = config.seed;
    const party = Array.isArray(config.party) ? config.party : [];
    if (!validInt(seed, 0, 0xffffffff) || !party.length || party.length > 3) return null;
    const bossPhase = config.bossPhase === 2 ? 2 : config.bossPhase === 1 ? 1 : 0;
    const regionId = typeof config.regionId === 'string' ? config.regionId : 'mist-bell';
    const names = {
      tower: config.names?.tower ?? '苔羽哨',
      guard: config.names?.guard ?? '沉钟石卫',
      boss: config.names?.boss ?? '镇界石像',
    };
    const valid = party.every((member) => validInt(member?.uid, -1, Number.MAX_SAFE_INTEGER - 1)
      && validInt(member.maxHp, 1, 99) && validInt(member.hp, 0, member.maxHp));
    if (!valid) return null;
    const troops = party.map((member) => {
      const spec = troopSpec(member);
      return { uid: member.uid, career: member.career ?? null, row: member.row ?? 'front',
        maxHp: member.maxHp, hp: member.hp, deployed: false, x: 50, y: 86,
        range: spec.range, speed: spec.speed, interval: spec.interval,
        damage: spec.damage, defense: Number.isFinite(member.defense) ? member.defense : 0,
        // 战士举盾格挡近战伤害，工匠专破护甲；都是兵种自带的战斗特性。
        block: member.career === 'warrior', armorBreak: member.career === 'smith' };
    });
    return {
      version, seed, regionId, bossPhase, names,
      status: 'deploy',
      zone: { ...zone },
      troops,
      enemies: makeEnemies(seed, regionId, bossPhase, party.length, names),
      timeline: null,
    };
  }

  function deploy(raid, uid, x, y) {
    if (raid?.status !== 'deploy' || !Array.isArray(raid.troops)) return null;
    const troop = raid.troops.find((entry) => entry.uid === uid);
    if (!troop || troop.hp <= 0) return null;
    if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
    if (x < zone.minX || x > zone.maxX || y < zone.minY || y > zone.maxY) return null;
    return { ...raid, troops: raid.troops.map((entry) => (entry.uid === uid
      ? { ...entry, deployed: true, x: round2(x), y: round2(y) } : entry)) };
  }

  function simulate(raid) {
    const troops = raid.troops.filter(({ deployed }) => deployed)
      .map((troop) => ({ ...troop, cooldown: 0 }));
    const enemies = raid.enemies.map((enemy) => ({ ...enemy, cooldown: 0 }));
    // 守卫的驻守点：目标脱离警戒范围后会走回原位，不会满地图追。
    const posts = new Map(enemies.filter(({ kind }) => kind === 'guard')
      .map((enemy) => [enemy.id, { x: enemy.x, y: enemy.y }]));
    const frames = [];
    const events = [];
    const record = (time) => frames.push({
      t: time,
      troops: troops.map(({ uid, x, y, hp, maxHp }) => ({ uid, x: round2(x), y: round2(y), hp, maxHp })),
      enemies: enemies.map(({ id, x, y, hp, maxHp }) => ({ id, x: round2(x), y: round2(y), hp, maxHp })),
    });
    const event = (time, type, extra) => events.push({ t: time, type, ...extra });
    const nearestOf = (unit, list) => list.reduce((best, candidate) =>
      (!best || distance(unit, candidate) < distance(unit, best) ? candidate : best), null);
    // 残血优先，同血量再比距离。
    const weakestOf = (unit, list) => list.reduce((best, candidate) => {
      if (!best) return candidate;
      if (candidate.hp !== best.hp) return candidate.hp < best.hp ? candidate : best;
      return distance(unit, candidate) < distance(unit, best) ? candidate : best;
    }, null);
    const advance = (unit, target, speed) => {
      const gap = distance(unit, target);
      if (gap <= 0) return;
      const step = speed * TICK / 1000;
      unit.x += (target.x - unit.x) / gap * step;
      unit.y += (target.y - unit.y) / gap * step;
    };
    // 同侧单位轻轻分开，避免全部叠在一个点上。
    const spread = (unit, allies) => {
      for (const other of allies) {
        if (other === unit) continue;
        const dx = unit.x - other.x;
        const dy = unit.y - other.y;
        const gap = Math.hypot(dx, dy);
        if (gap > .001 && gap < 3.2) {
          const push = (3.2 - gap) / 3.2 * .45;
          unit.x += dx / gap * push;
          unit.y += dy / gap * push;
        }
      }
    };
    const damageOf = (attacker, target, melee) => {
      // 工匠破甲：无视目标护甲；战士举盾：近战伤害再减 1。
      const defense = attacker.armorBreak ? 0 : (target.defense ?? 0) * .5;
      const blocked = melee && target.block === true;
      return {
        damage: Math.max(1, Math.round(attacker.damage - defense) - (blocked ? 1 : 0)),
        blocked,
      };
    };
    const hit = (time, attacker, target, side) => {
      const melee = attacker.range <= 12;
      const { damage, blocked } = damageOf(attacker, target, melee);
      target.hp = Math.max(0, target.hp - damage);
      const tag = `${blocked ? '（格挡）' : ''}${attacker.armorBreak ? '（破甲）' : ''}`;
      event(time, melee ? 'melee' : 'shot', {
        side, from: side === 'troop' ? `a:${attacker.uid}` : `e:${attacker.id}`,
        to: side === 'troop' ? `e:${target.id}` : `a:${target.uid}`, target: target.name ?? target.uid, damage,
        blocked, armorBreak: Boolean(attacker.armorBreak),
        text: `${attacker.name ?? '兵种'}${melee ? '挥击' : '射击'}${target.name ?? '目标'}${tag}，-${damage}`,
      });
      if (target.hp === 0) event(time, 'death', {
        side: side === 'troop' ? 'enemy' : 'troop',
        from: side === 'troop' ? `e:${target.id}` : `a:${target.uid}`,
        text: `${target.name ?? '目标'}倒下了`,
      });
      attacker.cooldown = attacker.interval;
    };
    record(0);
    let time = 0;
    let outcome = null;
    while (time < TIMEOUT) {
      time += TICK;
      for (const troop of troops) troop.cooldown = Math.max(0, troop.cooldown - TICK);
      for (const enemy of enemies) enemy.cooldown = Math.max(0, enemy.cooldown - TICK);
      const livingTroops = troops.filter(alive);
      const livingEnemies = enemies.filter(alive);
      // 兵种行动：近战找最近目标，远程优先集火射程内的残血目标。
      for (const troop of livingTroops) {
        const targets = livingEnemies.filter(alive);
        if (!targets.length) break;
        let target = nearestOf(troop, targets);
        if (troop.range > 12) {
          const inRange = targets.filter((candidate) => distance(troop, candidate) <= troop.range);
          if (inRange.length) target = weakestOf(troop, inRange);
        }
        const gap = distance(troop, target);
        if (gap <= troop.range) {
          if (troop.cooldown <= 0) hit(time, troop, target, 'troop');
        } else {
          advance(troop, target, troop.speed);
          spread(troop, livingTroops);
        }
      }
      // 敌方反击：塔点杀射程内残血；守卫近身优先咬举盾的战士，脱战回位。
      for (const enemy of livingEnemies) {
        const targets = livingTroops.filter(alive);
        if (!targets.length) break;
        let target = nearestOf(enemy, targets);
        const post = posts.get(enemy.id);
        if (post && distance(enemy, target) > 34) {
          if (distance(enemy, post) > .8) advance(enemy, post, enemy.speed);
          continue;
        }
        if (enemy.speed === 0) {
          const inRange = targets.filter((candidate) => distance(enemy, candidate) <= enemy.range);
          if (inRange.length) target = weakestOf(enemy, inRange);
        } else if (enemy.kind === 'guard') {
          const blockers = targets.filter((candidate) => candidate.block && distance(enemy, candidate) <= 8);
          if (blockers.length) target = nearestOf(enemy, blockers);
        }
        const gap = distance(enemy, target);
        if (gap <= enemy.range) {
          if (enemy.cooldown <= 0) hit(time, enemy, target, 'enemy');
        } else if (enemy.speed > 0) {
          advance(enemy, target, enemy.speed);
        }
      }
      if (!enemies.filter(alive).length) { outcome = 'victory'; record(time); break; }
      if (!troops.filter(alive).length) { outcome = 'defeat'; record(time); break; }
      record(time);
    }
    if (!outcome) { outcome = 'defeat'; }
    const survivors = raid.troops.map((troop) => {
      const fought = troops.find(({ uid }) => uid === troop.uid);
      return { uid: troop.uid, hp: troop.deployed && fought ? fought.hp : troop.hp };
    });
    return {
      tickMs: TICK, duration: time, frames, events, outcome,
      survivors, destroyed: enemies.filter((enemy) => !alive(enemy)).length, total: enemies.length,
    };
  }

  function start(raid) {
    if (raid?.status !== 'deploy' || !raid.troops.some(({ deployed }) => deployed)) return null;
    return { ...raid, status: 'battle', timeline: simulate(raid) };
  }

  function restore(saved, config = {}) {
    if (!saved || saved.version !== version || (saved.status !== 'deploy' && saved.status !== 'battle')) return null;
    const raid = create(config);
    if (!raid) return null;
    if (saved.seed !== raid.seed || saved.regionId !== raid.regionId || saved.bossPhase !== raid.bossPhase
      || !Array.isArray(saved.troops) || saved.troops.length !== raid.troops.length) return null;
    const troops = [];
    for (const troop of raid.troops) {
      const previous = saved.troops.find((entry) => entry?.uid === troop.uid);
      if (!previous || typeof previous.deployed !== 'boolean') return null;
      if (previous.deployed) {
        if (!Number.isFinite(previous.x) || !Number.isFinite(previous.y)
          || previous.x < zone.minX || previous.x > zone.maxX
          || previous.y < zone.minY || previous.y > zone.maxY) return null;
        troops.push({ ...troop, deployed: true, x: round2(previous.x), y: round2(previous.y) });
      } else {
        troops.push(troop);
      }
    }
    const rebuilt = { ...raid, troops };
    return saved.status === 'battle' ? start(rebuilt) : rebuilt;
  }

  const FrontierRaid = Object.freeze({ create, deploy, start, restore, zone, TICK, TIMEOUT, version });
  if (typeof window !== 'undefined') window.FrontierRaid = FrontierRaid;
  if (typeof module !== 'undefined' && module.exports) module.exports = FrontierRaid;
})();
