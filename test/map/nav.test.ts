// Indoor navigation: the graph built from a plan, the router and the step list, on a synthetic building and
// on the real plans (src/features/map/indoor/data, My MENDELU) with the real outdoor network (nav/paths.json).
import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import { decodePlan } from '../../src/features/map/indoor/plan';
import type { IndoorFeature, IndoorPlan, LonLat } from '../../src/features/map/indoor/types';
import { buildIndoor, indoorEdges, locate, type BuildingGraph } from '../../src/features/map/nav/indoor';
import { toLonLat, toXY, type XY } from '../../src/features/map/nav/geo';
import { outdoor } from '../../src/features/map/nav/outdoor';
import { findRoute, RouteError, type Endpoint } from '../../src/features/map/nav/route';
import { describe as stepsOf, inFloor, metresText, minutesText, toFloor } from '../../src/features/map/nav/steps';
import buildings from '../../src/features/map/buildings.json';

// A building far from the campus network: 2 floors, a 40 x 3 m corridor on each, stairs at x 0–3 on both
// floors, an elevator only where `elevator` says, room R1 (with a door) on floor 0 and R2 (no door) on floor 1.
const O: XY = [5000, 5000];
const box = (x0: number, y0: number, x1: number, y1: number): LonLat[] =>
  ([[x0, y0], [x1, y0], [x1, y1], [x0, y1]] as XY[]).map(([x, y]) => toLonLat([O[0] + x, O[1] + y]));
const pt = (x: number, y: number): LonLat[] => [toLonLat([O[0] + x, O[1] + y])];
function synthetic(elevator: boolean): IndoorPlan {
  let id = 0;
  const f = (floor: number, kind: IndoorFeature['kind'], ring: LonLat[], code?: string): IndoorFeature => ({ id: ++id, floor, kind, ring, ...(code ? { code } : {}) });
  const features: IndoorFeature[] = [
    f(10, 'corridor', box(0, 0, 40, 3)),
    f(11, 'corridor', box(0, 0, 40, 3)),
    f(10, 'stairs', box(-3, 0, 0, 3)),
    f(11, 'stairs', box(-3, 0.5, 0, 3)),
    f(10, 'room', box(30, 3.2, 38, 9), 'R1'),
    f(10, 'door', pt(34, 3.1)),
    f(11, 'room', box(10, 3.2, 18, 9), 'R2'),
  ];
  if (elevator) features.push(f(10, 'elevator', box(40, 0, 42, 2)), f(11, 'elevator', box(40, 0, 42, 2)));
  return {
    building: 'S',
    generated: '2026-12-18',
    ground: 0,
    floors: [
      { id: 10, level: 0, label: 'přízemí', short: 'P' },
      { id: 11, level: 1, label: '2. podlaží', short: '2' },
    ],
    features,
  };
}
const ctxOf = (g: BuildingGraph) => ({ graphs: new Map([[g.code, g]]), outdoor: outdoor(), footprint: () => undefined });
const room = (building: string, code: string): Endpoint => ({ kind: 'room', building, code });

describe('indoor graph (synthetic building)', () => {
  const g = buildIndoor(synthetic(false), undefined, []);

  it('enters a room by its door, and a room without a door where it meets the corridor (marked as a guess)', () => {
    expect(g.entries.get('R1')).toEqual([expect.objectContaining({ approx: false })]);
    expect(g.entries.get('R2')).toEqual([expect.objectContaining({ approx: true })]);
  });

  it('joins the floors at the staircase', () => {
    expect(g.links).toHaveLength(1);
    expect(g.links[0].kind).toBe('stairs');
  });

  it('routes from a room on one floor to a room on the next, over the stairs', () => {
    const r = findRoute(room('S', 'R1'), room('S', 'R2'), ctxOf(g));
    expect(r.legs.map((l) => l.kind)).toEqual(['indoor', 'floor', 'indoor']);
    expect(r.legs[1]).toMatchObject({ via: 'stairs', from: { level: 0 }, to: { level: 1 } });
    // R1's door at x 34 → stairs at x ~0 → R2 at x ~14: about 34 + 14 m, plus the stairs.
    expect(r.metres).toBeGreaterThan(40);
    expect(r.metres).toBeLessThan(60);
    expect(r.guessedDoors).toEqual(['S']);
    const steps = stepsOf(r, { building: 'S', code: 'R1' }, { building: 'S', code: 'R2' }, (c) => c);
    expect(steps.map((s) => s.text)).toEqual([
      'Vyjdi z místnosti R1.',
      'Jdi asi 35 m ke schodišti.',
      'Vyjdi po schodech do 2. podlaží.',
      expect.stringMatching(/^Jdi asi 1\d m k cíli\.$/),
      'R2 je vlevo.',
    ]);
  });

  it('without stairs it takes the elevator, and says so when there is none', () => {
    expect(() => findRoute(room('S', 'R1'), room('S', 'R2'), ctxOf(g), true)).toThrow(RouteError);
    const lift = buildIndoor(synthetic(true), undefined, []);
    const r = findRoute(room('S', 'R1'), room('S', 'R2'), ctxOf(lift), true);
    expect(r.legs.find((l) => l.kind === 'floor')).toMatchObject({ via: 'elevator' });
  });

  it('never walks through a room', () => {
    const r = findRoute(room('S', 'R1'), room('S', 'R2'), ctxOf(g));
    for (const leg of r.legs) if (leg.kind === 'indoor') for (const p of leg.points.map(toXY)) expect(p[1] - O[1]).toBeLessThan(3.6);
  });
});

describe('step wording', () => {
  it('names floors the way IS does', () => {
    expect(toFloor({ label: '1. suterén' })).toBe('1. suterénu');
    expect(toFloor({ label: 'přízemí' })).toBe('přízemí');
    expect(inFloor('2. podlaží')).toBe('ve 2. podlaží');
    expect(inFloor('5. podlaží')).toBe('v 5. podlaží');
    expect(inFloor('1. suterén')).toBe('v 1. suterénu');
    expect(inFloor('neurčené podlaží')).toBeUndefined();
  });
  it('rounds distances and times', () => {
    expect(metresText(4.2)).toBe('4 m');
    expect(metresText(37)).toBe('asi 35 m');
    expect(minutesText(50)).toBe('asi minuta');
    expect(minutesText(250)).toBe('asi 4 min');
  });
});

// Real data.
const footprint = (code: string) =>
  buildings.features.find((f) => f.properties.code === code)?.geometry.coordinates[0].map((p) => toXY(p as [number, number]));
const real = (code: string) =>
  buildIndoor(
    decodePlan(JSON.parse(fs.readFileSync(new URL(`../../src/features/map/indoor/data/${code}.json`, import.meta.url), 'utf8'))),
    footprint(code),
    outdoor()
      .entrances.filter((e) => e.building === code)
      .map((e) => e.at),
  );
const PLANNED = ['Q', 'A', 'B', 'C', 'E', 'M', 'X'];
const graphs = new Map(PLANNED.map((c) => [c, real(c)]));
const route = (a: Endpoint, b: Endpoint, noStairs = false) =>
  findRoute(a, b, { graphs: new Map([...graphs].filter(([k]) => k === a.building || k === b.building)), outdoor: outdoor(), footprint }, noStairs);

describe('routes on the real plans', () => {
  it('reaches almost every classroom with an IS code from a door of its building', () => {
    let classes = 0;
    let reached = 0;
    for (const g of graphs.values()) {
      const seen = new Set(g.exits.map((e) => e.cell));
      const stack = [...seen];
      while (stack.length) indoorEdges(g, stack.pop()!, false, (to) => !seen.has(to) && (seen.add(to), stack.push(to)));
      for (const f of g.plan.features) {
        if (f.kind !== 'room' || f.category !== 'class' || !f.code) continue;
        classes++;
        if (g.entries.get(f.code)?.some((e) => seen.has(e.cell))) reached++;
      }
    }
    expect(classes).toBeGreaterThan(150);
    expect(reached / classes).toBeGreaterThan(0.93);
  });

  it('Q01 to Q45: inside Q, up the stairs, quickly', () => {
    const t = performance.now();
    const r = route(room('Q', 'Q01'), room('Q', 'Q45'));
    expect(performance.now() - t).toBeLessThan(200);
    expect(r.legs.every((l) => l.kind !== 'outdoor')).toBe(true);
    expect(r.legs.some((l) => l.kind === 'floor' && l.via === 'stairs')).toBe(true);
    expect(r.metres).toBeLessThan(150);
  });

  it('Q01 to Q45 without stairs takes an elevator', () => {
    const r = route(room('Q', 'Q01'), room('Q', 'Q45'), true);
    const floors = r.legs.filter((l) => l.kind === 'floor');
    expect(floors.length).toBeGreaterThan(0);
    expect(floors.every((l) => l.kind === 'floor' && l.via !== 'stairs')).toBe(true);
  });

  it('Q01 to Q03 on the same floor needs no floor change', () => {
    const r = route(room('Q', 'Q01'), room('Q', 'Q03'));
    expect(r.legs.map((l) => l.kind)).toEqual(['indoor']);
  });

  it('Q13 to A35: out of Q, across the campus, into A and up', () => {
    const r = route(room('Q', 'Q13'), room('A', 'A35'));
    const kinds = r.legs.map((l) => l.kind);
    expect(kinds[0]).toBe('indoor');
    expect(kinds).toContain('outdoor');
    expect(kinds.at(-1)).toBe('indoor');
    expect(r.legs.at(-1)).toMatchObject({ building: 'A' });
    expect(r.metres).toBeGreaterThan(100);
    expect(r.metres).toBeLessThan(500);
  });

  it('leaves and enters buildings only on their entrance floors', () => {
    const exitFloors = Object.fromEntries(
      [...graphs].map(([code, g]) => [code, [...new Set(g.exits.map((e) => g.floors[locate(g, e.cell).fi].floor.label))].sort()]),
    );
    expect(exitFloors).toEqual({
      Q: ['přízemí'],
      A: ['přízemí'],
      B: ['přízemí'],
      C: ['přízemí'],
      E: ['1. suterén'],
      M: ['1. suterén'],
      X: ['přízemí'],
    });
  });

  it('C53 to E25 goes down to přízemí of C, out, and into E at its entrance floor', () => {
    const r = route(room('C', 'C53'), room('E', 'E25'));
    const text = stepsOf(r, { code: 'C53', building: 'C' }, { code: 'E25', building: 'E' }, (c) => `budova ${c}`).map((s) => s.text);
    const out = r.legs.findIndex((l) => l.kind === 'outdoor');
    expect(r.legs.filter((l) => l.kind === 'outdoor')).toHaveLength(1);
    expect(r.legs[out - 1]).toMatchObject({ kind: 'indoor', building: 'C', floor: { label: 'přízemí' } });
    expect(r.legs[out + 1]).toMatchObject({ kind: 'indoor', building: 'E', floor: { label: '1. suterén' } });
    expect(text.join(' ')).not.toMatch(/Vejdi do budovy C/);
  });

  it('a start at the entrance of a building starts on its entrance floor', () => {
    for (const [code, target] of [['C', 'C53'], ['B', 'B51']] as const) {
      expect(graphs.get(code)!.entries.has(target)).toBe(true);
      const r = route({ kind: 'entrance', building: code }, room(code, target));
      const first = r.legs[0];
      expect(first.kind === 'indoor' && first.floor.label, `${code} entrance`).toBe('přízemí');
    }
  });

  it('a room no path reaches inside its building ends at the building, with the note', () => {
    const r = route(room('Q', 'Q13'), room('A', 'Indiv. studovna 1'));
    expect(r.toBuildingOnly).toBe(true);
    const text = stepsOf(r, { code: 'Q13', building: 'Q' }, { code: 'Indiv. studovna 1', building: 'A', floor: '1. suterén' }, (c) => c).map((s) => s.text);
    expect(text.at(-1)).toBe('Jsi u budovy A. Indiv. studovna 1 je v 1. suterénu, dovnitř tě mapa nedovede.');
    expect(() => route({ kind: 'entrance', building: 'A' }, room('A', 'Indiv. studovna 1'))).toThrow(RouteError);
  });

  it('without stairs, a straight outdoor leg says it cannot rule out steps', () => {
    const r = route(room('C', 'C53'), room('E', 'E25'), true);
    const text = stepsOf(r, { code: 'C53', building: 'C' }, { code: 'E25', building: 'E' }, (c) => c).map((s) => s.text);
    const approx = r.legs.some((l) => l.kind === 'outdoor' && l.approx);
    expect(approx).toBe(true);
    expect(text.find((t) => t.startsWith('Jdi venku'))).toMatch(/schody na ní vyloučit neumí/);
  });

  it('to a building without a plan ends at that building', () => {
    const r = route(room('Q', 'Q01'), room('D_old', 'D01'));
    expect(r.toBuildingOnly).toBe(true);
    expect(r.legs.at(-1)?.kind).toBe('outdoor');
  });
});
