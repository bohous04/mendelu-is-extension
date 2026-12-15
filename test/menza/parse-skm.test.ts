import { describe, expect, it } from 'vitest';
import { decodeEntities, headingDate, parseCzNumber, parseSkm, pizzaName, sentenceCase } from '../../src/features/menza/parse-skm';
import html from './fixtures/skm.html?raw';

describe('parseSkm', () => {
  const menu = parseSkm(html);

  it('reads every dated day of an outlet', () => {
    expect(menu.outlets.x?.map((d) => d.date)).toEqual(['2026-03-02', '2026-03-03']);
    expect(menu.outlets.jak?.map((d) => d.date)).toEqual(['2026-03-02', '2026-03-03']);
  });

  it('keeps categories, names, allergens and decodes entities', () => {
    const [soup, main, curry, burger] = menu.outlets.x![0].dishes;
    expect(soup).toMatchObject({ name: 'Polévka testovací', category: 'Polévka', allergens: [3, 9] });
    expect(main).toMatchObject({ name: 'Fiktivní řízek & brambor 120g', category: 'Hlavní jídlo', allergens: [1, 7, 1001] });
    expect(curry.allergens).toEqual([]);
    expect(burger.category).toBe('Gril bar burger X');
  });

  it('maps prices by the header title, not by column position', () => {
    const [soup, main, curry] = menu.outlets.x![0].dishes;
    expect(soup.prices).toEqual({ external: 14, student: 12, employee: 10 });
    expect(main.prices).toEqual({ external: 110.6, student: 75.9, employee: 41.2 });
    // An empty student cell stays missing instead of turning into 0.
    expect(curry.prices).toEqual({ external: 99, employee: 40 });
    // Second table swaps the column order.
    expect(menu.outlets.x![1].dishes[0].prices).toEqual({ student: 70, external: 105 });
  });

  it('returns an empty day for a table without dishes', () => {
    expect(menu.outlets.jak![1].dishes).toEqual([]);
    expect(menu.outlets.jak![0].dishes[0]).toMatchObject({ name: 'Rýže', category: 'Příloha' });
  });

  it('reports a missing outlet as undefined, not as an empty menu', () => {
    expect(menu.outlets.ka).toBeUndefined();
  });

  it('does not leak the employee-only outlet into the student outlets', () => {
    const names = Object.values(menu.outlets).flatMap((days) => days!.flatMap((d) => d.dishes.map((x) => x.name)));
    expect(names).not.toContain('Jen pro zaměstnance');
  });

  it('merges gluten-free pizzas into the regular row', () => {
    expect(menu.pizza).toEqual([
      { name: 'Testovací', allergens: [1, 7], prices: { external: 120, student: 85, employee: 60 }, glutenFree: { external: 135, student: 99, employee: 70 } },
      { name: 'Čtyři druhy sýrů', allergens: [7], prices: { external: 125, student: 88, employee: 62 } },
    ]);
  });

  it('collects allergen names from the tooltips', () => {
    expect(menu.allergenNames[7]).toBe('Mléko a výrobky z něj');
    expect(menu.allergenNames[1001]).toBe('pšenice');
  });

  it('finds nothing on an unrelated page', () => {
    expect(parseSkm('<html><body><h3>Úterý 3. 3. 2026</h3></body></html>')).toEqual({ outlets: {}, allergenNames: {} });
  });
});

describe('helpers', () => {
  it('parses dates from headings', () => {
    expect(headingDate('Úterý 15. 12. 2026')).toBe('2026-12-15');
    expect(headingDate('Aktuální nabídka')).toBeUndefined();
  });

  it('parses Czech numbers', () => {
    expect(parseCzNumber('80,20')).toBe(80.2);
    expect(parseCzNumber(' 12 ')).toBe(12);
    expect(parseCzNumber('')).toBeUndefined();
    expect(parseCzNumber('-')).toBeUndefined();
  });

  it('normalises shouting text', () => {
    expect(sentenceCase('GRIL BAR BURGER X')).toBe('Gril bar burger X');
    expect(sentenceCase('Hlavní jídlo')).toBe('Hlavní jídlo');
    expect(pizzaName('09. PIZZA SMETANOVO-SÝROVÁ')).toEqual({ name: 'Smetanovo-sýrová', glutenFree: false });
    expect(pizzaName('24.  BZL MENDELKA')).toEqual({ name: 'Mendelka', glutenFree: true });
  });

  it('decodes entities', () => {
    expect(decodeEntities('a &amp; b &#269; &#x10D; &nbsp;&unknown;')).toBe('a & b č č  &unknown;');
  });
});
