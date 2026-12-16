// The baked-in footprints (scripts/campus-buildings.mjs): which IS building codes are placed, with what
// evidence, and where the map puts their labels.
import { describe, expect, it } from 'vitest';
import data from '../../src/features/map/buildings.json';
import { BUILDINGS, FOOTPRINTS, footprintOf, labelOf, metaOf } from '../../src/features/map/buildings';
import { labelPoint, type LonLat } from '../../src/features/map/geometry';

// The buildings IS lists for Brno - Černá Pole (/auth/mistnosti/index.pl?areal=1), December 2026.
const IS_CODES = ['A', 'B', 'C', 'D_old', 'E', 'F10', 'J', 'M', 'N', 'P', 'Q', 'R', 'T', 'X'];

function inside([x, y]: LonLat, ring: LonLat[]): boolean {
  let c = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [[xi, yi], [xj, yj]] = [ring[i], ring[j]];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c;
  }
  return c;
}

describe('building footprints', () => {
  it('places every Černá Pole building but F10, which stays "poloha neznámá"', () => {
    const placed = data.features.map((f) => f.properties.code);
    const unplaced = data.unplaced.map((u) => u.code);
    expect([...placed, ...unplaced].sort()).toEqual([...IS_CODES].sort());
    expect(unplaced).toEqual(['F10']);
    expect(footprintOf('F10')).toBeUndefined();
    expect(footprintOf('Q')?.code).toBe('Q');
  });

  it('maps IS D_old to the OSM building named D', () => {
    const d = data.features.find((f) => f.properties.code === 'D_old')!;
    expect(d.properties.evidence).toMatch(/OSM name=D;/);
  });

  it('records a distinct OSM way and evidence for each placement, and a reason for each unplaced code', () => {
    const ways = data.features.map((f) => f.properties.osm);
    expect(new Set(ways).size).toBe(ways.length);
    for (const w of ways) expect(w).toMatch(/^way\/\d+$/);
    for (const f of data.features) expect(f.properties.evidence).toMatch(/OSM name=/);
    for (const u of data.unplaced) expect(u.reason.length).toBeGreaterThan(20);
    expect(data.attribution).toBe('© OpenStreetMap contributors');
    expect(data.license).toMatch(/^ODbL/);
  });

  it('has closed rings on the campus', () => {
    for (const { code, ring } of FOOTPRINTS) {
      expect(ring.length, code).toBeGreaterThanOrEqual(4);
      expect(ring[0], code).toEqual(ring[ring.length - 1]);
      for (const [lon, lat] of ring) {
        expect(lon).toBeGreaterThan(16.61);
        expect(lon).toBeLessThan(16.62);
        expect(lat).toBeGreaterThan(49.208);
        expect(lat).toBeLessThan(49.214);
      }
    }
  });

  it('puts each label inside its building', () => {
    for (const { code, ring } of FOOTPRINTS) expect(inside(labelPoint(ring), ring), code).toBe(true);
  });
});

describe('building captions', () => {
  it('describes every IS building and records where each description comes from', () => {
    expect(BUILDINGS.map((b) => b.code).sort()).toEqual([...IS_CODES].sort());
    for (const b of data.buildings) expect(b.source, b.code).toMatch(/IS|OSM/);
  });

  it('shows D for IS\'s D_old and keeps every other code', () => {
    expect(labelOf('D_old')).toBe('D');
    expect(labelOf('Q')).toBe('Q');
    expect(labelOf('Z99')).toBe('Z99');
    expect(footprintOf('D_old')?.label).toBe('D');
  });

  it('captions the buildings IS describes, and leaves the undescribed ones without a guess', () => {
    expect(metaOf('Q')?.caption).toBe('Provozně ekonomická fakulta (PEF)');
    expect(metaOf('A')?.caption).toMatch(/knihovna/);
    for (const code of ['M', 'X']) expect(metaOf(code)?.caption, code).toBeUndefined();
  });
});

describe('labelPoint', () => {
  it('uses the centroid of a convex shape', () => {
    const square: LonLat[] = [[0, 0], [2, 0], [2, 2], [0, 2], [0, 0]];
    expect(labelPoint(square)).toEqual([1, 1]);
  });

  it('moves into the shape when the centroid of a U falls in its gap', () => {
    // A U open to the top: the centroid lies in the gap between the arms.
    const u: LonLat[] = [[0, 0], [6, 0], [6, 6], [5, 6], [5, 1], [1, 1], [1, 6], [0, 6], [0, 0]];
    const p = labelPoint(u);
    expect(inside(p, u)).toBe(true);
  });
});
