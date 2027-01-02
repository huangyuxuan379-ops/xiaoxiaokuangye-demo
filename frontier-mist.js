(() => {
  'use strict';

  const cost = (wood = 0, food = 0, stone = 0) => ({ wood, food, stone });
  const regions = {
    'mist-bell': {
      id: 'mist-bell', name: '雾铃渡', terrain: 'coast', terrainName: '礁海',
      clue: '雾里有钟声', attitude: '中立',
      discovery: '守渡人住在沙洲上。断渡口旁，有一座半沉的石环。',
      options: [
        { id: 'ferry', label: '共修渡口', costs: cost(2, 1), yield: 'food', travel: 'ferry',
          trade: { costs: cost(0, 2), reward: cost(0, 0, 1) },
          detail: '修通渡船，守渡人成为友善邻居。此后每天送来 1 食，也可换取石料。' },
        { id: 'ring', label: '点亮石环', costs: cost(1, 0, 2), travel: 'portal', hint: 'land', battle: true,
          detail: '开通沉钟室。带回海图后，石环可往返两岸，后续探索偏向陆上雾域。',
          puzzle: { title: '沉钟室', prompt: '石门上刻着「潮起藏声，潮退见钟」。要点亮哪枚符印？',
            choices: [{ id: 'wind', label: '海风' }, { id: 'ebb', label: '退潮' }, { id: 'moon', label: '满月' }], answer: 'ebb' } },
      ],
    },
    'mist-moss': {
      id: 'mist-moss', name: '长苔林', terrain: 'forest', terrainName: '森林',
      clue: '林间有人点灯', attitude: '友善',
      discovery: '住在林里的拾枝人请你清理断径，林中还有一块可以共用的苗圃。',
      options: [
        { id: 'path', label: '修通林径', costs: cost(1, 0, 1), yield: 'wood',
          detail: '与拾枝人清开落木。开放林径，林地每天带来 1 木。' },
        { id: 'nursery', label: '共育苗圃', costs: cost(1, 1), yield: 'food',
          detail: '保下林间苗圃，和拾枝人一起照料。成熟后每天带来 1 食。' },
      ],
    },
    'mist-stele': {
      id: 'mist-stele', name: '断碑岗', terrain: 'ridge', terrainName: '石岗',
      clue: '石墙后有人守望', attitude: '敌对',
      discovery: '守岗人封了山道。旧界碑倒在路口，两边都说那是自己的路。',
      options: [
        { id: 'truce', label: '重立界碑', costs: cost(0, 0, 1), yield: 'stone',
          detail: '修起界碑并约定共同采石。守岗人允许通行，每天带来 1 石。' },
        { id: 'bypass', label: '沿外坡开路', costs: cost(2), hint: 'land',
          detail: '在岗外开一条共用山道，尊重守岗人的内寨。瞭望点会提供陆上线索。' },
      ],
    },
    'mist-lens': {
      id: 'mist-lens', name: '回光台', terrain: 'ruin', terrainName: '遗构',
      clue: '石柱顶有微光', attitude: '',
      discovery: '台上两组凹槽对着林海。修好透镜后，可以选一个方向留下长明的信标。',
      options: [
        { id: 'sea-light', label: '向海布灯', costs: cost(1, 0, 1), hint: 'water',
          detail: '修复回光台，让后续探索更常发现水域雾域。' },
        { id: 'hill-light', label: '向陆布灯', costs: cost(1, 0, 1), hint: 'land',
          detail: '修复回光台，让后续探索更常发现陆上雾域。' },
      ],
    },
    'mist-current': {
      id: 'mist-current', name: '潮眼海', terrain: 'ocean', terrainName: '海洋',
      clue: '浮标随潮转向', attitude: '',
      discovery: '深水里有一圈浮标。近岸有旧系船桩，远端是一小段能接新地的礁岸。',
      options: [
        { id: 'fishery', label: '修系船点', costs: cost(2), yield: 'food', travel: 'ferry',
          detail: '开通往返渔船。渔场每天带来 1 食，远岸可以继续扩地。' },
        { id: 'buoy', label: '修航标', costs: cost(1, 0, 1), hint: 'water', travel: 'ferry',
          detail: '留下航标，开通去远岸的渡船，也给后续探索提供水域线索。' },
      ],
    },
  };

  const FrontierMist = Object.freeze({ regions: Object.freeze(regions) });
  if (typeof window !== 'undefined') window.FrontierMist = FrontierMist;
  if (typeof module !== 'undefined' && module.exports) module.exports = FrontierMist;
})();
