(() => {
  'use strict';

  const threshold = 9;
  const point = ({ clientX, clientY }) => ({ x: clientX, y: clientY });

  function bind({ board, hand, climate, nodeHoldMs = 0, onStart, onMove, onDrop, onCancel }) {
    const document = board.ownerDocument;
    const browser = document.defaultView;
    let gesture = null;
    let suppress = null;
    const handScrolls = () => hand.scrollWidth > hand.clientWidth + 1;
    const syncHandTouch = () => hand.classList.toggle('is-no-scroll', !handScrolls());

    function sourceAt(target) {
      const card = target.closest?.('[data-drag-card]');
      if (card && hand.contains(card)) {
        const value = card.dataset.dragCard;
        const index = Number(value);
        if (/^\d+$/.test(value) && Number.isSafeInteger(index)) {
          const grip = target.closest?.('[data-card-grip]');
          const scrolls = handScrolls() && !card.contains(grip ?? null);
          return { source: { kind: 'card', index }, capture: hand, scrolls };
        }
      }
      const node = target.closest?.('[data-drag-node]');
      const uid = node?.dataset.dragNode;
      if (!uid) return null;
      const capture = board.contains(node) ? board : climate?.contains(node) ? climate : null;
      return capture ? { source: { kind: 'node', uid }, capture } : null;
    }

    function blockClick({ id, latest }, event, waiting = false) {
      suppress = { id, ...latest, until: event.timeStamp + 500, waiting };
    }

    function cancel(event, blockPending = false) {
      if (!gesture) return;
      const current = gesture;
      gesture = null;
      clearTimeout(current.holdTimer);
      if (blockPending || current.phase !== 'pending') blockClick(current, event, event.type !== 'pointercancel');
      if (current.phase !== 'active') return;
      try {
        if (current.capture.hasPointerCapture?.(current.id)) current.capture.releasePointerCapture(current.id);
      } catch {
        // The browser may have released an interrupted pointer already.
      }
      onCancel();
    }

    function down(event) {
      if (gesture) {
        if (event.pointerType === 'touch' && event.pointerId !== gesture.id) cancel(event, true);
        return;
      }
      if (event.button !== 0 || event.isPrimary === false) return;
      suppress = null;
      const found = sourceAt(event.target);
      if (!found) return;
      const start = point(event);
      const hold = found.source.kind === 'node' && nodeHoldMs > 0;
      const current = { ...found, id: event.pointerId, type: event.pointerType, start, latest: start, phase: 'pending', hold };
      gesture = current;
      if (hold) {
        current.holdTimer = setTimeout(() => {
          if (gesture === current && current.phase === 'pending' && activate(current)) onMove(current.latest);
        }, nodeHoldMs);
      }
    }

    function activate(current) {
      if (onStart(current.source, current.start) === false) {
        current.phase = 'ignored';
        return false;
      }
      current.phase = 'active';
      // Capturing the container survives replacement of the original card or object.
      try {
        current.capture.setPointerCapture?.(current.id);
      } catch {
        // Document listeners still handle the gesture if a browser refuses capture.
      }
      return true;
    }

    function move(event) {
      const current = gesture;
      if (!current || event.pointerId !== current.id) return;
      current.latest = point(event);
      if (current.phase === 'pending') {
        const dx = Math.abs(current.latest.x - current.start.x);
        const dy = Math.abs(current.latest.y - current.start.y);
        if (current.hold) {
          if (Math.hypot(dx, dy) >= threshold) {
            clearTimeout(current.holdTimer);
            current.phase = 'ignored';
          }
          return;
        }
        if (current.scrolls && current.type === 'touch') {
          if (dx >= threshold && dx >= dy) {
            current.phase = 'ignored';
            return;
          }
          if (dy < threshold || dy < dx * 1.15) return;
        } else if (Math.hypot(dx, dy) < threshold) return;

        if (!activate(current)) return;
      }
      if (current.phase !== 'active') return;
      if (event.cancelable) event.preventDefault();
      onMove(current.latest);
    }

    function finish(event) {
      if (!gesture || event.pointerId !== gesture.id) {
        if (suppress?.waiting && suppress.id === event.pointerId) blockClick({ id: event.pointerId, latest: point(event) }, event);
        return;
      }
      const current = gesture;
      if (event.type === 'pointercancel') {
        cancel(event, true);
        return;
      }
      if (current.phase === 'pending') move(event);
      current.latest = point(event);
      gesture = null;
      clearTimeout(current.holdTimer);
      const displacement = Math.hypot(current.latest.x - current.start.x, current.latest.y - current.start.y);
      if (current.phase !== 'pending' || displacement >= threshold) blockClick(current, event);
      if (current.phase === 'active') {
        if (current.hold && displacement < threshold) onCancel();
        else onDrop(current.latest);
      }
    }

    function click(event) {
      if (!suppress || (!event.detail && !event.pointerType)) return;
      if (!suppress.waiting && event.timeStamp > suppress.until) {
        suppress = null;
        return;
      }
      const nearby = Math.hypot(event.clientX - suppress.x, event.clientY - suppress.y) <= 25;
      if (event.pointerId !== suppress.id && !nearby) return;
      suppress = null;
      event.preventDefault();
      event.stopPropagation();
    }

    function lostCapture(event) {
      if (gesture?.phase === 'active' && gesture.id === event.pointerId && gesture.capture === event.target) cancel(event);
    }

    function keydown(event) {
      if (event.key !== 'Escape' || gesture?.phase !== 'active') return;
      event.preventDefault();
      event.stopPropagation();
      cancel(event);
    }

    function preventNativeDrag(event) {
      if (sourceAt(event.target)) event.preventDefault();
    }

    function preventTouchMenu(event) {
      if (gesture?.type === 'touch' && (gesture.phase === 'active' || sourceAt(event.target))) event.preventDefault();
    }

    function visibility(event) {
      if (document.hidden) cancel(event);
    }

    const listeners = {
      pointerdown: down, pointermove: move, pointerup: finish, pointercancel: finish,
      lostpointercapture: lostCapture, click, keydown, dragstart: preventNativeDrag, contextmenu: preventTouchMenu,
      visibilitychange: visibility,
    };
    for (const [type, listener] of Object.entries(listeners)) document.addEventListener(type, listener, true);
    browser?.addEventListener('blur', cancel);
    syncHandTouch();
    const resizeObserver = browser?.ResizeObserver && new browser.ResizeObserver(syncHandTouch);
    const contentObserver = browser?.MutationObserver && new browser.MutationObserver(syncHandTouch);
    resizeObserver?.observe(hand);
    contentObserver?.observe(hand, { childList: true });
    return () => {
      for (const [type, listener] of Object.entries(listeners)) document.removeEventListener(type, listener, true);
      browser?.removeEventListener('blur', cancel);
      resizeObserver?.disconnect();
      contentObserver?.disconnect();
      cancel({ timeStamp: 0 });
    };
  }

  const PlacementInput = { bind };
  if (typeof window !== 'undefined') window.PlacementInput = PlacementInput;
  if (typeof module !== 'undefined' && module.exports) module.exports = PlacementInput;
})();
