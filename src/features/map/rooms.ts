// Pure helpers over parsed room data: search and the equipment wording on the room card.
import type { Equipment } from './parse';

/** Lower case without diacritics and spaces, so "q 02", "Q02" and "studovna pef" match IS names. */
export const fold = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/\s+/g, '');

/** Rooms whose name contains the query: exact name first, then names starting with it, then the rest; alphabetical within each. */
export function searchRooms<R extends { code: string }>(rooms: R[], query: string, limit: number): R[] {
  const q = fold(query);
  if (!q) return [];
  const rank = (r: R) => {
    const c = fold(r.code);
    return c === q ? 0 : c.startsWith(q) ? 1 : c.includes(q) ? 2 : -1;
  };
  return rooms
    .map((r) => ({ r, k: rank(r) }))
    .filter((x) => x.k >= 0)
    .sort((a, b) => a.k - b.k || a.r.code.localeCompare(b.r.code, 'cs', { numeric: true }))
    .slice(0, limit)
    .map((x) => x.r);
}

// IS labels every count as "Počet <genitive plural>"; the card names the thing itself.
const NOUNS: Record<string, string> = {
  'tabulí na fixy': 'Tabule na fixy',
  'tabulí na křídu': 'Tabule na křídu',
  dataprojektorů: 'Dataprojektor',
  'elektrických pláten': 'Elektrické plátno',
  vizualizérů: 'Vizualizér',
  'katedrových počítačů': 'Počítač u katedry',
  'studentských počítačů': 'Studentské počítače',
  televizorů: 'Televize',
  videopřehrávačů: 'Videopřehrávač',
  'zpětných projektorů': 'Zpětný projektor',
};

/** "Počet dataprojektorů: 2" → "Dataprojektor ×2", "Internet: ano" → "Internet"; zero counts and "ne" are left out. */
export function equipmentItems(equipment: Equipment[]): string[] {
  return equipment.flatMap(({ label, value }) => {
    const count = /^Počet (.+)$/.exec(label);
    if (count) {
      const n = Number(value);
      if (!Number.isFinite(n)) return [`${label}: ${value}`];
      if (n === 0) return [];
      const noun = NOUNS[count[1]];
      // An unknown count keeps IS's own wording rather than a guessed noun.
      return noun ? [n > 1 ? `${noun} ×${n}` : noun] : [`${label}: ${n}`];
    }
    if (value === 'ne' || value === '') return [];
    return [value === 'ano' ? label : `${label}: ${value}`];
  });
}
