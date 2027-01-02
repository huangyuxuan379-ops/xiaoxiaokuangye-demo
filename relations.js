(() => {
  'use strict';

  const commonJS = typeof module !== 'undefined' && module.exports;
  const { cards } = commonJS ? require('./ecology.js') : window.Ecology;
  const island = commonJS ? require('./island.js') : window.Island;
  const { onLandRoute, stockLimit } = commonJS ? require('./tribes.js') : window.Tribes;
  const historyLimit = 12;
  const stationThreshold = 2;
  const aidThreshold = 3;
  const buffKinds = new Set(['buff_trade', 'buff_mediation', 'buff_alliance']);
  const kinds = new Set(['contact', 'trade', 'alliance', 'resource', 'territory', 'reconcile', 'visit', 'technology', ...buffKinds]);
  const conflictKinds = new Set(['resource', 'territory']);
  const isTrade = (kind) => kind === 'trade' || kind === 'buff_trade';
  const isTruce = (kind) => kind === 'reconcile' || kind === 'buff_mediation';
  const cleanText = (text) => text.replace(/[<>&"'\x00-\x1f]/g, '').trim().slice(0, 200);
  const boundedTrust = (value) => Math.max(-5, Math.min(5, value));
  const copyPoint = ({ x, y }) => ({ x, y });
  const pairKey = (a, b) => a < b ? `${a}:${b}` : `${b}:${a}`;
  const unresolved = ({ history = [] }) => {
    const last = history.findLast(({ kind }) => conflictKinds.has(kind) || isTruce(kind));
    return Boolean(last && conflictKinds.has(last.kind));
  };

  function restore(saved, tribes, patches) {
    const byOwner = new Map(tribes.map((tribe) => [tribe.owner, tribe]));
    const restored = [];
    const seen = new Set();
    const occupied = tribes.map(({ home }) => home);
    for (const entry of Array.isArray(saved) ? saved : []) {
      if (!Number.isSafeInteger(entry?.a) || !Number.isSafeInteger(entry?.b)) continue;
      const a = Math.min(entry.a, entry.b);
      const b = Math.max(entry.a, entry.b);
      const key = pairKey(a, b);
      if (a === b || !byOwner.has(a) || !byOwner.has(b) || seen.has(key)) continue;
      const history = (Array.isArray(entry.history) ? entry.history : [])
        .filter((event) => event && Number.isSafeInteger(event.season) && event.season > 0
          && kinds.has(event.kind) && Number.isSafeInteger(event.delta) && typeof event.text === 'string')
        .map(({ season, kind, delta, text, point }) => ({
          season, kind, delta: boundedTrust(delta), text: cleanText(text),
          ...(conflictKinds.has(kind) && !island.canPlace(patches, [], point) ? { point: copyPoint(point) } : {}),
        }))
        .sort((left, right) => left.season - right.season).slice(-historyLimit);
      const built = entry.work && !island.canPlace(patches, occupied, entry.work)
        && island.distance(byOwner.get(a).home, entry.work) <= 225
        && island.distance(byOwner.get(b).home, entry.work) <= 225
        && onLandRoute(byOwner.get(a).home, entry.work, patches)
        && onLandRoute(byOwner.get(b).home, entry.work, patches);
      const work = built ? copyPoint(entry.work) : null;
      if (work) occupied.push(work);
      seen.add(key);
      restored.push({
        a, b, score: Number.isSafeInteger(entry.score) ? boundedTrust(entry.score) : 0, work, history,
        ...(work && entry.pact === true ? { pact: true } : {}),
      });
    }
    return restored;
  }

  function restoreBuff(saved, tribes) {
    if (!buffKinds.has(saved?.id) || !Number.isSafeInteger(saved.season) || saved.season < 1
      || !Array.isArray(saved.outcomes)) return null;
    const owners = new Set(tribes.filter(({ stage }) => stage >= 1).map(({ owner }) => owner));
    const outcomes = [];
    const seen = new Set();
    for (const entry of saved.outcomes) {
      if (outcomes.length >= 28) break; // At most eight tribes can found settlements.
      if (!entry || !Number.isSafeInteger(entry.a) || !Number.isSafeInteger(entry.b)
        || entry.a >= entry.b || !owners.has(entry.a) || !owners.has(entry.b)) continue;
      const { a, b, aAccept, bAccept, applied, before, after } = entry;
      const key = pairKey(a, b);
      if (seen.has(key) || ![aAccept, bAccept, applied].every((flag) => typeof flag === 'boolean')
        || ![before, after].every((score) => Number.isSafeInteger(score) && boundedTrust(score) === score)
        || (applied ? !aAccept || !bAccept || after < before : before !== after)
        || ![entry.aReason, entry.bReason, entry.detail].every((value) => typeof value === 'string')) continue;
      const [aReason, bReason, detail] = [entry.aReason, entry.bReason, entry.detail].map(cleanText);
      if (!aReason || !bReason || !detail) continue;
      seen.add(key);
      outcomes.push({ a, b, aAccept, bAccept, aReason, bReason, applied, detail, before, after });
    }
    outcomes.sort((left, right) => left.a - right.a || left.b - right.b);
    return { id: saved.id, season: saved.season, outcomes };
  }

  function status(relation) {
    const { score, work } = relation;
    if (score <= -3) return { label: '对峙', tone: 'hostile' };
    if (score < 0) return { label: '摩擦', tone: 'hostile' };
    if (unresolved(relation)) return { label: '争执', tone: 'hostile' };
    if (score >= aidThreshold && work && relation.pact) return { label: '盟友', tone: 'friendly' };
    if (score >= aidThreshold && work) return { label: '协作', tone: 'friendly' };
    if (score >= aidThreshold) return { label: '信任', tone: 'friendly' };
    if (score > 0) return { label: '互利', tone: 'friendly' };
    return { label: '初识', tone: 'neutral' };
  }

  function livingFounders(nodes, round) {
    return new Map(nodes.flatMap((node, index) => node.population > 0 && round.conditions[index]?.healthy
      ? [[node.uid, node]] : []));
  }

  function aid(relations, nodes, round) {
    const active = livingFounders(nodes, round);
    const assisted = new Set();
    for (const relation of relations) {
      const { a, b, score, work } = relation;
      if (work && score >= aidThreshold && !unresolved(relation)
        && island.distance(work, active.get(a)) <= 270
        && island.distance(work, active.get(b)) <= 270) {
        assisted.add(a);
        assisted.add(b);
      }
    }
    return [...assisted];
  }

  function neighboring(left, right, patches) {
    return left.claims.some((a) => right.claims.some((b) => island.distance(a, b) <= 270
      && onLandRoute(a, b, patches)));
  }

  function stationSite(left, right, patches, occupied, active) {
    const x = (left.home.x + right.home.x) / 2;
    const y = (left.home.y + right.home.y) / 2;
    const candidates = [{ x: Math.round(x), y: Math.round(y) }];
    for (const radius of [35, 66, 100, 135]) {
      for (let direction = 0; direction < 16; direction += 1) {
        const angle = direction * Math.PI / 8;
        candidates.push({
          x: Math.round(x + radius * Math.cos(angle)),
          y: Math.round(y + radius * Math.sin(angle) / 1.35),
        });
      }
    }
    return candidates.find((point) => island.distance(point, left.home) <= 225
      && island.distance(point, right.home) <= 225
      && island.distance(point, active.get(left.owner)) <= 270
      && island.distance(point, active.get(right.owner)) <= 270
      && !island.canPlace(patches, occupied, point)
      && onLandRoute(left.home, point, patches) && onLandRoute(right.home, point, patches));
  }

  function trade(left, right) {
    if (left.kind === right.kind) return false;
    const [plant, animal] = left.kind === 'plant' ? [left, right] : [right, left];
    if (plant.stores < 1 || animal.materials < 1 || plant.materials >= stockLimit || animal.stores >= stockLimit) {
      return false;
    }
    plant.stores -= 1;
    animal.stores += 1;
    animal.materials -= 1;
    plant.materials += 1;
    return true;
  }

  function exchangeTechnology(left, right, relation, citiesByOwner, active, patches, season) {
    if (left.kind === right.kind || !relation.pact || !relation.work || relation.score < aidThreshold) return '';
    const [plant, animal] = left.kind === 'plant' ? [left, right] : [right, left];
    const plantCity = citiesByOwner.get(plant.owner);
    const animalCity = citiesByOwner.get(animal.owner);
    if (plantCity?.founded !== true || animalCity?.founded !== true
      || (plantCity.imported && animalCity.imported)) return '';
    const reachesStation = ({ owner, home }) => {
      const founder = active.get(owner);
      return founder && (onLandRoute(founder, relation.work, patches)
        || (onLandRoute(founder, home, patches) && onLandRoute(home, relation.work, patches)));
    };
    if (![plant, animal].every(reachesStation)) return '';

    const received = [];
    const plantName = `${cards[plant.id].name}城邦`;
    const animalName = `${cards[animal.id].name}城邦`;
    if (!plantCity.imported) {
      plantCity.imported = { tech: 'pantry', from: animal.owner, season };
      received.push(`${plantName}从${animalName}习得「藏饲之术」。`);
    }
    if (!animalCity.imported) {
      animalCity.imported = { tech: 'cistern', from: plant.owner, season };
      received.push(`${animalName}从${plantName}习得「引露水法」。`);
    }
    return received.join('');
  }

  function loseStock(tribe, preferred) {
    const fallback = preferred === 'stores' ? 'materials' : 'stores';
    const field = tribe[preferred] > 0 ? preferred : fallback;
    if (!tribe[field]) return '';
    tribe[field] -= 1;
    const names = tribe.kind === 'plant'
      ? { stores: '蓄露', materials: '根材' } : { stores: '粮水', materials: '巢材' };
    return `${cards[tribe.id].name}损耗 1 份${names[field]}`;
  }

  const agree = (reason) => ({ accept: true, reason });
  const decline = (reason) => ({ accept: false, reason });

  function tradeVote(tribe, other, relation, pressure) {
    if (relation.score < 0 || unresolved(relation) || pressure) return decline('争议未解，暂不交付物资。');
    if (tribe.kind === other.kind) return decline('双方现有物资产出相近，暂无互补的交换。');
    if (tribe.kind === 'plant') {
      if (tribe.stores < 1) return decline('蓄露不足，需要先维持聚落。');
      if (tribe.materials >= stockLimit / 2) return decline('建材储备充足，希望留住蓄露。');
      return agree('愿用蓄露换巢材，补充修建所需。');
    }
    if (tribe.materials < 1) return decline('巢材不足，需要先维持聚落。');
    if (tribe.stores >= stockLimit / 2) return decline('粮水储备充足，希望留住巢材。');
    return agree('愿用巢材换蓄露，补充粮水。');
  }

  function mediationVote(tribe, relation, pressure) {
    if (!pressure && relation.score >= 0 && !unresolved(relation)) return decline('双方当前没有需要调停的争端。');
    if (relation.score <= -4 && tribe.stores + tribe.materials >= 3) return decline('旧怨太深，眼下有余力继续防备。');
    if (pressure?.kind === 'territory' && tribe.action === 'expand' && tribe.stores >= 2) {
      return decline('正在争取边地，暂不愿暂停扩张。');
    }
    return agree('愿暂缓争执，保全聚落和储备。');
  }

  function allianceVote(tribe, relation, pressure) {
    if (relation.pact) return decline('双方已经订有盟约。');
    if (unresolved(relation) || pressure) return decline('争议尚未平息，暂缓订约。');
    if (relation.score < aidThreshold) return decline('往来积累的信任还不足以订立盟约。');
    if (!relation.work && tribe.materials < 1) return decline('暂时拿不出修建补给站的材料。');
    return agree(relation.work ? '愿以现有补给站为基础，约定长期互助。' : '愿出资共建补给站，换取长期互助。');
  }

  function considerBuff(buff, left, right, relation, { pressure, reached, active, patches, occupied, record }) {
    const vote = (tribe, other) => {
      if (!active.has(tribe.owner)) return decline('聚落休养或休眠，暂时无法参与。');
      if (!active.has(other.owner)) return decline('对方聚落休养或休眠，暂缓接洽。');
      if (!reached) return decline('两处领地尚无可达的陆路往来。');
      if (buff === 'buff_trade') return tradeVote(tribe, other, relation, pressure);
      if (buff === 'buff_mediation') return mediationVote(tribe, relation, pressure);
      return allianceVote(tribe, relation, pressure);
    };
    const before = relation?.score ?? 0;
    const { accept: aAccept, reason: aReason } = vote(left, right);
    const { accept: bAccept, reason: bReason } = vote(right, left);
    const outcome = {
      a: left.owner, b: right.owner, aAccept, bAccept, aReason, bReason,
      applied: false, detail: '双方尚未达成共识。', before, after: before,
    };
    if (!aAccept || !bAccept) return outcome;

    let change = 2;
    if (buff === 'buff_trade') {
      if (!trade(left, right)) return { ...outcome, detail: '双方同意交换，现有库存无法完成交付。' };
      outcome.detail = '交换了 1 份蓄露和 1 份巢材，物资已入库。';
    } else if (buff === 'buff_mediation') {
      outcome.detail = '达成一季停争约定，本季暂停争执及其资源损耗。';
    } else {
      if (!relation.work) {
        const work = stationSite(left, right, patches, occupied, active);
        if (!work) return { ...outcome, detail: '双方同意结盟，暂时找不到都能抵达的补给站址。' };
        left.materials -= 1;
        right.materials -= 1;
        relation.work = work;
        occupied.push(work);
        outcome.detail = '各出 1 份材料建成补给站，订立互助盟约。';
      } else {
        outcome.detail = '依托已有补给站订立互助盟约。';
      }
      relation.pact = true;
      change = 1;
    }
    record(relation, buff, change, `${cards[left.id].name}与${cards[right.id].name}${outcome.detail}`);
    return { ...outcome, applied: true, after: relation.score };
  }

  function advance({ tribes, relations, nodes, round, patches, improvements = [], pressures = [], buff = null, cities = [] }) {
    const nextTribes = tribes.map((tribe) => ({
      ...tribe, home: copyPoint(tribe.home), claims: tribe.claims.map(copyPoint),
      target: tribe.target ? copyPoint(tribe.target) : null,
    }));
    const nextCities = cities.map((city) => ({ ...city, imported: city.imported ? { ...city.imported } : null }));
    const citiesByOwner = new Map(nextCities.map((city) => [city.owner, city]));
    const nextRelations = restore(relations, nextTribes, patches);
    const byPair = new Map(nextRelations.map((relation) => [pairKey(relation.a, relation.b), relation]));
    const active = livingFounders(nodes, round);
    const buffResult = buffKinds.has(buff) ? { id: buff, season: round.season, outcomes: [] } : null;
    const neighbors = nextTribes.filter((tribe) => tribe.stage >= 1 && (buffResult || active.has(tribe.owner)))
      .sort((left, right) => left.owner - right.owner);
    const occupied = [...nodes, ...improvements, ...nextTribes.map(({ home }) => home),
      ...nextRelations.flatMap(({ work }) => work ? [work] : [])];
    const events = [];
    const pressureByPair = new Map();
    for (const { a, b, kind, point } of pressures) {
      if (!conflictKinds.has(kind) || a === b) continue;
      const key = pairKey(a, b);
      if (!pressureByPair.has(key) || kind === 'territory') pressureByPair.set(key, { kind, point });
    }

    function record(relation, kind, change, text, point) {
      const score = boundedTrust(relation.score + change);
      relation.history.push({
        season: round.season, kind, delta: score - relation.score, text,
        ...(point && !island.canPlace(patches, [], point) ? { point: copyPoint(point) } : {}),
      });
      relation.history = relation.history.slice(-historyLimit);
      relation.score = score;
      events.push({ kind: 'relations', message: text });
    }

    const since = (relation, predicate) => {
      const event = relation.history.findLast(({ kind }) => predicate(kind));
      return event ? round.season - event.season : Infinity;
    };
    for (let i = 0; i < neighbors.length; i += 1) {
      const left = neighbors[i];
      for (const right of neighbors.slice(i + 1)) {
        const key = pairKey(left.owner, right.owner);
        const pressure = pressureByPair.get(key);
        const bothActive = active.has(left.owner) && active.has(right.owner);
        const reachedPressure = bothActive && pressure?.point && [left, right].every((tribe) =>
          tribe.claims.some((claim) => island.distance(claim, pressure.point) <= 270
            && onLandRoute(claim, pressure.point, patches)));
        const reached = bothActive && (reachedPressure || neighboring(left, right, patches));
        const names = `${cards[left.id].name}与${cards[right.id].name}`;
        let relation = byPair.get(key);
        if (reached && !relation) {
          relation = { a: left.owner, b: right.owner, score: 0, work: null, history: [] };
          nextRelations.push(relation);
          byPair.set(key, relation);
          record(relation, 'contact', 0, `${names}在岛上建立了往来。`);
        }
        if (buffResult) {
          const outcome = considerBuff(buff, left, right, relation, { pressure, reached, active, patches, occupied, record });
          buffResult.outcomes.push(outcome);
          if (outcome.applied) continue;
        }
        if (!reached) continue;

        if (pressure) {
          if (since(relation, (kind) => conflictKinds.has(kind)) >= 3) {
            const preferred = pressure.kind === 'resource' ? 'materials' : 'stores';
            const loss = [loseStock(left, preferred), loseStock(right, preferred)].filter(Boolean).join('，');
            const source = pressure.kind === 'resource'
              ? nodes.find((node) => island.distance(node, pressure.point) < 1) : null;
            const reason = pressure.kind === 'territory' ? '争夺同一片边地'
              : source ? `争抢${cards[source.id].name}附近的采集资源` : '争抢同一处采集资源';
            record(relation, pressure.kind, relation.pact ? -1 : -2, `${names}${reason}。${loss ? `${loss}。` : ''}`, pressure.point);
          }
          continue;
        }

        if (relation.score < 0 || unresolved(relation)) {
          if (since(relation, (kind) => conflictKinds.has(kind) || isTruce(kind)) >= 2) {
            record(relation, 'reconcile', 1, `${names}的争议缓和，恢复接触。`);
          }
          continue;
        }

        const technology = exchangeTechnology(left, right, relation, citiesByOwner, active, patches, round.season);
        if (technology) {
          record(relation, 'technology', 0, technology);
          continue;
        }

        if (!relation.work && relation.score >= stationThreshold && left.materials > 0 && right.materials > 0) {
          const work = stationSite(left, right, patches, occupied, active);
          if (work) {
            left.materials -= 1;
            right.materials -= 1;
            relation.work = work;
            occupied.push(work);
            record(relation, 'alliance', 1, `${names}各出 1 份材料，共建补给站。`);
            continue;
          }
        }

        if (since(relation, isTrade) >= 2 && trade(left, right)) {
          record(relation, 'trade', 2, `${names}交换物资，植物用 1 份蓄露换取动物的 1 份巢材。`);
        } else if (relation.score < aidThreshold
          && since(relation, (kind) => kind === 'contact' || kind === 'visit' || isTrade(kind)) >= 3) {
          record(relation, 'visit', 1, `${names}互访，熟悉了彼此的聚落。`);
        }
      }
    }
    return { tribes: nextTribes, relations: nextRelations, cities: nextCities, events, buffResult };
  }

  const relations = Object.freeze({ restore, restoreBuff, status, aid, advance });
  if (typeof window !== 'undefined') window.Relations = relations;
  if (commonJS) module.exports = relations;
})();
