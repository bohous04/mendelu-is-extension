// Pure parsers for the IS pages behind the subjects view. Each takes a parsed Document and
// returns plain JSON-safe data (it goes into chrome.storage). Tables are located by their
// header texts, never by position or the volatile tmtab_N / table_N ids.

/** zk = zkouška, zap = zápočet, zak = zakončení kurzu (e.g. sport), kz = klasifikovaný zápočet. */
export type Completion = 'zk' | 'zap' | 'zak' | 'kz' | 'other';
export type Obligation = 'povinny' | 'povinne-volitelny' | 'volitelny' | 'unknown';

export const norm = (s: string | null | undefined) => (s ?? '').replace(/\s+/g, ' ').trim();

/** "4,00", "30 %", "12" → number; anything without digits → null. */
export function num(s: string | null | undefined): number | null {
  const m = norm(s).match(/-?\d+(?:[.,]\d+)?/);
  return m ? Number(m[0].replace(',', '.')) : null;
}

function idFrom(href: string | null | undefined, param: string): string | null {
  const m = (href ?? '').match(new RegExp(`[?;&]${param}=(\\d+)`));
  return m ? m[1] : null;
}

/** Cell texts of the header row: thead th, or IS's "tr.zahlavi" rows made of td. */
function headerTexts(table: HTMLTableElement): string[] {
  const head = table.tHead?.rows[0] ?? table.querySelector('tr.zahlavi');
  return head ? [...head.cells].map((c) => norm(c.textContent)) : [];
}

/** Tables whose header contains every name in `required`, with a column lookup by header text. */
export function findTables(root: ParentNode, required: string[]) {
  const out: { table: HTMLTableElement; col: (name: string) => number }[] = [];
  for (const table of root.querySelectorAll('table')) {
    const heads = headerTexts(table);
    if (required.every((r) => heads.includes(r))) out.push({ table, col: (name) => heads.indexOf(name) });
  }
  return out;
}

/** Body rows that have a cell for every header column (skips "Nenalezena žádná vyhovující data."). */
function bodyRows(table: HTMLTableElement, minCells: number): HTMLTableRowElement[] {
  const rows = table.tBodies.length ? [...table.tBodies].flatMap((b) => [...b.rows]) : [...table.rows].slice(1);
  return rows.filter((r) => !r.classList.contains('zahlavi') && r.cells.length >= minCells);
}

/** Text with <br> turned into newlines. */
function multiline(el: Element): string {
  const clone = el.cloneNode(true) as Element;
  clone.querySelectorAll('br').forEach((br) => br.replaceWith('\n'));
  return (clone.textContent ?? '')
    .split('\n')
    .map((l) => norm(l))
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export function completionFromCode(code: string): Completion {
  const c = norm(code).toLowerCase();
  if (c === 'zk') return 'zk';
  if (c === 'záp' || c === 'zap') return 'zap';
  if (c === 'zak') return 'zak';
  if (c === 'kz' || c === 'klz') return 'kz';
  return 'other';
}

function obligationFrom(label: string): Obligation {
  const l = norm(label).toLowerCase();
  if (l === 'povinný') return 'povinny';
  if (l === 'povinně volitelný') return 'povinne-volitelny';
  if (l === 'volitelný') return 'volitelny';
  return 'unknown';
}

// ---------------------------------------------------------------- e-index (pruchod_studiem.pl)

export type EindexRow = {
  id: string;
  code: string;
  name: string;
  obligation: Obligation;
  completionCode: string;
  completion: Completion;
  /** Attempt number when a result exists, else null. */
  attempt: number | null;
  /** Result text as IS shows it, e.g. "výborně (A)", "započteno"; "" while pending. */
  result: string;
  /** Letter grade A–F when the result carries one. */
  grade: string | null;
  resultDate: string;
  /** Credits actually obtained (IS fills the column only after passing). */
  creditsObtained: number | null;
};

export type Eindex = {
  period: string;
  study: string;
  rows: EindexRow[];
  stats: { enrolled: number | null; obtained: number | null; average: number | null };
};

export function parseEindex(doc: Document): Eindex {
  const titulek = doc.querySelector('#titulek');
  const titleBs = titulek ? [...titulek.querySelectorAll('b')].map((b) => norm(b.textContent)) : [];
  const period = titleBs.find((t) => /^(ZS|LS)\s+\d{4}\/\d{4}/.test(t)) ?? '';
  const study = titleBs.find((t) => t !== period) ?? '';

  const found = findTables(doc, ['Kód', 'Předmět', 'Uk.', 'Výsledek']);
  if (!found.length) throw new Error('E-index: tabulka předmětů nenalezena');
  const { table, col } = found[0];
  const c = {
    code: col('Kód'),
    name: col('Předmět'),
    obl: col('Povinnost'),
    uk: col('Uk.'),
    attempt: col('Pokus'),
    result: col('Výsledek'),
    date: col('Zadáno'),
    credits: col('Kredity'),
  };
  const rows: EindexRow[] = [];
  for (const tr of bodyRows(table, Math.max(...Object.values(c)) + 1)) {
    const link = tr.cells[c.name].querySelector<HTMLAnchorElement>('a[href*="syllabus.pl"]');
    const id = idFrom(link?.getAttribute('href'), 'predmet');
    if (!link || !id) continue;
    const oblEl = c.obl >= 0 ? tr.cells[c.obl].querySelector('[aria-label], [title]') : null;
    const result = norm(tr.cells[c.result].textContent);
    const completionCode = norm(tr.cells[c.uk].textContent);
    rows.push({
      id,
      code: norm(tr.cells[c.code].textContent),
      name: norm(link.textContent),
      obligation: obligationFrom(oblEl?.getAttribute('aria-label') ?? oblEl?.getAttribute('title') ?? ''),
      completionCode,
      completion: completionFromCode(completionCode),
      attempt: result ? num(tr.cells[c.attempt]?.textContent) : null,
      result,
      grade: result.match(/\(([A-F])\)\s*$/)?.[1] ?? null,
      resultDate: c.date >= 0 ? norm(tr.cells[c.date].textContent) : '',
      creditsObtained: c.credits >= 0 ? num(tr.cells[c.credits].textContent) : null,
    });
  }

  const stat = (label: string) => {
    for (const tr of doc.querySelectorAll('tr')) {
      const tds = tr.querySelectorAll(':scope > td');
      if (tds.length === 2 && norm(tds[0].textContent) === label) return num(tds[1].textContent);
    }
    return null;
  };
  return {
    period,
    study,
    rows,
    stats: {
      enrolled: stat('Počet zapsaných kreditů za dané studijní období'),
      obtained: stat('Počet získaných kreditů za dané studijní období'),
      average: stat('Průměr z odstudovaných předmětů za dané studijní období'),
    },
  };
}

/** Result classification for display. */
export function resultState(row: Pick<EindexRow, 'result' | 'grade'>): 'pending' | 'passed' | 'failed' | 'other' {
  const r = row.result.toLowerCase();
  if (!r) return 'pending';
  if (row.grade) return row.grade === 'F' ? 'failed' : 'passed';
  if (r.startsWith('nezapočteno') || r.startsWith('nevyhověl') || r.startsWith('nedostatečně')) return 'failed';
  if (r.startsWith('započteno') || r.startsWith('vyhověl')) return 'passed';
  return 'other';
}

// ---------------------------------------------------------------- study info (studium.pl)

export type StudyInfo = { programme: string; requiredCredits: number | null; obtainedTotal: number | null; enrolledTotal: number | null };

/** Reads only the few labels we need; the page also holds personal fields we deliberately ignore. */
export function parseStudyInfo(doc: Document): StudyInfo {
  const values = new Map<string, Element>();
  for (const tr of doc.querySelectorAll('tr')) {
    const tds = tr.querySelectorAll(':scope > td');
    if (tds.length !== 2) continue;
    const label = norm(tds[0].textContent);
    if (label.endsWith(':') && !values.has(label)) values.set(label, tds[1]);
  }
  const text = (l: string) => norm(values.get(l)?.textContent);
  // IS writes "neuveden" (not stated) instead of 0 before the first obtained credit.
  const credits = (l: string) => (text(l) === 'neuveden' ? 0 : num(text(l)));
  return {
    programme: text('Program:'),
    requiredCredits: credits('Nutný počet kreditů k odstudování:'),
    enrolledTotal: credits('Počet zapsaných kreditů za celé studium:'),
    obtainedTotal: credits('Počet získaných kreditů za celé studium:'),
  };
}

// ---------------------------------------------------------------- teacher's notebook (list.pl)

export type AttendanceStatus = 'present' | 'absent' | 'excused' | 'late' | 'early' | 'excluded' | 'elsewhere' | 'none';

const ATTENDANCE: Record<string, AttendanceStatus> = {
  'doch-pritomen': 'present',
  'doch-neomluven': 'absent',
  'doch-omluven': 'excused',
  'doch-pozde': 'late',
  'doch-drivejsi-odchod': 'early',
  'doch-vyloucen': 'excluded',
  'doch-pritomen-jinde': 'elsewhere',
};

export type Occurrence = { date: string; status: AttendanceStatus };
export type TimetableEvent = { label: string; kind: string; occurrences: Occurrence[] };
export type NotebookSubject = {
  id: string;
  code: string;
  name: string;
  events: TimetableEvent[];
  folderHref: string | null;
  assessmentHref: string | null;
  autoHref: string | null;
  testsHref: string | null;
};

/** "23. 9. 2026, 11.00-12.50, Q02 - Účast" → "2026-09-23" */
function isoFromCzDate(s: string): string {
  const m = s.match(/(\d{1,2})\.\s*(\d{1,2})\.\s*(\d{4})/);
  return m ? `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}` : '';
}

export const EVENT_KIND: Record<string, string> = { Př: 'Přednáška', Cv: 'Cvičení', Se: 'Seminář' };

/** Resolves an IS-relative href (e.g. "../dok_server/slozka.pl?id=1") to a same-origin path. */
export function isPath(href: string | null | undefined, page: string): string | null {
  if (!href) return null;
  const u = new URL(href, `https://is.mendelu.cz${page}`);
  return u.origin === 'https://is.mendelu.cz' ? u.pathname + u.search : null;
}

function linkIn(cell: Element | undefined, sel: string): string | null {
  return isPath(cell?.querySelector<HTMLAnchorElement>(sel)?.getAttribute('href'), '/auth/student/list.pl');
}

export function parseNotebook(doc: Document): NotebookSubject[] {
  const table = [...doc.querySelectorAll('table')].find((t) => {
    const first = t.querySelector('tr.zahlavi');
    const texts = first ? [...first.querySelectorAll('td, th')].map((c) => norm(c.textContent)) : [];
    return texts.includes('Předmět') && texts.includes('Rozvrhová akce');
  });
  if (!table) throw new Error('Záznamník: tabulka nenalezena');

  const subjects: NotebookSubject[] = [];
  let current: NotebookSubject | undefined;
  for (const tr of table.querySelectorAll('tr')) {
    if (tr.classList.contains('zahlavi')) continue;
    const cells = [...tr.querySelectorAll<HTMLTableCellElement>(':scope > td')];
    if (!cells.length) continue;
    const link = cells[0].querySelector<HTMLAnchorElement>('a[href*="syllabus.pl"]');
    let rest = cells;
    if (link) {
      const text = norm(link.textContent);
      const sp = text.indexOf(' ');
      const byTitle = (prefix: string) => cells.find((c) => (c.getAttribute('title') ?? '').startsWith(prefix));
      current = {
        id: idFrom(link.getAttribute('href'), 'predmet') ?? '',
        code: sp > 0 ? text.slice(0, sp) : text,
        name: sp > 0 ? text.slice(sp + 1) : text,
        events: [],
        folderHref: linkIn(byTitle('Složka'), 'a[href*="slozka.pl"]'),
        assessmentHref: linkIn(byTitle('Průběžné hodnocení'), 'a[href*="prubezne=1"]'),
        autoHref: linkIn(byTitle('Automatické hodnocení'), 'a[href*="automaticke=1"]'),
        testsHref: linkIn(byTitle('Výsledky testů'), 'a[href*="test=1"]'),
      };
      subjects.push(current);
      rest = cells.slice(1);
    }
    if (!current || !rest.length) continue;
    const label = norm(rest[0].textContent);
    if (!label || label === '-') continue;
    const short = label.startsWith(current.code + ' ') ? label.slice(current.code.length + 1) : label;
    const occurrences: Occurrence[] = rest
      .filter((c) => /^\d+_\d+$/.test(c.id))
      .map((c) => {
        const sysid = c.querySelector('[data-sysid^="doch-"]')?.getAttribute('data-sysid') ?? '';
        return { date: isoFromCzDate(c.getAttribute('title') ?? ''), status: ATTENDANCE[sysid] ?? 'none' };
      });
    current.events.push({ label: short, kind: EVENT_KIND[short.split(' ')[0]] ?? short.split(' ')[0], occurrences });
  }
  return subjects.filter((s) => s.id);
}

// ---------------------------------------------------------------- submission boxes (odevzdavarny.pl)

export type Submission = {
  subjectId: string;
  name: string;
  forWhom: string;
  deadline: string;
  state: 'open' | 'submitted' | 'closed';
  files: number | null;
  points: string;
};

export function parseSubmissions(doc: Document): Submission[] {
  const out: Submission[] = [];
  for (const { table, col } of findTables(doc, ['Název předmětu', 'Název', 'Dokdy'])) {
    const state: Submission['state'] = col('Vkládat soubory') >= 0 ? 'open' : col('Body') >= 0 ? 'submitted' : 'closed';
    for (const tr of bodyRows(table, 5)) {
      const subjectId = idFrom(tr.cells[col('Název předmětu')].querySelector('a')?.getAttribute('href'), 'predmet');
      if (!subjectId) continue;
      out.push({
        subjectId,
        name: norm(tr.cells[col('Název')].textContent),
        forWhom: col('Vypsáno pro') >= 0 ? norm(tr.cells[col('Vypsáno pro')].textContent) : '',
        deadline: norm(tr.cells[col('Dokdy')].textContent),
        state,
        files: col('Počet souborů') >= 0 ? num(tr.cells[col('Počet souborů')].textContent) : null,
        points: col('Body') >= 0 ? norm(tr.cells[col('Body')].textContent) : '',
      });
    }
  }
  return out;
}

// ---------------------------------------------------------------- syllabus (katalog/syllabus.pl)

export type Teacher = { name: string; roles: string[]; personId: string | null };
export type Syllabus = {
  credits: number | null;
  completionText: string;
  type: string;
  language: string;
  hours: string;
  guarantor: Teacher | null;
  teachers: Teacher[];
  requirements: string;
  distribution: { headers: string[]; rows: string[][] } | null;
};

export function parseSyllabus(doc: Document): Syllabus {
  const rows = [...doc.querySelectorAll('tr')];
  const pairs = new Map<string, HTMLTableCellElement>();
  const sections = new Map<string, HTMLTableCellElement>();
  rows.forEach((tr, i) => {
    const tds = tr.querySelectorAll<HTMLTableCellElement>(':scope > td');
    const label = norm(tds[0]?.querySelector(':scope > b')?.textContent).replace(/:$/, '');
    if (!label) return;
    if (tds.length === 2 && !pairs.has(label)) pairs.set(label, tds[1]);
    if (tds.length === 1 && !sections.has(label)) {
      const next = rows[i + 1]?.querySelector<HTMLTableCellElement>(':scope > td');
      if (next) sections.set(label, next);
    }
  });
  if (!pairs.has('Kód předmětu')) throw new Error('Sylabus: stránka nerozpoznána');

  const teachersIn = (cell: Element | undefined): Teacher[] =>
    cell
      ? [...cell.querySelectorAll<HTMLAnchorElement>('a[href*="clovek.pl"]')].map((a) => {
          let roles = '';
          for (let n = a.nextSibling; n && n.nodeName !== 'BR' && n.nodeName !== 'A'; n = n.nextSibling) roles += n.textContent ?? '';
          const m = roles.match(/\(([^)]*)\)/);
          return {
            name: norm(a.textContent),
            roles: m ? m[1].split(',').map(norm).filter(Boolean) : [],
            personId: idFrom(a.getAttribute('href'), 'id'),
          };
        })
      : [];

  const completionText = norm(pairs.get('Způsob ukončení a počet kreditů')?.textContent);
  const distTable = sections.get('Rozložení požadavků na ukončení')?.querySelector('table');
  return {
    credits: num(completionText.match(/(\d+)\s*kredit/)?.[1]),
    completionText: completionText.replace(/\s*\(.*\)\s*$/, ''),
    type: norm(pairs.get('Typ předmětu')?.textContent),
    language: norm(pairs.get('Jazyk výuky')?.textContent),
    hours: pairs.get('Forma výuky a dotace hodin') ? multiline(pairs.get('Forma výuky a dotace hodin')!) : '',
    guarantor: teachersIn(pairs.get('Garant předmětu'))[0] ?? null,
    teachers: teachersIn(pairs.get('Vyučující')),
    requirements: sections.get('Požadavky na ukončení') ? multiline(sections.get('Požadavky na ukončení')!) : '',
    distribution: distTable
      ? {
          headers: headerTexts(distTable),
          rows: bodyRows(distTable, 2).map((tr) => [...tr.cells].map((c) => norm(c.textContent))),
        }
      : null,
  };
}

// ---------------------------------------------------------------- continuous assessment (list.pl?prubezne=1)

export type Sheet =
  | { kind: 'points'; section: string; name: string; items: { label: string; value: string }[]; total: number | null }
  | { kind: 'result'; section: string; name: string; result: string; date: string }
  | { kind: 'table'; section: string; name: string; items: { label: string; value: string }[] }
  | { kind: 'empty'; section: string; name: string };

/** True when the text between a sheet title and the next element says the sheet has no values yet. */
function saysEmpty(title: Element): boolean {
  let text = '';
  for (let n = title.nextSibling; n && !(n instanceof Element && /^(B|BIG|TABLE)$/.test(n.tagName)); n = n.nextSibling) text += n.textContent ?? '';
  return /nemáte dosud zadány žádné hodnoty/.test(norm(text));
}

export function parseAssessment(doc: Document): Sheet[] {
  const root = doc.querySelector('#stranka') ?? doc.body;
  const title = [...root.querySelectorAll('span, b')].find((e) => norm(e.textContent).startsWith('Předmět - '));
  if (!title) throw new Error('Průběžné hodnocení: stránka nerozpoznána');
  const after = (e: Element) => !!(title.compareDocumentPosition(e) & Node.DOCUMENT_POSITION_FOLLOWING);

  const sheets: Sheet[] = [];
  let section = '';
  let pending: { section: string; name: string } | undefined;
  for (const el of root.querySelectorAll('big, b, table')) {
    if (!after(el) || el.closest('table:not(:scope)') || el.closest('.small, .uisLegend')) continue;
    if (el.tagName === 'BIG') {
      pending = undefined;
      section = norm(el.textContent);
    } else if (el.tagName === 'B') {
      if (el.closest('big')) continue;
      pending = undefined;
      const name = norm(el.textContent);
      if (saysEmpty(el)) sheets.push({ kind: 'empty', section, name });
      else pending = { section, name };
    } else if (el.tagName === 'TABLE' && pending) {
      const table = el as HTMLTableElement;
      const heads = headerTexts(table);
      const row = bodyRows(table, heads.length)[0];
      const cells = row ? [...row.cells].map((c) => norm(c.textContent)) : [];
      const at = (h: string) => cells[heads.indexOf(h)] ?? '';
      if (heads.includes('Součet')) {
        sheets.push({
          kind: 'points',
          ...pending,
          items: heads.map((label, i) => ({ label, value: cells[i] ?? '' })).filter((x) => x.label !== 'Součet' && x.label !== 'Slučka' && x.value),
          total: num(at('Součet')),
        });
      } else if (heads.includes('Výsledek')) {
        sheets.push({ kind: 'result', ...pending, result: at('Výsledek'), date: at('Datum') });
      } else {
        sheets.push({ kind: 'table', ...pending, items: heads.map((label, i) => ({ label, value: cells[i] ?? '' })).filter((x) => x.value) });
      }
      pending = undefined;
    }
  }
  return sheets;
}

// ---------------------------------------------------------------- e-tests (list.pl?test=1)

export type TestResult = { name: string; points: number | null; max: number | null; percent: number | null; submitted: string };

export function parseTests(doc: Document): TestResult[] {
  const found = findTables(doc, ['Název testu', 'Dosaženo bodů', 'Max. bodů']);
  if (!found.length) {
    if (norm(doc.body.textContent).includes('Neexistuje žádný')) return [];
    throw new Error('Výsledky testů: tabulka nenalezena');
  }
  const { table, col } = found[0];
  return bodyRows(table, 3).map((tr) => ({
    name: norm(tr.cells[col('Název testu')].textContent),
    points: num(tr.cells[col('Dosaženo bodů')].textContent),
    max: num(tr.cells[col('Max. bodů')].textContent),
    percent: col('Úspěšnost') >= 0 ? num(tr.cells[col('Úspěšnost')].textContent) : null,
    submitted: col('Odevzdáno') >= 0 ? norm(tr.cells[col('Odevzdáno')].textContent) : '',
  }));
}

// ---------------------------------------------------------------- document folder (dok_server/slozka.pl)

export type FileEntry = { name: string; comment: string; author: string; date: string; modified: string; href: string | null; type: string };

export function parseFolder(doc: Document): { files: FileEntry[]; pages: number } {
  const found = findTables(doc, ['Název', 'Vložil']);
  const files: FileEntry[] = [];
  for (const { table, col } of found) {
    const dateCol = col('Datum dokumentu');
    const modCol = col('Modifikace');
    for (const tr of bodyRows(table, 3)) {
      const download = tr.querySelector<HTMLAnchorElement>('a[href*="download="]');
      const mime = download?.querySelector('[data-sysid^="mime-"]')?.getAttribute('data-sysid') ?? '';
      files.push({
        name: norm(tr.cells[col('Název')].textContent),
        comment: col('Komentář') >= 0 ? norm(tr.cells[col('Komentář')].textContent) : '',
        author: norm(tr.cells[col('Vložil')].textContent),
        date: dateCol >= 0 ? norm(tr.cells[dateCol].textContent) : '',
        modified: modCol >= 0 ? norm(tr.cells[modCol].textContent) : '',
        href: isPath(download?.getAttribute('href'), '/auth/dok_server/slozka.pl'),
        type: mime.replace(/^mime-/, '').toUpperCase(),
      });
    }
  }
  const pageNums = [...doc.querySelectorAll<HTMLAnchorElement>('ul.paginator a[href*="on="]')]
    .map((a) => Number(a.getAttribute('href')!.match(/[?;&]on=(-?\d+)/)?.[1]))
    .filter((n) => Number.isFinite(n));
  return { files, pages: pageNums.length ? Math.max(0, ...pageNums) + 1 : 1 };
}

// ---------------------------------------------------------------- exam terms (terminy_seznam.pl)

export type Term = {
  subjectId: string;
  code: string;
  /** "2026-12-16T15:00" (local time, no zone: IS is Europe/Prague and so is the student). */
  start: string;
  room: string;
  kind: string;
  occupancy: string;
  termTypes: string[];
  registerUntil: string;
  unregisterUntil: string;
  infoHref: string | null;
  list: 'registered' | 'open' | 'closed';
};

function isoFromIsDateTime(s: string): string {
  const m = s.match(/(\d{1,2})\.(\d{1,2})\.(\d{4})\s+(\d{1,2}):(\d{2})/);
  return m ? `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}T${m[4].padStart(2, '0')}:${m[5]}` : '';
}

export function parseTerms(doc: Document): Term[] {
  const out: Term[] = [];
  for (const { table, col } of findTables(doc, ['Kód', 'Předmět', 'Datum termínu', 'Druh (forma)'])) {
    const list: Term['list'] = col('Odhlásit') >= 0 ? 'registered' : col('Přihlásit') >= 0 ? 'open' : 'closed';
    const datesCol = [...(table.tHead?.rows[0]?.cells ?? [])].findIndex((c) => norm(c.textContent).startsWith('Přihlašování od'));
    for (const tr of bodyRows(table, 6)) {
      const subjectId = idFrom(tr.cells[col('Předmět')].querySelector('a')?.getAttribute('href'), 'predmet');
      if (!subjectId) continue;
      const dates = datesCol >= 0 ? multiline(tr.cells[datesCol]).split('\n').map(norm) : [];
      const info = tr.querySelector<HTMLAnchorElement>('a[href*="terminy_info.pl"]')?.getAttribute('href');
      out.push({
        subjectId,
        code: norm(tr.cells[col('Kód')].textContent),
        start: isoFromIsDateTime(norm(tr.cells[col('Datum termínu')].textContent)),
        room: col('Kde') >= 0 ? norm(tr.cells[col('Kde')].textContent) : '',
        kind: norm(tr.cells[col('Druh (forma)')].textContent),
        occupancy: col('Přihlášeno') >= 0 ? norm(tr.cells[col('Přihlášeno')].textContent) : '',
        termTypes:
          col('Typ termínu') >= 0
            ? [...tr.cells[col('Typ termínu')].querySelectorAll('[data-sysid^="termin-"]')].map((e) => e.getAttribute('data-sysid')!)
            : [],
        registerUntil: dates[1] && dates[1] !== '--' ? dates[1] : '',
        unregisterUntil: dates[2] && dates[2] !== '--' ? dates[2] : '',
        infoHref: isPath(info, '/auth/student/terminy_seznam.pl'),
        list,
      });
    }
  }
  return out;
}
