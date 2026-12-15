// Parsers for the IS exam pages ("Přihlašování na zkoušky"). Pure: Document in, JSON-safe data out,
// so the result can go straight into chrome.storage.
//
// Tables are located by the heading text in front of them and columns by their header text, never by
// position or table id (ids differ between the tabs of the same IS app).
//
// Mutating links (prihlasit_ihned, odhlasit_ihned, aktivace) are only checked for presence; their URLs
// are never stored, so nothing downstream can fetch or render them.

export type Section = 'registered' | 'available' | 'blocked';

export type ExamTerm = {
  id: string;
  code: string;
  subject: string;
  /** Local date-time 'YYYY-MM-DDTHH:mm' (IS gives start times only). */
  start: string;
  room: string;
  /** 'zkouška', 'zápočet - průběžný', 'průběžný test 1', ... */
  kind: string;
  /** 'písemná', 'e-test', ... when IS states it. */
  form: string | undefined;
  teacher: string;
  taken: number | undefined;
  capacity: number | undefined;
  /** Which attempts the term is for: 'řádný', '1. opravný', ... */
  attempts: string[];
  regFrom: string | undefined;
  regTo: string | undefined;
  unregTo: string | undefined;
  /** IS links the registration app (terminy_prihlaseni.pl) for this row. */
  hasApp: boolean;
  /** IS offers a one-click register/unregister link right now. */
  canActNow: boolean;
  /** "Stav" in the available table: false = IS marks the term as not suitable for you right now. */
  suitable: boolean | undefined;
  /** IS offers "Zobrazit důvod" (why you cannot register). */
  hasReason: boolean;
};

export type ExamList = {
  registered: ExamTerm[];
  available: ExamTerm[];
  blocked: ExamTerm[];
  studium: string | undefined;
  obdobi: string | undefined;
};

export type TermDetail = {
  durationMin: number | undefined;
  teacher: string | undefined;
  note: string | undefined;
};

export class ExamsPageError extends Error {}

const HEADINGS: Record<string, Section> = {
  'Kde jsem přihlášen?': 'registered',
  'Kam se mohu přihlásit?': 'available',
  'Kam se přihlásit nemohu?': 'blocked',
};

const clean = (s: string | null | undefined) => (s ?? '').replace(/\s+/g, ' ').trim();

/** Text of a cell split at <br>, each part trimmed, empty parts dropped. */
function cellLines(cell: Element): string[] {
  const lines: string[] = [''];
  const walk = (n: Node) => {
    if (n.nodeName === 'BR') lines.push('');
    else if (n.nodeType === 3) lines[lines.length - 1] += n.textContent ?? '';
    else n.childNodes.forEach(walk);
  };
  cell.childNodes.forEach(walk);
  return lines.map(clean).filter(Boolean);
}

/** '16.12.2026 15:00 (st)' or '16. 12. 2026, 15:00 (st)' → '2026-12-16T15:00'; '--' → undefined. */
export function parseIsDateTime(text: string): string | undefined {
  const m = text.match(/(\d{1,2})\.\s*(\d{1,2})\.\s*(\d{4})[,\s]+(\d{1,2}):(\d{2})/);
  if (!m) return undefined;
  const [, d, mo, y, h, mi] = m;
  return `${y}-${mo.padStart(2, '0')}-${d.padStart(2, '0')}T${h.padStart(2, '0')}:${mi}`;
}

/** '70 minut', '1 hodina 30 minut', '2 hodiny' → minutes. */
export function parseDuration(text: string): number | undefined {
  const h = text.match(/(\d+)\s*hod/);
  const m = text.match(/(\d+)\s*min/);
  if (!h && !m) return undefined;
  return (h ? Number(h[1]) * 60 : 0) + (m ? Number(m[1]) : 0);
}

const ATTEMPT_BY_SYSID: Record<string, string> = {
  'termin-radny': 'řádný',
  'termin-opravny-1': '1. opravný',
  'termin-opravny-2': '2. opravný',
  'termin-opravny-3': '3. opravný',
  'termin-povinny': 'povinný',
};

function headerIndex(table: HTMLTableElement): Map<string, number> | undefined {
  const head = Array.from(table.rows).find((r) => r.querySelector(':scope > th'));
  if (!head) return undefined;
  const map = new Map<string, number>();
  Array.from(head.cells).forEach((c, i) => {
    const t = clean(c.textContent);
    // The registration column header is three lines: "Přihlašování od / Přihlašování do / Odhlašování do".
    map.set(t.startsWith('Přihlašování od') ? 'Přihlašování' : t, i);
  });
  return map;
}

function termIdOf(row: Element): string | undefined {
  for (const a of row.querySelectorAll('a[href*="termin="]')) {
    const m = (a.getAttribute('href') ?? '').match(/[?;&]termin=(\d+)/);
    if (m) return m[1];
  }
  return undefined;
}

function parseCapacity(text: string): { taken: number | undefined; capacity: number | undefined } {
  const m = text.match(/(\d+)\s*\/\s*(\d+)/);
  return m ? { taken: Number(m[1]), capacity: Number(m[2]) } : { taken: undefined, capacity: undefined };
}

function parseRow(row: HTMLTableRowElement, cols: Map<string, number>): ExamTerm | undefined {
  const cell = (name: string) => {
    const i = cols.get(name);
    return i === undefined ? undefined : row.cells[i];
  };
  const id = termIdOf(row);
  const dateCell = cell('Datum termínu');
  const start = dateCell ? parseIsDateTime(clean(dateCell.textContent)) : undefined;
  if (!id || !start) return undefined;

  // 'zkouška<br>(písemná)': the form, when given, is in parentheses.
  const druhCell = cell('Druh (forma)');
  const druh = druhCell ? cellLines(druhCell).join(' ') : '';
  const [, kind, form] = druh.match(/^(.*?)\s*\((.*)\)$/) ?? [druh, druh, undefined];
  const reg = cell('Přihlašování') ? cellLines(cell('Přihlašování')!) : [];
  const attempts = Array.from(cell('Typ termínu')?.querySelectorAll('[data-sysid]') ?? []).map((el) => {
    const sysid = el.getAttribute('data-sysid') ?? '';
    return ATTEMPT_BY_SYSID[sysid] ?? (clean(el.getAttribute('aria-label')) || sysid);
  });
  const stav = cell('Stav')?.querySelector('[data-sysid]')?.getAttribute('data-sysid');
  const hrefs = Array.from(row.querySelectorAll('a[href]')).map((a) => a.getAttribute('href') ?? '');

  return {
    id,
    code: clean(cell('Kód')?.textContent),
    // The subject cell also holds the favourite-star icon; only the link text is the name.
    subject: clean(cell('Předmět')?.querySelector('a')?.textContent ?? cell('Předmět')?.textContent),
    start,
    room: clean(cell('Kde')?.textContent),
    kind,
    form: form || undefined,
    teacher: clean(cell('Vypsal')?.textContent),
    ...parseCapacity(clean(cell('Přihlášeno')?.textContent)),
    attempts,
    regFrom: parseIsDateTime(reg[0] ?? ''),
    regTo: parseIsDateTime(reg[1] ?? ''),
    unregTo: parseIsDateTime(reg[2] ?? ''),
    hasApp: hrefs.some((h) => h.includes('terminy_prihlaseni.pl')),
    canActNow: hrefs.some((h) => /prihlasit_ihned|odhlasit_ihned/.test(h)),
    suitable: stav === 'termin-vhodny' ? true : stav === 'termin-nevhodny' ? false : undefined,
    hasReason: hrefs.some((h) => h.includes('zobraz_duvod')),
  };
}

function isTermTable(el: Element): el is HTMLTableElement {
  if (el.tagName !== 'TABLE') return false;
  const cols = headerIndex(el as HTMLTableElement);
  return !!cols && cols.has('Datum termínu') && cols.has('Předmět');
}

/** Parses terminy_seznam.pl (tab "Aktuální termíny"). Throws ExamsPageError when the page is not understood. */
export function parseExamList(doc: Document): ExamList {
  const out: ExamList = { registered: [], available: [], blocked: [], studium: undefined, obdobi: undefined };
  const seen = new Set<Section>();
  let current: Section | undefined;
  let rowsSeen = 0;

  // Document order: each heading <b> claims the term tables that follow it until the next heading.
  for (const el of doc.querySelectorAll('b, table')) {
    if (el.tagName === 'B') {
      const section = HEADINGS[clean(el.textContent)];
      if (section) {
        current = section;
        seen.add(section);
      }
      continue;
    }
    if (!current || !isTermTable(el)) continue;
    const cols = headerIndex(el)!;
    for (const row of el.rows) {
      if (row.querySelector(':scope > th')) continue;
      rowsSeen++;
      const term = parseRow(row, cols);
      if (term) out[current].push(term);
    }
  }

  if (seen.size === 0) throw new ExamsPageError('Stránka se zkouškami nemá očekávané sekce.');
  const parsed = out.registered.length + out.available.length + out.blocked.length;
  if (rowsSeen > 0 && parsed === 0) throw new ExamsPageError('Řádky s termíny se nepodařilo přečíst.');

  const info = doc.querySelector('a[href*="terminy_info.pl"]')?.getAttribute('href') ?? '';
  out.studium = info.match(/[?;&]studium=(\d+)/)?.[1];
  out.obdobi = info.match(/[?;&]obdobi=(\d+)/)?.[1];
  for (const list of [out.registered, out.available, out.blocked]) list.sort((a, b) => a.start.localeCompare(b.start));
  return out;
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
