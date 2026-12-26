(() => {
  'use strict';

  const commonJS = typeof module !== 'undefined' && module.exports;
  const { cards } = commonJS ? require('./ecology.js') : window.Ecology;
  const island = commonJS ? require('./island.js') : window.Island;
  const { cultures, onLandRoute, stockLimit } = commonJS ? require('./tribes.js') : window.Tribes;
  const relationsApi = commonJS ? require('./relations.js') : window.Relations;
  const memberLimit = 8;
  const historyLimit = 36;
  const maxRoute = 450;
  const trustThreshold = 3;
  const repairSeasons = 2;
  const projects = Object.freeze({
    canal: Object.freeze({ name: '联邦水渠', stores: 0, materials: 2 }),
    granary: Object.freeze({ name: '联邦粮仓', stores: 1, materials: 1 }),
  });
  const governance = new Set(['found', 'join', 'leave']);
  const historyKinds = new Set([...governance, ...Object.keys(projects), 'share', 'relief', 'damage', 'repair_aid', 'repair', 'reopen']);
  const disasterNames = Object.freeze({ flood: '洪水', drought: '旱灾', cold: '寒潮' });
  const damageTargets = Object.freeze({ flood: 'canal', drought: 'canal', cold: 'granary' });
  const disasterKind = (hazard) => Object.hasOwn(disasterNames, hazard?.kind) ? hazard.kind : null;
  const damageTarget = (hazard) => hazard?.prepared === true ? null : damageTargets[disasterKind(hazard)];
  const blank = () => ({ members: [], works: [], history: [], decisions: [] });
  const array = (value) => Array.isArray(value) ? value : [];
  const byOwnerOrder = (a, b) => a.owner - b.owner;
  const pairKey = (a, b) => a < b ? `${a}:${b}` : `${b}:${a}`;
  const title = (tribe) => `${cards[tribe.id].name}城邦`;
  const copyPoint = ({ x, y }) => ({ x, y });
  const cleanText = (text) => text.replace(/[<>&"'\x00-\x1f]/g, '').trim().slice(0, 220);
  const directRoad = (left, right, patches) => island.distance(left.home, right.home) <= maxRoute
    && onLandRoute(left.home, right.home, patches);
  const hasFounder = (tribe, nodes, patches) => nodes.some((node) => node.uid === tribe.owner && node.id === tribe.id
    && node.population > 0 && (!patches || onLandRoute(node, tribe.home, patches)));

  function foundedTribes(tribes, cities, patches) {
    const founded = new Set(array(cities).filter((city) => city?.founded === true).map(({ owner }) => owner));
    const known = tribes.filter((tribe) => founded.has(tribe.owner) && Number.isSafeInteger(tribe.owner) && tribe.owner > 0
      && tribe.stage >= 1 && Object.hasOwn(cultures, tribe.kind) && Object.hasOwn(cards, tribe.id)
      && !island.canPlace(patches, [], tribe.home)).sort(byOwnerOrder);
    return new Map(known.map((tribe) => [tribe.owner, tribe]));
  }

  function keepHistory(history) {
    const latestSeason = history.at(-1)?.season;
    while (history.length > historyLimit) {
      const transient = history.findIndex(({ kind, season }) => kind === 'share' || (kind === 'relief' && season < latestSeason));
      history.splice(transient < 0 ? 0 : transient, 1);
    }
    return history;
  }

  function readEvent(entry, kinds) {
    if (!entry || !Number.isSafeInteger(entry.season) || entry.season < 1
      || !kinds.has(entry.kind) || typeof entry.text !== 'string') return null;
    const text = cleanText(entry.text);
    return text ? { season: entry.season, kind: entry.kind, text } : null;
  }

  function restore(saved, tribes, cities, patches) {
    if (!saved || typeof saved !== 'object') return null;
    const known = foundedTribes(tribes, cities, patches);
    const result = blank();
    const seats = new Map();
    for (const entry of array(saved.members)) {
      if (!known.has(entry?.owner) || seats.has(entry.owner) || seats.size >= memberLimit) continue;
      seats.set(entry.owner, { owner: entry.owner, strain: Number(entry.strain === 1) });
    }
    if (seats.size >= 2) result.members = [...seats.values()].sort(byOwnerOrder);

    const works = new Map();
    for (const entry of array(saved.works)) {
      if (!entry || !Object.hasOwn(projects, entry.kind) || works.has(entry.kind)
        || !known.has(entry.a) || !known.has(entry.b) || entry.a === entry.b) continue;
      const a = Math.min(entry.a, entry.b);
      const b = Math.max(entry.a, entry.b);
      if (!directRoad(known.get(a), known.get(b), patches)) continue;
      const work = { kind: entry.kind, a, b };
      const { since, remaining } = entry.repair ?? {};
      if (Number.isSafeInteger(since) && since > 0 && Number.isInteger(remaining) && remaining >= 1 && remaining <= repairSeasons) {
        work.repair = { since, remaining };
      }
      works.set(entry.kind, work);
    }
    result.works = Object.keys(projects).flatMap((kind) => works.has(kind) ? [works.get(kind)] : []);
    result.history = keepHistory(array(saved.history).map((event) => readEvent(event, historyKinds)).filter(Boolean)
      .sort((left, right) => left.season - right.season));
    const decisions = new Map();
    for (const entry of array(saved.decisions)) {
      const decision = readEvent(entry, governance);
      if (!decision || !known.has(entry.owner) || (decisions.get(entry.owner)?.season ?? 0) > decision.season) continue;
      decisions.set(entry.owner, { owner: entry.owner, ...decision });
    }
    result.decisions = [...decisions.values()].sort(byOwnerOrder);
    return Object.values(result).some((items) => items.length) ? result : null;
  }

  function context({ tribes, cities, relations, nodes, round, patches, pressures = [] }) {
    const known = foundedTribes(tribes, cities, patches);
    const living = new Set();
    const livingBefore = new Set();
    const active = new Set();
    const affected = new Set();
    const affectedNodes = new Set(array(round?.disaster?.affected));
    for (const [owner, tribe] of known) {
      const i = nodes.findIndex((node) => node.uid === owner && node.id === tribe.id
        && onLandRoute(node, tribe.home, patches));
      if (i < 0) continue;
      if ((round?.conditions?.[i]?.before ?? nodes[i].population) > 0) livingBefore.add(owner);
      if (!(nodes[i].population > 0)) continue;
      living.add(owner);
      if (affectedNodes.has(i)) affected.add(owner);
      if (round ? round.conditions?.[i]?.healthy === true : tribe.action !== 'recover' && tribe.action !== 'dormant') active.add(owner);
    }
    const diplomacy = new Map(array(relations).map((relation) => [pairKey(relation.a, relation.b), relation]));
    const pressurePairs = new Set(pressures.filter(({ kind }) => kind === 'territory' || kind === 'resource')
      .map(({ a, b }) => pairKey(a, b)));
    const pairs = new Map();
    for (const [a, left] of known) {
      for (const [b, right] of known) {
        if (b <= a) continue;
        const key = pairKey(a, b);
        const relation = diplomacy.get(key);
        const mediated = round && relation?.history?.some(({ kind, season }) =>
          kind === 'buff_mediation' && season === round.season);
        const opposed = (pressurePairs.has(key) && !mediated)
          || Boolean(relation && relationsApi.status(relation).tone === 'hostile');
        const direct = directRoad(left, right, patches);
        const station = relation?.work;
        const road = direct || (station && island.distance(left.home, station) <= 225
          && island.distance(right.home, station) <= 225
          && onLandRoute(left.home, station, patches) && onLandRoute(right.home, station, patches));
        const score = relation?.score ?? 0;
        pairs.set(key, { a, b, opposed, road, direct, score,
          ally: Boolean(relation?.pact === true && station && score >= trustThreshold && !opposed) });
      }
    }
    return { known, living, livingBefore, active, affected, pairs, between: (a, b) => pairs.get(pairKey(a, b)) };
  }

  function seatReview(owner, peers, data, joining, checkOpposition = true) {
    const { known, active, living, between } = data;
    if (!living.has(owner)) return { reason: '创立种群已休眠，或到城址的陆路中断。' };
    if (joining && !active.has(owner)) return { reason: '创立种群仍在休养，恢复后再议入盟。' };
    const opponent = checkOpposition && peers.find((peer) => between(owner, peer).opposed);
    if (opponent) return { reason: `与${title(known.get(opponent))}的争议未平，联邦合作难以维持。` };
    const allies = peers.filter((peer) => between(owner, peer).ally);
    const sponsor = allies.find((peer) => between(owner, peer).road && (joining ? active.has(peer) : living.has(peer)));
    if (sponsor) {
      const name = title(known.get(sponsor));
      return { sponsor, reason: active.has(owner) ? `与${name}有稳定盟约和陆路，可以共建和周转储备。`
        : `仍与${name}保持盟约及陆路，休养期间可接收灾后救济。` };
    }
    if (allies.some((peer) => !between(owner, peer).road)) return { reason: '现有盟约的两座城邦之间还没有可走的陆路。' };
    if (allies.length) return { reason: '有盟约的邻邦尚在休养或休眠，当前无法商议合作。' };
    return { reason: `需要与至少一座邻邦建立正式盟约，信任达到 ${trustThreshold}，且争议已平息。` };
  }

  function openWorks(federation, tribes, nodes, patches, hazard = null) {
    const owners = new Set(federation.members.map(({ owner }) => owner));
    const living = new Map(tribes.filter((tribe) => owners.has(tribe.owner) && hasFounder(tribe, nodes, patches))
      .map((tribe) => [tribe.owner, tribe]));
    const atRisk = damageTarget(hazard);
    return federation.works.filter(({ kind, a, b, repair }) => !repair && kind !== atRisk && living.has(a) && living.has(b)
      && (!patches || directRoad(living.get(a), living.get(b), patches)));
  }

  function effects(federation, tribes, nodes, patches, hazard = null) {
    if (!federation || federation.members.length < 2) return [];
    const homes = new Map(tribes.map(({ owner, home }) => [owner, home]));
    return openWorks(federation, tribes, nodes, patches, hazard).map(({ kind, a, b }) => ({
      kind, from: copyPoint(homes.get(a)), to: copyPoint(homes.get(b)),
    }));
  }

  function repairReadiness({ a, b }, members, data, disaster) {
    const endpoints = [a, b];
    const missing = endpoints.filter((owner) => data.known.get(owner).materials < 1);
    if (!endpoints.every((owner) => members.has(owner))) {
      return { status: 'blocked', reason: '等候两端城邦都加入联邦。', missing };
    }
    if (!endpoints.every((owner) => data.living.has(owner)) || !data.between(a, b)?.direct) {
      return { status: 'blocked', reason: '等候两端创立种群复苏并恢复陆路。', missing };
    }
    if (data.between(a, b).opposed) return { status: 'blocked', reason: '等候两端城邦平息争议。', missing };
    if (disaster) return { status: 'disaster', reason: '灾害当季暂停修复，保留已完成的进度。', missing };
    if (missing.length) {
      const names = missing.map((owner) => title(data.known.get(owner))).join('、');
      return { status: 'materials', reason: `${names}缺建材，等候采集或联邦调剂。`, missing };
    }
    return { status: 'ready', reason: '两端各备好 1 份建材，无灾季可推进修复。', missing };
  }

  function inspect(input) {
    const { federation, tribes, nodes, patches, hazard = input.round?.disaster ?? null } = input;
    const data = context(input);
    const state = restore(federation, tribes, input.cities, patches) ?? blank();
    const members = new Map(state.members.map(({ owner, strain }) => [owner, strain]));
    const decisions = new Map(state.decisions.map(({ owner, ...decision }) => [owner, decision]));
    const cities = [...data.known.keys()].map((owner) => {
      const member = members.has(owner);
      const strain = members.get(owner) ?? 0;
      const peers = [...(members.size ? members.keys() : data.known.keys())].filter((peer) => peer !== owner);
      const review = seatReview(owner, peers, data, !member, members.size > 0);
      const status = member ? (strain || !review.sponsor ? 'watch' : 'member') : (review.sponsor ? 'eligible' : 'waiting');
      const reason = member && !review.sponsor ? `${review.reason}连续两季失去合作条件将退盟。` : review.reason;
      return { owner, status, reason, strain, lastDecision: decisions.get(owner) ?? null };
    });
    const disaster = disasterKind(hazard);
    const repairs = state.works.filter(({ repair }) => repair).map(({ repair, ...work }) => ({
      ...work, ...repair, ...repairReadiness(work, members, data, disaster),
    }));
    return { members: state.members, works: state.works, history: state.history, cities, repairs,
      activeWorks: openWorks(state, tribes, nodes, patches) };
  }

  function transferStock(donor, receiver, field, amount, action) {
    donor[field] -= amount;
    receiver[field] += amount;
    const supply = `${amount} 份${cultures[donor.kind][field]}`;
    const received = `${amount} 份${cultures[receiver.kind][field]}`;
    return `${action}，${title(donor)}出库 ${supply}，${title(receiver)}入库 ${received}。`;
  }

  function redistribute({ field, disaster, state, data, record, relief, season }) {
    const supplies = field === 'stores';
    const target = disaster && supplies ? 3 : 2;
    const reserve = disaster ? 2 : 3;
    const limit = disaster && supplies ? 2 : 1;
    const eligible = disaster ? data.living : data.active;
    const priority = ({ owner }) => {
      if (!disaster || !data.active.has(owner)) return 0;
      return data.affected.has(owner) ? 1 : 2;
    };
    const needsRelief = (tribe) => supplies ? priority(tribe) < 2 || tribe[field] <= 1 : data.affected.has(tribe.owner);
    const members = state.members.map(({ owner }) => data.known.get(owner));
    const need = members.filter((tribe) => eligible.has(tribe.owner) && tribe[field] < target
      && (!disaster || needsRelief(tribe)))
      .sort((a, b) => priority(a) - priority(b) || a[field] - b[field] || byOwnerOrder(a, b));
    const donors = members.filter((tribe) => tribe[field] > reserve && data.active.has(tribe.owner))
      .sort((a, b) => b[field] - a[field] || byOwnerOrder(a, b));
    for (const receiver of need) {
      const index = donors.findIndex((donor) => {
        const pair = data.between(donor.owner, receiver.owner);
        return pair?.road && !pair.opposed;
      });
      if (index < 0) continue;
      const [donor] = donors.splice(index, 1);
      const amount = Math.min(limit, donor[field] - reserve, target - receiver[field], stockLimit - receiver[field]);
      if (amount <= 0) continue;
      const action = disaster ? `${disasterNames[disaster]}救济` : '联邦调剂';
      const text = transferStock(donor, receiver, field, amount, action);
      record(disaster ? 'relief' : 'share', text);
      if (disaster) relief.push({ season, disaster, from: donor.owner, to: receiver.owner, field, amount, text });
    }
  }

  function damageWorks(state, data, round, record) {
    const atRisk = damageTarget(round.disaster);
    const work = state.works.find(({ kind, repair }) => kind === atRisk && !repair);
    if (!work) return;
    const { a, b, kind } = work;
    const members = new Set(state.members.map(({ owner }) => owner));
    if (![a, b].every((owner) => members.has(owner) && data.livingBefore.has(owner)) || !data.between(a, b)?.direct) return;
    work.repair = { since: round.season, remaining: repairSeasons };
    const route = `${title(data.known.get(a))}与${title(data.known.get(b))}`;
    record('damage', `${disasterNames[round.disaster.kind]}损坏了${route}之间的${projects[kind].name}，停运待修。两端需各出 1 份建材，分 ${repairSeasons} 个无灾季修复。`);
  }

  function repairWorks(state, data, record) {
    const members = new Set(state.members.map(({ owner }) => owner));
    const damaged = state.works.filter(({ repair }) => repair).sort((left, right) => left.repair.since - right.repair.since);
    for (const work of damaged) {
      const readiness = repairReadiness(work, members, data, false);
      if (readiness.status === 'blocked') continue;
      const name = projects[work.kind].name;
      for (const owner of readiness.missing) {
        const donor = [...members].map((member) => data.known.get(member)).filter((tribe) => {
          const pair = data.between(tribe.owner, owner);
          return tribe.materials >= 2 && data.active.has(tribe.owner) && pair?.road && !pair.opposed;
        }).sort((left, right) => right.materials - left.materials || byOwnerOrder(left, right))[0];
        if (donor) record('repair_aid', transferStock(donor, data.known.get(owner), 'materials', 1, `为${name}调剂建材`));
      }
      const endpoints = [data.known.get(work.a), data.known.get(work.b)];
      if (endpoints.some(({ materials }) => materials < 1)) continue;
      for (const tribe of endpoints) tribe.materials -= 1;
      const payment = endpoints.map((tribe) => `${title(tribe)}投入 1 份${cultures[tribe.kind].materials}`).join('，');
      work.repair.remaining -= 1;
      if (work.repair.remaining) {
        record('repair', `${payment}，推进${name}修复，还需 ${work.repair.remaining} 个无灾季。`);
      } else {
        delete work.repair;
        record('reopen', `${payment}，修好了${name}，下季恢复运作。`);
      }
    }
  }

  function construct(state, data, record) {
    const owners = new Set(state.members.map(({ owner }) => owner));
    const sites = [...data.pairs.values()].filter(({ a, b, direct, opposed }) =>
      owners.has(a) && owners.has(b) && data.active.has(a) && data.active.has(b) && direct && !opposed)
      .sort((left, right) => right.score - left.score || left.a - right.a || left.b - right.b);
    for (const [kind, project] of Object.entries(projects)) {
      const current = state.works.find((work) => work.kind === kind);
      if (current && owners.has(current.a) && owners.has(current.b)) continue;
      const site = sites.find(({ a, b }) => [a, b].every((owner) => {
        const tribe = data.known.get(owner);
        return tribe.materials >= project.materials && (!project.stores || tribe.stores > project.stores);
      }));
      if (!site) continue;
      const { a, b } = site;
      const left = data.known.get(a);
      const right = data.known.get(b);
      for (const tribe of [left, right]) {
        tribe.materials -= project.materials;
        tribe.stores -= project.stores;
      }
      state.works = state.works.filter((work) => work.kind !== kind);
      state.works.push({ kind, a, b });
      const costs = (tribe) => {
        const culture = cultures[tribe.kind];
        return `${project.materials} 份${culture.materials}${project.stores ? `与 ${project.stores} 份${culture.stores}` : ''}`;
      };
      record(kind, `${title(left)}出 ${costs(left)}、${title(right)}出 ${costs(right)}，${current ? '另辟陆路' : '沿陆路'}建成${project.name}。`);
    }
    state.works.sort((a, b) => a.kind.localeCompare(b.kind));
  }

  function advance(input) {
    const { federation, cities, nodes, round, patches } = input;
    const tribes = input.tribes.map((tribe) => ({ ...tribe }));
    const events = [];
    const relief = [];
    const state = restore(federation, tribes, cities, patches) ?? blank();
    const data = context({ ...input, tribes });
    const { known, active } = data;
    const past = new Map(state.decisions.map((decision) => [decision.owner, decision]));
    const exited = new Set();
    const record = (kind, text, owners = []) => {
      const event = { season: round.season, kind, text };
      state.history.push(event);
      events.push({ kind: 'federation', message: text });
      for (const owner of owners) past.set(owner, { owner, ...event });
    };

    damageWorks(state, data, round, record);
    const previous = state.members.map(({ owner }) => owner);
    state.members = state.members.flatMap(({ owner, strain }) => {
      const review = seatReview(owner, previous.filter((peer) => peer !== owner), data, false);
      if (review.sponsor) return [{ owner, strain: 0 }];
      if (!strain) return [{ owner, strain: 1 }];
      exited.add(owner);
      record('leave', `${title(known.get(owner))}连续两季无法维持合作，退出联邦。${review.reason}`, [owner]);
      return [];
    });

    if (!state.members.length) {
      const pair = [...data.pairs.values()].filter(({ a, b, ally, road }) => ally && road
        && active.has(a) && active.has(b) && !exited.has(a) && !exited.has(b))
        .sort((left, right) => right.score - left.score || left.a - right.a || left.b - right.b)[0];
      if (pair) {
        state.members = [pair.a, pair.b].map((owner) => ({ owner, strain: 0 }));
        record('found', `${title(known.get(pair.a))}与${title(known.get(pair.b))}凭稳定盟约发起联邦，以共建工事和互济储备。`, [pair.a, pair.b]);
      }
    }

    while (state.members.length && state.members.length < memberLimit) {
      const members = state.members.map(({ owner }) => owner);
      const candidate = [...known.keys()].filter((owner) => !members.includes(owner) && !exited.has(owner))
        .map((owner) => ({ owner, ...seatReview(owner, members, data, true) })).find(({ sponsor }) => sponsor);
      if (!candidate) break;
      const tribe = known.get(candidate.owner);
      const sponsor = known.get(candidate.sponsor);
      const aim = tribe.stores < 3 ? '争取灾时储备周转' : '共同维护陆路工事';
      state.members.push({ owner: tribe.owner, strain: 0 });
      record('join', `${title(tribe)}经${title(sponsor)}的盟约加入联邦，愿${aim}。`, [tribe.owner]);
    }
    if (state.members.length === 1) {
      const [{ owner }] = state.members;
      record('leave', `${title(known.get(owner))}已无在籍合作邻邦，暂时结束联邦运作。`, [owner]);
      state.members = [];
    }
    state.members.sort(byOwnerOrder);

    const disaster = disasterKind(round.disaster);
    if (state.members.length >= 2) {
      const supplies = { disaster, state, data, record, relief, season: round.season };
      redistribute({ field: 'stores', ...supplies });
      if (!disaster) repairWorks(state, data, record);
      if (!disaster || disaster === 'flood') {
        redistribute({ field: 'materials', ...supplies });
      }
      if (!disaster) construct(state, data, record);
    }
    state.history = keepHistory(state.history);
    state.decisions = [...past.values()].sort(byOwnerOrder);
    return { federation: Object.values(state).some((items) => items.length) ? state : null, tribes, events, relief };
  }

  const federation = Object.freeze({ projects, repairSeasons, restore, inspect, advance, effects });
  if (typeof window !== 'undefined') window.Federation = federation;
  if (commonJS) module.exports = federation;
})();
