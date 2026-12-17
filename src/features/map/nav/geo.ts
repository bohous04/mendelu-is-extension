// Local metric coordinates for routing: metres east (x) and north (y) of a fixed point on the campus. Over the
// ~1 km of the campus the error of this flat projection is far below a step.
import type { LonLat } from '../geometry';

export type XY = [number, number];

const LON0 = 16.614;
const LAT0 = 49.21;
const KX = 111320 * Math.cos((LAT0 * Math.PI) / 180);
const KY = 110574;

export const toXY = ([lon, lat]: LonLat): XY => [(lon - LON0) * KX, (lat - LAT0) * KY];
export const toLonLat = ([x, y]: XY): LonLat => [x / KX + LON0, y / KY + LAT0];

export const dist = (a: XY, b: XY) => Math.hypot(a[0] - b[0], a[1] - b[1]);

/** Distance from p to the segment a-b. */
export function distToSegment(p: XY, a: XY, b: XY): number {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const len = dx * dx + dy * dy;
  const t = len === 0 ? 0 : Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / len));
  return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy);
}

/** Distance from p to the outline of an open ring (closed implicitly); a 1-point ring is a point, 2 points a line. */
export function distToRing(p: XY, ring: XY[]): number {
  if (ring.length === 1) return dist(p, ring[0]);
  let best = Infinity;
  const n = ring.length === 2 ? 1 : ring.length;
  for (let i = 0; i < n; i++) best = Math.min(best, distToSegment(p, ring[i], ring[(i + 1) % ring.length]));
  return best;
}

export function insideRing([x, y]: XY, ring: XY[]): boolean {
  let c = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c;
  }
  return c;
}

/** The mean of a ring's points: good enough for the small, mostly convex shapes of doors, stairs and rooms. */
export function centre(ring: XY[]): XY {
  let x = 0;
  let y = 0;
  for (const p of ring) {
    x += p[0];
    y += p[1];
  }
  return [x / ring.length, y / ring.length];
}
