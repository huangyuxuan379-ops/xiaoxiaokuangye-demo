(() => {
  'use strict';

  const prefix = 'fc-camp-land';
  const frontierIsland = typeof module !== 'undefined' && module.exports
    ? require('./frontier-island.js') : globalThis.FrontierIsland;
  const world = 'x="-200" y="-150" width="1400" height="950"';
  const palettes = {
    spring: { light: '#d3dc68', turf: '#76b95d', slope: '#287e62', bank: '#235f4a', earth: '#daa05c', moss: '#216c50', pale: '#ffec9b', bloom: '#ffe77e' },
    summer: { light: '#bcd757', turf: '#56ac58', slope: '#1f765c', bank: '#1b5545', earth: '#d49d5f', moss: '#1d6049', pale: '#f1e88f', bloom: '#fdb96d' },
    autumn: { light: '#f4cd71', turf: '#c39642', slope: '#64834a', bank: '#565e3b', earth: '#e3a26c', moss: '#536842', pale: '#ffecac', bloom: '#ffb15e' },
    winter: { light: '#e4efdc', turf: '#a7d5bd', slope: '#518b8a', bank: '#3d6b71', earth: '#a9a092', moss: '#386c72', pale: '#fcf1dd', bloom: '#e6f5ff' },
  };
  const meadowPalettes = {
    spring: { light: '#bec38b', turf: '#99a675', shade: '#6e865d', rim: '#78885a', moss: '#738751', dry: '#d4c18e', bloom: '#f4e7c4' },
    summer: { light: '#b3ba7c', turf: '#8b9d64', shade: '#687e53', rim: '#728354', moss: '#69804e', dry: '#cfba81', bloom: '#f1e1ac' },
    autumn: { light: '#d4be88', turf: '#b2a475', shade: '#818760', rim: '#878355', moss: '#817d53', dry: '#d8c092', bloom: '#efddad' },
    winter: { light: '#d8dec9', turf: '#aab89d', shade: '#879b86', rim: '#88947b', moss: '#7f917a', dry: '#cec5ad', bloom: '#f2eee0' },
  };
  // All three cutaways sit under the exact playable ellipse; their visible lower edges can be rough.
  const faces = {
    base: 'M-1 0C-.994 .32-.968 .55-.911 .73L-.86 .95-.795 1.01-.755 1.16-.665 1.22-.63 1.33-.524 1.36-.475 1.50-.382 1.50-.35 1.64-.258 1.66-.227 1.78-.114 1.83-.023 1.91.079 1.84.122 1.77.218 1.77.255 1.64.352 1.61.391 1.52.492 1.48.54 1.36.652 1.28.691 1.18.78 1.12.82 .94.9 .85C.958 .60 .985 .33 1 0Z',
    shoal: 'M-1 0C-.977 .42-.929 .57-.827 .76L-.751 .95-.643 1.01-.530 1.18-.404 1.23-.310 1.39-.160 1.45-.062 1.61.075 1.63.197 1.56.264 1.42.405 1.41.510 1.27.624 1.25.690 1.13.799 1.02.864 .80Q.943 .67 1 0Z',
    terrace: 'M-1 0C-.982 .29-.935 .53-.872 .70L-.823 .87-.738 .99-.688 1.16-.545 1.20-.439 1.36-.311 1.37-.222 1.51-.127 1.55-.017 1.72.123 1.68.211 1.54.341 1.53.416 1.40.534 1.39.603 1.24.718 1.20.767 1.01.857 .87Q.946 .68 1 0Z',
  };

  const number = (value) => Number(value.toFixed(3));
  const id = (name) => prefix + '-' + name;
  const url = (name) => 'url(#' + id(name) + ')';
  const use = (name) => '<use href="#' + id(name) + '"/>';
  const ellipse = ({ x, y, rx, ry }, fill, dx = 0, dy = 0) =>
    '<ellipse cx="' + number(x) + '" cy="' + number(y) + '" rx="' + number(Math.max(0, rx - dx)) +
    '" ry="' + number(Math.max(0, ry - dy)) + '" fill="' + fill + '"/>';
  const position = ({ x, y, rx, ry }, mirror = 1) =>
    'translate(' + number(x) + ' ' + number(y) + ') scale(' + number(rx * mirror) + ' ' + number(ry) + ')';

  let skyUrl;
  let worldViewUrl;

  function worldViewBackdrop() {
    if (worldViewUrl) return worldViewUrl;
    const sky = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 540 760" width="540" height="760">
      <defs>
        <linearGradient id="air" x1="10%" y1="0%" x2="70%" y2="100%">
          <stop stop-color="#efeee7"/><stop offset=".57" stop-color="#e2e8dc"/><stop offset="1" stop-color="#e9e9df"/>
        </linearGradient>
        <radialGradient id="bounce" cx="37%" cy="40%" r="63%">
          <stop stop-color="#fffaf0" stop-opacity=".85"/><stop offset=".56" stop-color="#fffaf0" stop-opacity=".33"/><stop offset="1" stop-color="#f0ebdf" stop-opacity="0"/>
        </radialGradient>
        <linearGradient id="distance" x1="7%" y1="0%" x2="21%" y2="100%">
          <stop stop-color="#a7b4a0" stop-opacity=".31"/><stop offset=".72" stop-color="#c2c9b8" stop-opacity=".14"/><stop offset="1" stop-color="#d7ded2" stop-opacity="0"/>
        </linearGradient>
        <linearGradient id="veil" x2="0%" y2="100%">
          <stop stop-color="#f6f4eb" stop-opacity=".65"/><stop offset="1" stop-color="#f6f4eb" stop-opacity="0"/>
        </linearGradient>
      </defs>
      <rect width="540" height="760" fill="url(#air)"/>
      <rect width="540" height="760" fill="url(#bounce)"/>
      <path d="M0 448C44 428 68 440 105 456S158 471 215 482C151 483 105 498 71 513S21 529 0 538Z" fill="url(#distance)"/>
      <path d="M540 367C504 352 482 370 458 389S414 401 372 420C429 418 475 439 501 456S527 460 540 477Z" fill="url(#distance)" opacity=".75"/>
      <path d="M0 549C66 523 102 548 153 561S231 570 276 575C219 579 184 597 141 609S52 604 0 628Z" fill="url(#veil)" opacity=".65"/>
      <path d="M540 532C480 513 442 550 388 559S316 555 281 571C338 566 383 596 432 595S499 573 540 601Z" fill="url(#veil)" opacity=".43"/>
    </svg>`;
    worldViewUrl = 'data:image/svg+xml,' + encodeURIComponent(sky);
    return worldViewUrl;
  }

  function backdrop({ worldView = false } = {}) {
    if (worldView) return worldViewBackdrop();
    if (skyUrl) return skyUrl;
    const sky = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 540 760" width="540" height="760">
      <defs>
        <linearGradient id="sky" x1="13%" y1="0%" x2="68%" y2="100%"><stop stop-color="#14386f"/><stop offset=".38" stop-color="#367ea7"/><stop offset=".69" stop-color="#61b4d6"/><stop offset="1" stop-color="#3078b4"/></linearGradient>
        <radialGradient id="sun" cx="22%" cy="32%" r="69%"><stop stop-color="#cbeffa" stop-opacity=".68"/><stop offset=".48" stop-color="#8fd7eb" stop-opacity=".34"/><stop offset="1" stop-color="#69bbe0" stop-opacity="0"/></radialGradient>
        <linearGradient id="far" x2="18%" y2="100%"><stop stop-color="#4f9cc5"/><stop offset="1" stop-color="#97d4ea"/></linearGradient>
        <linearGradient id="near" x1="20%" y1="0%" x2="76%" y2="100%"><stop stop-color="#468db9"/><stop offset=".71" stop-color="#2366a0"/><stop offset="1" stop-color="#23517f"/></linearGradient>
        <linearGradient id="mist" x2="0%" y2="100%"><stop stop-color="#edf6ef"/><stop offset=".28" stop-color="#d0edf4"/><stop offset="1" stop-color="#73b6d3" stop-opacity=".36"/></linearGradient>
        <linearGradient id="bottom" x2="0%" y2="100%"><stop stop-color="#3b82b4" stop-opacity="0"/><stop offset="1" stop-color="#235783" stop-opacity=".84"/></linearGradient>
      </defs>
      <rect width="540" height="760" fill="url(#sky)"/><rect width="540" height="760" fill="url(#sun)"/>
      <path d="M0 365 30 354 68 319 104 306 151 340 169 356 203 337 229 345 263 369 303 364 334 339 361 322 395 349 412 345 453 301 495 291 540 308V560H0Z" fill="url(#far)" opacity=".68"/>
      <path d="m0 385 65-43 39-36 47 34-30-13-25 24-29 9-38 35Zm323-26 38-37 34 27-29-13-29 33Zm95-6 35-52 42-10-30 30-23 12Z" fill="#a6ddeb" opacity=".32"/>
      <path d="M0 420 38 408 80 369 116 351 145 366 163 400 198 428 231 442 248 476 287 505 326 459 362 433 405 425 424 393 465 376 497 344 540 355V695H0Z" fill="url(#near)" opacity=".63"/>
      <path d="M0 421 38 408l42-39 36-18 29 15-25-8-11 27-26 25-30 13-27 48L0 467Zm393 25 31-53 41-17 32-32 43 11-36 5-20 33-29 13-27 53Z" fill="#70afd0" opacity=".39"/>
      <path d="M0 475q29-19 57-20 26 2 42 15 32-5 51 13 18-6 38 7 35 6 69 24-46-9-95-7-30 4-59-1-59-1-103 17Zm540-44q-36-21-69-11-19 6-35 23-29-5-60 11-26 7-44 28 30-12 69-9 51-17 80-9 29-9 59 3Z" fill="url(#mist)" opacity=".67"/>
      <path d="M0 116q33-16 65-10 23-13 59-8 11-7 37-5 31-2 64 4-54 1-96 15-32-4-56 4-42 1-73 15Zm540 91q-32-22-79-13-37-17-63-3-45 2-61 17 36-9 71-1 27-9 50 3 55-8 82 17Z" fill="url(#mist)" opacity=".66"/>
      <path d="M0 262q53-16 95-7 28-5 65 3 29-4 50-1-51 9-96 8-54 12-114 13Zm540 70q-46-14-77-8-39-6-75 12 56-9 98-3 27-1 54 9Z" fill="#d8eef6" opacity=".37"/>
      <path d="M0 576q32-20 63-9 26-14 57-1 27-3 50 12 43 5 71 26-69-17-122-6-56-10-119 12Zm540-27q-34-13-61-1-44-14-73 9-30 3-52 20 61-12 98 1 46-10 88 2Z" fill="url(#mist)" opacity=".8"/>
      <rect y="549" width="540" height="211" fill="url(#bottom)"/>
      <path d="M0 683q51-18 100-7 47-10 81 7 33-5 87 18-86-11-139-3-70-10-129 13Zm540-45q-57-4-93 11-36-6-71 9 53-3 91 6 39-11 73-8Z" fill="url(#mist)" opacity=".39"/>
    </svg>`;
    skyUrl = 'data:image/svg+xml,' + encodeURIComponent(sky);
    return skyUrl;
  }

  function gradient(name, properties, stops) {
    return '<' + properties.element + ' id="' + id(name) + '" ' + properties.axes + '>' +
      stops.map(([offset, color, opacity]) => '<stop offset="' + offset + '" stop-color="' + color + '"' +
        (opacity === undefined ? '' : ' stop-opacity="' + opacity + '"') + '/>').join('') + '</' + properties.element + '>';
  }

  function definitions(patches, palette) {
    const edges = patches.map((patch) => ellipse(patch, 'white')).join('');
    const insets = (x, y) => patches.map((patch) => ellipse(patch, 'black', x, y)).join('');
    const mask = (name, x, y) => '<mask id="' + id(name) + '" maskUnits="userSpaceOnUse" ' + world + '><rect ' + world +
      ' fill="black"/>' + edges + insets(x, y) + '</mask>';
    const linear = (name, axes, stops) => gradient(name, { element: 'linearGradient', axes }, stops);
    const radial = (name, stops, axes = '') => gradient(name, { element: 'radialGradient', axes }, stops);
    return '<defs>' +
      linear('grass', 'gradientUnits="userSpaceOnUse" x1="325" y1="154" x2="690" y2="472"', [
        [0, palette.light], [.33, palette.turf], [.72, palette.turf], [1, palette.slope],
      ]) +
      linear('rock', 'x1="5%" y1="10%" x2="86%" y2="98%"', [
        [0, '#e7b879'], [.29, '#b8815d'], [.60, '#735877'], [1, '#2b4262'],
      ]) +
      linear('sandstone', 'x1="4%" y1="18%" x2="81%" y2="92%"', [
        [0, '#f0c985'], [.37, '#ca8b5c'], [.70, '#98666a'], [1, '#694861'],
      ]) +
      linear('slate', 'x1="7%" y1="12%" x2="74%" y2="100%"', [
        [0, '#8f84a1'], [.48, '#625e85'], [1, '#30435f'],
      ]) +
      linear('rootbank', 'x1="9%" y1="9%" x2="79%" y2="100%"', [
        [0, palette.turf], [.37, palette.bank], [.74, '#4f583e'], [1, '#41475b'],
      ]) +
      linear('trail', 'x1="13%" y1="4%" x2="93%" y2="84%"', [
        [0, palette.earth, 0], [.22, palette.earth, .64], [.63, palette.earth, .59], [1, palette.earth, .07],
      ]) +
      radial('sunwash', [[0, palette.pale, .73], [.39, palette.pale, .51], [.72, palette.light, .26], [1, palette.light, 0]]) +
      radial('slope-shadow', [[0, palette.moss, .59], [.54, palette.moss, .35], [1, palette.moss, 0]]) +
      radial('cast-shadow', [[0, '#19385e', .46], [.55, '#294975', .22], [1, '#294975', 0]]) +
      radial('hollow', [[0, '#223858', .60], [.55, '#405071', .25], [1, '#405071', 0]]) +
      '<clipPath id="' + id('surface') + '">' + edges + '</clipPath>' +
      Object.entries(faces).map(([kind, path]) => '<clipPath id="' + id('face-' + kind) + '"><path d="' + path + '"/></clipPath>').join('') +
      mask('bank-mask', 10, 6.2) + mask('rim-mask', 2.8, 1.9) +
      rockPaint(palette) + grassPaint(palette) + ornamentsDefs(palette) + '</defs>';
  }

  function rockPaint(palette) {
    const west = 'M-.98 .30-.79 .49-.69 .66-.55 .68-.45 .82-.44 1.02-.32 1.13-.33 1.43-.43 1.50-.54 1.36-.59 1.19-.75 1.11-.83 .94-.90 .78Z M-.54 .77-.38 .86-.27 1.01-.12 1.04-.13 1.26-.07 1.49-.22 1.71-.32 1.53-.36 1.33-.46 1.21-.49 1.00Z';
    const east = 'M.06 .84.23 .80.31 .66.48 .58.50 .78.42 1.00.48 1.13.39 1.38.24 1.62.10 1.75.04 1.49.12 1.20.03 1.08Z M.53 .58.69 .48.78 .35.92 .24.99 .32.97 .61.84 .86.72 1.00.67 1.22.55 1.42.46 1.41.49 1.18.54 1.06.49 .84Z';
    const grey = 'M-.47 1.21-.31 1.28-.26 1.46-.14 1.55-.08 1.76.07 1.86.15 1.70.19 1.54.32 1.48.42 1.34.52 1.30.59 1.17.66 1.18.72 1.11.78 1.39.52 1.61.40 1.82.19 1.84.02 1.97-.20 1.91-.34 1.69-.54 1.53Z';
    const seam = 'M-.79 .69-.76 .81-.70 .85-.66 .99-.56 1.10 M-.51 .85-.49 .97-.42 1.03-.41 1.21-.34 1.31 M-.22 1.05-.21 1.17-.14 1.29-.16 1.45-.10 1.59 M.32 .93.26 1.06.28 1.20.19 1.41 M.66 .72.58 .91.60 1.01.51 1.17 M.83 .63.80 .76.73 .83.71 .96';
    const rim = 'M-1 .08C-.91 .37-.77 .58-.57 .69-.47 .80-.24 .89-.06 .94.13 .97.31 .91.52 .80.77 .64.90 .40 1 .10L.973 .42.923 .51.894 .58.849 .59.820 .69.765 .70.715 .80.636 .83.597 .91.515 .91.455 .98.384 .97.306 1.03.213 1.02.153 1.07.051 1.053-.016 1.08-.089 1.052-.169 1.058-.233 1.012-.309 1.017-.356 .975-.432 .961-.492 .904-.559 .90-.617 .836-.692 .81-.747 .729-.820 .702-.843 .615-.897 .579-.939 .487-.979 .378Z';
    const folds = 'M-.94 .64-.82 .76-.78 .88-.67 .93-.59 1.10-.48 1.12-.45 1.28-.36 1.33-.35 1.45-.25 1.48-.29 1.62-.37 1.64-.42 1.48-.51 1.45-.54 1.31-.65 1.24-.68 1.10-.80 1.04-.84 .90-.93 .85Z M-.30 .96-.22 1.05-.21 1.21-.13 1.32-.15 1.47-.07 1.55-.01 1.89-.07 1.93-.15 1.77-.23 1.70-.25 1.55-.33 1.48-.33 1.26-.39 1.17-.38 1.03Z M.39 .79.33 .97.35 1.07.29 1.20.28 1.34.19 1.43.16 1.60.08 1.71.10 1.83.24 1.78.26 1.63.34 1.58.36 1.41.45 1.29.45 1.14.52 1.01.49 .85Z M.80 .55.79 .70.72 .83.73 .93.63 1.07.60 1.24.50 1.35.51 1.46.65 1.40.71 1.23.79 1.16.83 1.02.92 .89.96 .62Z';
    const shelves = [
      ['M-.96 .48-.88 .64-.79 .69-.72 .78-.60 .78-.52 .86-.42 .89-.30 .93-.23 1.00-.11 1.01-.04 1.08.11 1.09.26 1.06.32 1.00.45 .96.56 .88.62 .87.74 .77.83 .74.94 .57.95 .66.88 .78.79 .84.69 .88.64 .97.51 .98.43 1.04.30 1.11.17 1.13.07 1.17-.06 1.14-.15 1.08-.24 1.08-.34 1.00-.43 1.00-.53 .95-.61 .87-.72 .86-.80 .78-.90 .73Z', '#f1b97c', '.65'],
      ['M-.83 .88-.73 .96-.62 1.01-.56 1.08-.45 1.10-.34 1.19-.20 1.19-.16 1.28.01 1.29.12 1.31.19 1.26.29 1.24.41 1.18.50 1.14.56 1.07.67 1.03.80 .91.80 .98.72 1.08.64 1.12.58 1.22.50 1.21.44 1.27.30 1.31.26 1.37.15 1.37.07 1.42-.09 1.38-.19 1.35-.23 1.28-.38 1.27-.48 1.18-.60 1.18-.65 1.11-.74 1.07-.83 .98Z', '#d29172', '.69'],
      ['M-.67 1.15-.61 1.21-.49 1.28-.43 1.34-.31 1.37-.24 1.47-.12 1.49.04 1.56.12 1.53.22 1.50.32 1.43.47 1.40.55 1.32.65 1.29.64 1.37.57 1.39.50 1.48.37 1.51.28 1.58.18 1.59.11 1.63.02 1.64-.15 1.57-.28 1.57-.36 1.47-.45 1.47-.54 1.37-.66 1.32Z', '#877494', '.68'],
    ];
    const shelfMarks = shelves.map(([shape, color, opacity]) => '<path d="' + shape + '" fill="' + color + '" opacity="' + opacity + '"/>').join('');
    return '<g id="' + id('cliff-paint') + '">' +
      '<path d="' + west + '" fill="' + url('sandstone') + '"/><path d="' + east + '" fill="' + url('slate') + '" opacity=".83"/>' +
      '<path d="' + grey + '" fill="' + url('slate') + '" opacity=".74"/>' +
      '<path d="' + folds + '" fill="#283858" opacity=".48"/>' + shelfMarks +
      '<path d="M-.87 .73Q-.72 .84-.59 .88L-.51 .95-.39 .96-.32 1.02-.17 1.04-.13 1.12.02 1.13.16 1.11.24 1.05.37 1.05.43 1.00.57 .97.71 .91.80 .82.89 .75 M-.62 1.14-.47 1.18-.40 1.26-.28 1.28 M.15 1.45.24 1.40.34 1.38.44 1.30.53 1.28" fill="none" stroke="#e0c7a5" opacity=".39" stroke-width="1.4" vector-effect="non-scaling-stroke" stroke-linecap="round"/>' +
      '<path d="' + seam + '" fill="none" stroke="#2a3651" opacity=".68" stroke-width="1.9" vector-effect="non-scaling-stroke" stroke-linecap="round" stroke-linejoin="round"/>' +
      '<path d="M-.729 .966l.048 .022m.152 .152l.045 .032m.234 -.028l.035 .024m-.018 .085l.043 .027m.135 .24l.025 .023m.199 -.07l.034 -.018m.123 -.169l.039 -.029m.085 -.053l.041 -.014m.102 -.178l.028 -.037m.086 -.065l.018 -.027" fill="none" stroke="#d9c6a7" opacity=".45" stroke-width="1.1" vector-effect="non-scaling-stroke" stroke-linecap="round"/>' +
      '<path d="' + rim + '" fill="' + url('rootbank') + '" stroke="' + palette.bank + '" stroke-width="1.45" vector-effect="non-scaling-stroke" stroke-linejoin="round"/>' +
      '<path d="M-.905 .487q.068 .123 .137 .158m.091 .092q.088 .069 .162 .073m.145 .079q.063 .038 .123 .046m.085 .036q.125 .026 .202 .015m.188 -.026q.113 -.028 .179 -.073m.168 -.075q.081 -.044 .138 -.106m.156 -.120q.073 -.070 .129 -.183" fill="none" stroke="' + palette.pale + '" opacity=".59" stroke-width="1.65" vector-effect="non-scaling-stroke" stroke-linecap="round"/>' +
    '</g>';
  }

  function grassPaint(palette) {
    const patches = 'M-1 -.04C-.85 -.22-.76 -.49-.60 -.47-.44 -.43-.45 -.67-.30 -.73-.13 -.80-.11 -.92.09 -.93.09 -.82-.01 -.80-.07 -.71-.12 -.57-.27 -.58-.36 -.44-.40 -.36-.43 -.31-.53 -.28-.70 -.31-.67 -.14-.80 -.11-.87 -.10-.90 -.02-1 .04Z M.40 -.84C.60 -.69.66 -.56.77 -.49.85 -.43.90 -.38.96 -.30.99 -.12.99 .03 1 .13.89 .11.88 -.10.80 -.10.67 -.10.66 -.26.56 -.33.51 -.37.44 -.45.47 -.55.50 -.68.38 -.71.40 -.84Z M-.96 .38C-.87 .28-.82 .35-.73 .39-.57 .48-.53 .39-.39 .52-.28 .65-.16 .65-.08 .73.04 .83.16 .74.28 .81.42 .87.48 .69.58 .69.69 .68.76 .59.86 .44.91 .37.96 .40 1 .39L1 1-1 1Z';
    const trail = 'M-.64 .47C-.47 .42-.44 .25-.29 .21-.16 .17-.04 .17.06 .04.16 -.09.29 -.16.41 -.18.51 -.20.56 -.35.64 -.44.69 -.51.75 -.48.77 -.51.75 -.41.68 -.42.63 -.32.56 -.19.53 -.14.41 -.12.26 -.10.16 .00.09 .09-.01 .21-.15 .23-.29 .27-.42 .31-.47 .47-.64 .52Z';
    return '<g id="' + id('grass-paint') + '">' +
      '<path d="' + patches + '" fill="' + palette.moss + '" opacity=".39"/>' +
      '<path d="M-.91 .18Q-.72 .09-.59 .24-.42 .36-.27 .41-.10 .43.04 .57.12 .65.21 .66.07 .72-.10 .60-.21 .51-.40 .48-.59 .40-.68 .31-.76 .22-.91 .22Z M.38 -.55q.08-.05.15.02.12.06.15.17.06.09.16.13-.17-.02-.26-.13-.09-.11-.20-.19Z" fill="' + palette.light + '" opacity=".24"/>' +
      '<path d="M-.90 .20q.14-.07.28.03m.03 .02q.13.10.27.13m.06 .01q.18 .04.33 .17m.04 .04q.09 .09 .21 .08M.37 -.55q.08-.05.15 .02m.03 .02q.11 .07.13 .16" fill="none" stroke="' + palette.pale + '" opacity=".31" stroke-width="1.65" stroke-linecap="round" vector-effect="non-scaling-stroke"/>' +
      '<path d="' + trail + '" fill="' + url('trail') + '"/>' +
      '<path d="M-.89 -.27Q-.77 -.40 -.66 -.40m.10 -.07q.10 -.01 .15 -.14m.12 -.08q.06 -.03 .10 -.09m.67 .17q.08 .08 .13 .16m.10 .05q.09 .04 .15 .14M-.72 .45q.11 .04 .22 .02m.17 .06q.08 .05 .12 .09m.13 .08q.07 .02 .14 .03m.26 .02q.08 -.02 .14 -.09m.13 -.02q.10 -.05 .15 -.10" fill="none" stroke="' + palette.moss + '" opacity=".50" stroke-width=".9" stroke-linecap="round" vector-effect="non-scaling-stroke"/>' +
    '</g>';
  }

  function ornamentsDefs(palette) {
    return '<symbol id="' + id('stones') + '" viewBox="0 0 100 100">' +
      '<ellipse cx="51" cy="82" rx="46" ry="16" fill="' + url('cast-shadow') + '" opacity=".92"/>' +
      '<path d="M10 73 13 58 27 50 42 55 51 66 46 79 29 82 15 79Z" fill="#78827a"/>' +
      '<path d="m13 58 14-8 15 5 9 11-20 4-14-4Z" fill="#aeb1a0"/>' +
      '<path d="m30 70 21-4-5 13-17 3-10-2Z" fill="#646e66"/>' +
      '<path d="m47 73 3-22 15-13 20 3 10 17-3 17-17 8-19-4Z" fill="#7a867e"/>' +
      '<path d="m50 51 15-13 20 3 10 17-17 7-18-5Z" fill="#b7bcaa"/>' +
      '<path d="m78 65 17-7-3 17-17 8-19-4 4-19Z" fill="#65726b"/>' +
      '<path d="m62 55 7-6 13 3m-63 12 8-6 9 2m38 7 8 4" stroke="#d1d0bb" stroke-width="2.4" fill="none" stroke-linecap="round" opacity=".72"/>' +
    '</symbol>' +
    '<symbol id="' + id('scrub') + '" viewBox="0 0 100 100">' +
      '<ellipse cx="56" cy="83" rx="44" ry="14" fill="' + url('cast-shadow') + '"/>' +
      '<path d="M16 80Q27 69 29 48m-1 28q11-6 21-23m-1 26q6-10 3-31m10 32q-1-15 11-24m-1 22q11-6 17-21" stroke="#77735a" stroke-width="2.8" stroke-linecap="round" fill="none"/>' +
      '<path d="m11 75 6-12 8-4-2-10 8-6 8 4 1 10 8 5-3-13 6-11 11 1 6 9-4 13 10-2 4-9 11-4 7 7-4 12-8 8-18 7-24-4-13 3Z" fill="' + palette.moss + '"/>' +
      '<path d="m13 73 6-9 10-1-3-12 5-6 6 5 1 11 8 4m2-13 5-11 7 1 5 6-3 11m16-5 8-4 5 5-2 8" fill="none" stroke="' + palette.light + '" opacity=".76" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round"/>' +
    '</symbol>';
  }

  function cliff(patch) {
    const type = Object.hasOwn(faces, patch.id) ? patch.id : 'base';
    return '<g transform="' + position(patch) + '">' +
      '<ellipse cx=".20" cy="1.76" rx="1.17" ry=".35" fill="' + url('cast-shadow') + '"/>' +
      '<ellipse cx=".24" cy="1.79" rx=".76" ry=".23" fill="' + url('hollow') + '" opacity=".55"/>' +
      '<path d="' + faces[type] + '" fill="' + url('rock') + '" stroke="#35435a" stroke-opacity=".79" stroke-width="1.25" stroke-linejoin="round" vector-effect="non-scaling-stroke"/>' +
      '<g clip-path="' + url('face-' + type) + '">' + use('cliff-paint') +
      '<ellipse cx=".32" cy="1.99" rx=".67" ry=".50" fill="' + url('hollow') + '"/></g></g>';
  }

  function grassDetail(patch, palette) {
    const hash = Math.imul(Math.round(patch.x * 3), 2654435761) ^ Math.imul(Math.round(patch.y * 5), 1597334677);
    let seed = hash >>> 0;
    const random = () => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed / 4294967296;
    };
    const marks = ['', ''];
    let flowers = '';
    for (let i = 0; i < 100; i += 1) {
      const angle = random() * Math.PI * 2;
      const radius = i < 26 ? .25 + Math.sqrt(random()) * .55 : .64 + random() * .32;
      const x = number(Math.cos(angle) * radius);
      const y = number(Math.sin(angle) * radius);
      const dx = number(.006 + random() * .018);
      const dy = number(-.009 - random() * .028);
      marks[Number(i % 3 === 0)] += 'M' + x + ' ' + y + 'q' + number(dx * .39) + ' ' + number(dy * .77) + ' ' + dx + ' ' + dy;
      if (i > 25 && i % 5 === 0) {
        flowers += '<ellipse cx="' + number(x + dx) + '" cy="' + number(y + dy) + '" rx=".007" ry=".009"/>';
      }
    }
    return '<g transform="' + position(patch) + '">' +
      '<ellipse cx=".58" cy=".40" rx=".66" ry=".72" fill="' + url('slope-shadow') + '"/>' +
      '<ellipse cx="-.46" cy="-.34" rx=".84" ry=".82" fill="' + url('sunwash') + '"/>' +
      '<g transform="scale(' + (hash & 1 ? -1 : 1) + ' 1)">' + use('grass-paint') +
      '<g fill="none" stroke-linecap="round" stroke-width="1.1" opacity=".63">' +
        '<path d="' + marks[0] + '" stroke="' + palette.moss + '" vector-effect="non-scaling-stroke"/>' +
        '<path d="' + marks[1] + '" stroke="' + palette.pale + '" vector-effect="non-scaling-stroke"/>' +
      '</g><g fill="' + palette.bloom + '" opacity=".78">' + flowers + '</g></g>' +
      '<path d="M-.98 -.10q.09-.43.29-.60.15-.14.39-.22m-.66 1.17q.09.29.33.52" fill="none" stroke="' + palette.pale +
      '" opacity=".66" stroke-width="1.4" stroke-linecap="round" vector-effect="non-scaling-stroke"/></g>';
  }

  const rimDetail = [
    ['scrub', -.63, -.61, 51], ['stones', -.74, -.34, 42], ['scrub', .56, -.56, 39], ['stones', .69, .45, 36],
  ];
  function ornaments(patches) {
    const base = patches.find((patch) => patch.id === 'base') ?? patches[0];
    const pieces = [];
    for (const patch of patches) {
      const sign = patch.x < base.x ? -1 : 1;
      const fringe = patch === base ? rimDetail : [['scrub', sign * .54, -.55, 41], ['stones', sign * .70, .44, 36]];
      for (const [kind, dx, dy, size] of fringe) {
        const x = patch.x + patch.rx * dx;
        const y = patch.y + patch.ry * dy;
        if (patches.some((other) => other !== patch && Math.hypot((x - other.x) / other.rx, (y - other.y) / other.ry) < .81)) continue;
        pieces.push({ kind, x, y, size });
      }
    }
    pieces.sort((left, right) => left.y - right.y);
    return '<g class="landscape-ornaments" aria-hidden="true" pointer-events="none">' +
      pieces.map(({ kind, x, y, size }) => '<use href="#' + id(kind) + '" x="' + number(x - size / 2) + '" y="' +
        number(y - size * .84) + '" width="' + size + '" height="' + size + '"/>').join('') + '</g>';
  }

  const meadowTrack = 'M-.87 .28C-.67 .21-.65 -.06-.44 -.075C-.28 -.09-.22 .15-.01 .24C.169 .313.247 .244.38 .164C.559 .054.623 -.051.807 -.049';
  const meadowBranch = 'M.36 .175C.41 .066.4 -.13.337 -.237C.272 -.342.225 -.455.25 -.612';
  const identity = Object.freeze({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 });
  const orbitRim = Array.from({ length: 40 }, (_, index) => {
    const angle = index * 2 * Math.PI / 40;
    return { x: Math.cos(angle), y: Math.sin(angle), notch: .55 * Math.sin(3 * angle) + .45 * Math.sin(9 * angle + .7) };
  });
  const soilBands = [
    { radius: 1, drop: 0, color: 0x8e8d60 },
    { radius: .997, drop: .14, color: 0xc6aa86 },
    { radius: .981, drop: .37, color: 0xd9bb96 },
    { radius: .946, drop: .57, color: 0xbba183 },
    { radius: .909, drop: .81, color: 0xab957c },
    { radius: .836, drop: 1 },
  ];

  const applyMatrix = ({ x, y }, { a, b, c, d, e, f }) => ({ x: a * x + c * y + e, y: b * x + d * y + f });

  function earthColor(rgb, amount) {
    const channel = (value) => Math.max(0, Math.min(255, value + amount));
    return channel(rgb >> 16) * 65536 + channel((rgb >> 8) & 255) * 256 + channel(rgb & 255);
  }

  function orbitDepth(patches, matrix = identity) {
    return patches.map((patch) => {
      const center = applyMatrix(patch, matrix);
      const rx = Math.hypot(matrix.a * patch.rx, matrix.c * patch.ry);
      const ry = Math.hypot(matrix.b * patch.rx, matrix.d * patch.ry);
      const thickness = Math.min(74, patch.ry * .58);
      const rim = orbitRim.map((point) => soilBands.map(({ radius, drop }) => {
        const taper = radius + point.notch * drop * .025;
        const projected = applyMatrix({ x: patch.x + patch.rx * point.x * taper, y: patch.y + patch.ry * point.y * taper }, matrix);
        projected.y += thickness * (drop + point.notch * drop * .066);
        return projected;
      }));
      const faces = [];
      for (let band = 0; band < soilBands.length - 1; band += 1) {
        for (let i = 0; i < rim.length; i += 1) {
          const left = rim[i];
          const right = rim[(i + 1) % rim.length];
          // The visible side runs right to left around the clockwise top contour.
          if (left[0].x <= right[0].x) continue;
          const across = ((left[0].x + right[0].x) / 2 - center.x) / rx;
          const grain = 2 * Math.sin(i * 1.43 + band * 2.3) + 3 * orbitRim[i].notch;
          const shade = Math.round((5 - 14 * across + grain) / 4) * 4;
          const points = [left[band], right[band], right[band + 1], left[band + 1]].flatMap(({ x, y }) => [x, y]);
          faces.push({ points, color: earthColor(soilBands[band].color, shade) });
        }
      }
      return { center, rx, ry, faces, shadow: { x: center.x + rx * .06, y: center.y + ry * .82 + thickness * .82,
        rx: rx * 1.12, ry: Math.max(13, ry * .20) } };
    }).sort((a, b) => a.center.y - b.center.y);
  }

  function orbitDepthMarkup(patches, matrix) {
    return orbitDepth(patches, matrix).map(({ faces, shadow }) => {
      const paths = new Map();
      for (const { points, color } of faces) {
        paths.set(color, (paths.get(color) ?? '') + 'M' + points.map(number).join(' ') + 'Z');
      }
      return ellipse(shadow, url('cast-shadow')) + [...paths].map(([rgb, path]) => {
        const fill = '#' + rgb.toString(16).padStart(6, '0');
        return '<path d="' + path + '" fill="' + fill + '" stroke="' + fill + '" stroke-width=".56"/>';
      }).join('');
    }).join('');
  }

  const squareTerrain = (patches) => patches.length > 0 && patches.every(({ shape }) => shape === 'square');
  const squareKey = (x, y) => `${number(x)},${number(y)}`;
  function squareBoundary(patches) {
    const filled = new Set(patches.map(({ x, y }) => squareKey(x, y)));
    const outline = [];
    for (const { x, y, rx, ry } of patches) {
      const corners = [{ x: x - rx, y: y - ry }, { x: x + rx, y: y - ry }, { x: x + rx, y: y + ry }, { x: x - rx, y: y + ry }];
      const neighbors = [[0, -2 * ry], [2 * rx, 0], [0, 2 * ry], [-2 * rx, 0]];
      for (const [index, [dx, dy]] of neighbors.entries()) {
        if (!filled.has(squareKey(x + dx, y + dy))) outline.push([corners[index], corners[(index + 1) % corners.length]]);
      }
    }
    return outline;
  }

  function squareDepthMarkup(patches, matrix) {
    const colorBands = soilBands.slice(0, -1);
    const center = applyMatrix({
      x: patches.reduce((total, { x }) => total + x, 0) / patches.length,
      y: patches.reduce((total, { y }) => total + y, 0) / patches.length,
    }, matrix);
    const thickness = 52;
    const faces = [];
    for (const [start, end] of squareBoundary(patches)) {
      const a = applyMatrix(start, matrix);
      const b = applyMatrix(end, matrix);
      if (a.x <= b.x + .0001) continue;
      const segment = (offset) => ({
        x: a.x + (b.x - a.x) * offset,
        y: a.y + (b.y - a.y) * offset,
      });
      const height = (point, band) => {
        const taper = Math.min(1, 185 / Math.max(1, Math.hypot(point.x - center.x, point.y - center.y))) * (1 - band.radius);
        const grain = 3.4 * Math.sin(point.x * .071 + point.y * .082) * band.drop;
        return {
          x: point.x + (center.x - point.x) * taper,
          y: point.y + (center.y - point.y) * taper + thickness * band.drop + grain,
        };
      };
      const subdivisions = 12;
      for (let index = 0; index < subdivisions; index += 1) {
        const p = segment(index / subdivisions);
        const q = segment((index + 1) / subdivisions);
        for (const [band, top] of colorBands.entries()) {
          const bottom = soilBands[band + 1];
          const points = [height(p, top), height(q, top), height(q, bottom), height(p, bottom)];
          const hue = earthColor(top.color, Math.round(3 * Math.sin(p.x * .058 + p.y * .064 + band) + 2 * Math.cos(band * 2.4)));
          const color = '#' + hue.toString(16).padStart(6, '0');
          faces.push({ y: (p.y + q.y) / 2, band,
            path: '<path d="M' + points.flatMap(({ x, y }) => [number(x), number(y)]).join(' ') +
              'Z" fill="' + color + '" stroke="' + color + '" stroke-width=".55"/>' });
        }
      }
    }
    return faces.sort((a, b) => a.y - b.y || a.band - b.band).map(({ path }) => path).join('');
  }

  function squareBayMarkup() {
    const bay = frontierIsland?.squareBay;
    if (!bay) return '';
    const { x, z, rx, rz, cos, sin } = bay;
    const mapDepth = .56;
    const matrix = [cos, sin * mapDepth, -sin, cos * mapDepth, 500 + x, 295 + z * mapDepth].map(number).join(' ');
    return '<g transform="matrix(' + matrix + ')" pointer-events="none">' +
      ellipse({ x: 0, y: 0, rx: rx * 1.045, ry: rz * 1.14 }, '#b2ad81') +
      ellipse({ x: 0, y: 0, rx: rx * .95, ry: rz * .95 }, '#669b96') +
      ellipse({ x: 0, y: 0, rx: rx * .67, ry: rz * .72 }, '#5d8d89') +
      '<path d="M-53 8q8 4 16 0m11-11q11 4 22 0m11 13q7 4 14 0m9-19q8 3 16 0M44 2q8 3 16 0" ' +
      'fill="none" stroke="#b5cec1" stroke-width="1.5" opacity=".72"/>' +
      '</g>';
  }

  const mistTints = { coast: '#b1ad86', forest: '#798f61', ridge: '#a0a08b', ruin: '#a99f82', ocean: '#a3ad97' };
  const mistEntries = { north: [0, -1], east: [1, 0], south: [0, 1], west: [-1, 0] };
  const mistWaterColors = { coast: ['#5a9693', '#9ac2ab'], ocean: ['#477f91', '#86b6bb'] };
  const mistExpeditionArt = {
    'seed-garden': '<path d="M20 20h35v10H20zm0 15h35v10H20zm0 15h35v10H20zm0 15h35v10H20Z" fill="#9f7852" stroke="#d0ab74" stroke-width="2.5"/>' +
      '<path d="M25 25h26m-26 15h26m-26 15h26m-26 15h26" stroke="#adbd76" stroke-width="5" stroke-dasharray="4 5"/>',
    'timber-yard': '<path d="M24 25h30m-30 9h32m-32 9h30m-30 9h32m-32 9h30m-30 9h32" stroke="#8e6a46" stroke-width="6.6" stroke-linecap="round"/>' +
      '<path d="M54 22v51" stroke="#cba774" stroke-width="3" stroke-dasharray="6 3"/>',
    'truce-banner': '<path d="M-28 51V35m56 16V35m-50 10h45" stroke="#806044" stroke-width="3"/>' +
      '<path d="M-36 34h17v15l-8-4-9 4zm55 0h17v15l-8-4-9 4Z" fill="#be7e55" stroke="#d5b582" stroke-width="1.65"/>',
    'watchtower': '<path d="M49 41V23m18 18V23" stroke="#715e4b" stroke-width="4.5"/><path d="M47 24h22V13H47Z" fill="#ab8d65"/>' +
      '<path d="M43 14 58 3 74 14Z" fill="#648177" stroke="#80988b" stroke-width="2"/><circle cx="58" cy="20" r="3" fill="#f3d391"/>',
    'sea-beacon': '<path d="M0-42v-12" stroke="#b5e2cb" stroke-width="5.2"/><circle cx="0" cy="-55" r="9.3" fill="#97bdb0" stroke="#e1ddaf" stroke-width="2.5"/>',
    'hill-beacon': '<path d="M0 38v15" stroke="#edcc8a" stroke-width="5.2"/><circle cx="0" cy="54" r="9.3" fill="#e6b975" stroke="#eee0ae" stroke-width="2.5"/>',
    'rescue-dock': '<path d="M-9-81H9v41H-9Z" fill="#a78159" stroke="#d0af77" stroke-width="2.4"/>' +
      '<path d="M16-62q-8 16 1 28 10-10 4-24Z" fill="#a27a52" stroke="#d1b183" stroke-width="2"/><circle cx="-9" cy="-58" r="4.2" fill="#f5d78c"/>',
    'salvage-rack': '<path d="M53 88V73h23v15m-11-15V66" fill="none" stroke="#886b4c" stroke-width="4.5"/>' +
      '<path d="M60 64h9v8h-9Z" fill="#d1aa75" stroke="#a08260" stroke-width="1.7"/>',
  };

  function mistTerrainMarkup(patch) {
    if (!Object.hasOwn(mistTints, patch.terrain)) return '';
    const [dx, dz] = mistEntries[patch.entry] ?? mistEntries.south;
    const matrix = [dz, -.56 * dx, dx, .56 * dz, patch.x, patch.y].map(number).join(' ');
    const revealed = patch.phase !== 'surveying';
    const joined = patch.phase === 'joined';
    let features = '';
    if (Object.hasOwn(mistWaterColors, patch.terrain)) {
      const halfWidth = frontierIsland?.mistWater?.(patch, patch);
      if (halfWidth > 0) {
        const [water, surf] = mistWaterColors[patch.terrain];
        features += '<rect x="-115" y="' + number(-halfWidth) + '" width="230" height="' + number(halfWidth * 2) +
          '" fill="' + water + '"/><path d="M-115 -66h230M-115 66h230m-206-40q14 9 28 0m71-28q21 9 39 0m-26 48q16 9 32 0" ' +
          'fill="none" stroke="' + surf + '" stroke-width="2.8" opacity=".66"/>';
      }
      if (revealed) {
        features += '<path d="M-9 83h18V' + (joined ? 37 : 59) + 'H-9Z" fill="#a88058" stroke="#7b614c" stroke-width="2.1"/>';
        if (patch.terrain === 'coast') {
          features += '<circle cx="31" cy="88" r="14" fill="none" stroke="' +
            (joined && patch.choice === 'ring' ? '#bfe4b4' : '#7d877b') + '" stroke-width="5"/>';
          if (patch.expeditionMark === 'guard-memorial') {
            features += '<path d="M56 98h22M60 97V84l7-6 7 6v13m9-2V76l11 2-2 8-9-1" fill="#a1aa9d" ' +
              'stroke="#727f71" stroke-width="2.8"/><path d="M83 76l11 2-2 8-9-1Z" fill="#a76249"/>';
          } else if (patch.expeditionMark === 'supply-beacon') {
            features += '<path d="M55 99v-9h12v9zm13 0v-7h11v7zm16 0V81" fill="#c4a571" stroke="#80664b" stroke-width="3"/>' +
              '<circle cx="84" cy="80" r="4.2" fill="#ffdb96"/>';
          }
        } else {
          features += '<path d="M-66 35l4-7 4 7-4 4zm40-46 4-7 4 7-4 4zm31 42 4-7 4 7-4 4zm51-70 4-7 4 7-4 4z" fill="' +
            (joined && patch.choice === 'buoy' ? '#f7d880' : '#c59b5f') + '"/>';
        }
        if (joined && patch.choice !== 'ring') {
          features += '<path d="M-19 36q-8 17 0 34 9-14 3-30Z" fill="#78583d" stroke="#b88c65" stroke-width="2.25"/>';
        }
      }
    } else if (patch.terrain === 'forest') {
      features += [[-60, 43], [-53, -31], [-39, -60], [68, -46], [62, 16], [47, -64], [-58, 73]].map(([x, y], i) =>
        '<path d="M' + x + ' ' + y + 'l-15 27h30Z" fill="' + (i % 2 ? '#4c704e' : '#63875b') + '"/>').join('');
      if (revealed) {
        features += '<path d="M7 94q-13-25-6-50q7-14 4-24' + (joined ? 'q-7-19-3-38q7-27-3-65' : 'M0-36l4-43') +
          '" fill="none" stroke="#cab68b" stroke-width="8.5" stroke-linecap="round"/>';
        if (joined && patch.choice === 'nursery') {
          features += '<path d="M-49-20h27v11h-27zm0 18h27V9h-27zm0 18h27v11h-27z" fill="#a78656" stroke="#718952" stroke-width="3"/>';
        } else if (!joined) features += '<path d="M-12 1l33-10m-34 19 32-5" stroke="#876b4c" stroke-width="5"/>';
      }
    } else if (patch.terrain === 'ridge') {
      features += '<path d="M-88 30l12-49 23-20 20 8 10-16 24 5-7 39-26 26zm160 4-40-8-14-41 18-25 41 6 15 21Z" ' +
        'fill="#858b81" stroke="#acaa98" stroke-width="3"/>';
      if (revealed) {
        features += '<path d="M-27 39V14h53v25m-53-19h53" fill="none" stroke="#beb6a0" stroke-width="7.5"/>';
        if (!joined || patch.choice === 'bypass') features += '<path d="M-19 31h38" stroke="#805f42" stroke-width="4"/>';
        if (joined && patch.choice === 'bypass') features += '<path d="M55 94q35-54 36-144" fill="none" stroke="#cfb683" stroke-width="6"/>';
        if (joined && patch.choice === 'truce') features += '<path d="M-43 49v-19" stroke="#e1cd9b" stroke-width="7"/>';
      }
    } else {
      features += '<path d="M-49-39h98v81h-98Z" fill="#a69978" stroke="#c4b697" stroke-width="7"/>' +
        '<path d="M-39-29h4m74 0h4m-82 60h4m74 0h4" stroke="#c8c2a2" stroke-width="8.5"/>';
      if (revealed) {
        const facesHill = patch.expeditionMark === 'hill-beacon' || (patch.expeditionMark !== 'sea-beacon' && patch.choice === 'hill-light');
        const glow = facesHill ? '#efc786' : '#afe0c8';
        features += '<circle cx="0" cy="0" r="20" fill="#7f8b82" stroke="#cab589" stroke-width="5.2"/>' +
          '<path d="M0-11l8 11-8 11-8-11Z" fill="' + (joined ? glow : '#a6b6a7') + '"/>';
        if (joined) features += '<path d="M-2 ' + (facesHill ? '18h4v20' : '-39h4v20') +
          'h-4Z" fill="' + glow + '"/>';
      }
    }
    const resultArt = Object.hasOwn(mistExpeditionArt, patch.expeditionMark) ? mistExpeditionArt[patch.expeditionMark] : '';
    if (joined) features += resultArt;
    if (!revealed) {
      features += ellipse({ x: -18, y: -12, rx: 82, ry: 77 }, '#d4dcd1') +
        '<ellipse cx="36" cy="36" rx="63" ry="51" fill="#e4e9dd" opacity=".63"/>';
      features = '<g opacity=".68">' + features + '</g>';
    }
    return '<g data-mist-terrain="' + patch.terrain + '" data-mist-phase="' + (revealed ? (joined ? 'joined' : 'revealed') : 'surveying') +
      (joined && resultArt ? '" data-expedition-mark="' + patch.expeditionMark : '') +
      '" transform="matrix(' + matrix + ')" pointer-events="none">' + features + '</g>';
  }

  function renderSquare(patches, { placing, season, layer }) {
    const palette = meadowPalettes[Object.hasOwn(meadowPalettes, season) ? season : 'spring'];
    const full = layer !== 'top';
    const fill = (patch) => mistTints[patch.terrain] ?? (patch.id === 'shoal' ? '#a3ac82' : patch.id === 'terrace' ? '#8d9f70' : url('square-top'));
    const top = patches.map((patch) => {
      const { x, y, rx, ry } = patch;
      const flecks = [];
      for (let index = 0; index < 34; index += 1) {
        const dx = Math.sin(index * 37.6 + patch.x * .032) * rx * .92;
        const dy = Math.sin(index * 23.1 - patch.y * .047) * ry * .91;
        flecks.push('M' + number(x + dx) + ' ' + number(y + dy) + 'l1.4 -2.7');
      }
      return '<rect x="' + number(x - rx) + '" y="' + number(y - ry) + '" width="' + number(rx * 2) +
        '" height="' + number(ry * 2) + '" fill="' + fill(patch) + '" stroke="' + palette.rim + '" stroke-width="1.1" stroke-opacity=".26"/>' +
        '<path d="' + flecks.join('') + '" stroke="' + palette.moss + '" stroke-width="1.25" opacity=".55"/>' + mistTerrainMarkup(patch);
    }).join('');
    const outline = squareBoundary(patches).map(([a, b]) => 'M' + number(a.x) + ' ' + number(a.y) + 'L' + number(b.x) + ' ' + number(b.y)).join('');
    return '<defs>' + gradient('square-top', { element: 'linearGradient', axes: 'x1="0" y1="0" x2="1" y2="1"' },
      [[0, palette.light], [.49, palette.turf], [1, palette.shade]]) + '</defs>' +
      (full ? '<g class="landscape-depth" data-terrain-style="square-cutaway">' + squareDepthMarkup(patches, identity) + '</g>' : '') +
      '<g class="landscape-surface" data-orbit-surface="" data-terrain-style="square">' +
      top + squareBayMarkup() + '<path d="' + outline + '" fill="none" stroke="' + (placing ? '#d8cf9e' : palette.rim) +
      '" stroke-width="' + (placing ? '3.0' : '1.75') + '" stroke-opacity=".74"/></g>';
  }

  const meadowLedges = [
    {
      face: 'M-.91-.211q.122-.127.246-.152c.148-.036.215-.032.365-.08l.036.053c-.146.047-.221.048-.335.089-.119.042-.196.077-.294.126Z',
      crest: 'M-.89-.222c.081-.073.195-.128.298-.135.117-.009.205-.043.298-.084',
      seam: 'M-.754-.323l.025.033m.144-.075l.023.033m.128-.052l.012.029',
    },
    {
      face: 'M.182-.538C.329-.626.423-.631.568-.592c.105.028.213.04.302.035l.017.065c-.135.003-.23-.007-.352-.038-.093-.022-.17-.014-.272.025l-.081.021Z',
      crest: 'M.194-.543q.162-.083.315-.063.193.04.349.032',
      seam: 'M.33-.594l.02.043m.142-.048l.023.045m.153-.013l.012.039m.105-.031l.012.033',
    },
    {
      face: 'M.47.485c.111-.107.263-.119.399-.157l.063.042c-.127.057-.246.063-.349.132l-.078.033Z',
      crest: 'M.488.467c.108-.083.236-.1.38-.135',
      seam: 'M.598.424l.025.035m.137-.088l.018.032',
    },
  ];

  function meadowDefinitions(patches, palette) {
    const linear = (name, axes, stops) => gradient(name, { element: 'linearGradient', axes }, stops);
    const radial = (name, stops) => gradient(name, { element: 'radialGradient', axes: '' }, stops);
    return '<defs>' +
      linear('meadow-top', 'gradientUnits="userSpaceOnUse" x1="316" y1="168" x2="670" y2="449"', [
        [0, palette.light], [.54, palette.turf], [1, palette.shade],
      ]) +
      radial('meadow-light', [[0, '#dfe0a2', .71], [.51, '#cdd395', .34], [1, '#cdd395', 0]]) +
      radial('meadow-low', [[0, palette.shade, .57], [.55, palette.shade, .26], [1, palette.shade, 0]]) +
      radial('cast-shadow', [[0, '#596856', .34], [.53, '#657260', .18], [1, '#6d7864', 0]]) +
      '<clipPath id="' + id('surface') + '">' + patches.map((patch) => ellipse(patch, 'white')).join('') + '</clipPath>' +
      ornamentsDefs(palette) + meadowFlowers() + '</defs>';
  }

  function meadowFlowers() {
    return '<symbol id="' + id('meadow-bloom') + '" viewBox="0 0 60 60">' +
      '<path d="M12 50q9-11 11-25m1 26q5-11 16-16m-7 17q1-16-2-34m10 36q5-6 12-7" fill="none" stroke="#637751" stroke-width="2.2" stroke-linecap="round"/>' +
      '<path d="M12 49q5-8 11-7m11 7q-5-7-11-8m16 7q3-7 11-9" fill="none" stroke="#98a569" stroke-width="3" stroke-linecap="round"/>' +
      '<path d="M19 24q-7-6-1-8 4-1 6 4 4-5 7-1 3 4-4 7-4 3-8-2Zm8-6q-6-6-2-8 5-3 6 3 2-5 7-2 5 5-3 9-4 2-8-2Z" fill="#e7e2bf"/>' +
      '<path d="M36 33q1-6 6-5 3 3 0 6 4-2 7 1 1 5-5 5-5 1-8-7Z" fill="#d1a78d"/>' +
      '<path d="M23 24h.1m8-8h.1m11 20h.1" fill="none" stroke="#b69a62" stroke-width="2.8" stroke-linecap="round"/></symbol>';
  }

  function meadowSurface(patch, palette) {
    let seed = (Math.imul(Math.round(patch.x * 3), 2654435761) ^ Math.imul(Math.round(patch.y * 5), 1597334677)) >>> 0;
    const random = () => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed / 4294967296;
    };
    const flecks = ['', '', ''];
    for (let i = 0; i < 135; i += 1) {
      const bearing = random() * 2 * Math.PI;
      const length = Math.sqrt(random()) * .97;
      const x = number(Math.cos(bearing) * length);
      const y = number(Math.sin(bearing) * length);
      const dx = number(.003 + random() * .018);
      const dy = number((random() - .55) * .036);
      flecks[i % 3] += 'M' + x + ' ' + y + 'l' + dx + ' ' + dy;
    }
    const trailTrim = ' fill="none" stroke-linecap="round"';
    const trim = trailTrim + ' vector-effect="non-scaling-stroke"';
    const ledges = meadowLedges.map(({ face, crest, seam }) =>
      '<path d="' + face + '" transform="translate(.012 .037)" fill="#687652" opacity=".36"/>' +
      '<path d="' + face + '" fill="#c7af85" opacity=".83"/>' +
      '<path d="' + seam + '" stroke="#a08a68" stroke-width=".009" opacity=".57"' + trailTrim + '/>' +
      '<path d="' + crest + '" stroke="#efe0ac" stroke-width=".013" opacity=".90"' + trailTrim + '/>').join('');
    return '<g transform="' + position(patch) + '">' +
      '<ellipse cx="-.39" cy="-.24" rx=".87" ry=".75" fill="' + url('meadow-light') + '"/>' +
      '<ellipse cx=".55" cy=".41" rx=".71" ry=".71" fill="' + url('meadow-low') + '"/>' +
      '<path d="M-.96-.01c.119-.162.24-.252.37-.234.121.013.252.17.324.161-.094.064-.187.018-.3-.014-.174-.051-.279.03-.394.173Zm.74-.88q.15.086.31.043c.145-.049.217.014.306.109.099.104.153.155.301.169-.13.059-.246.017-.369-.09C.191-.79.088-.73-.043-.742c-.113-.012-.2-.043-.284-.092ZM-.61.648c.164.008.21-.123.34-.114.106.005.173.136.272.194-.167.027-.2-.059-.3-.061-.08-.001-.146.095-.264.087Zm.98.022c.109-.155.196-.248.348-.275.098-.017.157-.041.225-.096-.046.15-.128.238-.235.275-.129.045-.226.083-.338.096Z" fill="' + palette.moss + '" opacity=".20"/>' +
      ledges +
      '<path d="' + meadowTrack + '" stroke="#b2a678" stroke-width=".082" opacity=".63"' + trailTrim + '/>' +
      '<path d="' + meadowTrack + '" stroke="' + palette.dry + '" stroke-width=".058" opacity=".83"' + trailTrim + '/>' +
      '<path d="' + meadowBranch + '" stroke="' + palette.dry + '" stroke-width=".042" opacity=".67"' + trailTrim + '/>' +
      '<path d="' + meadowTrack + '" stroke="#f2dfac" stroke-width=".009" opacity=".63" transform="translate(0 -.014)"' + trailTrim + '/>' +
      '<path d="' + flecks[0] + '" stroke="' + palette.moss + '" stroke-width="1.14" opacity=".54"' + trim + '/>' +
      '<path d="' + flecks[1] + '" stroke="' + palette.bloom + '" stroke-width="1.28" opacity=".64"' + trim + '/>' +
      '<path d="' + flecks[2] + '" stroke="#71815c" stroke-width=".83" opacity=".36"' + trim + '/>' +
      '</g>';
  }

  function meadowOrnaments(patches) {
    const pieces = [
      ['stones', -.64, -.51, 28], ['scrub', .56, -.63, 39], ['stones', .68, -.39, 22],
      ['stones', .77, .37, 32], ['stones', -.39, .68, 29], ['scrub', -.77, .21, 29],
      ['meadow-bloom', -.62, .36, 25], ['meadow-bloom', -.19, .75, 29], ['meadow-bloom', .54, .56, 27],
      ['meadow-bloom', .64, -.17, 20], ['meadow-bloom', -.31, -.52, 22], ['meadow-bloom', .11, -.82, 19],
    ];
    return patches.map((patch) => (patch.id === 'base' ? pieces : pieces.slice(2, 6)).map(([kind, dx, dy, size]) => {
      const x = patch.x + patch.rx * dx;
      const y = patch.y + patch.ry * dy;
      if (patches.some((other) => other !== patch && Math.hypot((x - other.x) / other.rx, (y - other.y) / other.ry) < .81)) return '';
      return '<use href="#' + id(kind) + '" x="' + number(x - size / 2) + '" y="' + number(y - size * .87) +
        '" width="' + size + '" height="' + size + '" data-orbit-x="' + number(x) + '" data-orbit-y="' + number(y) + '"/>';
    }).join('')).join('');
  }

  function renderMeadow(patches, { placing, season, layer }) {
    const palette = meadowPalettes[Object.hasOwn(meadowPalettes, season) ? season : 'spring'];
    const full = layer !== 'top';
    return meadowDefinitions(patches, palette) +
      (full ? '<g class="landscape-depth" data-terrain-style="meadow-cutaway">' + orbitDepthMarkup(patches, identity) + '</g>' : '') +
      '<g class="landscape-surface" data-orbit-surface="" clip-path="' + url('surface') + '">' +
      '<rect ' + world + ' fill="' + url('meadow-top') + '"/>' +
      patches.map((patch) => meadowSurface(patch, palette)).join('') +
      patches.map((patch) => '<ellipse cx="' + number(patch.x) + '" cy="' + number(patch.y) +
        '" rx="' + number(patch.rx) + '" ry="' + number(patch.ry) + '" fill="none" stroke="' + (placing ? '#d8cf9e' : palette.rim) +
        '" stroke-opacity="' + (placing ? '.90' : '.45') + '" stroke-width="' + (placing ? '3.2' : '2.1') + '"/>').join('') +
      '</g>' + (full ? '<g data-orbit-ornaments="" aria-hidden="true">' + meadowOrnaments(patches) + '</g>' : '');
  }

  const orientations = new WeakMap();
  function orient(host, patches, angle = 0) {
    const surface = host.querySelector('[data-orbit-surface]');
    if (!surface) return;
    const previous = orientations.get(host);
    if (previous?.angle === angle && previous.surface === surface) return;
    const matrix = host.ownerDocument.defaultView?.IslandOrbit?.matrix(angle) ?? identity;
    const { a, b, c, d, e, f } = matrix;
    surface.setAttribute('transform', 'matrix(' + [a, b, c, d, e, f].join(' ') + ')');
    const depth = host.querySelector('.landscape-depth');
    if (depth) depth.innerHTML = squareTerrain(patches) ? squareDepthMarkup(patches, matrix) : orbitDepthMarkup(patches, matrix);
    for (const ornament of host.querySelectorAll('[data-orbit-x]')) {
      const x = Number(ornament.dataset.orbitX);
      const y = Number(ornament.dataset.orbitY);
      const position = applyMatrix({ x, y }, matrix);
      ornament.setAttribute('transform', 'translate(' + number(position.x - x) + ' ' + number(position.y - y) + ')');
    }
    orientations.set(host, { surface, angle });
  }

  function render(patches, { placing = false, season = 'spring', worldView = false, layer } = {}) {
    if (!Array.isArray(patches) || !patches.length) return '';
    const sorted = [...patches].sort((left, right) => left.y - right.y);
    if (squareTerrain(sorted)) return renderSquare(sorted, { placing, season, layer });
    if (worldView) return renderMeadow(sorted, { placing, season, layer });
    const palette = palettes[Object.hasOwn(palettes, season) ? season : 'spring'];
    return definitions(sorted, palette) +
      '<g class="landscape-depth">' + sorted.map(cliff).join('') + '</g>' +
      '<g class="landscape-surface" clip-path="' + url('surface') + '">' +
        '<rect ' + world + ' fill="' + url('grass') + '"/>' +
        sorted.map((patch) => grassDetail(patch, palette)).join('') +
        '<rect ' + world + ' fill="' + palette.bank + '" mask="' + url('bank-mask') + '" opacity=".32"/>' +
        '<rect ' + world + ' fill="' + palette.moss + '" mask="' + url('rim-mask') + '" opacity=".69"/>' +
        (placing ? '<rect ' + world + ' fill="#ead9a4" opacity=".12"/><rect ' + world + ' fill="#dbc48b" mask="' + url('rim-mask') + '"/>' : '') +
      '</g>' + ornaments(sorted);
  }

  const landscape = Object.freeze({ render, backdrop, orient, orbitDepth });
  if (typeof window !== 'undefined') window.Landscape = landscape;
  if (typeof module !== 'undefined' && module.exports) module.exports = landscape;
})();
