import { describe, expect, it } from 'vitest';
import { AUTO_ZOOM, buildingInView, groundFloor, indoorChoice, type Bounds } from '../../src/features/map/auto-floor';
import type { Footprint } from '../../src/features/map/buildings';
import type { LonLat } from '../../src/features/map/geometry';
import type { IndoorPlan } from '../../src/features/map/indoor/types';

// Synthetic squares on a made-up grid: X west, Y east of it, a gap between them.
const square = (code: string, x: number, y: number, size: number): Footprint => ({
  code,
  label: code,
  title: code,
  ring: [
    [x, y],
    [x + size, y],
    [x + size, y + size],
    [x, y + size],
  ],
});
const X = square('X', 0, 0, 10);
const Y = square('Y', 20, 0, 10);
const view = (w: number, e: number): Bounds => [
  [w, -5],
  [e, 15],
];

describe('buildingInView', () => {
  it('takes the building under the centre', () => {
    expect(buildingInView([X, Y], [25, 5], view(0, 30))).toBe('Y');
  });

  it('between buildings, takes the one with more of it in view', () => {
    // The view shows 9 units of X and 4 of Y.
    expect(buildingInView([X, Y], [15, 5], view(1, 24))).toBe('X');
    expect(buildingInView([X, Y], [15, 5], view(6, 29))).toBe('Y');
  });

  it('between buildings, keeps the preferred one while any of it is in view', () => {
    expect(buildingInView([X, Y], [15, 5], view(1, 24), 'Y')).toBe('Y');
    expect(buildingInView([X, Y], [15, 5], view(11, 19), 'Y')).toBe(undefined);
  });

  it('with no building in view, has none', () => {
    const centre: LonLat = [50, 50];
    expect(buildingInView([X, Y], centre, [[45, 45], [55, 55]], 'X')).toBe(undefined);
  });
});

describe('indoorChoice', () => {
  const zoomed = AUTO_ZOOM;
  const out = AUTO_ZOOM - 1;

  it('zoomed in on a building, shows it on the ground floor', () => {
    expect(indoorChoice({ zoom: zoomed, inView: 'Q', selected: undefined })).toEqual({ building: 'Q', floor: undefined });
  });

  it('zoomed back out, hides it', () => {
    expect(indoorChoice({ zoom: out, inView: 'Q', selected: undefined })).toBe(undefined);
  });

  it('zoomed out, keeps the selected building', () => {
    expect(indoorChoice({ zoom: out, inView: undefined, selected: 'A' })).toEqual({ building: 'A', floor: undefined });
  });

  it('zoomed in on another building than the selected one, switches to it', () => {
    expect(indoorChoice({ zoom: zoomed, inView: 'A', selected: 'Q', room: { building: 'Q', floor: 3 } })).toEqual({ building: 'A', floor: undefined });
  });

  it("shows the selected room's floor in its building", () => {
    expect(indoorChoice({ zoom: zoomed, inView: 'Q', selected: 'Q', room: { building: 'Q', floor: 3 } })).toEqual({ building: 'Q', floor: 3 });
  });

  it('keeps a floor picked by hand in its building only', () => {
    const manual = { building: 'Q', floor: 5 };
    expect(indoorChoice({ zoom: zoomed, inView: 'Q', selected: 'Q', room: { building: 'Q', floor: 3 }, manual })).toEqual({ building: 'Q', floor: 5 });
    expect(indoorChoice({ zoom: zoomed, inView: 'A', selected: undefined, manual })).toEqual({ building: 'A', floor: undefined });
  });

  it("puts the route's floor over the ground floor and the room's, the focused leg first", () => {
    const route = [
      { building: 'Q', floor: 4 },
      { building: 'A', floor: 2 },
      { building: 'Q', floor: 1 },
    ];
    expect(indoorChoice({ zoom: zoomed, inView: 'Q', selected: 'Q', room: { building: 'Q', floor: 3 }, route })).toEqual({ building: 'Q', floor: 4 });
    expect(indoorChoice({ zoom: zoomed, inView: 'A', selected: 'Q', route })).toEqual({ building: 'A', floor: 2 });
    // Zoomed out, the focused leg's building.
    expect(indoorChoice({ zoom: out, inView: undefined, selected: 'Q', route: route.slice(1) })).toEqual({ building: 'A', floor: 2 });
  });

  it("lets a floor picked by hand beat the route's", () => {
    const route = [{ building: 'Q', floor: 4 }];
    expect(indoorChoice({ zoom: zoomed, inView: 'Q', selected: 'Q', route, manual: { building: 'Q', floor: 1 } })).toEqual({ building: 'Q', floor: 1 });
  });

  it('zoomed in over no building with a plan, falls back to the route or the selection', () => {
    expect(indoorChoice({ zoom: zoomed, inView: undefined, selected: 'Q' })).toEqual({ building: 'Q', floor: undefined });
    expect(indoorChoice({ zoom: zoomed, inView: undefined, selected: undefined })).toBe(undefined);
  });
});

describe('groundFloor', () => {
  const plan = (ground: number, levels: number[]): IndoorPlan => ({
    building: 'Z',
    generated: '2026-01-01',
    ground,
    floors: levels.map((level, i) => ({ id: 100 + i, level, label: '', short: '' })),
    features: [],
  });

  it("is the floor IS calls přízemí", () => {
    expect(groundFloor(plan(1, [0, 1, 2]))).toBe(101);
  });

  it('is the nearest floor when the plan has no ground level', () => {
    expect(groundFloor(plan(0, [-1, 1, 2]))).toBe(100);
  });
});
