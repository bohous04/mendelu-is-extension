import { describe, expect, it } from 'vitest';
import { equipmentItems, fold, searchRooms } from '../../src/features/map/rooms';

const rooms = ['Q01', 'Q02', 'Q10', 'Q102', 'A02', 'Studovna PEF', 'Velká zasedačka PEF', 'Q2'].map((code) => ({ code }));
const codes = (q: string, limit = 10) => searchRooms(rooms, q, limit).map((r) => r.code);

describe('searchRooms', () => {
  it('puts the exact name first, then names starting with the query, then names containing it', () => {
    expect(codes('Q02')).toEqual(['Q02']);
    expect(codes('q1')).toEqual(['Q10', 'Q102']);
    expect(codes('02')).toEqual(['A02', 'Q02', 'Q102']);
    expect(codes('q2')).toEqual(['Q2']);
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
