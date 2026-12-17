// Pure helpers over parsed room data: search and the equipment wording on the room card.
import type { Equipment } from './parse';

/** Lower case without diacritics and spaces, so "q 02", "Q02" and "studovna pef" match IS names. */
export const fold = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/\s+/g, '');

/**
 * Whether the query itself names the one building all `rooms` are in ("Q01" for rooms of Q): then a building
 * chip on every row repeats what the student just typed.
 */
export function queryNamesBuilding(query: string, rooms: { building?: string }[], labelOf: (code: string) => string): boolean {
  const code = rooms[0]?.building;
  if (!code || rooms.some((r) => r.building !== code)) return false;
  return fold(query).startsWith(fold(labelOf(code)));
}

// Shorter queries would match half the descriptions ("a", "ce").
const MIN_TEXT_QUERY = 3;

/**
 * Whether a passport number ("N1037") answers the query: the whole number, a letter and 3+ digits it starts
 * with, or 3+ digits of it without the letter. Shorter prefixes ("N1") have the shape of room codes and would
 * list most of the campus, whose numbers all start like that.
 */
function numberMatches(number: string, q: string): boolean {
  const n = fold(number);
  if (n === q) return true;
  if (/^[a-z]\d{3,}$/.test(q)) return n.startsWith(q);
  if (/^\d{3,}$/.test(q)) return n.replace(/^[a-z]+/, '').startsWith(q);
  return false;
}

/**
 * Rooms whose name contains the query: exact name first, then names starting with it, then the rest; then
 * a room whose passport number answers it (`numberMatches`); then, for 3+ letters, rooms with a text field
 * (`textOf`: kind, description, department) containing it, each field on its own so a query cannot run across
 * two of them. Within each group shorter names first ("Q0" lists Q01–Q09 before Q01.01), then alphabetically.
 */
export function searchRooms<R extends { code: string; number?: string }>(rooms: R[], query: string, limit: number, textOf?: (r: R) => (string | undefined)[]): R[] {
  const q = fold(query);
  if (!q) return [];
  const rank = (r: R) => {
    const c = fold(r.code);
    if (c === q) return 0;
    if (c.startsWith(q)) return 1;
    if (c.includes(q)) return 2;
    if (r.number && numberMatches(r.number, q)) return 3;
    if (textOf && q.length >= MIN_TEXT_QUERY && textOf(r).some((t) => t && fold(t).includes(q))) return 4;
    return -1;
  };
  return rooms
    .map((r) => ({ r, k: rank(r) }))
    .filter((x) => x.k >= 0)
    .sort((a, b) => a.k - b.k || a.r.code.length - b.r.code.length || a.r.code.localeCompare(b.r.code, 'cs', { numeric: true }))
    .slice(0, limit)
    .map((x) => x.r);
}

/**
 * Buildings whose code or label is the query, then (for 3+ letters) those whose caption contains it,
 * then those whose IS description does, so a building named by the query comes before one that merely houses it.
 */
export function searchBuildings<B extends { code: string; label: string; caption: string | undefined; about: string }>(buildings: B[], query: string): B[] {
  const q = fold(query);
  if (!q) return [];
  const byCode = buildings.filter((b) => fold(b.code) === q || fold(b.label) === q);
  if (q.length < MIN_TEXT_QUERY) return byCode;
  const rest = buildings.filter((b) => !byCode.includes(b));
  const byCaption = rest.filter((b) => fold(b.caption ?? '').includes(q));
  const byAbout = rest.filter((b) => !byCaption.includes(b) && fold(b.about).includes(q));
  return [...byCode, ...byCaption, ...byAbout];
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

/** What the room search matches besides a catalogue room's code and number: its kind, description and department. */
export const catalogText = (r: { kind?: string; description?: string; department?: string }) => [r.kind, r.description, r.department];
