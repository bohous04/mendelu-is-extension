// A building's walking graph, derived at run time from its indoor plan (indoor/types.ts), so there is no second
// data file to keep in step with the plan. Each floor becomes a grid of 0.5 m cells: corridors (My MENDELU's
// floor, lobby and hall), staircases, elevators and ramps are walkable, and every door opens a small walkable
// disc, so a door joins a room to its corridor and two corridor pieces to each other. Rooms themselves are not
// walkable: a route ends at a room's door. Floors are joined where a staircase, an elevator or a ramp on one
// floor lies above one of the same kind on the next.
import type { IndoorFeature, IndoorFloor, IndoorPlan } from '../indoor/types';
import { centre, dist, distToRing, insideRing, toXY, type XY } from './geo';

export const CELL = 0.5;
/** Walking speed, m/s. */
export const SPEED = 1.3;
/** Seconds per floor. */
export const FLOOR_COST = { stairs: 15, elevator: 20, ramp: 8 };

/** A door opens a walkable disc this wide around it (it sits in a wall between two walkable cells). */
const DOOR_REACH = 0.6;
/** A door this close to a room's outline is one of the room's doors. */
const DOOR_TO_ROOM = 0.8;
/** A door this close to a corridor cell opens onto that corridor. */
const DOOR_TO_CORRIDOR = 1.2;
/** Without a door, a room opens onto corridor cells this close to its outline. */
const ROOM_TO_CORRIDOR = 1.0;
/** A staircase, an elevator or a ramp counts as joined to the corridor at the nearest walkable cell this close. */
const LINK_TO_WALK = 3;
/** How far apart the same staircase (elevator) may lie on two floors. */
const LINK_MATCH = { stairs: 6, elevator: 2.5, ramp: 6 };
/** A door this close to the building's footprint is an outside door (on a floor EXIT_LEVELS allows). */
const DOOR_TO_FOOTPRINT = 1.5;
/**
 * Floors (My MENDELU levels) besides the ground floor whose doors at the footprint may lead outside. A door
 * near the footprint on an upper floor is a balcony, a terrace or a door to a neighbouring wing, not a way out,
 * so only the ground floor counts unless a building is listed here. Each entry is a building on a slope whose
 * street-level entrances are below přízemí:
 * - E: its plan has no outside door on přízemí at all; the five footprint doors on 1. suterén (level -1) face
 *   the lower street and are the building's entrances.
 * - M: its plan has no přízemí (levels -2, -1, 1, 2); 1. suterén (level -1) is the lowest floor reached from
 *   the campus side, with five footprint doors. Its 2. suterén doors (level -2) are left out: unverified.
 * Not listed on purpose: A's 1. suterén doors (unverified, A has entrances on přízemí), and the footprint
 * doors on upper floors of B, C, E, M and X.
 */
const EXIT_LEVELS: Record<string, number[]> = { E: [-1], M: [-1] };
/** An OSM entrance joins the nearest walkable cell this close. */
const ENTRANCE_TO_WALK = 6;

const WALL = 0;
const CORRIDOR = 1;
const PASSAGE = 2;

export type FloorGrid = { floor: IndoorFloor; x0: number; y0: number; w: number; h: number; cells: Uint8Array; base: number };

export type LinkKind = keyof typeof LINK_MATCH;
/** Cells a and b (building-wide indices) on adjacent floors. */
export type Link = { kind: LinkKind; a: number; b: number };

/** Where a room is entered: a cell, and whether it is a door from the plan or a guess from where the room meets the corridor. */
export type Entry = { cell: number; approx: boolean };

/** Where a route leaves the building: a walkable cell inside and the point outside it opens to. */
export type Exit = { cell: number; at: XY };

export type BuildingGraph = {
  code: string;
  plan: IndoorPlan;
  floors: FloorGrid[];
  size: number;
  /** IS room code → its entries (several doors give several). */
  entries: Map<string, Entry[]>;
  /** IS room code → the room's centre and floor index. */
  rooms: Map<string, { at: XY; floor: number; feature: IndoorFeature }>;
  links: Link[];
  linksAt: Map<number, Link[]>;
  exits: Exit[];
};

const isLinkKind = (k: string): k is LinkKind => k === 'stairs' || k === 'elevator' || k === 'ramp';

function emptyGrid(floor: IndoorFloor, rings: XY[][], base: number): FloorGrid {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const r of rings)
    for (const [x, y] of r) {
      minX = Math.min(minX, x);
      minY = Math.min(minY, y);
      maxX = Math.max(maxX, x);
      maxY = Math.max(maxY, y);
    }
  if (!Number.isFinite(minX)) return { floor, x0: 0, y0: 0, w: 0, h: 0, cells: new Uint8Array(0), base };
  const x0 = minX - 2;
  const y0 = minY - 2;
  const w = Math.ceil((maxX - x0 + 2) / CELL);
  const h = Math.ceil((maxY - y0 + 2) / CELL);
  return { floor, x0, y0, w, h, cells: new Uint8Array(w * h), base };
}

/** The centre of a cell (index local to the grid). */
export const cellXY = (g: FloorGrid, i: number): XY => [g.x0 + ((i % g.w) + 0.5) * CELL, g.y0 + (Math.floor(i / g.w) + 0.5) * CELL];

/** Marks the cells whose centre lies inside the ring (scanline). */
function fill(g: FloorGrid, ring: XY[], value: number) {
  if (ring.length < 3) return;
  for (let row = 0; row < g.h; row++) {
    const y = g.y0 + (row + 0.5) * CELL;
    const xs: number[] = [];
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [xi, yi] = ring[i];
      const [xj, yj] = ring[j];
      if (yi > y !== yj > y) xs.push(xi + ((y - yi) * (xj - xi)) / (yj - yi));
    }
    if (xs.length < 2) continue;
    xs.sort((a, b) => a - b);
    for (let k = 0; k + 1 < xs.length; k += 2) {
      const from = Math.max(0, Math.ceil((xs[k] - g.x0) / CELL - 0.5));
      const to = Math.min(g.w - 1, Math.floor((xs[k + 1] - g.x0) / CELL - 0.5));
      for (let col = from; col <= to; col++) if (g.cells[row * g.w + col] < value) g.cells[row * g.w + col] = value;
    }
  }
}

/** Cells (local indices) whose centre is within `r` of the ring's outline or inside it. */
function cellsNear(g: FloorGrid, ring: XY[], r: number): number[] {
  const out: number[] = [];
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const [x, y] of ring) {
    minX = Math.min(minX, x);
    minY = Math.min(minY, y);
    maxX = Math.max(maxX, x);
    maxY = Math.max(maxY, y);
  }
  const c0 = Math.max(0, Math.floor((minX - r - g.x0) / CELL));
  const c1 = Math.min(g.w - 1, Math.ceil((maxX + r - g.x0) / CELL));
  const r0 = Math.max(0, Math.floor((minY - r - g.y0) / CELL));
  const r1 = Math.min(g.h - 1, Math.ceil((maxY + r - g.y0) / CELL));
  for (let row = r0; row <= r1; row++)
    for (let col = c0; col <= c1; col++) {
      const i = row * g.w + col;
      const p = cellXY(g, i);
      if (distToRing(p, ring) <= r || (ring.length >= 3 && insideRing(p, ring))) out.push(i);
    }
  return out;
}

/** The walkable cell (local index) nearest to p within `max` metres, preferring `kind` cells when given. */
function nearestWalkable(g: FloorGrid, p: XY, max: number, kind?: number): number | undefined {
  const col = Math.floor((p[0] - g.x0) / CELL);
  const row = Math.floor((p[1] - g.y0) / CELL);
  const reach = Math.ceil(max / CELL);
  let best: number | undefined;
  let bestD = Infinity;
  for (let r = Math.max(0, row - reach); r <= Math.min(g.h - 1, row + reach); r++)
    for (let c = Math.max(0, col - reach); c <= Math.min(g.w - 1, col + reach); c++) {
      const v = g.cells[r * g.w + c];
      if (v === WALL || (kind !== undefined && v !== kind)) continue;
      const d = dist(cellXY(g, r * g.w + c), p);
      if (d <= max && d < bestD) {
        bestD = d;
        best = r * g.w + c;
      }
    }
  return best;
}

export const isWalkable = (g: FloorGrid, local: number) => g.cells[local] !== WALL;

/**
 * The graph of a building. `footprint` is the building's outline (buildings.json) for finding its outside doors;
 * `entrances` are OSM entrance points of the building (paths.json), for buildings whose plan has no doors.
 */
export function buildIndoor(plan: IndoorPlan, footprint: XY[] | undefined, entrances: XY[]): BuildingGraph {
  const features = plan.features.map((f) => ({ f, ring: f.ring.map(toXY) }));
  const floors: FloorGrid[] = [];
  let size = 0;
  for (const floor of plan.floors) {
    const own = features.filter((x) => x.f.floor === floor.id);
    const g = emptyGrid(floor, own.filter((x) => x.f.kind !== 'window').map((x) => x.ring), size);
    floors.push(g);
    size += g.w * g.h;
  }
  const floorIdx = new Map(plan.floors.map((f, i) => [f.id, i]));
  const on = (fi: number) => features.filter((x) => floorIdx.get(x.f.floor) === fi);
  const global = (fi: number, local: number) => floors[fi].base + local;

  for (let fi = 0; fi < floors.length; fi++) {
    const g = floors[fi];
    for (const { f, ring } of on(fi)) {
      if (f.kind === 'corridor') fill(g, ring, CORRIDOR);
      else if (isLinkKind(f.kind) && !f.emergency) fill(g, ring, PASSAGE);
    }
    for (const { f, ring } of on(fi)) if (f.kind === 'door') for (const i of cellsNear(g, ring, DOOR_REACH)) if (g.cells[i] === WALL) g.cells[i] = PASSAGE;
  }

  const entries = new Map<string, Entry[]>();
  const rooms: BuildingGraph['rooms'] = new Map();
  for (let fi = 0; fi < floors.length; fi++) {
    const g = floors[fi];
    const here = on(fi);
    const doors = here.filter((x) => x.f.kind === 'door').map((x) => ({ at: centre(x.ring) }));
    for (const { f, ring } of here) {
      if (f.kind !== 'room' || !f.code || ring.length < 3) continue;
      const at = centre(ring);
      rooms.set(f.code, { at, floor: fi, feature: f });
      const found: Entry[] = [];
      for (const d of doors) {
        if (distToRing(d.at, ring) > DOOR_TO_ROOM) continue;
        if (nearestWalkable(g, d.at, DOOR_TO_CORRIDOR, CORRIDOR) === undefined) continue;
        const cell = nearestWalkable(g, d.at, DOOR_REACH + CELL);
        if (cell !== undefined) found.push({ cell: global(fi, cell), approx: false });
      }
      if (!found.length) {
        // No door in the plan (building Q has none at all): the corridor cell next to the room nearest its centre.
        let best: number | undefined;
        let bestD = Infinity;
        for (const i of cellsNear(g, ring, ROOM_TO_CORRIDOR)) {
          if (g.cells[i] !== CORRIDOR || distToRing(cellXY(g, i), ring) > ROOM_TO_CORRIDOR) continue;
          const d = dist(cellXY(g, i), at);
          if (d < bestD) {
            bestD = d;
            best = i;
          }
        }
        if (best !== undefined) found.push({ cell: global(fi, best), approx: true });
      }
      if (found.length) entries.set(f.code, [...(entries.get(f.code) ?? []), ...found]);
    }
  }

  // Staircases, elevators and ramps: a point drawn inside a shape of the same kind is that shape's icon.
  type Pt = { kind: LinkKind; at: XY; cell: number };
  const perFloor: Pt[][] = floors.map((g, fi) => {
    const here = on(fi).filter((x) => isLinkKind(x.f.kind) && !x.f.emergency);
    const shapes = here.filter((x) => x.ring.length >= 3);
    const out: Pt[] = [];
    for (const { f, ring } of here) {
      if (ring.length < 3 && shapes.some((s) => s.f.kind === f.kind && insideRing(centre(ring), s.ring))) continue;
      const at = centre(ring);
      const cell = nearestWalkable(g, at, LINK_TO_WALK);
      if (cell !== undefined) out.push({ kind: f.kind as LinkKind, at, cell: global(fi, cell) });
    }
    return out;
  });
  const links: Link[] = [];
  for (let fi = 0; fi + 1 < floors.length; fi++) {
    const used = new Set<Pt>();
    const pairs: { a: Pt; b: Pt; d: number }[] = [];
    for (const a of perFloor[fi])
      for (const b of perFloor[fi + 1]) {
        const d = dist(a.at, b.at);
        if (a.kind === b.kind && d <= LINK_MATCH[a.kind]) pairs.push({ a, b, d });
      }
    pairs.sort((p, q) => p.d - q.d);
    for (const { a, b } of pairs) {
      if (used.has(a) || used.has(b)) continue;
      used.add(a);
      used.add(b);
      links.push({ kind: a.kind, a: a.cell, b: b.cell });
    }
  }
  const linksAt = new Map<number, Link[]>();
  for (const l of links) for (const c of [l.a, l.b]) linksAt.set(c, [...(linksAt.get(c) ?? []), l]);

  const exits: Exit[] = [];
  const exitLevels = new Set([plan.ground, ...(EXIT_LEVELS[plan.building] ?? [])]);
  if (footprint)
    for (let fi = 0; fi < floors.length; fi++) {
      if (!exitLevels.has(floors[fi].floor.level)) continue;
      for (const { f, ring } of on(fi)) {
        if (f.kind !== 'door') continue;
        const at = centre(ring);
        if (distToRing(at, footprint) > DOOR_TO_FOOTPRINT) continue;
        const cell = nearestWalkable(floors[fi], at, DOOR_REACH + CELL);
        if (cell !== undefined && nearestWalkable(floors[fi], at, DOOR_TO_CORRIDOR, CORRIDOR) !== undefined)
          exits.push({ cell: global(fi, cell), at });
      }
    }
  // OSM entrances: on the ground floor if it has a corridor there, else on the nearest floor that has.
  const ground = plan.floors.findIndex((f) => f.level === plan.ground);
  const byGround = floors.map((_, fi) => fi).sort((a, b) => Math.abs(a - ground) - Math.abs(b - ground));
  for (const at of entrances)
    for (const fi of byGround) {
      const cell = nearestWalkable(floors[fi], at, ENTRANCE_TO_WALK, CORRIDOR);
      if (cell !== undefined) {
        exits.push({ cell: global(fi, cell), at });
        break;
      }
    }

  return { code: plan.building, plan, floors, size, entries, rooms, links, linksAt, exits };
}

/** The floor index and local cell of a building-wide cell index. */
export function locate(b: BuildingGraph, cell: number): { fi: number; local: number } {
  for (let fi = b.floors.length - 1; fi >= 0; fi--) if (cell >= b.floors[fi].base) return { fi, local: cell - b.floors[fi].base };
  throw new Error(`buňka ${cell} mimo budovu ${b.code}`);
}

const STEPS: [number, number, number][] = [
  [1, 0, 1],
  [-1, 0, 1],
  [0, 1, 1],
  [0, -1, 1],
  [1, 1, Math.SQRT2],
  [1, -1, Math.SQRT2],
  [-1, 1, Math.SQRT2],
  [-1, -1, Math.SQRT2],
];

/** The edges of a building-wide cell: its walkable neighbours (diagonals only around no corner) and its links. */
export function indoorEdges(b: BuildingGraph, cell: number, noStairs: boolean, edge: (to: number, seconds: number) => void) {
  const { fi, local } = locate(b, cell);
  const g = b.floors[fi];
  const col = local % g.w;
  const row = Math.floor(local / g.w);
  const open = (c: number, r: number) => c >= 0 && r >= 0 && c < g.w && r < g.h && g.cells[r * g.w + c] !== WALL;
  for (const [dc, dr, len] of STEPS) {
    const c = col + dc;
    const r = row + dr;
    if (!open(c, r)) continue;
    if (dc && dr && (!open(col + dc, row) || !open(col, row + dr))) continue;
    edge(g.base + r * g.w + c, (len * CELL) / SPEED);
  }
  for (const l of b.linksAt.get(cell) ?? []) {
    if (noStairs && l.kind === 'stairs') continue;
    edge(l.a === cell ? l.b : l.a, FLOOR_COST[l.kind]);
  }
}

/** The building-wide cell's position in metres. */
export function cellPoint(b: BuildingGraph, cell: number): XY {
  const { fi, local } = locate(b, cell);
  return cellXY(b.floors[fi], local);
}

/** Whether the straight line a-b (metres, one floor) stays on walkable cells: samples every quarter cell. */
export function clearLine(g: FloorGrid, a: XY, b: XY): boolean {
  const n = Math.ceil(dist(a, b) / (CELL / 4));
  for (let k = 0; k <= n; k++) {
    const t = n === 0 ? 0 : k / n;
    const col = Math.floor((a[0] + (b[0] - a[0]) * t - g.x0) / CELL);
    const row = Math.floor((a[1] + (b[1] - a[1]) * t - g.y0) / CELL);
    if (col < 0 || row < 0 || col >= g.w || row >= g.h || g.cells[row * g.w + col] === WALL) return false;
  }
  return true;
}
