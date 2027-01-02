(() => {
  'use strict';

  const dragDistance = 7;
  const control = '[data-map-control]';
  const gap = ([a, b]) => Math.max(1, Math.hypot(a.x - b.x, a.y - b.y));
  const center = ([a, b]) => b ? { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 } : a;
  const bearing = ([a, b]) => b ? Math.atan2(b.y - a.y, b.x - a.x) : 0;

  function worldAt(camera, rect, point) {
    return {
      x: camera.x + (point.x - rect.left) / rect.width * camera.width,
      y: camera.y + (point.y - rect.top) / rect.height * camera.height,
    };
  }

  function bind({ scene, board, getCamera, updateCamera, updateOrbit, getView3D, getAnchor3D, updateView3D, onPlace,
    getPlacing = () => false, panOutsideBoard = () => false }) {
    const document = board.ownerDocument;
    const pointers = new Map();
    let origin;
    let moved = false;
    let placing = false;
    let suppressUntil = -Infinity;

    function rebase() {
      const points = [...pointers.values()];
      const midpoint = center(points);
      const v = getView3D?.();
      const view3D = v ? { ...v, pan: v.pan ? { x: v.pan.x || 0, z: v.pan.z || 0 } : { x: 0, z: 0 } } : null;
      origin = {
        camera: { ...getCamera() }, view3D, rect: board.getBoundingClientRect(),
        center: midpoint, gap: points.length === 2 ? gap(points) : 1, bearing: bearing(points),
        anchor: points.length === 2 && view3D ? getAnchor3D?.(midpoint) : null,
      };
    }

    function capture(id) {
      try {
        board.setPointerCapture?.(id);
      } catch {
        // A pointer may have already ended when a drag is recognized at release.
      }
    }

    function startDrag() {
      moved = true;
      if (!placing) scene.classList.add('map-dragging');
      for (const id of pointers.keys()) capture(id);
    }

    function down(event) {
      if (!pointers.size) suppressUntil = -Infinity;
      if ((event.button !== 0 && event.button !== 2) || event.target.closest?.(control)) return;
      if (!pointers.size && event.pointerType === 'touch' && event.isPrimary === false) return;
      if (pointers.size && (pointers.size !== 1 || event.pointerType !== 'touch'
        || [...pointers.values()][0].type !== 'touch')) return;
      pointers.set(event.pointerId, {
        x: event.clientX, y: event.clientY, type: event.pointerType,
        panning: event.button === 2 || Boolean(event.shiftKey),
        reserved: Boolean(event.target.closest?.('[data-drag-node]')),
      });
      if (pointers.size === 1) {
        placing = getPlacing();
        moved = false;
      } else startDrag();
      rebase();
    }

    function downOutsideBoard(event) {
      if (panOutsideBoard() && !board.contains(event.target)) down(event);
    }

    function move(event) {
      const point = pointers.get(event.pointerId);
      if (!point || (point.x === event.clientX && point.y === event.clientY)) return;
      pointers.set(event.pointerId, { ...point, x: event.clientX, y: event.clientY });
      if (!moved && point.reserved && pointers.size === 1) return;
      const points = [...pointers.values()];
      const current = center(points);
      const { camera, rect } = origin;
      if (!moved) {
        if (Math.hypot(current.x - origin.center.x, current.y - origin.center.y) < dragDistance) return;
        startDrag();
      }
      if (event.type === 'pointermove' && event.cancelable) event.preventDefault();
      if (placing || !rect.width || !rect.height) return;

      if (origin.view3D) {
        const { angle, pitch, zoom } = origin.view3D;
        if (points.length === 1) {
          if (points[0].panning || event.shiftKey) {
            const dx = current.x - origin.center.x;
            const dy = current.y - origin.center.y;
            const z = zoom || 1;
            const basePan = origin.view3D.pan || { x: 0, z: 0 };
            updateView3D({
              pan: { x: basePan.x - (dx * 2.2) / z, z: basePan.z - (dy * 3.1) / z },
            });
          } else {
            updateView3D({
              angle: angle - (current.x - origin.center.x) * .010,
              pitch: Math.max(.35, Math.min(1.25, pitch + (current.y - origin.center.y) * .008)),
            });
          }
        } else {
          const turn = bearing(points) - origin.bearing;
          updateView3D({
            angle: angle - Math.atan2(Math.sin(turn), Math.cos(turn)),
            zoom: zoom * gap(points) / origin.gap,
          }, origin.anchor ? { anchor: origin.anchor, client: current } : undefined);
        }
        return;
      }

      if (updateOrbit && points.length === 1) {
        updateOrbit(camera.angle + (current.x - origin.center.x) * .012);
        return;
      }

      const scale = points.length === 2 ? origin.gap / gap(points) : 1;
      const width = camera.width * scale;
      const height = camera.height * scale;
      let anchor = worldAt(camera, rect, origin.center);
      let angle = camera.angle ?? 0;
      if (updateOrbit) {
        const turn = bearing(points) - origin.bearing;
        angle += Math.atan2(Math.sin(turn), Math.cos(turn));
        const projection = document.defaultView.IslandOrbit;
        anchor = projection.project(projection.unproject(anchor, camera.angle), angle);
      }
      updateCamera({
        x: anchor.x - (current.x - rect.left) / rect.width * width,
        y: anchor.y - (current.y - rect.top) / rect.height * height,
        width, height, ...(updateOrbit ? { angle } : {}),
      });
    }

    function finish(event) {
      if (!pointers.has(event.pointerId)) return;
      if (event.type === 'pointerup') move(event);
      pointers.delete(event.pointerId);
      if (moved || event.type === 'pointercancel') suppressUntil = event.timeStamp + 500;
      if (pointers.size) rebase();
      else scene.classList.remove('map-dragging');
    }

    function reset() {
      for (const id of pointers.keys()) {
        if (board.hasPointerCapture?.(id)) board.releasePointerCapture(id);
      }
      pointers.clear();
      scene.classList.remove('map-dragging');
    }

    function click(event) {
      const target = event.target;
      if ((!event.detail && !event.pointerType) || target.closest?.(control)) return;
      if ((pointers.size && moved) || event.timeStamp <= suppressUntil) {
        event.preventDefault();
        event.stopPropagation();
        return;
      }
      if (!onPlace || !getPlacing() || target.closest?.('button, [data-action]')) return;
      const rect = board.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      event.stopPropagation();
      onPlace(worldAt(getCamera(), rect, { x: event.clientX, y: event.clientY }));
    }

    board.addEventListener('pointerdown', down);
    scene.addEventListener?.('pointerdown', downOutsideBoard);
    board.addEventListener('click', click, true);
    document.addEventListener('pointermove', move, true);
    document.addEventListener('pointerup', finish, true);
    document.addEventListener('pointercancel', finish, true);
    document.defaultView?.addEventListener('blur', reset);
    return () => {
      board.removeEventListener('pointerdown', down);
      scene.removeEventListener?.('pointerdown', downOutsideBoard);
      board.removeEventListener('click', click, true);
      document.removeEventListener('pointermove', move, true);
      document.removeEventListener('pointerup', finish, true);
      document.removeEventListener('pointercancel', finish, true);
      document.defaultView?.removeEventListener('blur', reset);
      reset();
    };
  }

  const MapInput = { bind };
  if (typeof module !== 'undefined' && module.exports) module.exports = MapInput;
  if (typeof window !== 'undefined') window.MapInput = MapInput;
})();
