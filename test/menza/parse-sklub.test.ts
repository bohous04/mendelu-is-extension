import { describe, expect, it } from 'vitest';
import { extractMenuPrice, parseDishText, parseSklub, parseWeekRange } from '../../src/features/menza/parse-sklub';
import html from './fixtures/sklub.html?raw';

const now = new Date(2026, 2, 3, 12, 0);

describe('parseSklub', () => {
  const menu = parseSklub(html, now)!;

  it('reads the week range', () => {
    expect(menu.from).toBe('2026-03-02');
    expect(menu.to).toBe('2026-03-06');
  });

  it('turns day lines into dated days with the soup first', () => {
    expect(menu.days.map((d) => d.date)).toEqual(['2026-03-02', '2026-03-03', '2026-03-04']);
    expect(menu.days[0].dishes[0]).toEqual({ name: 'Polévka testovací', allergens: [1, 9], category: 'Polévka' });
  });

  it('keeps letter, weight and allergens of each dish', () => {
    const [, a, b, c] = menu.days[0].dishes;
    expect(a).toEqual({ name: 'Smyšlený řízek, brambory', weight: '120g', allergens: [1, 3, 7], category: 'Hlavní jídlo', label: 'A' });
    expect(b).toMatchObject({ name: 'Knedlíky "domácí" se zelím', weight: '220g', label: 'B' });
    expect(c).toEqual({ name: 'Salát bez gramáže', allergens: [], category: 'Hlavní jídlo', label: 'C' });
  });

  it('handles a day without a soup', () => {
    expect(menu.days[2].dishes).toEqual([{ name: 'Špagety', weight: '300g', allergens: [1, 3], category: 'Hlavní jídlo', label: 'A' }]);
  });

  it('reads the daily menu price', () => {
    expect(menu.menuPrice).toBe(189);
  });

  it('returns null only when the page has no menu block', () => {
    expect(parseSklub('<html><script>{"A":["Nápojový lístek"]}</script></html>', now)).toBeNull();
  });

  it('throws when a menu block is there but cannot be read, instead of reporting "no menu"', () => {
    expect(() => parseSklub('<html>["Menu 2.3.-6.3.2026", unterminated</html>', now)).toThrow(/S-klub/);
    expect(() => parseSklub('<html>["Menu 2.3.-6.3.2026", "Pondělí: x", ]</html>', now)).toThrow(/nečitelný formát/);
    expect(() => parseSklub('<html>["Menu 14.–18.12.2026", "Pondělí: Polévka"]</html>', now)).toThrow(/nečitelný týden/);
  });
});

describe('parseWeekRange', () => {
  it('handles a year only at the end and a December rollover', () => {
    expect(parseWeekRange('Menu 7.12.-11.12.2026', now)).toEqual({ from: '2026-12-07', to: '2026-12-11' });
    expect(parseWeekRange('Menu 29.12.-2.1.2027', now)).toEqual({ from: '2026-12-29', to: '2027-01-02' });
    expect(parseWeekRange('Menu 2. 3. – 6. 3. 2026', now)).toEqual({ from: '2026-03-02', to: '2026-03-06' });
    expect(parseWeekRange('Menu 2.3.2026-6.3.2026', now)).toEqual({ from: '2026-03-02', to: '2026-03-06' });
  });

  it('puts a week without any year in the year it is nearest to now, also across New Year', () => {
    const at = (iso: string) => new Date(`${iso}T12:00:00`);
    expect(parseWeekRange('Menu 29.12.-2.1.', at('2026-12-29'))).toEqual({ from: '2026-12-29', to: '2027-01-02' });
    expect(parseWeekRange('Menu 29.12.-2.1.', at('2027-01-01'))).toEqual({ from: '2026-12-29', to: '2027-01-02' });
    expect(parseWeekRange('Menu 29.12.-2.1.', at('2026-12-21'))).toEqual({ from: '2026-12-29', to: '2027-01-02' });
    expect(parseWeekRange('Menu 7.12.-11.12.', at('2026-12-07'))).toEqual({ from: '2026-12-07', to: '2026-12-11' });
    expect(parseWeekRange('Menu 4.1.-8.1.', at('2026-12-30'))).toEqual({ from: '2027-01-04', to: '2027-01-08' });
  });

  it('rejects other lines', () => {
    expect(parseWeekRange('Menu na tento týden', now)).toBeUndefined();
  });
});

describe('helpers', () => {
  it('splits dish text', () => {
    expect(parseDishText('130g Hovězí po Znojemsku s dušenou rýží (1,10) ')).toEqual({ name: 'Hovězí po Znojemsku s dušenou rýží', weight: '130g', allergens: [1, 10] });
    expect(parseDishText('Smažená sýrová jehla (eidam, gouda), brambory (1, 3)')).toEqual({ name: 'Smažená sýrová jehla (eidam, gouda), brambory', allergens: [1, 3] });
  });

  it('gives no price when it is ambiguous', () => {
    expect(extractMenuPrice('["189 ,-"] ["199 ,-"]')).toBeUndefined();
    expect(extractMenuPrice('["189 ,-"] ["189 ,-"]')).toBe(189);
  });
});
