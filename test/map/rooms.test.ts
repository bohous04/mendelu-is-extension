import { describe, expect, it } from 'vitest';
import { catalogText, equipmentItems, fold, queryNamesBuilding, searchBuildings, searchRooms } from '../../src/features/map/rooms';
import { BUILDINGS } from '../../src/features/map/buildings';

const rooms = ['Q01', 'Q02', 'Q10', 'Q102', 'A02', 'Studovna PEF', 'Velká zasedačka PEF', 'Q2'].map((code) => ({ code }));
const codes = (q: string, limit = 10) => searchRooms(rooms, q, limit).map((r) => r.code);

describe('searchRooms', () => {
  it('puts the exact name first, then names starting with the query, then names containing it', () => {
    expect(codes('Q02')).toEqual(['Q02']);
    expect(codes('q1')).toEqual(['Q10', 'Q102']);
    expect(codes('02')).toEqual(['A02', 'Q02', 'Q102']);
    expect(codes('q2')).toEqual(['Q2']);
  });

  it('lists shorter names first within a group, so "Q0" shows Q02 before the Q0x.yy rooms', () => {
    const many = ['Q01.01', 'Q01.02', 'Q01.03', 'Q01.04', 'Q01.05', 'Q01.06', 'Q01.07', 'Q01.08', 'Q02', 'Q01'].map((code) => ({ code }));
    expect(searchRooms(many, 'Q0', 3).map((r) => r.code)).toEqual(['Q01', 'Q02', 'Q01.01']);
  });

  it('ignores case, spaces and diacritics', () => {
    expect(codes('q 02')).toEqual(['Q02']);
    expect(codes('zasedacka')).toEqual(['Velká zasedačka PEF']);
    expect(codes('pef')).toEqual(['Studovna PEF', 'Velká zasedačka PEF']);
  });

  it('returns nothing for an empty query and respects the limit', () => {
    expect(codes('  ')).toEqual([]);
    expect(codes('q', 2)).toHaveLength(2);
  });

  it('folds text for matching', () => {
    expect(fold('Velká  Zasedačka')).toBe('velkazasedacka');
  });
});

describe('searchRooms with the catalogue text', () => {
  const catalogue = [
    { code: 'Q07', number: 'N1037', text: 'Učebna počítačová Počítačová učebna P20+2 Ústav informatiky (ÚI)' },
    { code: 'Q01', number: 'N1009', text: 'Posluchárna Oddělení správy a údržby (OSÚ)' },
    { code: 'Studovna PEF', number: 'N1041', text: 'Studovna Děkanát PEF (DPEF)' },
    { code: 'A01', number: 'N2001', text: 'Posluchárna velká' },
  ];
  const textOf = (r: (typeof catalogue)[number]) => [r.text];
  const find = (q: string) => searchRooms(catalogue, q, 10, textOf).map((r) => r.code);

  it('finds a room by its passport number', () => {
    expect(find('N1037')).toEqual(['Q07']);
    expect(find('n 1037')).toEqual(['Q07']);
  });

  it('finds rooms by kind, description or department from three letters on, after code matches', () => {
    expect(find('počítačová')).toEqual(['Q07']);
    expect(find('informatiky')).toEqual(['Q07']);
    expect(find('poslucharna')).toEqual(['A01', 'Q01']);
    expect(find('údržby')).toEqual(['Q01']);
    expect(find('ui')).toEqual([]);
  });

  it('keeps code matches before text matches', () => {
    const withText = [...catalogue, { code: 'B12', number: 'N3001', text: 'Sklad Studovna' }];
    expect(searchRooms(withText, 'studovna', 10, (r) => [r.text]).map((r) => r.code)).toEqual(['Studovna PEF', 'B12']);
  });

  it('matches a passport number only by enough of it, so "N1" does not list rooms by their numbers', () => {
    expect(find('N1')).toEqual([]);
    expect(find('N10')).toEqual([]);
    expect(find('N103')).toEqual(['Q07']);
    expect(find('1037')).toEqual(['Q07']);
    expect(find('n1009')).toEqual(['Q01']);
    // A short number matches only whole.
    expect(searchRooms([{ code: 'Kancelář', number: 'N11' }], 'N11', 10).map((r) => r.code)).toEqual(['Kancelář']);
  });

  it('matches text within one field, not across two', () => {
    const rooms = [{ code: 'X1', kind: 'Posluchárna', department: 'Oddělení správy' }];
    const hit = (q: string) => searchRooms(rooms, q, 10, catalogText).map((r) => r.code);
    expect(hit('posluchárna')).toEqual(['X1']);
    expect(hit('oddělení správy')).toEqual(['X1']);
    // "…poslucháRNA" + "ODDělení" would match if the fields were joined.
    expect(hit('naodd')).toEqual([]);
  });
});

describe('searchBuildings', () => {
  const labels = (q: string) => searchBuildings(BUILDINGS, q).map((b) => b.label);

  it('finds a building by what is in it, from its caption or its IS description', () => {
    expect(labels('knihovna')).toEqual(['A']);
    expect(labels('PEF')).toEqual(['Q']);
    // Captions first (C and J name the faculty), then descriptions (A houses some of its institutes).
    expect(labels('agronomick')).toEqual(['C', 'J', 'A']);
    expect(labels('Provozně ekonomická')).toEqual(['Q']);
    expect(labels('chemie')).toEqual(['D']);
  });

  it('finds a building by its code or by the label students know', () => {
    expect(labels('q')).toEqual(['Q']);
    expect(labels('D')).toEqual(['D']);
    expect(labels('d_old')).toEqual(['D']);
  });

  it('does not match descriptions on one or two letters', () => {
    expect(labels('ce')).toEqual([]);
    expect(labels('')).toEqual([]);
  });
});

describe('equipmentItems', () => {
  it('names counted items, shows counts above one, names "ano" items and leaves out zero and "ne"', () => {
    expect(
      equipmentItems([
        { label: 'Počet tabulí na fixy', value: '1' },
        { label: 'Počet dataprojektorů', value: '2' },
        { label: 'Počet studentských počítačů', value: '0' },
        { label: 'Internet', value: 'ano' },
        { label: 'Klimatizace', value: 'ne' },
      ]),
    ).toEqual(['Tabule na fixy', 'Dataprojektor ×2', 'Internet']);
  });

  it('keeps IS wording for counts and values it does not know', () => {
    expect(
      equipmentItems([
        { label: 'Počet hologramů', value: '3' },
        { label: 'Ozvučení', value: 'mobilní' },
        { label: 'Počet tabulí na fixy', value: 'neuvedeno' },
      ]),
    ).toEqual(['Počet hologramů: 3', 'Ozvučení: mobilní', 'Počet tabulí na fixy: neuvedeno']);
  });
});

describe('queryNamesBuilding', () => {
  const label = (code: string) => (code === 'QA' ? 'Q' : code);
  const rooms = (...b: (string | undefined)[]) => b.map((building, i) => ({ code: `X${i}`, building }));

  it('is the building every hit is in, when the query starts with its label', () => {
    expect(queryNamesBuilding('q 01', rooms('QA', 'QA'), label)).toBe(true);
    expect(queryNamesBuilding('Q', rooms('QA'), label)).toBe(true);
  });
  it('is false for hits in several buildings, without a building, or a query not naming it', () => {
    expect(queryNamesBuilding('Q01', rooms('QA', 'B'), label)).toBe(false);
    expect(queryNamesBuilding('Q01', rooms('QA', undefined), label)).toBe(false);
    expect(queryNamesBuilding('laboratoř', rooms('QA'), label)).toBe(false);
    expect(queryNamesBuilding('Q01', [], label)).toBe(false);
  });
});
