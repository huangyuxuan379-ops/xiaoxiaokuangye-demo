(() => {
  'use strict';

  // 卡包 v5（1:1 Pokémon TCG Pocket 箔纸包 + pokemon-cards-css 全幅全息卡）：
  // 沿光束划开(420ms) → 光爆出卡(240ms) → 袋隐卡出(dealt) → 全幅全息检视(inspect)。
  const tearTime = 420;
  const burstTime = 240;
  const tearDistance = 130;

  const frameTex = {
    beast_band: 'assets/card-frame/beast_band.jpg',
    beast_vband: 'assets/card-frame/beast_vband.jpg',
    plant_band: 'assets/card-frame/plant_band.jpg',
    plant_vband: 'assets/card-frame/plant_vband.jpg',
    build_band: 'assets/card-frame/build_band.jpg',
    build_vband: 'assets/card-frame/build_vband.jpg',
    land_band: 'assets/card-frame/land_band.jpg',
    land_vband: 'assets/card-frame/land_vband.jpg',
    crest: 'assets/card-frame/crest.png',
  };
  const cardBack = 'assets/pack/card-back.webp?v=2';
  const archFace = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';

  const escapeHtml = (value) => String(value ?? '').replace(/[&<>"']/g, (ch) => (
    { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]
  ));

  function normalizeCards(items, buttons) {
    const count = Array.isArray(items) && items.length ? items.length : buttons.length;
    const list = [];
    for (let i = 0; i < count; i += 1) {
      const item = items?.[i] ?? {};
      const btn = buttons[i];
      const id = item.id ?? btn?.dataset.id ?? btn?.dataset.clan ?? '';
      const imgSrc = item.art || btn?.querySelector('img')?.getAttribute('src') || (id ? `card-art-f/${id}.webp` : '');
      list.push({
        id,
        name: item.name || btn?.querySelector('b')?.textContent?.trim() || id,
        detail: item.note || item.desc || btn?.querySelector('small, .frontier-card-desc')?.textContent?.trim() || '',
        kindLabel: item.kindLabel || item.kindName || btn?.dataset.cardKind || '',
        cost: item.cost ?? btn?.dataset.cost ?? '',
        art: imgSrc,
        tutLand: Boolean(item.tutLand || btn?.hasAttribute('data-tut-land')),
        recommended: Boolean(item.recommended || btn?.hasAttribute('data-recommended')),
        recommendReason: item.recommendReason || btn?.dataset.recommendReason || '',
        tags: Array.isArray(item.tags) ? item.tags : [],
      });
    }
    return list;
  }

  function applyTilt(el, clientX, clientY, maxRx = 8, maxRy = 10) {
    const bounds = el.getBoundingClientRect();
    const px = Math.max(0, Math.min(1, (clientX - bounds.left) / Math.max(1, bounds.width)));
    const py = Math.max(0, Math.min(1, (clientY - bounds.top) / Math.max(1, bounds.height)));
    const nx = px * 2 - 1;
    const ny = py * 2 - 1;
    const hyp = Math.min(1, Math.hypot(px - 0.5, py - 0.5) * 2);
    el.style.setProperty('--rx', `${(-ny * maxRx).toFixed(2)}deg`);
    el.style.setProperty('--ry', `${(nx * maxRy).toFixed(2)}deg`);
    el.style.setProperty('--mx', `${(px * 100).toFixed(1)}%`);
    el.style.setProperty('--my', `${(py * 100).toFixed(1)}%`);
    el.style.setProperty('--posx', `${(50 + nx * 18).toFixed(1)}%`);
    el.style.setProperty('--posy', `${(50 + ny * 18).toFixed(1)}%`);
    el.style.setProperty('--hyp', hyp.toFixed(3));
  }

  function clearTilt(el) {
    el.style.removeProperty('--rx');
    el.style.removeProperty('--ry');
    el.style.removeProperty('--mx');
    el.style.removeProperty('--my');
    el.style.removeProperty('--posx');
    el.style.removeProperty('--posy');
    el.style.removeProperty('--hyp');
  }

  function mount({ body, cards, items, onReveal }) {
    const doc = body.ownerDocument;
    const browser = doc.defaultView;
    const dialog = body.closest('dialog');
    const motion = browser.matchMedia('(prefers-reduced-motion: reduce)');
    const listeners = new AbortController();
    const options = { signal: listeners.signal };

    const pack = doc.createElement('div');
    pack.className = 'frontier-pack';
    pack.dataset.phase = 'ready';
    pack.dataset.stage = 'pouch';
    pack.innerHTML = `
      <div class="frontier-pack-visual">
        <div class="frontier-pack-booster" role="group" aria-label="划开秘卷">
          <img class="frontier-pack-scroll-img" src="assets/pack/scroll-pack.webp?v=1" alt="小小旷野 · 和纸秘卷">
          <div class="frontier-pack-tear-zone" data-pack-tear role="button" tabindex="0" aria-label="沿绳结横划解开秘卷">
            <span class="frontier-pack-tear-beam" aria-hidden="true"></span>
            <span class="frontier-pack-tear-prompt">沿绳结横划解开</span>
          </div>
        </div>
        <div class="frontier-pack-burst" aria-hidden="true">
          <div class="frontier-pack-wave"></div>
          <div class="frontier-pack-flecks"><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i></div>
        </div>
      </div>
      <div class="frontier-pack-deal" hidden aria-live="polite">
        <div class="frontier-pack-deal-bar">
          <span class="frontier-pack-hint"></span>
        </div>
        <div class="frontier-pack-ring" data-pack-ring hidden></div>
        <div class="frontier-pack-slots"></div>
        <button type="button" class="frontier-pack-take" data-pack-ring-take hidden></button>
      </div>
      <div class="frontier-pack-inspect" hidden>
        <article class="frontier-pack-focus"></article>
        <div class="frontier-pack-dock" role="tablist" aria-label="已翻开的卡牌"></div>
        <button type="button" class="frontier-pack-take"></button>
      </div>
      <div class="frontier-offer frontier-pack-cards" hidden></div>
    `;

    const visual = pack.querySelector('.frontier-pack-visual');
    const booster = pack.querySelector('.frontier-pack-booster');
    const tearZone = pack.querySelector('.frontier-pack-tear-zone');
    const dealEl = pack.querySelector('.frontier-pack-deal');
    const hintEl = pack.querySelector('.frontier-pack-hint');
    const ringEl = pack.querySelector('.frontier-pack-ring');
    const ringTakeBtn = pack.querySelector('[data-pack-ring-take]');
    const slotsEl = pack.querySelector('.frontier-pack-slots');
    // 秘卷刚弹出时就提前预热卡背与 3 张卡面贴图，避免手机端划开后出现空白等待。
    const preloadUrls = Array.from(new Set([cardBack, ...(items ?? []).map((entry) => entry?.art).filter(Boolean)]));
    if (browser.CardModel?.preload) {
      void browser.CardModel.preload(preloadUrls);
    } else {
      for (const url of preloadUrls) {
        const pre = new browser.Image();
        pre.src = url;
      }
    }
    const inspectEl = pack.querySelector('.frontier-pack-inspect');
    const focusEl = pack.querySelector('.frontier-pack-focus');
    const dockEl = pack.querySelector('.frontier-pack-dock');
    const takeBtn = pack.querySelector('.frontier-pack-take');
    const choices = pack.querySelector('.frontier-pack-cards');

    choices.innerHTML = cards;
    const buttons = Array.from(choices.querySelectorAll('button:not(:disabled)'));
    for (const button of buttons) button.disabled = true;
    const cardList = normalizeCards(items, buttons);
    const isLandPack = cardList.length > 0 && cardList.every((c) => /地|域/.test(String(c.kindLabel || '')));
    const sealedBackHint = isLandPack
      ? '新的云海地貌正在浮现 · 点卡背翻开'
      : '三位云海旅人携生灵循光而来 · 点卡背翻开';
    const takeVerb = (name) => (isLandPack ? `带走「${name}」` : `接纳「${name}」同行`);
    body.replaceChildren(pack);

    let timer = 0;
    let hideTimer = 0;
    let ringFallbackTimer = 0;
    let disposed = false;
    let picked = false;
    let revealDone = false;
    let tearPointer = null;
    let tearStartX = 0;
    let tearProgress = 0;
    let tearMoved = false;
    let swipePointer = null;
    let focusedIndex = 0;
    let carousel = null;
    const flipped = cardList.map(() => false);

    function connected() {
      return !disposed && pack.isConnected && (!dialog || dialog.open);
    }

    function setTear(progress) {
      const prev = tearProgress;
      tearProgress = Math.max(0, Math.min(1, progress));
      pack.style.setProperty('--tear-progress', tearProgress.toFixed(3));
      if (prev < 1 && tearProgress >= 1) {
        window.FrontierAudio?.play('packOpen');
        window.FrontierHaptics?.impact('heavy');
      }
    }

    function renderSlots() {
      slotsEl.innerHTML = cardList.map((card, i) => `
        <button type="button" class="frontier-pack-slot" data-index="${i}" data-flipped="${flipped[i]}"${card.tutLand ? ' data-tut-land="true"' : ''}${card.recommended ? ' data-recommended="true"' : ''} aria-label="${flipped[i] ? `查看${escapeHtml(card.name)}` : `翻开第 ${i + 1} 张卡`}">
          <span class="frontier-pack-cardback" aria-hidden="true"></span>
          <span class="frontier-pack-slot-front">
            ${card.art ? `<img class="frontier-pack-slot-bg" src="${escapeHtml(card.art)}" alt="">` : ''}
            ${card.kindLabel ? `<span class="frontier-pack-slot-kind">${escapeHtml(card.kindLabel)}</span>` : ''}
            <b class="frontier-pack-slot-name">${escapeHtml(card.name)}</b>
            <span class="frontier-pack-holo-shine" aria-hidden="true"></span>
            <span class="frontier-pack-holo-glare" aria-hidden="true"></span>
          </span>
        </button>
      `).join('');
      const remaining = flipped.filter((v) => !v).length;
      hintEl.textContent = remaining > 0 ? `轻点或滑动翻牌 · 还有 ${remaining} 张未翻开` : '点击任意卡牌放大查看';
    }

    function renderFocus() {
      const card = cardList[focusedIndex] ?? cardList[0];
      if (!card) return;
      const kindBadge = card.kindLabel ? `<span class="frontier-pack-badge-kind">${escapeHtml(card.kindLabel)}</span>` : '';
      const costBadge = card.cost ? `<span class="frontier-pack-badge-cost">${escapeHtml(card.cost)}</span>` : '';
      focusEl.toggleAttribute('data-tut-land', Boolean(card.tutLand));
      focusEl.toggleAttribute('data-recommended', Boolean(card.recommended));
      const recTip = card.recommended && card.recommendReason
        ? `<div class="frontier-pack-recommend-tip">✦ 造物契合 · ${escapeHtml(card.recommendReason)}</div>` : '';
      const tagRow = card.tags?.length
        ? `<div class="frontier-pack-tags">${card.tags.map((t) => `<span>${escapeHtml(t)}</span>`).join('')}</div>` : '';
      focusEl.innerHTML = `
        ${card.art ? `<img class="frontier-pack-focus-bg" src="${escapeHtml(card.art)}" alt="">` : ''}
        <div class="frontier-pack-focus-head">${kindBadge}<h3 class="frontier-pack-focus-title">${escapeHtml(card.name)}</h3>${costBadge}</div>
        <div class="frontier-pack-focus-ability">${recTip}${tagRow}<p class="frontier-pack-focus-desc">${escapeHtml(card.detail)}</p></div>
        <span class="frontier-pack-holo-shine" aria-hidden="true"></span>
        <span class="frontier-pack-holo-glare" aria-hidden="true"></span>
      `;
      dockEl.innerHTML = cardList.map((entry, i) => `
        <button type="button" class="frontier-pack-dock-tab" role="tab" aria-selected="${i === focusedIndex}" data-index="${i}" data-active="${i === focusedIndex}"${entry.tutLand ? ' data-tut-land="true"' : ''}${entry.recommended ? ' data-recommended="true"' : ''}>
          ${entry.art ? `<img src="${escapeHtml(entry.art)}" alt="">` : ''}
          <span>${escapeHtml(entry.name)}</span>
        </button>
      `).join('');
      takeBtn.textContent = takeVerb(card.name);
    }

    function enterInspect(index = 0) {
      if (!connected()) return;
      focusedIndex = Math.max(0, Math.min(cardList.length - 1, index));
      pack.dataset.stage = 'inspect';
      dealEl.hidden = true;
      inspectEl.hidden = false;
      renderFocus();
    }

    function flipCard(index) {
      if (!connected() || index < 0 || index >= cardList.length) return;
      if (flipped[index]) {
        window.FrontierAudio?.play('uiClick');
        enterInspect(index);
        return;
      }
      flipped[index] = true;
      window.FrontierAudio?.play('packFlip');
      window.FrontierHaptics?.impact('light');
      renderSlots();
      if (flipped.every(Boolean)) {
        browser.clearTimeout(timer);
        timer = browser.setTimeout(() => enterInspect(index), motion.matches ? 0 : 240);
      }
    }

    function startRing() {
      if (carousel || !browser.CardModel || !browser.THREE || cardList.length < 2) return false;
      const wasRingHidden = ringEl.hidden;
      ringEl.hidden = false;
      slotsEl.hidden = true;
      hintEl.textContent = '微光穿过云层，旅人正在赶来…';
      try {
        const ringCards = cardList.map((card, i) => ({
          ...(items?.[i] ?? {}),
          id: card.id,
          name: card.name,
          desc: card.detail,
          kindLabel: card.kindLabel,
          cost: card.cost,
          art: card.art,
        }));
        carousel = browser.CardModel.mount({
          container: ringEl,
          cards: ringCards,
          faceUp: false,
          autoFlip: false,
          fullBleed: true,
          spreadFactor: 0.96,
          back: cardBack,
          frame: null,
          frameTex: {},
          onReady(ok = true) {
            browser.clearTimeout(ringFallbackTimer);
            if (!connected() || pack.dataset.stage !== 'dealt') return;
            if (ok === false) {
              ringEl.hidden = true;
              slotsEl.hidden = false;
              renderSlots();
              hintEl.textContent = sealedBackHint;
              return;
            }
            if (!ringTakeBtn.hidden) return;
            hintEl.textContent = sealedBackHint;
          },
          onIndex(card, idx) {
            if (!connected() || pack.dataset.stage !== 'dealt') return;
            const entry = cardList[idx] ?? card;
            if (card?.open) {
              focusedIndex = idx;
              const desc = entry?.detail || entry?.desc || '';
              hintEl.textContent = desc ? `${entry.name} · ${desc}` : entry.name;
              ringTakeBtn.textContent = takeVerb(entry.name);
              ringTakeBtn.hidden = false;
            } else {
              hintEl.textContent = ringEl.dataset.modelsReady === 'true'
                ? sealedBackHint
                : '微光穿过云层，旅人正在赶来…';
              ringTakeBtn.hidden = true;
            }
          },
          onPick(card) {
            const idx = cardList.findIndex((entry) => entry.id === card?.id);
            commitPick(idx >= 0 ? idx : focusedIndex);
          },
        });
      } catch (error) {
        carousel = null;
      }
      if (!carousel) {
        ringEl.hidden = wasRingHidden;
        slotsEl.hidden = false;
        return false;
      }
      pack.cardCarousel = carousel;
      browser.clearTimeout(ringFallbackTimer);
      return true;
    }

    function commitPick(index) {
      if (picked || index < 0 || index >= buttons.length) return;
      const btn = buttons[index];
      if (!btn) return;
      picked = true;
      btn.disabled = false;
      btn.click();
    }

    function enterDealt(instant = false) {
      if (!connected() || revealDone) return;
      revealDone = true;
      browser.clearTimeout(timer);
      pack.dataset.phase = 'dealt';
      clearTilt(booster);

      if (instant) {
        visual.hidden = true;
        for (let i = 0; i < flipped.length; i += 1) flipped[i] = true;
        const tutIdx = cardList.findIndex((c) => c.tutLand);
        enterInspect(tutIdx >= 0 ? tutIdx : 0);
      } else {
        pack.dataset.stage = 'dealt';
        dealEl.hidden = false;
        inspectEl.hidden = true;
        if (!startRing()) {
          ringEl.hidden = true;
          slotsEl.hidden = false;
          renderSlots();
        }
        hideTimer = browser.setTimeout(() => {
          if (connected()) visual.hidden = true;
        }, 280);
      }
      onReveal?.();
    }

    function advance(phase, delay, next) {
      if (!connected()) return;
      pack.dataset.phase = phase;
      timer = browser.setTimeout(next, delay);
    }

    function open() {
      if (!connected() || pack.dataset.phase !== 'ready') return;
      if (motion.matches) {
        setTear(1);
        enterDealt(true);
        return;
      }
      tearPointer = null;
      delete pack.dataset.pulling;
      setTear(1);
      advance('tearing', tearTime, () =>
        advance('burst', burstTime, () => enterDealt(false)));
    }

    function destroy() {
      if (disposed) return;
      disposed = true;
      browser.clearTimeout(timer);
      browser.clearTimeout(hideTimer);
      browser.clearTimeout(ringFallbackTimer);
      listeners.abort();
      carousel?.destroy();
      carousel = null;
      pack.remove();
    }

    // ── TCG Pocket 横划撕包 / 点击开包 ──
    function tearDown(event) {
      if (event.button != null && event.button !== 0) return;
      if (pack.dataset.phase !== 'ready' || tearPointer != null) return;
      tearPointer = event.pointerId;
      tearStartX = event.clientX;
      tearMoved = false;
      event.currentTarget.setPointerCapture?.(event.pointerId);
      pack.dataset.pulling = 'true';
    }
    function tearMove(event) {
      if (event.pointerId !== tearPointer) return;
      const dx = Math.abs(event.clientX - tearStartX);
      if (dx >= 6) tearMoved = true;
      setTear(dx / tearDistance);
    }
    function tearUp(event) {
      if (event.pointerId !== tearPointer) return;
      tearPointer = null;
      delete pack.dataset.pulling;
      if (tearProgress >= 0.55 || !tearMoved) open();
      else setTear(0);
    }
    function tearCancel(event) {
      if (event.pointerId !== tearPointer) return;
      tearPointer = null;
      delete pack.dataset.pulling;
      setTear(0);
    }

    booster.addEventListener('pointerdown', tearDown, options);
    booster.addEventListener('pointermove', tearMove, options);
    booster.addEventListener('pointerup', tearUp, options);
    booster.addEventListener('pointercancel', tearCancel, options);
    booster.addEventListener('lostpointercapture', tearCancel, options);
    tearZone.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        open();
      }
    }, options);

    // ── pokemon-cards-css 3D 倾角与全息光泽 ──
    booster.addEventListener('pointermove', (event) => {
      if (pack.dataset.phase === 'ready') applyTilt(booster, event.clientX, event.clientY, 5, 7);
    }, options);
    booster.addEventListener('pointerleave', () => clearTilt(booster), options);

    slotsEl.addEventListener('pointermove', (event) => {
      const slot = event.target.closest('.frontier-pack-slot');
      if (slot) applyTilt(slot, event.clientX, event.clientY, 7, 9);
    }, options);
    slotsEl.addEventListener('pointerout', (event) => {
      const slot = event.target.closest('.frontier-pack-slot');
      if (slot && !slot.contains(event.relatedTarget)) clearTilt(slot);
    }, options);

    focusEl.addEventListener('pointermove', (event) => {
      applyTilt(focusEl, event.clientX, event.clientY, 8, 10);
    }, options);
    focusEl.addEventListener('pointerleave', () => clearTilt(focusEl), options);

    // ── 翻牌与检视交互 ──
    slotsEl.addEventListener('click', (event) => {
      const slot = event.target.closest('.frontier-pack-slot');
      if (slot) flipCard(Number(slot.dataset.index));
    }, options);
    slotsEl.addEventListener('pointerdown', (event) => {
      swipePointer = event.pointerId;
    }, options);
    slotsEl.addEventListener('pointermove', (event) => {
      if (event.pointerId !== swipePointer) return;
      const el = doc.elementFromPoint(event.clientX, event.clientY);
      const slot = el?.closest?.('.frontier-pack-slot');
      if (slot && slot.dataset.flipped === 'false') flipCard(Number(slot.dataset.index));
    }, options);
    slotsEl.addEventListener('pointerup', () => { swipePointer = null; }, options);
    slotsEl.addEventListener('pointercancel', () => { swipePointer = null; }, options);

    dockEl.addEventListener('click', (event) => {
      const tab = event.target.closest('.frontier-pack-dock-tab');
      if (tab) enterInspect(Number(tab.dataset.index));
    }, options);

    takeBtn.addEventListener('click', () => commitPick(focusedIndex), options);
    ringTakeBtn.addEventListener('click', () => commitPick(focusedIndex), options);

    motion.addEventListener('change', () => { if (motion.matches) enterDealt(true); }, options);
    dialog?.addEventListener('close', () => { if (!dialog.open) destroy(); }, options);

    if (motion.matches) enterDealt(true);
    else tearZone.focus({ preventScroll: true });
    return { destroy };
  }

  window.FrontierPack = Object.freeze({ mount });
})();
