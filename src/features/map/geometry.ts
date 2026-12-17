// Plain polygon geometry on [lon, lat] rings, shared by the view and the Leaflet chunk (which must not
// import buildings.json a second time).

export type LonLat = [number, number];

/** Whether a point lies inside a ring (even-odd rule). */
export function inside([x, y]: LonLat, ring: LonLat[]): boolean {
  let c = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c;
  }
  return c;
}

/**
 * Where a building's letter goes: the area centroid, or for a U- or L-shaped footprint whose centroid
 * falls outside it, the middle of the widest stretch of the footprint on the centroid's latitude.
 */
export function labelPoint(ring: LonLat[]): LonLat {
  // Relative to the first vertex: on absolute degrees the cross products of a room a few metres wide cancel out
  // in floating point and put its centroid far away.
  const [x0, y0] = ring[0];
  const local = ring.map(([x, y]): LonLat => [x - x0, y - y0]);
  const [x, y] = localLabelPoint(local);
  return [x + x0, y + y0];
}

function localLabelPoint(ring: LonLat[]): LonLat {
  let a = 0;
  let cx = 0;
  let cy = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const cross = ring[j][0] * ring[i][1] - ring[i][0] * ring[j][1];
    a += cross;
    cx += (ring[j][0] + ring[i][0]) * cross;
    cy += (ring[j][1] + ring[i][1]) * cross;
  }
  const c: LonLat = [cx / (3 * a), cy / (3 * a)];
  if (inside(c, ring)) return c;
  const xs: number[] = [];
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [[xi, yi], [xj, yj]] = [ring[i], ring[j]];
    if (yi > c[1] !== yj > c[1]) xs.push(xi + ((c[1] - yi) * (xj - xi)) / (yj - yi));
  }
  xs.sort((p, q) => p - q);
  let best: LonLat = c;
  let width = -1;
  for (let i = 0; i + 1 < xs.length; i += 2) {
    if (xs[i + 1] - xs[i] > width) {
      width = xs[i + 1] - xs[i];
      best = [(xs[i] + xs[i + 1]) / 2, c[1]];
    }
  }
  return best;
}
