(() => {
  'use strict';

  const center = Object.freeze({ x: 500, y: 295 });
  const groundScale = .56;

  function matrix(angle = 0) {
    const cosine = Math.cos(angle);
    const sine = Math.sin(angle);
    const a = cosine;
    const b = groundScale * sine;
    const c = -sine / groundScale;
    const d = cosine;
    return { a, b, c, d, e: center.x - a * center.x - c * center.y, f: center.y - b * center.x - d * center.y };
  }

  function project(point, angle = 0) {
    if (!angle) return point;
    const { a, b, c, d, e, f } = matrix(angle);
    return { x: a * point.x + c * point.y + e, y: b * point.x + d * point.y + f };
  }

  const unproject = (point, angle = 0) => project(point, -angle);

  function ellipse(patch, angle = 0) {
    if (!angle) return patch;
    const { a, b, c, d } = matrix(angle);
    return {
      ...project(patch, angle), rx: Math.hypot(a * patch.rx, c * patch.ry), ry: Math.hypot(b * patch.rx, d * patch.ry),
    };
  }

  function toClient(point, camera, rect) {
    const { x, y } = project(point, camera.angle);
    return { x: rect.left + (x - camera.x) * rect.width / camera.width, y: rect.top + (y - camera.y) * rect.height / camera.height };
  }

  function toWorld(point, camera, rect) {
    return unproject({
      x: camera.x + (point.x - rect.left) * camera.width / rect.width,
      y: camera.y + (point.y - rect.top) * camera.height / rect.height,
    }, camera.angle);
  }

  const IslandOrbit = { center, groundScale, matrix, project, unproject, ellipse, toClient, toWorld };
  if (typeof window !== 'undefined') window.IslandOrbit = IslandOrbit;
  if (typeof module !== 'undefined' && module.exports) module.exports = IslandOrbit;
})();
