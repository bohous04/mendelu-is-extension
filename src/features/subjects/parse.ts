// Pure parsers for the IS pages behind the subjects view. Each takes a parsed Document and
// returns plain JSON-safe data (it goes into chrome.storage). Tables are located by their
// header texts, never by position or the volatile tmtab_N / table_N ids.
import { IsPageError } from '../../lib/is';

/** zk = zkouška, zap = zápočet, zak = zakončení kurzu (e.g. sport), kz = klasifikovaný zápočet. */
export type Completion = 'zk' | 'zap' | 'zak' | 'kz' | 'other';
export type Obligation = 'povinny' | 'povinne-volitelny' | 'volitelny' | 'unknown';

export const norm = (s: string | null | undefined) => (s ?? '').replace(/\s+/g, ' ').trim();

/** "4,00", "30 %", "12" → number; anything without digits → null. */
export function num(s: string | null | undefined): number | null {
  const m = norm(s).match(/-?\d+(?:[.,]\d+)?/);
  return m ? Number(m[0].replace(',', '.')) : null;
}

export function idFrom(href: string | null | undefined, param: string): string | null {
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
  const rows = eindexRows(found[0]);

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

/** The subjects of one e-index table (findTables with Kód, Předmět, Uk., Výsledek). */
export function eindexRows({ table, col }: ReturnType<typeof findTables>[number]): EindexRow[] {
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
  const candidates = bodyRows(table, Math.max(...Object.values(c)) + 1);
  for (const tr of candidates) {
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

  // IS lists "Nenalezena žádná vyhovující data." in a row of its own, which is not a candidate; rows we cannot read are a changed page.
  if (candidates.length && !rows.length) throw new IsPageError('E-index: řádky předmětů se nepodařilo přečíst, IS asi změnil stránku');
  return rows;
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
  const LABELS = ['Program:', 'Nutný počet kreditů k odstudování:', 'Počet zapsaných kreditů za celé studium:', 'Počet získaných kreditů za celé studium:'];
  if (!LABELS.some((l) => values.has(l))) throw new IsPageError('Informace o studiu: stránka nerozpoznána, IS asi změnil stránku');
  // IS writes "neuveden" (not stated) instead of 0 before the first obtained credit.
  const credits = (l: string) => (text(l) === 'neuveden' ? 0 : num(text(l)));
  return {
    programme: text('Program:'),
    requiredCredits: credits('Nutný počet kreditů k odstudování:'),
    enrolledTotal: credits('Počet zapsaných kreditů za celé studium:'),
    obtainedTotal: credits('Počet získaných kreditů za celé studium:'),
  };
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
  /** The subject as IS writes it in the box's row: code and name. */
  subject: string;
  /** The topic the student has in the box; '' when none ("volné"). */
  topic: string;
  /** The teacher's instructions as text, '' when there are none, null when IS has some we cannot read (the view says so). */
  instructions: string | null;
  /** The box's read-only detail page in IS, null when its row has no link to it. */
  detailHref: string | null;
};

/** The box's detail page (`podrobnosti=`), its address built from the ids of the row's link; never the upload page. */
function boxDetailHref(cell: Element | undefined): string | null {
  const href = cell?.querySelector('a[href*="odevzdavarny.pl"]')?.getAttribute('href');
  const ids = ['studium', 'obdobi', 'odevzdavarna', 'podrobnosti'].map((name) => [name, idFrom(href, name)]);
  if (!ids[2][1] || !ids[3][1]) return null;
  return `/auth/student/odevzdavarny.pl?${ids.filter(([, id]) => id).map(([name, id]) => `${name}=${id};`).join('')}lang=cz`;
}

/** The text of the box's "Pokyny" icon, which IS keeps as escaped HTML in its onclick (uis.box.open_fixed('1','…')). */
function boxInstructions(cell: Element | undefined): string | null {
  const onclick = cell?.querySelector('[onclick*="open_fixed"]')?.getAttribute('onclick');
  if (!onclick) return '';
  const html = onclick.match(/open_fixed\(\s*'[^']*'\s*,\s*'((?:[^'\\]|\\[\s\S])*)'/)?.[1];
  if (html === undefined) return null;
  const plain = html.replace(/\\([\s\S])/g, (_, c: string) => (c === 'n' || c === 'r' ? ' ' : c));
  const body = new DOMParser().parseFromString(plain, 'text/html').body;
  body.querySelectorAll('p, div, li').forEach((el) => el.append(document.createElement('br')));
  return multiline(body);
}

export function parseSubmissions(doc: Document): Submission[] {
  const out: Submission[] = [];
  const tables = findTables(doc, ['Název předmětu', 'Název', 'Dokdy']);
  // IS shows its three tables even with no box ("Nenalezena žádná vyhovující data."): none is a changed page.
  if (!tables.length) throw new IsPageError('Odevzdávárny: tabulky nenalezeny, IS asi změnil stránku');
  let candidates = 0;
  for (const { table, col } of tables) {
    const state: Submission['state'] = col('Vkládat soubory') >= 0 ? 'open' : col('Body') >= 0 ? 'submitted' : 'closed';
    const cell = (tr: HTMLTableRowElement, name: string): Element | undefined => tr.cells[col(name)];
    for (const tr of bodyRows(table, 5)) {
      candidates++;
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
        subject: norm(tr.cells[col('Název předmětu')].textContent),
        topic: norm(cell(tr, 'Téma')?.textContent).replace(/^volné$/, ''),
        instructions: boxInstructions(cell(tr, 'Pokyny')),
        detailHref: boxDetailHref(cell(tr, 'Podrobnosti')),
      });
    }
  }
  if (candidates && !out.length) throw new IsPageError('Odevzdávárny: řádky se nepodařilo přečíst, IS asi změnil stránku');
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
  /** The syllabus text, as reIS showed it; '' / null / [] when the page has no such section. */
  prerequisites: string;
  goal: string;
  content: { kind: 'outline'; topics: { title: string; note: string; items: string[] }[] } | { kind: 'text'; text: string } | null;
  activities: { headers: string[]; rows: string[][] } | null;
  literature: { group: string; items: string[] }[];
  /** Text sections whose layout the parser does not know; the UI says so and links to IS. */
  unreadable: string[];
};

/** IS lays out nested lists as tables; the rows of the table directly inside `el`, not of deeper ones. */
const ownRows = (el: Element | null | undefined): HTMLTableRowElement[] => {
  const table = el?.querySelector<HTMLTableElement>(':scope > table');
  return table ? [...table.tBodies].flatMap((b) => [...b.rows]) : [];
};

/** Text of `cell` without its nested tables (an item list in a row of its own is read separately). */
const ownText = (nodes: Iterable<Node>) =>
  norm([...nodes].filter((n) => n.nodeName !== 'TABLE').map((n) => n.textContent ?? '').join(' '));

/** A topic row's text: the bold title and what follows it ("(dotace 2/0)"). Text before the bold part means
 * another layout, so the whole text is the title rather than a title cut at the wrong place. */
function topicTitle(body: HTMLTableCellElement): { title: string; note: string } {
  const b = body.querySelector(':scope > b');
  const nodes = [...body.childNodes];
  const before = b ? ownText(nodes.slice(0, nodes.indexOf(b))) : '';
  if (!b || before || !norm(b.textContent)) return { title: ownText(nodes), note: '' };
  return { title: norm(b.textContent), note: ownText(nodes.slice(nodes.indexOf(b) + 1)) };
}

/** "Obsah předmětu": numbered topics (bold title, optional "(dotace …)") each followed by a row of lettered items.
 * Text the layout does not place under a topic fails the section rather than being dropped. */
function syllabusContent(cell: HTMLTableCellElement | undefined): Syllabus['content'] {
  if (!cell) return null;
  const rows = ownRows(cell);
  if (!rows.length) {
    const text = multiline(cell);
    return text ? { kind: 'text', text } : null;
  }
  const topics: { title: string; note: string; items: string[] }[] = [];
  for (const tr of rows) {
    const [head, body] = [tr.cells[0], tr.cells[1]];
    if (body && /^\d+\.$/.test(norm(head?.textContent))) {
      const t = topicTitle(body);
      if (!t.title) throw new IsPageError('Sylabus: téma bez názvu');
      topics.push({ ...t, items: [] });
      continue;
    }
    const nested = body ? ownRows(body) : [];
    const items = nested.length
      ? nested.map((r) => norm(r.cells[r.cells.length - 1]?.textContent)).filter(Boolean)
      : [norm(tr.textContent)].filter(Boolean);
    if (!items.length) continue;
    if (!topics.length) throw new IsPageError('Sylabus: text obsahu před prvním tématem');
    topics[topics.length - 1].items.push(...items);
  }
  if (!topics.length) throw new IsPageError('Sylabus: obsah předmětu nerozpoznán');
  return { kind: 'outline', topics };
}

/** "Studijní literatura a zdroje": a bold group name ("Základní:") followed by a row with a table of entries
 * (or entries separated by <br>). A group that ends up empty fails the section instead of showing an empty list. */
function syllabusLiterature(cell: HTMLTableCellElement | undefined): Syllabus['literature'] {
  if (!cell) return [];
  const rows = ownRows(cell);
  if (!rows.length) {
    const items = multiline(cell).split('\n').filter(Boolean);
    return items.length ? [{ group: '', items }] : [];
  }
  const groups: Syllabus['literature'] = [];
  for (const tr of rows) {
    const td = tr.cells[0];
    if (!td) continue;
    const name = norm(td.querySelector(':scope > b')?.textContent).replace(/:$/, '');
    if (name) {
      groups.push({ group: name, items: [] });
      continue;
    }
    const nested = ownRows(td);
    const items = nested.length ? nested.map((r) => norm(r.textContent)).filter(Boolean) : multiline(td).split('\n').filter(Boolean);
    if (!items.length) continue;
    if (!groups.length) throw new IsPageError('Sylabus: literatura před první skupinou');
    groups[groups.length - 1].items.push(...items);
  }
  if (!groups.length) throw new IsPageError('Sylabus: literatura nerozpoznána');
  if (groups.some((g) => !g.items.length)) throw new IsPageError('Sylabus: skupina literatury bez položek');
  return groups;
}

/** One text section; a layout it does not know (IsPageError) is reported in `unreadable` instead of failing the
 * whole syllabus, whose credits, teachers and requirements other cards need. Any other error is a bug and propagates. */
export function readSection<T>(name: string, unreadable: string[], read: () => T, empty: T): T {
  try {
    return read();
  } catch (e) {
    if (!(e instanceof IsPageError)) throw e;
    unreadable.push(name);
    return empty;
  }
}

/** A section heading row of the syllabus: one cell holding only a bold label ("Obsah předmětu:"). */
function isHeadingRow(tr: Element): boolean {
  const tds = tr.querySelectorAll(':scope > td');
  const b = tds[0]?.querySelector(':scope > b');
  return tds.length === 1 && !!b && norm(b.textContent) !== '' && norm(tds[0].textContent) === norm(b.textContent);
}

export function parseSyllabus(doc: Document): Syllabus {
  const rows = [...doc.querySelectorAll('tr')];
  const pairs = new Map<string, HTMLTableCellElement>();
  const sections = new Map<string, HTMLTableCellElement>();
  rows.forEach((tr, i) => {
    const tds = tr.querySelectorAll<HTMLTableCellElement>(':scope > td');
    const label = norm(tds[0]?.querySelector(':scope > b')?.textContent).replace(/:$/, '');
    if (!label) return;
    if (tds.length === 2 && !pairs.has(label)) pairs.set(label, tds[1]);
    // A heading directly followed by another heading has no text of its own.
    if (tds.length === 1 && !sections.has(label) && rows[i + 1] && !isHeadingRow(rows[i + 1])) {
      const next = rows[i + 1].querySelector<HTMLTableCellElement>(':scope > td');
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
  const actTable = sections.get('Studijní aktivity a metody výuky')?.querySelector('table');
  const unreadable: string[] = [];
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
    prerequisites: norm(pairs.get('Prerekvizity')?.textContent),
    goal: sections.get('Cíl předmětu a studijní výstupy') ? multiline(sections.get('Cíl předmětu a studijní výstupy')!) : '',
    content: readSection('Obsah předmětu', unreadable, () => syllabusContent(sections.get('Obsah předmětu')), null),
    activities: actTable
      ? { headers: headerTexts(actTable), rows: bodyRows(actTable, 2).map((tr) => [...tr.cells].map((c) => norm(c.textContent))) }
      : null,
    literature: readSection('Studijní literatura', unreadable, () => syllabusLiterature(sections.get('Studijní literatura a zdroje')), []),
    unreadable,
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

export const COMPLETION: Record<Completion, { label: string; hint: string }> = {
  zk: { label: 'Zkouška', hint: 'známka A–F' },
  zap: { label: 'Zápočet', hint: 'bez známky' },
  zak: { label: 'Zakončení kurzu', hint: 'stačí absolvovat' },
  kz: { label: 'Klasifikovaný zápočet', hint: 'se známkou' },
  other: { label: 'Jiné ukončení', hint: '' },
};
