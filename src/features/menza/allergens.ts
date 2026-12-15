import { useState } from 'preact/hooks';

/** The 14 allergen groups numbered by EU regulation 1169/2011, which both SKM and S-klub use. */
export const ALLERGEN_SHORT: Record<number, string> = {
  1: 'Lepek',
  2: 'Korýši',
  3: 'Vejce',
  4: 'Ryby',
  5: 'Arašídy',
  6: 'Sója',
  7: 'Mléko',
  8: 'Ořechy',
  9: 'Celer',
  10: 'Hořčice',
  11: 'Sezam',
  12: 'Siřičitany',
  13: 'Vlčí bob',
  14: 'Měkkýši',
};

export type Avoided = { list: number[]; has: (n: number) => boolean; toggle: (n: number) => void };

const KEY = 'isplus:menza:avoid';

// A per-viewer preference only: without storage (private mode, blocked site data) it simply starts empty.
function load(): number[] {
  try {
    const v: unknown = JSON.parse(localStorage.getItem(KEY) ?? '[]');
    return Array.isArray(v) ? v.filter((n): n is number => typeof n === 'number') : [];
  } catch {
    return [];
  }
}

export function useAvoided(): Avoided {
  const [list, setList] = useState<number[]>(load);
  return {
    list,
    has: (n) => list.includes(n),
    toggle: (n) => {
      const next = list.includes(n) ? list.filter((x) => x !== n) : [...list, n];
      setList(next);
      try {
        localStorage.setItem(KEY, JSON.stringify(next));
      } catch {
        // Not persisted; the choice still applies for this visit.
      }
    },
  };
}
