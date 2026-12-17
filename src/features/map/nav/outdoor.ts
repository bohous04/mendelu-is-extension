// The outdoor walking network (paths.json, from OpenStreetMap) as an adjacency list in metres.
import paths from './paths.json';
import { dist, toXY, type XY } from './geo';

export type Outdoor = {
  points: XY[];
  /** node → [neighbour, metres, steps] */
  adj: [number, number, boolean][][];
  /** OSM entrances: IS building code and position. */
  entrances: { building: string; at: XY }[];
};

let cached: Outdoor | undefined;

export function outdoor(): Outdoor {
  if (cached) return cached;
  const points = paths.nodes.map((p) => toXY(p as [number, number]));
  const adj: Outdoor['adj'] = points.map(() => []);
  for (const [a, b, steps] of paths.edges) {
    const d = dist(points[a], points[b]);
    adj[a].push([b, d, steps === 1]);
    adj[b].push([a, d, steps === 1]);
  }
  cached = { points, adj, entrances: paths.entrances.map((e) => ({ building: e.building, at: toXY(e.at as [number, number]) })) };
  return cached;
}

/** Where p meets the network: the nearest point on an edge, the edge's ends and the distances to them. */
export type Anchor = { at: XY; a: number; b: number; toA: number; toB: number; gap: number };

export function anchor(o: Outdoor, p: XY, noStairs: boolean): Anchor | undefined {
  let best: Anchor | undefined;
  for (let a = 0; a < o.adj.length; a++)
    for (const [b, len, steps] of o.adj[a]) {
      if (b < a || (noStairs && steps)) continue;
      const [ax, ay] = o.points[a];
      const [bx, by] = o.points[b];
      const dx = bx - ax;
      const dy = by - ay;
      const t = len === 0 ? 0 : Math.max(0, Math.min(1, ((p[0] - ax) * dx + (p[1] - ay) * dy) / (len * len)));
      const at: XY = [ax + t * dx, ay + t * dy];
      const gap = dist(at, p);
      if (!best || gap < best.gap) best = { at, a, b, toA: t * len, toB: (1 - t) * len, gap };
    }
  return best;
}
