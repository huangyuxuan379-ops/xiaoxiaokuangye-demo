(() => {
  'use strict';

  const goods = (wood = 0, food = 0, stone = 0) => ({ wood, food, stone });
  const trade = (costs, reward) => ({ costs, reward });
  const gear = Object.freeze({
    'root-brooch': { id: 'root-brooch', name: '苔根胸针', description: '远征生命上限 +3', maxHp: 3 },
    'ridge-plate': { id: 'ridge-plate', name: '界岗护甲', description: '每次受击额外减伤 1', defense: 1 },
    'lens-splinter': { id: 'lens-splinter', name: '透镜碎锋', description: '远征出击与重斩伤害 +2', damage: 2 },
    'buoy-cloak': { id: 'buoy-cloak', name: '浮标斗篷', description: '远征生命上限 +1，每次受击额外减伤 1', maxHp: 1, defense: 1 },
  });

  const regions = Object.freeze({
    'mist-moss': {
      title: '拾枝谷', theme: 'forest', mode: 'peace', gear: 'root-brooch',
      invitation: '拾枝人邀你去山谷。去看看，他们今年想育种，还是想清理风倒木。',
      rooms: {
        gate: ['枯枝渡', '一排细绳绕过树根，提醒来客沿石阶走。'],
        fork: ['蘑伞岔口', '左边的棚下堆着旧种箱。右边有人升起了炊烟。'],
        cache: ['倒木种仓', '风倒木下面有旧种箱和干粮。把种箱带给拾枝人，他们就能补种。'],
        ward: ['拾枝人营地', '拾枝人愿意分你一些物资，想先听你说这片林子往后怎么管。'],
        exit: ['归途风铃', '拾枝人会照着约定，在长苔林留出一块新的林地。'],
      },
      options: [
        { id: 'plant', label: '归还种箱，共建种圃', detail: '需先收取倒木种仓。返岛后长苔林每日多送 1 食。',
          requiresRoom: 'cache', ending: 'garden', reward: goods(0, 2) },
        { id: 'harvest', label: '共管倒木，开辟木场', detail: '不用带回种箱。返岛后长苔林每日多送 1 木。',
          ending: 'timber', reward: goods(2) },
      ],
      outcomes: {
        garden: { label: '谷地共育', detail: '拾枝人建起共育种圃，每天额外送来 1 食。', mark: 'seed-garden', yield: 'food', attitude: '友善 · 共育伙伴' },
        timber: { label: '倒木共管', detail: '倒木堆旁建起木场，每天额外送来 1 木。', mark: 'timber-yard', yield: 'wood', attitude: '友善 · 林场伙伴' },
      },
    },
    'mist-stele': {
      title: '封石内寨', theme: 'ridge', mode: 'boss', gear: 'ridge-plate',
      bossName: '镇界石像', bossPhaseName: '裂纹巨像',
      invitation: '守岗人封着内寨。带旧契去谈，或挑战镇界石像，换取登塔的资格。',
      rooms: {
        gate: ['风口石阶', '风从城墙两侧穿过，旗绳绷得很紧。'],
        fork: ['石垒岔口', '旧文库的门没关严，内寨的守岗人等着你开口。'],
        cache: ['旧契文库', '界碑倒塌之前，两边曾约定共用山道。契书就夹在这批旧物里。'],
        ward: ['内寨界庭', '守岗人愿听你念完旧契，也接受你按寨里的规矩挑战石像。'],
        exit: ['山脊钟台', '钟声传过山口，守岗人会在断碑岗履行今天的约定。'],
      },
      options: [
        { id: 'pact', label: '出示旧契，重订山道约', detail: '需先收取旧契文库。返岛后可用木材换石料。', requiresRoom: 'cache', ending: 'pact', reward: goods(0, 0, 2) },
        { id: 'challenge', label: '挑战镇界石像', detail: '石像会裂开外壳，进入第二阶段。获胜后可以登塔寻迹。', ending: 'watch', fight: true },
      ],
      outcomes: {
        pact: { label: '山道复约', detail: '守岗人挂起共行旗，同意用 2 木交换 2 石。', mark: 'truce-banner', trade: trade(goods(2), goods(0, 0, 2)), attitude: '友善 · 守约盟友' },
        watch: { label: '登塔共望', detail: '守岗人认可挑战结果。瞭望塔让后续探索更容易发现陆上雾域。', mark: 'watchtower', hint: 'land', attitude: '中立 · 承认通行' },
      },
    },
    'mist-lens': {
      title: '镜潮古台', theme: 'ruin', mode: 'puzzle', gear: 'lens-splinter',
      invitation: '旧透镜只剩一半。进遗构找到棱镜，再决定把长明光投向哪里。',
      rooms: {
        gate: ['镜砂门', '台阶上的光斑一格一格退去，旧机关还在转动。'],
        fork: ['反光廊', '地上的影子都绕过了中庭。一间积灰的库房在光斑尽头。'],
        cache: ['棱镜库', '散落的透镜有一块还能用。边缘的刻纹提示两种对焦方向。'],
        ward: ['双向光枢', '装回棱镜后，光束可以投向海潮，也可以越过山岭。'],
        exit: ['旧日晷', '日晷把光路刻在底盘上。回光台会接住同一束光。'],
      },
      options: [
        { id: 'sea', label: '安装棱镜，光照海面', detail: '需先找回棱镜。后续探索会优先追踪水域雾域。', requiresRoom: 'cache', ending: 'sea' },
        { id: 'hill', label: '安装棱镜，光越山岭', detail: '需先找回棱镜。后续探索会优先追踪陆上雾域。', requiresRoom: 'cache', ending: 'hill' },
      ],
      outcomes: {
        sea: { label: '镜光入海', detail: '回光台的蓝灯指向海面，后续探索更容易发现水域雾域。', mark: 'sea-beacon', hint: 'water' },
        hill: { label: '镜光照岭', detail: '回光台的金灯指向山岭，后续探索更容易发现陆上雾域。', mark: 'hill-beacon', hint: 'land' },
      },
    },
    'mist-current': {
      title: '浮标群礁', theme: 'ocean', mode: 'mixed', gear: 'buoy-cloak', enemyName: '沉礁潮兽',
      invitation: '近岸漂来断缆。礁后可能只有旧货箱，也可能碰到不肯离开的守卫。',
      rooms: {
        gate: ['退潮浮台', '两座浅礁只在退潮时连着，浮标会替小队指路。'],
        fork: ['两股潮流', '一股潮水送来散货，另一股绕向最远的搁浅船。'],
        cache: ['漂货沙洲', '浮木和封蜡货箱被冲上沙洲，旁边还有能用的长缆。'],
        ward: ['搁浅船坞', '水面下有旧货，船身上传来敲木声。退潮没剩多久。'],
        exit: ['远礁航灯', '远礁航灯照着回家的路，也照见了可用的泊位。'],
      },
      options: [
        { id: 'rescue', label: '用长缆救援搁浅船', detail: '需先收取漂货沙洲。幸存船队会在潮眼海开补给交换。', requiresRoom: 'cache', ending: 'rescue', reward: goods(0, 2) },
        { id: 'salvage', label: '先打捞浮起的货箱', detail: '带回较多石料，潮眼海以后每天可打捞 1 石。', ending: 'salvage', reward: goods(0, 0, 3) },
      ],
      outcomes: {
        rescue: { label: '船队归岸', detail: '得救的船队点亮泊位，可用 2 食换 2 木。', mark: 'rescue-dock', trade: trade(goods(0, 2), goods(2)), attitude: '友善 · 救援船队' },
        salvage: { label: '远礁打捞', detail: '潮眼海设立打捞架，每天额外带回 1 石。', mark: 'salvage-rack', yield: 'stone' },
      },
    },
  });

  const FrontierExpeditionRegions = Object.freeze({ regions, gear });
  if (typeof window !== 'undefined') window.FrontierExpeditionRegions = FrontierExpeditionRegions;
  if (typeof module !== 'undefined' && module.exports) module.exports = FrontierExpeditionRegions;
})();
