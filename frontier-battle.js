(() => {
  'use strict';

  const enemyMax = 12;
  const moves = Object.freeze({
    strike: { label: '出击', detail: '造成 3 点伤害，遇到石盾只造成 1 点。' },
    guard: { label: '守势', detail: '抵挡本回合的重击。' },
    break: { label: '破盾', detail: '对石盾造成 5 点伤害，其他时候造成 1 点。' },
  });
  const intents = [
    { id: 'shield', label: '举起石盾', detail: '石盾会挡住大部分普通攻击。' },
    { id: 'charge', label: '抬手蓄力', detail: '这一回合它在蓄力。' },
    { id: 'smash', label: '准备重击', detail: '重击会造成 5 点伤害。' },
  ];
  const intent = ({ round }) => intents[(round - 1) % intents.length];

  function create(profile) {
    const warriorRank = profile?.career === 'warrior' && [1, 2].includes(profile.rank) ? profile.rank : 0;
    const maxHp = 9 + warriorRank;
    return { round: 1, hp: maxHp, maxHp, enemyHp: enemyMax, status: 'active' };
  }

  function act(battle, action) {
    if (action === 'retry' && ['lost', 'retreated'].includes(battle?.status)) {
      return { round: 1, hp: battle.maxHp, maxHp: battle.maxHp, enemyHp: enemyMax, status: 'active' };
    }
    if (battle?.status !== 'active') return null;
    if (action === 'retreat') return { ...battle, status: 'retreated' };
    if (!Object.hasOwn(moves, action)) return null;
    const { id } = intent(battle);
    const damage = action === 'strike' ? id === 'shield' ? 1 : 3 : action === 'break' ? id === 'shield' ? 5 : 1 : 0;
    const enemyHp = Math.max(0, battle.enemyHp - damage);
    const taken = enemyHp > 0 && id === 'smash' && action !== 'guard' ? 5 : 0;
    const hp = Math.max(0, battle.hp - taken);
    const status = enemyHp === 0 ? 'won' : hp === 0 ? 'lost' : 'active';
    return { ...battle, round: battle.round + 1, hp, enemyHp, status, damage, taken };
  }

  function restore(saved) {
    if (!saved || !['active', 'lost', 'retreated', 'won'].includes(saved.status)
      || !Number.isSafeInteger(saved.round) || saved.round < 1 || ![9, 10, 11].includes(saved.maxHp)
      || !Number.isInteger(saved.hp) || saved.hp < 0 || saved.hp > saved.maxHp
      || !Number.isInteger(saved.enemyHp) || saved.enemyHp < 0 || saved.enemyHp > enemyMax) return null;
    if ((saved.hp === 0) !== (saved.status === 'lost') || (saved.enemyHp === 0) !== (saved.status === 'won')) return null;
    const { round, hp, maxHp, enemyHp, status, damage, taken } = saved;
    return { round, hp, maxHp, enemyHp, status, ...(Number.isInteger(damage) && damage >= 0 && damage <= 5 ? { damage } : {}),
      ...(taken === 0 || taken === 5 ? { taken } : {}) };
  }

  const FrontierBattle = Object.freeze({ moves, enemyMax, create, intent, act, restore });
  if (typeof window !== 'undefined') window.FrontierBattle = FrontierBattle;
  if (typeof module !== 'undefined' && module.exports) module.exports = FrontierBattle;
})();
