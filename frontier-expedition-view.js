(() => {
  'use strict';

  const expedition = typeof module !== 'undefined' && module.exports
    ? require('./frontier-expedition.js') : globalThis.FrontierExpedition;
  const outline = [[48,114],[79,77],[119,54],[157,47],[194,51],[235,68],[269,80],[302,108],[318,142],[325,184],
    [322,226],[306,256],[302,282],[278,301],[274,323],[238,345],[196,356],[149,351],[105,342],[78,320],
    [58,298],[40,270],[31,239],[29,201],[33,162]];
  const rims = {
    forest: [[40,118],[58,86],[108,59],[148,47],[182,56],[222,52],[264,74],[302,102],[315,141],[331,181],[315,213],
      [325,246],[309,285],[277,309],[259,339],[222,350],[181,352],[150,345],[110,351],[68,325],[54,297],[32,269],[32,219],[24,181]],
    ridge: [[41,142],[65,98],[92,74],[139,52],[194,46],[249,62],[289,87],[318,117],[329,170],[325,227],[306,251],[302,294],
      [271,317],[257,338],[213,349],[166,355],[116,345],[82,323],[50,300],[41,267],[27,234],[31,186]],
    ruin: [[44,118],[77,82],[128,57],[178,54],[221,65],[269,79],[312,107],[326,144],[326,227],[310,259],[310,293],[275,320],
      [275,334],[220,357],[149,357],[102,343],[65,321],[49,289],[34,276],[28,217],[29,162]],
    ocean: [[38,132],[67,94],[105,77],[148,58],[196,54],[247,65],[287,86],[313,123],[322,158],[316,196],[333,230],[322,269],
      [304,292],[287,300],[273,325],[237,341],[197,347],[156,340],[119,349],[86,337],[67,315],[48,293],[41,267],[33,229],[29,187]],
  };
  const bands = [
    { depth: 0, shrink: 0 }, { depth: 7, shrink: .015 }, { depth: 18, shrink: .035 },
    { depth: 24, shrink: .06 }, { depth: 37, shrink: .09 }, { depth: 46, shrink: .16 },
  ];
  const themes = {
    tide: {
      turf: ['#aeba85', '#819367', '#6b835c'], high: '#d2c89a', ledge: '#809977', low: '#5d7a67', water: '#6c9b94',
      brush: ['#788b5f','#9aa272','#779472'], side: ['#72734f','#8b7e5b','#a59170','#7e7860','#666f62'],
    },
    moss: {
      turf: ['#a4b77c', '#75895e', '#5b7955'], high: '#c6c08a', ledge: '#738c61', low: '#587356', water: '#658f81',
      brush: ['#657e50','#8fa061','#6f895c'], side: ['#6c6e4e','#857655','#a58d66','#756f55','#606955'],
    },
    forest: {
      turf: ['#9bb578','#648451','#4d7351'], brush: ['#486b43','#9ab86e','#639859'],
      side: ['#667651','#78805a','#988465','#626d52','#526855'],
    },
    ridge: {
      turf: ['#babb9e','#8f9a88','#707e74'], brush: ['#727e6e','#aa9f7d','#89977b'],
      side: ['#777e73','#8a8980','#b3a691','#777971','#5c6d67'],
    },
    ruin: {
      turf: ['#d0c5a3','#a59f89','#878f80'], brush: ['#898374','#b1a382','#82917c'],
      side: ['#807e71','#988d7b','#c0ab91','#847c72','#65706a'],
    },
    ocean: {
      turf: ['#c5c49e','#9da88d','#74978e'], brush: ['#748d72','#a0ab81','#8c9a7e'],
      side: ['#718a81','#809c93','#a4aca0','#6d8b85','#55746d'],
    },
  };
  const markers = {
    gate: '<path d="M5 19V9l7-5 7 5v10M9 19v-6a3 3 0 0 1 6 0v6M4 19h16"/>',
    fork: '<path d="M12 20V9m0 3L5 7m7 3 7-5M5 7l1 5m-1-5 5-1m9-1-4-1m4 1-1 5"/>',
    loot: '<rect x="4" y="8" width="16" height="11" rx="2"/><path d="M4 12h16M10 12v3h4v-3M7 8V6h10v2"/>',
    fight: '<path d="m5 19 6-6M4 4l4 1 10 10-3 3L5 8 4 4Zm15 16-3-3m3 3 2 1M4 21l3-3M20 4l-1 4-4 4m2 2 3-3"/>',
    encounter: '<path d="M5 7a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2h-6l-4 3v-3a2 2 0 0 1-2-2Z"/><path d="M9 10h6m-6 3h4"/>',
    exit: '<path d="M7 20V9a5 5 0 0 1 10 0v11M4 20h16M12 4V2m-3 9 3 3 3-3"/>',
  };
  const typeLabels = { gate: '行路', loot: '补给', fight: '交战', encounter: '事件', exit: '出口' };
  const escape = (value) => String(value ?? '').replace(/[&<>"']/g, (character) =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character]);
  const round = (number) => Number(number.toFixed(2));
  const clamp = (number, lower, upper) => Math.max(lower, Math.min(upper, number));
  const coordinates = ({ x, y }) => ({
    x: 25 + 3.1 * clamp(Number.isFinite(x) ? x : 50, 7, 93),
    y: 27 + 3.58 * clamp(Number.isFinite(y) ? y : 52, 8, 88),
  });
  const hash = (index) => {
    const value = Math.sin(index * 169.193 + 7.11) * 71587.194;
    return value - Math.floor(value);
  };
  const polygon = (points) => points.map(([x, y]) => round(x) + ',' + round(y)).join(' ');
  const rimId = (theme) => 'expedition-rim-' + theme;
  const markerIcon = (id) => '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" ' +
    'stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + markers[id] + '</svg>';

  function stone(point, index, tone = '#9fa18a') {
    const [x, y, width = 8] = point;
    const height = width * (.32 + .18 * hash(index + 15));
    const paths = [[-1,0],[-.59,-.72],[.04,-1],[.72,-.64],[1,.02],[.51,.48],[-.53,.44]].map(([dx, dy]) =>
      [x + dx * width / 2, y + dy * height]);
    return '<polygon points="' + polygon(paths) + '" fill="' + tone + '"/>' +
      '<path d="M' + round(x - width * .38) + ' ' + round(y - height * .43) + 'L' + round(x) + ' ' + round(y - height * .96) +
      'l' + round(width * .28) + ' ' + round(height * .45) + '" fill="none" stroke="#d4cfab" opacity=".41" stroke-width=".65"/>';
  }

  function tree(x, y, size, index) {
    const hue = ['#4c7355','#567b58','#61815d','#446d56'][index % 4];
    const light = ['#729263','#79956b','#8fa66e','#6a8b63'][index % 4];
    return '<g transform="translate(' + round(x) + ' ' + round(y) + ') scale(' + round(size) + ')">' +
      '<ellipse cx="4" cy="1" rx="11.4" ry="4" fill="#465a43" opacity=".26"/>' +
      '<path d="M-1.7 1-1.2-11 2-11 2.25.65Z" fill="#6c5841"/>' +
      '<path d="M-9-4-3.5-12-7.5-11-2.1-20-5-19 0-31 5-20 2.9-20 8-12 5.2-12 10-5 4.7-3.4 0-5-4.5-3.6Z" fill="' + hue + '"/>' +
      '<path d="M0-31-1.35-19-2.1-20-4.6-13-.9-13-5.4-5 0-6.2 2-12.7.95-19.5 1.65-19.6Z" fill="' + light + '"/>' +
      '</g>';
  }

  function layerPoint([x, y], band, index) {
    return [180 + (x - 180) * (1 - band.shrink),
      y + band.depth * (.81 + .19 * Math.sin(index * .27 + .5)) + 4 * Math.sin(index * .71) * band.shrink];
  }

  function geology(theme, rim) {
    const facets = [];
    for (const [index, first] of rim.entries()) {
      const second = rim[(index + 1) % rim.length];
      if (first[0] <= second[0]) continue;
      for (let layer = 0; layer < bands.length - 1; layer += 1) {
        const top = bands[layer];
        const bottom = bands[layer + 1];
        const points = [layerPoint(first, top, index), layerPoint(second, top, index + 1),
          layerPoint(second, bottom, index + 1), layerPoint(first, bottom, index)];
        facets.push('<polygon points="' + polygon(points) + '" fill="' + theme.side[layer] + '" stroke="' + theme.side[layer] + '" stroke-width=".95"/>' +
          '<polygon points="' + polygon(points) + '" fill="' + (index % 3 ? '#253f36' : '#e0be83') + '" opacity="' + (.06 + hash(index * 8 + layer) * .13).toFixed(2) + '"/>');
      }
      const middle = bands[2];
      const bottom = bands[4];
      const a = layerPoint(first, middle, index);
      const b = layerPoint(second, bottom, index + 1);
      if (index % 2 === 0) facets.push('<path d="M' + round(a[0] + (b[0] - a[0]) * .28) + ' ' + round(a[1]) +
        'q' + round((b[0] - a[0]) * .27) + ' 5 ' + round((b[0] - a[0]) * .34) + ' ' + round(b[1] - a[1]) +
        '" fill="none" stroke="#484e44" opacity=".24" stroke-width="1.1"/>');
    }
    return facets.join('');
  }

  function texture(theme) {
    const marks = [];
    for (let index = 0; index < 188; index += 1) {
      const x = 30 + hash(index * 9 + 1) * 296;
      const y = 52 + hash(index * 9 + 4) * 302;
      const size = 1.8 + hash(index * 9 + 7) * 5.5;
      if (index % 9 === 0) {
        marks.push(stone([x, y, size + 2], index, '#949880'));
      } else {
        marks.push('<path d="M' + round(x) + ' ' + round(y) + 'l' + round(size * .27) + ' ' + round(-size * .65) +
          'm' + round(size * .1) + ' ' + round(size * .65) + 'l' + round(size * .32) + ' ' + round(-size * .48) +
          '" fill="none" stroke="' + theme.brush[index % 3] + '" stroke-width=".83" opacity=".49"/>');
      }
    }
    return marks.join('');
  }

  function forestGround() {
    const groves = [[48,175,.83],[61,147,.9],[83,131,.91],[93,108,1.03],[108,123,.77],[124,96,1.05],[147,93,.86],
      [151,125,.89],[169,100,.95],[188,87,.8],[210,96,1.03],[251,121,.97],[270,105,.87],[294,141,1.12],
      [304,160,.92],[65,249,.92],[46,234,.87],[58,278,.89],[79,285,.71],[286,268,.9],[306,247,.97],
      [289,303,.93],[255,327,.77],[178,340,.59],[150,340,.72],[112,323,.63]];
    const greens = '<path d="M24 188q17-55 60-76 36-38 75-30 31-24 61-1l-7 31-55 35-12 40-45 11-39 53-33-19Z" fill="#4e7752" opacity=".62"/>' +
      '<path d="M214 89q34-23 61-2l52 43 3 41-30 30-54-15-34-48Z" fill="#527857" opacity=".62"/>' +
      '<path d="M57 212q30-15 58 9l5 34-37 24-19 33-37-48Zm199 86q10-38 50-53l33 26-37 55-46 12Z" fill="#52734e" opacity=".47"/>' +
      '<path d="M108 277q24-16 45-6 19 10 10 26-14 14-43 6-21-8-12-26Z" fill="#a3ae73"/>' +
      '<path d="M119 283q15-10 33-6 14 7 8 15-14 8-33 4-15-5-8-13Z" fill="#78978a"/>' +
      '<path d="M131 286q8 4 15 0" stroke="#bfd0a8" stroke-width="1.3" opacity=".67" fill="none"/>';
    return greens + groves.map(([x,y,size], index) => tree(x,y,size,index)).join('');
  }

  function ridgeGround() {
    return '<path d="M38 145 86 80l39 1 53-27 50 14 44 24 51 46-33 23-43-22-29 5-30-27-46 30-42-3-26 32Z" fill="#79887f"/>' +
      '<path d="m42 139 44-59 39 1 53-27 50 14 43 24-51-6-35 5-16-11-30 31-44-13-18 38Z" fill="#b2b1a0"/>' +
      '<path d="m60 183 39-39 42 3 46-30 30 27 29-5 43 22-37 22-33-11-29 12-39-12-32 34-59 21Z" fill="#879786"/>' +
      '<path d="M40 260l42-37 26 8 18 35-18 29-35 12-24-29Zm207-5 39-49 36 7-14 49-19 43-47 10-12-16Z" fill="#798779"/>' +
      '<path d="M73 128l27-30 42 13 29-31m48 6 27 36 35 14M49 260l33-22 28 12m144 33 37-24 11-35" ' +
      'stroke="#d1c3a4" stroke-width="2.4" fill="none" opacity=".56"/>' +
      [[79,123,25],[127,99,22],[171,83,21],[231,106,29],[270,121,24],[301,147,20],[65,226,18],[289,245,22],[276,293,18],[95,294,15]]
        .map((point, index) => stone(point, index, index % 2 ? '#a2a597' : '#898f83')).join('');
  }

  function ruinGround() {
    const mosaic = '<path d="M79 153 177 98 288 143 309 213 272 274 184 320 94 285 51 222Z" fill="#929686" opacity=".85"/>' +
      '<path d="M86 158 178 107 282 151 300 213 266 268 184 309 101 279 60 221Z" fill="#c7b897" stroke="#e2d4ae" stroke-width="2"/>' +
      '<path d="M88 175l91-51 92 38 14 48-29 45-72 40-74-28-36-48Z" fill="#a6a48d" stroke="#917f67" stroke-width="2"/>' +
      '<path d="M98 171 273 247m-143-99 158 65M166 129l121 50M85 193l161 66M82 221l134 57m-116-27 91 43M94 250l87-125m-64 139 89-127m-64 137 88-128m-63 138 86-127m-62 134 82-126" ' +
      'stroke="#d2c5a3" stroke-width="1.25" opacity=".72"/>' +
      '<path d="M179 162l50 34-12 50-42 26-45-25-11-51Z" fill="#7e9384" stroke="#d9c59a" stroke-width="3.6"/>' +
      '<path d="m176 186 24 30-22 31-25-30Z" fill="#acc0a5"/><path d="M119 196l110 0-12 50-87 0Z" fill="none" stroke="#bdc8ac" stroke-width="1.65"/>';
    const pillars = [[102,172,18],[148,137,23],[226,148,18],[273,178,22],[269,251,17],[101,241,13]];
    return mosaic + pillars.map(([x,y,h],index) =>
      '<path d="M' + x + ' ' + y + 'l11 1-6 5-10-2Z" fill="#746f5e" opacity=".46"/>' +
      '<path d="M' + x + ' ' + y + 'v-' + h + 'l-5 3v' + (h - 4) + 'Zm0 0v-' + h + 'l7 2v' + (h - 2) +
      'Z" fill="' + (index % 2 ? '#bcb59a' : '#d1c5a7') + '"/>').join('');
  }

  function oceanGround() {
    return '<path d="M29 182 48 149q39 2 69 13 43 15 78 7 52-12 101-13l25 9 16 55-16 41-26 31q-44-11-76 0-52 19-87 10-42-13-75-5l-22-40Z" ' +
      'fill="#c6c9a2"/>' +
      '<path d="M33 191q43-20 85-7 42 17 80 6 63-16 125-14l14 48-14 34-19 17q-57-7-86 3-50 16-92 7-42-11-76 2l-23-33Z" fill="#648f92"/>' +
      '<path d="M36 204q43-15 78-2 45 17 83 7 69-18 135-15l7 33-17 30-14 7q-52-6-91 4-42 10-87 4-44-14-84 0l-16-28Z" fill="#4c858e"/>' +
      '<path d="M45 205q40-11 72 4 40 13 69 10m41-6q35-15 76-13m-259 56q41-13 70 1m99 1q47-14 89-9M89 225q29-3 53 9m73 3q29-9 53-10" ' +
      'fill="none" stroke="#b2cac0" stroke-width="2" opacity=".56"/>' +
      '<path d="M50 152 91 123l64-17 53 1 66 21 25 27-57 5-42 11-61 1-53-17Zm19 152 56-6 56 12 44-7 55-8-25 28-37 15-51-4-34 9-45-12Z" ' +
      'fill="#b3b497" stroke="#c6c8a4" stroke-width="1.2"/>' +
      '<path d="M129 219l5-3 6 5-6 5-5-3Zm57 23 5-4 6 5-6 4Zm47-38 4-3 6 3-5 5Z" fill="#d3ac63"/>' +
      [[84,128,18],[113,146,12],[234,140,17],[269,123,16],[98,323,15],[142,329,12],[244,312,19],[274,312,13]]
        .map((point, index) => stone(point, index, '#a1aaa0')).join('');
  }

  const regionalGround = { forest: forestGround, ridge: ridgeGround, ruin: ruinGround, ocean: oceanGround };

  function background(theme, themeId) {
    const rim = rims[themeId] ?? outline;
    const clippedOutline = polygon(rim);
    const trees = [[55,151,.72],[70,128,.89],[86,124,.71],[105,107,.89],[119,113,.69],[133,91,.85],[142,112,.78],
      [164,84,.66],[177,82,.8],[190,96,.64],[257,107,.73],[274,117,.69],[291,136,.88],[302,155,.68],
      [57,219,.58],[54,251,.66],[289,265,.53],[284,279,.61],[154,340,.52],[171,343,.47]];
    const hill = '<path d="M45 178 84 111l57-44 55 1 56 28 50 52-56 9-26-32-58 19-33 22-39-14Z" fill="' + theme.high + '" opacity=".48"/>' +
      '<path d="M41 182 86 133l26 8 30-25 53-5 40 24 55 12 33 38-37 5-50-24-43 4-49 30-40-14-41 8Z" fill="' +
      theme.ledge + '" opacity=".62"/>' +
      '<path d="M33 231 68 207l40 10 18 24-13 41-20 27-42-24-17-31Zm207 75 31-23 12-41 39-27-19 72-20 28-34 18Z" fill="' +
      theme.low + '" opacity=".42"/>' +
      '<path d="M49 181q28-40 49-44 24 12 53-15t54-12q31 1 53 25M41 243q27-20 50 1m159 66q24-20 36-59" ' +
      'stroke="#d5c69b" stroke-width="2" fill="none" opacity=".32"/>';
    const pools = themeId === 'tide'
      ? '<path d="M208 303q10-20 36-26 19-1 21 14-2 21-33 29-20 5-24-17Z" fill="#b9b48b"/>' +
        '<path d="M212 304q9-17 33-23 13 0 16 11-5 18-29 24-16 5-20-12Z" fill="' + theme.water + '"/>' +
        '<path d="M222 301q10 3 20-2m-8 10q6 2 13-2" fill="none" stroke="#c2d2b3" stroke-width="1" opacity=".55"/>'
      : '<path d="M215 307q17-16 41-15-6 16-23 23-15 4-18-8Z" fill="#8fa06e"/>' +
        '<path d="M227 307q11-12 26-12-4 11-18 15-9 3-8-3Z" fill="' + theme.water + '" opacity=".65"/>';
    const features = regionalGround[themeId]
      ? texture(theme) + regionalGround[themeId]()
      : hill + pools + texture(theme) + trees.map(([x,y,size], index) => tree(x,y,size,index)).join('');
    const ground = '<polygon points="' + clippedOutline + '" fill="url(#expedition-top-' + themeId + ')"/>' + features;
    return '<defs><linearGradient id="expedition-top-' + themeId + '" x1="0%" x2="78%" y1="0%" y2="100%">' +
      '<stop offset="0" stop-color="' + theme.turf[0] + '"/><stop offset=".63" stop-color="' + theme.turf[1] +
      '"/><stop offset="1" stop-color="' + theme.turf[2] + '"/></linearGradient>' +
      '<clipPath id="' + rimId(themeId) + '"><polygon points="' + clippedOutline + '"/></clipPath>' +
      '<radialGradient id="expedition-shadow-' + themeId + '"><stop stop-color="#273c35" stop-opacity=".33"/><stop offset="1" stop-color="#314637" stop-opacity="0"/></radialGradient></defs>' +
      '<path d="M17 120q29-12 59-3m208-30q21-9 54-3M6 263q37-12 70-5m202 80q28-10 75-4" fill="none" ' +
      'stroke="#ecf0db" stroke-width="6" stroke-linecap="round" opacity=".5"/>' +
      '<path d="m24 154 7-5 10 3 3 5-7 5-8-1Zm297 110 12-5 11 4-6 7-11 2Z" fill="#839274" opacity=".74"/>' +
      '<path d="m24 154 6 4 14-1-7 10-8-3Zm297 110 7 4 16-5-7 12-9-1Z" fill="#776c56" opacity=".62"/>' +
      '<ellipse cx="181" cy="383" rx="145" ry="40" fill="url(#expedition-shadow-' + themeId + ')"/>' +
      geology(theme, rim) + '<g clip-path="url(#' + rimId(themeId) + ')">' + ground + '</g>' +
      '<polygon points="' + clippedOutline + '" fill="none" stroke="#c3c194" stroke-opacity=".68" stroke-width="1.15"/>';
  }

  const backdrops = Object.fromEntries(Object.entries(themes).map(([key, theme]) => [key, background(theme, key)]));

  function trailPath(a, b) {
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const pull = dx * dy >= 0 ? 1 : -1;
    return 'M' + round(a.x) + ' ' + round(a.y) + 'C' +
      round(a.x + dx * .27 - dy * pull * .12) + ' ' + round(a.y + dy * .24 + dx * pull * .105) + ' ' +
      round(a.x + dx * .61 + dy * pull * .11) + ' ' + round(a.y + dy * .72 - dx * pull * .14) + ' ' +
      round(b.x) + ' ' + round(b.y);
  }

  function trails(rooms, lookup, roomId, reachable, theme) {
    const links = [];
    const drawn = new Set();
    for (const room of rooms) {
      for (const next of Array.isArray(room.links) ? room.links : []) {
        const target = lookup.get(next);
        const key = [room.id, next].sort().join(':');
        if (!target || target === room || drawn.has(key)) continue;
        drawn.add(key);
        const open = (room.id === roomId && reachable.has(next)) || (next === roomId && reachable.has(room.id));
        const walked = room.visited && target.visited;
        const route = trailPath(coordinates(room), coordinates(target));
        const color = theme === 'ocean' ? (open ? '#d9e4c7' : '#c2cabb') : (open ? '#eed59b' : walked ? '#d0bf91' : '#b6a980');
        links.push('<path d="' + route + '" fill="none" stroke="#4b644f" stroke-width="8.7" opacity=".48" stroke-linecap="round"/>' +
          '<path d="' + route + '" fill="none" stroke="' + color +
          '" stroke-width="' + (open ? '5.6' : '4.35') + '" opacity="' + (open ? '.98' : walked ? '.85' : '.64') +
          '" stroke-linecap="round"' + (open || walked ? (theme === 'ocean' ? ' stroke-dasharray="7 4"' : '') : ' stroke-dasharray="4 3"') + '/>');
      }
    }
    return links.join('');
  }

  function landmark(room, index, theme) {
    const { x, y } = coordinates(room);
    const side = x > 180 ? -1 : 1;
    const shift = room.kind === 'exit' ? -16 : -12;
    let model;
    if (room.kind === 'loot') {
      model = '<path d="m-15 3 13-5 15 4-12 6Zm9-8 8-4 10 3-8 4Z" fill="#6a6650" opacity=".46"/>' +
        '<path d="M-10 0v-8l12-4 10 4v8L0 6Z" fill="#876848"/><path d="m-10-8 12-4 10 4L0-3Z" fill="#c39c63"/>' +
        '<path d="M0-3v9m-7-14 10 4m3 6v-4" stroke="#d5ae71" stroke-width="1"/>';
    } else if (room.kind === 'fight') {
      model = '<path d="M-14 5 1 1 16 5 1 11Z" fill="#4e6252" opacity=".39"/>' +
        '<path d="M-11 4v-14l4-3 5 2v13L-7 6Zm13 0v-19l6-2 5 3V5l-7 3Z" fill="#8b8e7b"/>' +
        '<path d="m-11-10 4-3 5 2-5 2Zm13-5 6-2 5 3-7 2Z" fill="#b5af8e"/>' +
        '<path d="m-8-6 16-2m-7 7 3-3" stroke="#c8bd97" stroke-width="1.2"/>';
    } else if (room.kind === 'encounter') {
      const accent = { forest: '#c6a569', ridge: '#b08969', ruin: '#b5cab1', ocean: '#e2c183' }[theme] ?? '#c6a569';
      model = '<path d="m-13 4 14-4 15 4-13 7Z" fill="#536651" opacity=".57"/>' +
        '<path d="M-9 3v-13l6-4 6 3v14L-2 6Zm13 1v-20l5-3 5 3V4l-5 4Z" fill="#969181"/>' +
        '<path d="m-9-10 6-4 6 3-6 2Zm13-6 5-3 5 3-5 2Z" fill="#cbc0a4"/>' +
        '<path d="m-2-5 4-4 4 4-4 4Z" fill="' + accent + '" stroke="#e2d2a4" stroke-width=".75"/>';
    } else if (room.kind === 'exit') {
      model = '<path d="M-15 7 1 1 15 6 0 12Z" fill="#536e58" opacity=".55"/>' +
        '<path d="M-11 7v-14l4-8 7-4 8 4 4 9v13h-5V-7L3-12h-6l-4 5V7Z" fill="#7c8b71"/>' +
        '<path d="m-11-7 4-8 7-4 8 4 4 9m-4-9-3 3" fill="none" stroke="#c0bd8e" stroke-width="2.2"/>' +
        '<circle cx="0" cy="-12" r="2.2" fill="#f1cc7d"/>';
    } else {
      model = '<path d="M-14 6 0 2 16 7 1 12Z" fill="#65765a" opacity=".49"/>' +
        '<path d="M-9 7v-10L-4-8l5-1 6 2 4 4V8H7V-2L3-6h-5l-3 4V7Z" fill="#8d9278"/>' +
        '<path d="M-9-3-4-8l5-1 6 2 4 4" fill="none" stroke="#d2c496" stroke-width="1.5"/>';
    }
    const pieces = [stone([-10, 9, 5.2], index), stone([12, 10, 4], index + 1)];
    return '<g transform="translate(' + round(x + 15 * side) + ' ' + round(y + shift) + ')">' + model + pieces.join('') + '</g>';
  }

  function roomMarker(room, current, reachable) {
    const point = coordinates(room);
    const isHere = room.id === current?.id;
    const state = isHere ? 'here' : reachable ? 'reachable' : room.visited ? 'visited' : 'locked';
    const kind = Object.hasOwn(typeLabels, room.kind) ? room.kind : 'gate';
    const icon = room.id === 'fork' ? 'fork' : kind;
    const label = room.name || typeLabels[kind];
    const status = isHere ? '当前位置' : reachable ? '可前往' : '暂不可前往';
    const aria = [label, typeLabels[kind], status, room.cleared ? '已完成' : ''].filter(Boolean).join('，');
    return '<button type="button" class="frontier-expedition-room" data-action="expedition-move" data-room="' + escape(room.id) +
      '" data-kind="' + kind + '" data-state="' + state + '"' + (room.cleared ? ' data-cleared=""' : '') +
      (isHere ? ' aria-current="location"' : '') + (reachable ? '' : ' disabled') +
      ' aria-label="' + escape(aria) + '" style="--room-x:' + round(point.x / 3.6) + '%;--room-y:' + round(point.y / 4.3) + '%">' +
      '<span class="frontier-expedition-room-mark">' + markerIcon(icon) + '</span><span class="frontier-expedition-room-label">' +
      escape(label) + '</span>' + (isHere ? '<span class="frontier-expedition-token" aria-hidden="true"></span>' : '') + '</button>';
  }

  function mapMarkup(run) {
    const rooms = Array.isArray(run?.rooms) ? run.rooms.filter((room) => room?.id) : [];
    if (!rooms.length) return '';
    const lookup = new Map(rooms.map((room) => [room.id, room]));
    const current = lookup.get(run.roomId);
    const theme = Object.hasOwn(backdrops, run.theme) ? run.theme : 'moss';
    const adjacent = (room) => expedition?.canMove
      ? expedition.canMove(run, room.id)
      : Array.isArray(current?.links) && current.links.includes(room.id);
    const reachable = new Set(run.status === 'exploring' ? rooms.filter((room) => room !== current && adjacent(room)).map(({ id }) => id) : []);
    return '<div class="frontier-expedition-map" data-theme="' + theme + '" role="group" aria-label="' + escape(run.title || '远征大陆') + '地图">' +
      '<svg class="frontier-expedition-landscape" viewBox="0 0 360 430" aria-hidden="true" focusable="false">' +
      backdrops[theme] + '<g clip-path="url(#' + rimId(theme) + ')">' + trails(rooms, lookup, run.roomId, reachable, theme) +
      rooms.map((room, index) => landmark(room, index, theme)).join('') + '</g></svg>' +
      rooms.map((room) => roomMarker(room, current, reachable.has(room.id))).join('') + '</div>';
  }

  const view = Object.freeze({ mapMarkup });
  if (typeof window !== 'undefined') window.FrontierExpeditionView = view;
  if (typeof module !== 'undefined' && module.exports) module.exports = view;
})();
