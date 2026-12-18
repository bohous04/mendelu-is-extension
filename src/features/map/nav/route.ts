// Routes between rooms and building entrances: one A* over the indoor graphs of the buildings involved and the
// outdoor network between them. Ids: each building's cells, then the outdoor nodes, then "anchors" (where a
// building's door meets the outdoor network).
import type { IndoorFloor } from '../indoor/types';
import type { LonLat } from '../geometry';
import { astar } from './astar';
import { dist, toLonLat, toXY, type XY } from './geo';
import { SPEED, cellPoint, clearLine, indoorEdges, locate, type BuildingGraph, type Exit, type LinkKind } from './indoor';
import { anchor, type Anchor, type Outdoor } from './outdoor';

export type Endpoint = { kind: 'room'; building: string; code: string } | { kind: 'entrance'; building: string };

export type RouteLeg =
  | { kind: 'indoor'; building: string; floor: IndoorFloor; points: LonLat[] }
  | { kind: 'floor'; building: string; via: LinkKind; from: IndoorFloor; to: IndoorFloor }
  /** approx: some of it is a straight line the network does not have (drawn dashed). */
  | { kind: 'outdoor'; points: LonLat[]; approx: boolean; from: string; to: string };

export type Route = {
  legs: RouteLeg[];
  metres: number;
  seconds: number;
  /** Buildings where the route starts or ends at a guessed room door (their plan has none there). */
  guessedDoors: string[];
  /** The target is a room the routing cannot reach inside its building: the route ends at the building. */
  toBuildingOnly: boolean;
  /** Where the room the route ends at lies, for "je vlevo/vpravo". */
  target?: XY;
  /** Asked for without stairs: an approximate (straight) outdoor leg may still have steps the map does not know. */
  noStairs: boolean;
};

export class RouteError extends Error {}

/** A door to the outside farther than this from the outdoor network is joined to it by a straight line (dashed). */
const APPROX_GAP = 25;

export type RouteContext = {
  /** Indoor graphs of the buildings the endpoints are in, where a plan exists. */
  graphs: Map<string, BuildingGraph>;
  outdoor: Outdoor;
  /** A building's footprint in metres, for buildings without a plan. */
  footprint: (code: string) => XY[] | undefined;
};

/** approx: the door is farther from the network than APPROX_GAP, so the line between them is a guess. */
type Door = { building: string; exit?: Exit; at: XY; anchor: Anchor; approx: boolean };

export function findRoute(from: Endpoint, to: Endpoint, ctx: RouteContext, noStairs = false): Route {
  if (from.kind === to.kind && from.building === to.building && (from.kind === 'entrance' || (to.kind === 'room' && from.code === to.code)))
    throw new RouteError('Start a cíl jsou stejné.');
  const graphs = [...ctx.graphs.values()];
  const base = new Map<BuildingGraph, number>();
  let size = 0;
  for (const g of graphs) {
    base.set(g, size);
    size += g.size;
  }
  const o = ctx.outdoor;
  const OUT = size;
  const ANCH = OUT + o.points.length;

  // Every door to the outside of the buildings involved, joined to the outdoor network.
  const doors: Door[] = [];
  const doorsOf = (code: string): Door[] => {
    const own = doors.filter((d) => d.building === code);
    if (own.length) return own;
    const g = ctx.graphs.get(code);
    const add = (at: XY, exit?: Exit) => {
      const a = anchor(o, at, noStairs);
      if (a) doors.push({ building: code, exit, at, anchor: a, approx: a.gap > APPROX_GAP });
    };
    if (g) for (const e of g.exits) add(e.at, e);
    else {
      const osm = o.entrances.filter((e) => e.building === code);
      for (const e of osm) add(e.at);
      if (!osm.length) {
        // No known door: the point of the footprint nearest the network.
        const ring = ctx.footprint(code);
        if (!ring) throw new RouteError(`Budovu ${code} mapa neumí umístit.`);
        let best: XY | undefined;
        let bestGap = Infinity;
        for (const p of ring) {
          const a = anchor(o, p, noStairs);
          if (a && a.gap < bestGap) {
            bestGap = a.gap;
            best = p;
          }
        }
        if (best) add(best);
      }
    }
    return doors.filter((d) => d.building === code);
  };
  const codes = [...new Set([from.building, to.building, ...graphs.map((g) => g.code)])];
  for (const c of codes) doorsOf(c);
  const doorOfCell = new Map<number, Door[]>();
  for (const d of doors) {
    if (!d.exit) continue;
    const g = ctx.graphs.get(d.building)!;
    const id = base.get(g)! + d.exit.cell;
    doorOfCell.set(id, [...(doorOfCell.get(id) ?? []), d]);
  }
  const anchorsAt = new Map<number, { k: number; cost: number }[]>();
  doors.forEach((d, k) => {
    for (const [n, m] of [
      [d.anchor.a, d.anchor.toA],
      [d.anchor.b, d.anchor.toB],
    ])
      anchorsAt.set(n, [...(anchorsAt.get(n) ?? []), { k, cost: m / SPEED }]);
  });

  const graphOf = (id: number): BuildingGraph | undefined => {
    for (let i = graphs.length - 1; i >= 0; i--) if (id >= base.get(graphs[i])! && id < base.get(graphs[i])! + graphs[i].size) return graphs[i];
    return undefined;
  };
  const pos = (id: number): XY => {
    if (id >= ANCH) return doors[id - ANCH].anchor.at;
    if (id >= OUT) return o.points[id - OUT];
    const g = graphOf(id)!;
    return cellPoint(g, id - base.get(g)!);
  };

  // Endpoints.
  const guessedDoors: string[] = [];
  let toBuildingOnly = false;
  let target: XY | undefined;
  const ends = (e: Endpoint, isTarget: boolean): Map<number, number> => {
    const g = ctx.graphs.get(e.building);
    const out = new Map<number, number>();
    if (e.kind === 'room' && g) {
      const entries = g.entries.get(e.code);
      if (entries?.length) {
        for (const en of entries) out.set(base.get(g)! + en.cell, 0);
        if (entries.every((en) => en.approx) && !guessedDoors.includes(e.building)) guessedDoors.push(e.building);
        if (isTarget) target = g.rooms.get(e.code)?.at;
        return out;
      }
    }
    if (e.kind === 'room') {
      if (!isTarget) throw new RouteError(`Místnost ${e.code} v plánu budovy chybí, vyber jako start vchod budovy.`);
      toBuildingOnly = true;
    }
    // A building: its doors from inside when the route stays in that building (it has a plan), else from outside.
    const inside = from.building === to.building;
    for (const d of doorsOf(e.building)) {
      if (d.exit && g && inside) out.set(base.get(g)! + d.exit.cell, 0);
      else out.set(ANCH + doors.indexOf(d), 0);
    }
    if (!out.size) throw new RouteError(`Budova ${e.building} nemá v mapě žádný vchod.`);
    return out;
  };
  const starts = ends(from, false);
  const goals = ends(to, true);
  const goalPts = [...goals.keys()].map(pos);
  const heuristic = (id: number) => {
    const p = pos(id);
    let best = Infinity;
    for (const q of goalPts) best = Math.min(best, dist(p, q));
    return best / SPEED;
  };

  const run = (direct: boolean) =>
    astar(
      starts,
      goals,
      (id, edge) => {
        if (id >= ANCH) {
          const k = id - ANCH;
          const d = doors[k];
          edge(OUT + d.anchor.a, d.anchor.toA / SPEED);
          edge(OUT + d.anchor.b, d.anchor.toB / SPEED);
          if (d.exit) {
            const g = ctx.graphs.get(d.building)!;
            edge(base.get(g)! + d.exit.cell, (dist(cellPoint(g, d.exit.cell), d.at) + d.anchor.gap) / SPEED);
          }
          // No network path between two buildings: a straight line from door to door, shown as approximate.
          if (direct) doors.forEach((other, j) => other.building !== d.building && edge(ANCH + j, dist(d.anchor.at, other.anchor.at) / SPEED));
          return;
        }
        if (id >= OUT) {
          const n = id - OUT;
          for (const [m, len, steps] of o.adj[n]) if (!(noStairs && steps)) edge(OUT + m, len / SPEED);
          for (const { k, cost } of anchorsAt.get(n) ?? []) edge(ANCH + k, cost);
          return;
        }
        const g = graphOf(id)!;
        const b = base.get(g)!;
        indoorEdges(g, id - b, noStairs, (to, s) => edge(b + to, s));
        for (const d of doorOfCell.get(id) ?? []) edge(ANCH + doors.indexOf(d), (dist(pos(id), d.at) + d.anchor.gap) / SPEED);
      },
      heuristic,
    );
  const found = run(false) ?? run(true);
  if (!found) {
    // The room is in the plan but no walkable path reaches its door (study rooms behind other rooms, rooms without
    // an entrance in the plan): lead to its building instead, which the steps say, as for a room the plan lacks.
    // Without stairs the reason may be the stairs, so that keeps its own message.
    if (to.kind === 'room' && !toBuildingOnly && !noStairs) {
      // Already in (or at) that building: leading out of the door would be wrong, so say the path is unknown.
      if (from.building === to.building) throw new RouteError(`Cestu k ${to.code} mapa uvnitř budovy nezná.`);
      return { ...findRoute(from, { kind: 'entrance', building: to.building }, ctx, noStairs), toBuildingOnly: true, target: undefined };
    }
    throw new RouteError(noStairs ? 'Bez schodů se tam mapa cestu nenašla.' : 'Mapa cestu nenašla.');
  }

  // Path → legs.
  const legs: RouteLeg[] = [];
  let metres = 0;
  let pts: XY[] = [];
  let cur: { kind: 'indoor'; g: BuildingGraph; fi: number } | { kind: 'outdoor'; approx: boolean; from: string } | undefined;
  const flush = (next?: string) => {
    if (!cur || pts.length === 0) return;
    if (cur.kind === 'indoor') {
      const smooth = pull(cur.g, cur.fi, pts);
      metres += length(smooth);
      legs.push({ kind: 'indoor', building: cur.g.code, floor: cur.g.floors[cur.fi].floor, points: smooth.map(toLonLat) });
    } else {
      metres += length(pts);
      legs.push({ kind: 'outdoor', points: pts.map(toLonLat), approx: cur.approx, from: cur.from, to: next ?? '' });
    }
    pts = [];
  };
  const path = found.path;
  for (let i = 0; i < path.length; i++) {
    const id = path[i];
    if (id < OUT) {
      const g = graphOf(id)!;
      const { fi } = locate(g, id - base.get(g)!);
      if (cur?.kind === 'indoor' && cur.g === g && cur.fi !== fi) {
        const prevFloor = cur.g.floors[cur.fi].floor;
        const link = g.linksAt.get(path[i - 1] - base.get(g)!)?.find((l) => l.a === id - base.get(g)! || l.b === id - base.get(g)!);
        // Cells on two floors are adjacent in the path only through a link (indoorEdges): anything else is a bug.
        if (!link) throw new Error(`přechod mezi patry bez schodiště nebo výtahu v budově ${g.code}`);
        flush();
        legs.push({ kind: 'floor', building: g.code, via: link.kind, from: prevFloor, to: g.floors[fi].floor });
        cur = { kind: 'indoor', g, fi };
      } else if (cur?.kind !== 'indoor' || cur.g !== g) {
        if (cur?.kind === 'outdoor') {
          const prev = path[i - 1];
          const d = prev >= ANCH ? doors[prev - ANCH] : undefined;
          if (d) pts.push(d.at);
          flush(g.code);
        }
        cur = { kind: 'indoor', g, fi };
      }
      pts.push(pos(id));
    } else {
      if (cur?.kind !== 'outdoor') {
        const fromCode = cur?.kind === 'indoor' ? cur.g.code : id >= ANCH ? doors[id - ANCH].building : '';
        if (cur?.kind === 'indoor') {
          const d = id >= ANCH ? doors[id - ANCH] : undefined;
          if (d) pts.push(d.at);
          flush();
        }
        cur = { kind: 'outdoor', approx: false, from: fromCode };
      }
      if (id >= ANCH) {
        const d = doors[id - ANCH];
        if (d.approx) cur.approx = true;
        const prev = path[i - 1];
        if (prev !== undefined && prev >= ANCH && doors[prev - ANCH].building !== d.building) cur.approx = true;
      }
      pts.push(pos(id));
    }
  }
  if (cur?.kind === 'outdoor') {
    const last = path.at(-1)!;
    if (last >= ANCH) pts.push(doors[last - ANCH].at);
    flush(to.building);
  } else flush();

  return { legs: mergeFloors(legs), metres, seconds: Math.round(found.cost), guessedDoors, toBuildingOnly, target, noStairs };
}

/** Going up several floors passes each one on a stair landing: one floor change from the first to the last. */
function mergeFloors(legs: RouteLeg[]): RouteLeg[] {
  const out: RouteLeg[] = [];
  for (const leg of legs) {
    const a = out.at(-2);
    const mid = out.at(-1);
    if (leg.kind === 'floor' && a?.kind === 'floor' && mid?.kind === 'indoor' && a.via === leg.via && a.building === leg.building && length(mid.points.map(toXY)) < 4) {
      out.pop();
      out[out.length - 1] = { ...a, to: leg.to };
    } else out.push(leg);
  }
  return out;
}

function length(p: XY[]): number {
  let s = 0;
  for (let i = 1; i < p.length; i++) s += dist(p[i - 1], p[i]);
  return s;
}

/** String pulling: from each kept point, the farthest later point it sees in a straight line on the floor. */
function pull(g: BuildingGraph, fi: number, p: XY[]): XY[] {
  if (p.length <= 2) return p;
  const grid = g.floors[fi];
  const out: XY[] = [p[0]];
  let i = 0;
  while (i < p.length - 1) {
    let j = i + 1;
    // Visibility along a corridor path is nearly monotone: stop looking a while after the last point seen.
    for (let k = i + 2; k < p.length && k - j <= 24; k++) if (clearLine(grid, p[i], p[k])) j = k;
    out.push(p[j]);
    i = j;
  }
  return out;
}
