// Outline simplification for scripts/mm-indoor.mjs, apart so test/map/indoor.test.ts can import it.

/** Douglas-Peucker on an open polyline of [x, y] metres. */
export function dp(pts, tol) {
  if (pts.length < 3) return pts;
  const [a, b] = [pts[0], pts.at(-1)];
  const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
  const len = Math.hypot(dx, dy);
  let far = 0;
  let at = 0;
  for (let i = 1; i < pts.length - 1; i++) {
    const [px, py] = [pts[i][0] - a[0], pts[i][1] - a[1]];
    const d = len === 0 ? Math.hypot(px, py) : Math.abs(px * dy - py * dx) / len;
    if (d > far) [far, at] = [d, i];
  }
  if (far <= tol) return [a, b];
  return [...dp(pts.slice(0, at + 1), tol).slice(0, -1), ...dp(pts.slice(at), tol)];
}

/** Simplifies a ring (open, last point not repeated): split at the point farthest from the first, then each half. */
export function simplifyRing(ring, tol) {
  if (ring.length <= 3) return ring;
  let far = 0;
  let at = 0;
  for (let i = 1; i < ring.length; i++) {
    const d = Math.hypot(ring[i][0] - ring[0][0], ring[i][1] - ring[0][1]);
    if (d > far) [far, at] = [d, i];
  }
  const one = dp(ring.slice(0, at + 1), tol);
  const two = dp([...ring.slice(at), ring[0]], tol);
  return [...one.slice(0, -1), ...two.slice(0, -1)];
}
