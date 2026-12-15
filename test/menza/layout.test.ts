import { describe, expect, it } from 'vitest';
import { extrasOver, packColumns, withoutSide } from '../../src/features/menza/layout';
import type { Dish } from '../../src/features/menza/types';

const dish = (name: string, category: string, student?: number): Dish => ({
  name,
  category,
  allergens: [],
  ...(student !== undefined ? { prices: { student } } : {}),
});

describe('extrasOver', () => {
  const base = [dish('Polévka A', 'Polévka', 12), dish('Řízek', 'Hlavní jídlo', 80), dish('Kaše', 'Příloha', 24)];

  it('returns what the other outlet adds when it serves everything the base does', () => {
    const other = [...base, dish('Zelenina', 'Příloha', 24)];
    expect(extrasOver(base, other)).toEqual([dish('Zelenina', 'Příloha', 24)]);
    expect(extrasOver(base, [...base])).toEqual([]);
  });

  it('is undefined when a base dish is missing or priced differently', () => {
    expect(extrasOver(base, base.slice(1))).toBeUndefined();
    expect(extrasOver(base, [base[0], dish('Řízek', 'Hlavní jídlo', 81), base[2]])).toBeUndefined();
  });

  it('is undefined for an empty base, so an empty day never reads as "the same"', () => {
    expect(extrasOver([], base)).toBeUndefined();
  });
});

describe('packColumns', () => {
  it('puts each item into the currently shortest column, keeping order inside a column', () => {
    expect(packColumns([500, 520, 150, 180, 300], 3)).toEqual([[0], [1], [2, 3, 4]]);
    expect(packColumns([500, 520, 400, 350], 3)).toEqual([[0], [1], [2, 3]]);
    expect(packColumns([300, 300], 3)).toEqual([[0], [1], []]);
  });
});

describe('withoutSide', () => {
  it('finds X dishes that JAK sells with a side for more', () => {
    const x = [dish('Hovězí guláš', 'Hlavní jídlo', 80), dish('Rizoto', 'Hlavní jídlo', 70), dish('Hovězí', 'Hlavní jídlo', 60)];
    const jak = [dish('Hovězí guláš 100g, rýže', 'Hlavní jídlo', 95), dish('Rizoto', 'Hlavní jídlo', 70), dish('Hovězíčko', 'Hlavní jídlo', 99)];
    expect(withoutSide(x, jak).map((d) => d.name)).toEqual(['Hovězí guláš']);
  });
});
