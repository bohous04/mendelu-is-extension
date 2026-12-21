// Parses the S-klub (Pixie) daily menu from sklubpixie.cz/page-4.
//
// The page is a site-builder export: the menu is not in the DOM but in an embedded JSON state blob,
// as an array of text lines that starts with "Menu 7.12.-11.12.2026". Lines may carry a literal "\n"
// (backslash + n) because the builder escapes its text twice. Expected lines:
//   Menu 7.12.-11.12.2026
//   Pondělí: <soup> (1,3,7)
//   A) 120g <dish> (1,3,7)
import { addDays, makeIso, mondayOf } from './dates';
import type { DayMenu, Dish, SklubMenu } from './types';

const DAYS = ['pondělí', 'úterý', 'středa', 'čtvrtek', 'pátek', 'sobota', 'neděle'];

/** The JSON array starting at `start` (a '['), scanned with string escapes respected. Throws when it is not one. */
function jsonArrayAt(text: string, start: number): unknown[] {
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let i = start; i < text.length; i++) {
    const c = text[i];
    if (inString) {
      if (escaped) escaped = false;
      else if (c === '\\') escaped = true;
      else if (c === '"') inString = false;
    } else if (c === '"') inString = true;
    else if (c === '[') depth++;
    else if (c === ']' && --depth === 0) {
      let v: unknown;
      try {
        v = JSON.parse(text.slice(start, i + 1));
      } catch (e) {
        throw new Error(`S-klub: menu na webu má nečitelný formát (${(e as Error).message})`);
      }
      if (!Array.isArray(v)) throw new Error('S-klub: menu na webu má nečitelný formát');
      return v;
    }
  }
  throw new Error('S-klub: menu na webu má nečitelný formát (neukončený seznam)');
}

/** The menu's text lines; undefined when the page has no "Menu <date>" block at all. */
export function extractMenuLines(html: string): string[] | undefined {
  const at = html.search(/\[\s*"\s*Menu\s+\d/);
  if (at < 0) return undefined;
  return jsonArrayAt(html, at)
    .flatMap((s) => String(s).split(/\\n|\n/))
    .map((s) => s.replace(/\s+/g, ' ').trim())
    .filter(Boolean);
}

/** "Menu 7.12.-11.12.2026" -> both days as ISO; the year may sit only at the end (Dec->Jan rollover). */
export function parseWeekRange(line: string, now: Date): { from: string; to: string } | undefined {
  const m = line.match(/^Menu\s+(\d{1,2})\.\s*(\d{1,2})\.?\s*(\d{4})?\s*[-–—]\s*(\d{1,2})\.\s*(\d{1,2})\.?\s*(\d{4})?/i);
  if (!m) return undefined;
  const [d1, m1, d2, m2] = [m[1], m[2], m[4], m[5]].map(Number);
  const wraps = m2 < m1;
  if (!m[3] && !m[6]) {
    // No year anywhere: the one in which the week lies nearest to now (a December week may end in January, and
    // the January week after it may be read in December).
    const nowMs = now.getTime();
    const distance = (y: number) => Math.abs(Date.UTC(y, m1 - 1, d1) - nowMs);
    const y = [now.getFullYear() - 1, now.getFullYear(), now.getFullYear() + 1].reduce((a, b) => (distance(b) < distance(a) ? b : a));
    return { from: makeIso(y, m1, d1), to: makeIso(y + (wraps ? 1 : 0), m2, d2) };
  }
  const y2 = m[6] ? Number(m[6]) : Number(m[3]) + (wraps ? 1 : 0);
  const y1 = m[3] ? Number(m[3]) : y2 - (wraps ? 1 : 0);
  return { from: makeIso(y1, m1, d1), to: makeIso(y2, m2, d2) };
}

const ALLERGENS_AT_END = /\s*\(\s*(\d+(?:\s*,\s*\d+)*)\s*\)\s*$/;

/** Splits "120g Kuře kung-pao (1,3,7)" into weight, name and allergens. */
export function parseDishText(text: string): { name: string; weight?: string; allergens: number[] } {
  let rest = text.trim();
  let allergens: number[] = [];
  const a = rest.match(ALLERGENS_AT_END);
  if (a) {
    allergens = a[1].split(',').map((n) => Number(n.trim()));
    rest = rest.slice(0, a.index).trim();
  }
  const w = rest.match(/^(\d+\s?(?:g|kg|ml|l|ks))\s+(.+)$/i);
  return w ? { name: w[2].trim(), weight: w[1].replace(/\s/g, ''), allergens } : { name: rest, allergens };
}

/** Daily menu price, from the "189 ,-" text block; undefined when absent or ambiguous. */
export function extractMenuPrice(html: string): number | undefined {
  const found = new Set([...html.matchAll(/\[\s*"\s*(\d{2,4})\s*,-/g)].map((m) => Number(m[1])));
  return found.size === 1 ? [...found][0] : undefined;
}

/**
 * null when the page carries no menu block (nothing published). A menu block we cannot read throws,
 * so a changed page shows up as an error and not as "no menu".
 */
export function parseSklub(html: string, now: Date): SklubMenu | null {
  const lines = extractMenuLines(html);
  if (!lines) return null;
  const range = lines.length ? parseWeekRange(lines[0], now) : undefined;
  if (!range) throw new Error(`S-klub: nečitelný týden menu „${lines[0] ?? ''}“`);
  const monday = mondayOf(range.from);
  const days: DayMenu[] = [];
  let current: DayMenu | undefined;
  for (const line of lines.slice(1)) {
    const day = line.match(/^(\p{L}+)\s*:\s*(.*)$/u);
    const dayIndex = day ? DAYS.indexOf(day[1].toLocaleLowerCase('cs')) : -1;
    if (day && dayIndex >= 0) {
      current = { date: addDays(monday, dayIndex), dishes: [] };
      days.push(current);
      if (day[2].trim()) current.dishes.push({ ...parseDishText(day[2]), category: 'Polévka' });
      continue;
    }
    const dish = line.match(/^([A-Z])\s*\)\s*(.+)$/);
    if (dish && current) {
      const d: Dish = { ...parseDishText(dish[2]), category: 'Hlavní jídlo', label: dish[1] };
      current.dishes.push(d);
    }
  }
  return { ...range, days, menuPrice: extractMenuPrice(html) };
}
