import type { Dish } from './types';

const key = (d: Dish) => `${d.category}\u0000${d.name}\u0000${d.prices?.student ?? ''}`;

/**
 * The dishes `other` serves beyond `base`, when it serves every base dish with the same name and student
 * price; undefined when the two menus really differ. Výdejna Akademie gets its lunches from Menza JAK,
 * so on most days its menu is JAK's plus a side or two.
 */
export function extrasOver(base: Dish[], other: Dish[]): Dish[] | undefined {
  if (!base.length) return undefined;
  const have = new Set(other.map(key));
  if (!base.every((d) => have.has(key(d)))) return undefined;
  const inBase = new Set(base.map(key));
  return other.filter((d) => !inBase.has(key(d)));
}

/** Masonry by estimated height: each item goes to the shortest column so far. Returns item indexes. */
export function packColumns(heights: number[], columns: number): number[][] {
  const cols = Array.from({ length: columns }, () => ({ items: [] as number[], height: 0 }));
  heights.forEach((h, i) => {
    const target = cols.reduce((a, b) => (b.height < a.height ? b : a));
    target.items.push(i);
    target.height += h;
  });
  return cols.map((c) => c.items);
}

/**
 * Výdejna X dishes that Menza JAK sells with a side in the name ("Hovězí po stroganovsku" vs
 * "Hovězí po stroganovsku 100g, basmati rýže") for more. X makes its sides on the spot and the SKM
 * menu leaves them out, so the same dish looks cheaper there.
 */
export function withoutSide(x: Dish[], jak: Dish[]): Dish[] {
  return x.filter((d) => {
    const price = d.prices?.student;
    if (price === undefined) return false;
    // The JAK name continues with an optional weight and then ", <side>".
    return jak.some((j) => j.name.startsWith(d.name) && /^(\s*\d+\s?g)?\s*,/.test(j.name.slice(d.name.length)) && (j.prices?.student ?? 0) > price);
  });
}
