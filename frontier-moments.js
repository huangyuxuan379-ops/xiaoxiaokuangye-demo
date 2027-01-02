(() => {
  'use strict';

  const tones = new Set(['start', 'success', 'warn']);
  const minimumMs = 1150;
  const visibleMs = 3300;
  const warningMs = 4200;

  function create(container) {
    const doc = container.ownerDocument;
    const panel = doc.createElement('div');
    panel.className = 'frontier-moment-panel';
    panel.setAttribute('aria-hidden', 'true');
    panel.hidden = true;
    const title = doc.createElement('p');
    title.className = 'frontier-moment-title';
    const detail = doc.createElement('p');
    detail.className = 'frontier-moment-detail';
    panel.append(title, detail);
    const status = doc.createElement('div');
    status.className = 'frontier-moment-status';
    status.setAttribute('role', 'status');
    status.setAttribute('aria-atomic', 'true');
    container.replaceChildren(panel, status);

    let current = null;
    let pending = null;
    let timer;
    let readableUntil = 0;

    function clear() {
      clearTimeout(timer);
      current = null;
      pending = null;
      panel.hidden = true;
      status.textContent = '';
      delete container.dataset.tone;
      delete container.dataset.active;
    }

    function present(message) {
      clearTimeout(timer);
      current = message;
      pending = null;
      readableUntil = performance.now() + minimumMs;
      container.dataset.tone = message.tone;
      container.dataset.active = '';
      title.textContent = message.title;
      detail.textContent = message.detail;
      detail.hidden = !message.detail;
      panel.hidden = false;
      status.textContent = message.detail ? `${message.title}。${message.detail}` : message.title;
      timer = setTimeout(clear, message.tone === 'warn' ? warningMs : visibleMs);
    }

    function show({ title = '', detail = '', tone = 'start' } = {}) {
      if (!title.trim()) return;
      const message = { title: title.trim(), detail: detail.trim(), tone: tones.has(tone) ? tone : 'start' };
      if (current && current.title === message.title && current.detail === message.detail && current.tone === message.tone) return;
      const delay = readableUntil - performance.now();
      if (current && delay > 0) {
        pending = message;
        clearTimeout(timer);
        timer = setTimeout(() => present(pending), delay);
      } else {
        present(message);
      }
    }

    return { show, clear };
  }

  window.FrontierMoments = Object.freeze({ create });
})();
