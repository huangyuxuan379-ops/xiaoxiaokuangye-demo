(() => {
  'use strict';

  function create(scene, project) {
    const doc = scene.ownerDocument;
    const overlay = doc.createElement('div');
    overlay.className = 'world-first-3d';
    overlay.hidden = true;

    const prompt = doc.createElement('p');
    prompt.className = 'world-first-3d-prompt';
    prompt.setAttribute('aria-live', 'polite');

    const leaders = doc.createElement('div');
    leaders.className = 'world-first-3d-leaders';
    leaders.setAttribute('role', 'group');
    leaders.setAttribute('aria-label', '选择岛上领队');

    const gestures = doc.createElement('p');
    gestures.className = 'world-first-3d-gestures';
    gestures.innerHTML = '横拖转岛 · 竖拖调俯仰 · <span class="world-first-3d-touch">双指缩放</span><span class="world-first-3d-wheel">滚轮缩放</span>';

    const reset = doc.createElement('button');
    reset.type = 'button';
    reset.className = 'world-first-3d-reset';
    reset.setAttribute('data-map-control', '');
    reset.setAttribute('aria-label', '视角归位');
    reset.innerHTML = '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M5 7a6 6 0 1 1-1 5m0-5V3m0 4h4"/></svg><span>归位</span>';
    reset.addEventListener('click', () => doc.getElementById('world-reset')?.click());
    overlay.append(prompt, leaders, gestures, reset);
    scene.append(overlay);

    const pins = new Map();

    function createPin(id) {
      const item = doc.createElement('div');
      item.className = 'world-first-3d-anchor';
      item.hidden = true;

      const leader = doc.createElement('button');
      leader.type = 'button';
      leader.className = 'world-first-3d-leader';
      leader.dataset.action = 'founder-choice';
      leader.dataset.clan = id;
      leader.setAttribute('data-map-control', '');
      leader.addEventListener('click', (event) => {
        if (event.detail === 0) {
          queueMicrotask(() => doc.querySelector('#hand .session-current-card')?.focus({ preventScroll: true }));
        }
      });

      const portrait = doc.createElement('span');
      portrait.className = 'world-first-3d-portrait';
      portrait.setAttribute('aria-hidden', 'true');
      const name = doc.createElement('b');
      const card = doc.createElement('small');
      leader.append(portrait, name, card);
      item.append(leader);
      leaders.append(item);
      return { item, leader, name, card, point: null, x: null, y: null, offset: null };
    }

    function frame() {
      if (overlay.hidden || leaders.hidden || scene.dataset.renderer !== 'three') return;
      const bounds = leaders.getBoundingClientRect();
      const padding = 34;
      const gap = Math.min(70, (bounds.width - 2 * padding) / Math.max(1, pins.size - 1));
      const visible = [];

      for (const pin of pins.values()) {
        const projection = project(pin.point);
        const x = projection?.x - bounds.left;
        const y = projection?.y - bounds.top;
        const onStage = projection?.visible !== false && x >= 0 && x <= bounds.width && y >= 0 && y <= bounds.height;
        if (pin.item.hidden === onStage) pin.item.hidden = !onStage;
        if (onStage) visible.push({ pin, x, y });
      }

      // Keep three touch targets separate even when viewed almost end-on.
      // Their ground rings remain at the actual projected positions.
      visible.sort((a, b) => a.x - b.x);
      let nextX = padding;
      for (const entry of visible) {
        entry.buttonX = Math.max(entry.x, nextX);
        nextX = entry.buttonX + gap;
      }
      nextX = bounds.width - padding;
      for (let index = visible.length - 1; index >= 0; index -= 1) {
        const { pin, x, y, buttonX } = visible[index];
        const safeX = Math.min(buttonX, nextX);
        nextX = safeX - gap;
        const offset = safeX - x;
        if (pin.x !== x || pin.y !== y) {
          pin.x = x;
          pin.y = y;
          pin.item.style.transform = `translate(${x}px, ${y}px)`;
        }
        if (pin.offset !== offset) {
          pin.offset = offset;
          pin.item.style.setProperty('--leader-offset', `${offset}px`);
          pin.item.style.setProperty('--leader-line-width', `${Math.abs(offset)}px`);
        }
      }
    }

    function sync({ clans = [], step, card, message } = {}) {
      const choosing = step === 'choose' && clans.length > 0;
      overlay.hidden = step === 'choose' && !choosing;
      overlay.dataset.step = step ?? '';
      if (step === 'place' && card) overlay.dataset.card = card;
      else delete overlay.dataset.card;
      leaders.hidden = prompt.hidden = gestures.hidden = !choosing;
      if (!choosing) return;

      const copy = message || '点一位领队，在岛上落营。';
      if (prompt.textContent !== copy) prompt.textContent = copy;
      const ids = new Set(clans.map(({ id }) => id));
      for (const [id, pin] of pins) {
        if (ids.has(id)) continue;
        pin.item.remove();
        pins.delete(id);
      }
      for (const { id, name, card, point } of clans) {
        const pin = pins.get(id) ?? createPin(id);
        pins.set(id, pin);
        pin.point = point;
        if (pin.name.textContent !== name || pin.card.textContent !== card) {
          pin.name.textContent = name;
          pin.card.textContent = card;
          pin.leader.setAttribute('aria-label', `与${name}落营，起手${card}`);
        }
      }
      frame();
    }

    return { sync, frame, destroy: () => overlay.remove() };
  }

  window.WorldFirst3D = Object.freeze({ create });
})();
