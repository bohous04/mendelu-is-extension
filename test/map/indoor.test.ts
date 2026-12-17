// The indoor plans (src/features/map/indoor): what the snapshot may contain, how its outlines were simplified,
// how its rooms join IS's catalogue, and which IS floor name each floor gets.
import { readdirSync, readFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { dp, simplifyRing } from '../../scripts/indoor-geometry.mjs';
import { decodePlan, floorLabel, gunzipBase64, INDOOR_BUILDINGS, roomFloor } from '../../src/features/map/indoor/plan';
import type { IndoorKind, RawPlan } from '../../src/features/map/indoor/types';
import rooms from '../../src/features/map/rooms.json';

const DIR = new URL('../../src/features/map/indoor/data/', import.meta.url);
const raws: RawPlan[] = INDOOR_BUILDINGS.map((b) => JSON.parse(readFileSync(new URL(`${b}.json`, DIR), 'utf8')));
const KINDS: IndoorKind[] = ['room', 'corridor', 'door', 'window', 'stairs', 'elevator', 'ramp'];

describe('snapshot', () => {
  it('has one file per listed building and nothing else', () => {
    const files = readdirSync(DIR).filter((f) => f !== 'index.json').sort();
    expect(files).toEqual(INDOOR_BUILDINGS.map((b) => `${b}.json`).sort());
    expect(INDOOR_BUILDINGS).toEqual(['A', 'B', 'C', 'E', 'M', 'Q', 'X']);
  });

  it('holds only the kinds the permission allows: no walls, no building outlines', () => {
    for (const raw of raws) {
      for (const f of raw.features) expect(KINDS).toContain(f.k);
      const text = JSON.stringify(raw);
      for (const word of ['wall', 'outline', 'base', 'passportNumber', 'position']) expect(text).not.toContain(`"${word}"`);
    }
  });

  it('keeps areas as areas and every feature on a floor of its building', () => {
    for (const raw of raws) {
      const floors = new Set(raw.floors.map(([id]) => id));
      for (const f of raw.features) {
        expect(floors.has(f.f)).toBe(true);
        expect(f.g.length % 2).toBe(0);
        if (f.k === 'room' || f.k === 'corridor') expect(f.g.length).toBeGreaterThanOrEqual(6);
      }
    }
  });

  it('joins IS rooms to rooms of the same building, each code once', () => {
    const counts: Record<string, number> = {};
    for (const raw of raws) {
      const codes = raw.features.filter((f) => f.code).map((f) => f.code!);
      expect(new Set(codes).size).toBe(codes.length);
      for (const c of codes) expect(rooms.rooms.find((r) => r.code === c)?.building).toBe(raw.b);
      counts[raw.b] = codes.length;
    }
    // As many as the run of scripts/mm-indoor.mjs found; fewer would mean the join broke.
    expect(counts).toMatchObject({ A: 43, B: 31, C: 16, E: 13, M: 14, Q: 72 });
  });
});

describe('floorLabel', () => {
  it('counts floors from the ground like IS', () => {
    const q = [-2, -1, 0, 1, 2, 3, 4, 5];
    expect(floorLabel(0, 0, q)).toEqual({ label: 'přízemí', short: 'P' });
    expect(floorLabel(1, 0, q)).toEqual({ label: '2. podlaží', short: '2' });
    expect(floorLabel(5, 0, q)).toEqual({ label: '6. podlaží', short: '6' });
    expect(floorLabel(-1, 0, q)).toEqual({ label: '1. suterén', short: 'S1' });
    expect(floorLabel(-2, 0, q)).toEqual({ label: '2. suterén', short: 'S2' });
  });

  it('skips a level the building does not have', () => {
    // B and E: no level 0, ground 1, so level -1 is the first basement.
    expect(floorLabel(-1, 1, [-1, 1, 2, 3]).label).toBe('1. suterén');
    expect(floorLabel(2, 1, [-1, 1, 2, 3]).label).toBe('2. podlaží');
    // M: no level 0 and IS calls level 2 "3. podlaží", so the ground (0) itself is missing.
    expect(floorLabel(1, 0, [-2, -1, 1, 2]).label).toBe('2. podlaží');
    expect(floorLabel(2, 0, [-2, -1, 1, 2]).label).toBe('3. podlaží');
    expect(floorLabel(-1, 0, [-2, -1, 1, 2]).label).toBe('1. suterén');
  });

  it('names each floor as most of its IS rooms are named', () => {
    const named = /^(přízemí|\d+\. (podlaží|suterén))$/;
    for (const raw of raws) {
      const plan = decodePlan(raw);
      for (const floor of plan.floors) {
        const isFloors = plan.features
          .filter((f) => f.floor === floor.id && f.code)
          .map((f) => rooms.rooms.find((r) => r.code === f.code)?.floor)
          .filter((x): x is string => !!x && named.test(x));
        if (isFloors.length < 2) continue;
        const tally = new Map<string, number>();
        for (const x of isFloors) tally.set(x, (tally.get(x) ?? 0) + 1);
        const top = Math.max(...tally.values());
        expect(tally.get(floor.label), `${raw.b} level ${floor.level}: ${JSON.stringify([...tally])}`).toBe(top);
      }
    }
  });
});

describe('decodePlan', () => {
  it('turns the delta-coded rings back into degrees', () => {
    const plan = decodePlan({
      v: 1,
      b: 'Q',
      generated: '2026-12-18',
      ground: 0,
      origin: [16.6, 49.2],
      floors: [[7, 0], [8, 1]],
      features: [{ id: 1, f: 8, k: 'room', c: 'class', code: 'Q99', s: 30, g: [10, -5, 100, 0, 0, 200] }],
    });
    expect(plan.floors.map((f) => f.short)).toEqual(['P', '2']);
    expect(plan.features[0]).toEqual({
      id: 1,
      floor: 8,
      kind: 'room',
      category: 'class',
      code: 'Q99',
      seats: 30,
      ring: [
        [16.60001, 49.199995],
        [16.60011, 49.199995],
        [16.60011, 49.200195],
      ],
    });
  });

  it('refuses a format it does not know', () => {
    expect(() => decodePlan({ v: 2 } as unknown as RawPlan)).toThrow(/verze/);
  });

  it('reads the app bundle form (gzipped base64)', async () => {
    const text = readFileSync(new URL('E.json', DIR), 'utf8');
    expect(await gunzipBase64(gzipSync(text).toString('base64'))).toBe(text);
  });
});

describe('roomFloor (the floor a room card shows)', () => {
  const a = decodePlan(raws.find((r) => r.b === 'A')!);

  it("takes the plan's floor and keeps IS's name for a note when they differ", () => {
    // IS names A35's floor "5. podlaží"; its passport number N4104 and the plan put it with A31 and A33 on the 4th.
    expect(roomFloor(a, 'A35', '5. podlaží')).toEqual({ floor: '4. podlaží', is: '5. podlaží' });
  });

  it('adds no note when IS agrees, or names no floor', () => {
    expect(roomFloor(a, 'A31', '4. podlaží')).toEqual({ floor: '4. podlaží' });
    expect(roomFloor(a, 'A31', undefined)).toEqual({ floor: '4. podlaží' });
    expect(roomFloor(a, 'A31', 'neurčené podlaží')).toEqual({ floor: '4. podlaží' });
  });

  it("keeps IS's floor for a room the plan does not have, and while there is no plan", () => {
    expect(roomFloor(a, 'XYZ', '2. podlaží')).toEqual({ floor: '2. podlaží' });
    expect(roomFloor(undefined, 'A35', '5. podlaží')).toEqual({ floor: '5. podlaží' });
    expect(roomFloor(undefined, 'A35', undefined)).toEqual({ floor: undefined });
  });
});

describe('simplification', () => {
  it('drops points closer to the line than the tolerance', () => {
    expect(dp([[0, 0], [1, 0.1], [2, 0]], 0.3)).toEqual([[0, 0], [2, 0]]);
    expect(dp([[0, 0], [1, 0.5], [2, 0]], 0.3)).toEqual([[0, 0], [1, 0.5], [2, 0]]);
  });

  it('keeps the corners of a ring and drops a nearly straight side point', () => {
    const square = [[0, 0], [5, 0.05], [10, 0], [10, 10], [0, 10]];
    expect(simplifyRing(square, 0.3)).toEqual([[0, 0], [10, 0], [10, 10], [0, 10]]);
  });
});
