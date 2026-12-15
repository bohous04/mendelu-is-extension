// Parsers for the per-term exam pages: the term detail (terminy_info.pl) and the "why can't I
// register" page. The term list itself is parsed once for all features in src/lib/terms.ts.
// Pure: Document in, JSON-safe data out, so the result can go straight into chrome.storage.
import { IsPageError } from '../../lib/is';

export type TermDetail = {
  durationMin: number | undefined;
  teacher: string | undefined;
  note: string | undefined;
};

export class ExamsPageError extends IsPageError {}

const clean = (s: string | null | undefined) => (s ?? '').replace(/\s+/g, ' ').trim();

/** '70 minut', '1 hodina 30 minut', '2 hodiny' → minutes. */
export function parseDuration(text: string): number | undefined {
  const h = text.match(/(\d+)\s*hod/);
  const m = text.match(/(\d+)\s*min/);
  if (!h && !m) return undefined;
  return (h ? Number(h[1]) * 60 : 0) + (m ? Number(m[1]) : 0);
}

/** Key/value table of terminy_info.pl ("Informace o termínu"). */
export function parseTermDetail(doc: Document): TermDetail {
  const values = new Map<string, string>();
  for (const b of doc.querySelectorAll('td > b')) {
    const key = clean(b.textContent);
    const value = b.parentElement?.nextElementSibling;
    if (key.endsWith(':') && value) values.set(key, clean(value.textContent));
  }
  if (!values.has('Termín pro předmět:')) throw new ExamsPageError('Detail termínu se nepodařilo přečíst.');
  const given = (k: string) => {
    const v = values.get(k);
    return v && !/^--.*--$/.test(v) ? v : undefined;
  };
  return {
    durationMin: parseDuration(values.get('Délka trvání akce:') ?? ''),
    teacher: given('Termín vypsal:'),
    note: given('Poznámka:'),
  };
}

/** Reason page (terminy_seznam.pl?zobraz_duvod=1): every line of the table that starts with "Důvod:". */
export function parseBlockReason(doc: Document): string[] {
  const label = Array.from(doc.querySelectorAll('td > b')).find((b) => clean(b.textContent).startsWith('Důvod'));
  const table = label?.closest('table');
  if (!table) throw new ExamsPageError('Důvod se nepodařilo přečíst.');
  return Array.from(table.querySelectorAll('tr'))
    .map((r) => clean(r.lastElementChild?.textContent))
    .filter(Boolean);
}
