// Runtime part of the global IS restyle. The stylesheet itself is injected by the manifest so it
// applies before first paint; this script only covers what CSS cannot know from the page.
import { isClassicHome } from '../lib/classic';
import { purgePersonalData } from '../lib/personal';
import { watchScheme } from '../lib/theme';
import { wrapWideTables } from './wide-tables';

// On the bare IS home the IS+ dashboard (app.tsx) replaces the page and paints its own background
// before it mounts. Flag that case so restyle.css does not paint its page background underneath
// (app.tsx removes the flag again when it steps aside and IS shows through; when it reloads the page
// instead, the next load sets it afresh). Keep this in step with the takeover condition in app.tsx
// (classic-mode param and home paths).
export function dashboardTakesOver(pathname: string, search: string): boolean {
  const isHome = pathname === '/auth/' || (pathname === '/auth/index.pl' && !search);
  return isHome && !isClassicHome(search);
}

// The IS login form, served after logout and, at the requested URL, whenever the session has expired.
const isLoginPage = (doc: ParentNode) => !!doc.querySelector('form[action="/system/login.pl"], input[name="credential_1"]');

// IS bug on the timetable view (katalog/rozvrhy_view.pl): its inline schovat_data(0) looks up
// getElementById('rezervace'), but the hidden input only carries name="rezervace", so the page throws
// "Cannot read properties of null (reading 'style')" on every load, with or without this extension.
// Giving that input the id the script expects lets it finish; the form still submits by name.
export const TIMETABLE_PATH = '/auth/katalog/rozvrhy_view.pl';

type Lookup = {
  getElementById(id: string): unknown;
  querySelector(selector: string): { id: string } | null;
};

export function giveRezervaceInputItsId(doc: Lookup): boolean {
  if (doc.getElementById('rezervace')) return true;
  const input = doc.querySelector('input[type="hidden"][name="rezervace"]:not([id])');
  if (!input) return false;
  input.id = 'rezervace';
  return true;
}

// Subject codes such as EBC-ALG or EXC-KUIS sit in plain table cells that IS lets wrap, so a narrow
// column breaks them at the hyphen ("EBC-" / "ALG"). CSS cannot select by text, so mark those cells.
const SUBJECT_CODE = /^[A-Z][A-Z0-9]{0,7}(-[A-Z0-9]{1,8}){1,3}$/;

export function isSubjectCode(text: string): boolean {
  return SUBJECT_CODE.test(text.trim());
}

type Cell = { childElementCount: number; textContent: string | null; classList: { add(name: string): void } };

export function markSubjectCodeCells(cells: Iterable<Cell>): number {
  let marked = 0;
  for (const cell of cells) {
    if (cell.childElementCount === 0 && isSubjectCode(cell.textContent ?? '')) {
      cell.classList.add('isp-code');
      marked++;
    }
  }
  return marked;
}

// Exam tables put three dates in one cell, "--<br>15.12.2026 12:00<br>15.12.2026 12:00", under a
// three-line header (registration opens / registration closes / sign-off closes). On screen we label
// each date and fold the first two onto one line ("od -- do 16.12.2026 12:00" under the header that
// names both); the text nodes and <br>s stay, so the cell's text, IS's table sorting and the printout
// are unchanged.
const WINDOW_HEADERS: { test: RegExp; labels: [string, string, string] }[] = [
  { test: /Přihlašování od.*Přihlašování do.*Odhlašování do/s, labels: ['od', 'do', 'odhl. do'] },
  { test: /Registration from.*Register until.*Unregister until/s, labels: ['reg. from', 'until', 'unreg. until'] },
];

export function registrationWindowLabels(headerText: string): [string, string, string] | null {
  return WINDOW_HEADERS.find((h) => h.test.test(headerText))?.labels ?? null;
}

// "15.12.2026 12:00" (Czech UI) or "12/15/2026 12:00" (English UI) in local time; null for "--".
export function parseIsDateTime(text: string): number | null {
  const t = text.replace(/\u00a0/g, ' ').trim();
  const cz = /^(\d{1,2})\.(\d{1,2})\.(\d{4})(?:\s+(\d{1,2}):(\d{2}))?$/.exec(t);
  const en = cz ? null : /^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:\s+(\d{1,2}):(\d{2}))?$/.exec(t);
  const m = cz ?? en;
  if (!m) return null;
  const [d, mo] = cz ? [m[1], m[2]] : [m[2], m[1]];
  return new Date(Number(m[3]), Number(mo) - 1, Number(d), Number(m[4] ?? 0), Number(m[5] ?? 0)).getTime();
}

const SOON_MS = 3 * 24 * 60 * 60 * 1000;
export type DueState = 'past' | 'soon' | 'later' | 'none';

export function dueState(text: string, now: number): DueState {
  const at = parseIsDateTime(text);
  if (at === null) return 'none';
  if (at <= now) return 'past';
  return at - now <= SOON_MS ? 'soon' : 'later';
}

const WINDOW_PARTS = ['from', 'to', 'off'] as const;

function significantChildren(cell: Element): ChildNode[] {
  return [...cell.childNodes].filter((n) => n.nodeType !== 3 || (n.textContent ?? '').trim() !== '');
}

// Wraps the three dates of one cell; returns false (and leaves the cell alone) unless the cell is
// exactly text, <br>, text, <br>, text.
export function labelWindowCell(cell: Element, labels: readonly string[], now: number): boolean {
  const nodes = significantChildren(cell);
  const shape = nodes.map((n) => (n.nodeType === 3 ? 't' : n.nodeName === 'BR' ? 'br' : 'x')).join(',');
  if (shape !== 't,br,t,br,t') return false;
  const doc = cell.ownerDocument;
  const wrap = doc.createElement('span');
  wrap.className = 'isp-win';
  let part = 0;
  for (const node of nodes) {
    if (node.nodeType === 3) {
      const span = doc.createElement('span');
      span.className = `isp-win-${WINDOW_PARTS[part]} isp-due-${dueState(node.textContent ?? '', now)}`;
      span.dataset.l = labels[part];
      span.append(node);
      wrap.append(span);
      part++;
    } else {
      wrap.append(node);
    }
  }
  cell.replaceChildren(wrap);
  cell.classList.add('isp-win-cell');
  return true;
}

type WindowColumn = { index: number; count: number; labels: readonly string[] };
const windowColumn = new WeakMap<Element, WindowColumn | null>();

function windowColumnOf(table: HTMLTableElement): WindowColumn | null {
  if (windowColumn.has(table)) return windowColumn.get(table) ?? null;
  const head = table.querySelector(':scope > thead > tr.zahlavi, :scope > tbody > tr.zahlavi');
  if (!head) return null; // header not parsed yet; ask again for the next row
  const cells = (head as HTMLTableRowElement).cells;
  let found: WindowColumn | null = null;
  for (const cell of cells) {
    const labels = registrationWindowLabels(cell.textContent ?? '');
    if (labels) {
      found = { index: cell.cellIndex, count: cells.length, labels };
      cell.classList.add('isp-win-head');
      break;
    }
  }
  windowColumn.set(table, found);
  return found;
}

export function labelWindowRow(row: HTMLTableRowElement, now: number): void {
  if (row.dataset.ispWin !== undefined || row.classList.contains('zahlavi')) return;
  const table = row.closest('table');
  const column = table && windowColumnOf(table);
  if (!column) return;
  row.dataset.ispWin = '';
  // Rows with merged cells do not line up with the header; leave them as IS drew them.
  if (row.cells.length === column.count) labelWindowCell(row.cells[column.index], column.labels, now);
}

// The home page alerts and noticeboard prefix every item with a literal "::" bullet.
export function stripBulletGlyph(text: string): string {
  return text.replace(/^[\s\u00a0]*::[\s\u00a0]*/, '');
}

function stripHomeBullets(root: ParentNode): void {
  for (const el of root.querySelectorAll('.zasadky-container li, .zasadky-container .toast')) {
    const first = el.firstChild;
    if (first?.nodeType === 3 && /^[\s\u00a0]*::/.test(first.textContent ?? '')) {
      first.textContent = stripBulletGlyph(first.textContent ?? '');
      el.classList.add('isp-bullet');
    }
  }
}

// The syllabus (katalog/syllabus.pl) is the one common IS page without a heading: it opens on two
// rows of tabs and then a label/value table. Its first rows name the subject, so show them as the
// page title. Labels follow the syllabus language (the English syllabus uses English labels).
export const SYLLABUS_PATH = '/auth/katalog/syllabus.pl';
const SYLLABUS_LABELS = {
  code: ['Kód předmětu', 'Course code'],
  name: ['Název předmětu česky', 'Course title in English'],
  term: ['Semestr', 'Semester'],
};

export type SyllabusTitle = { name: string; code: string; term: string | null };

const clean = (text: string) => text.replace(/\u00a0/g, ' ').replace(/\s+/g, ' ').trim();

export function syllabusTitle(rows: Iterable<readonly [string, string]>): SyllabusTitle | null {
  const values = new Map<string, string>();
  for (const [label, value] of rows) values.set(clean(label).replace(/:$/, ''), clean(value));
  const pick = (labels: string[]) => labels.map((l) => values.get(l)).find((v) => v) ?? null;
  const name = pick(SYLLABUS_LABELS.name);
  const code = pick(SYLLABUS_LABELS.code);
  return name && code ? { name, code, term: pick(SYLLABUS_LABELS.term) } : null;
}

// The title is created with the hidden attribute and only restyle.css (screen media) shows it, so the
// printed syllabus stays exactly as IS prints it.
function addSyllabusTitle(doc: Document): void {
  const main = doc.querySelector('#stranka > main');
  if (!main || main.querySelector('h1')) return;
  const rows = [...main.querySelectorAll<HTMLTableRowElement>(':scope > table > tbody > tr')]
    .filter((row) => row.cells.length === 2)
    .map((row) => [row.cells[0].textContent ?? '', row.cells[1].textContent ?? ''] as const);
  const title = syllabusTitle(rows);
  if (!title) return;
  const box = doc.createElement('div');
  box.className = 'isp-title';
  box.hidden = true;
  const h1 = doc.createElement('h1');
  h1.textContent = title.name;
  const sub = doc.createElement('div');
  sub.textContent = [title.code, title.term].filter(Boolean).join(' · ');
  box.append(h1, sub);
  main.prepend(box);
}

// IS draws every icon from one ~1 MB SVG sprite (/icons.svg). With a cold cache it can arrive seconds
// after the page, so <html data-isp-icons> marks the moment it has loaded: visual checks wait for
// that instead of guessing a delay.
export function isIconSprite(url: string): boolean {
  return new URL(url, 'https://is.mendelu.cz/').pathname === '/icons.svg';
}

function markIconSpriteLoaded(): void {
  const observer = new PerformanceObserver((list) => {
    if (list.getEntries().some((entry) => isIconSprite(entry.name))) {
      document.documentElement.dataset.ispIcons = '';
      observer.disconnect();
    }
  });
  observer.observe({ type: 'resource', buffered: true });
}

if (typeof location !== 'undefined') {
  // First, so the page's first paint already has the chosen scheme: restyle.css (and the dashboard's
  // boot background in app.tsx) key their dark colours on this attribute.
  watchScheme((scheme) => {
    document.documentElement.dataset.ispTheme = scheme;
  });
  markIconSpriteLoaded();
  if (dashboardTakesOver(location.pathname, location.search)) {
    document.documentElement.dataset.ispDashboard = '';
  }
  if (location.pathname === TIMETABLE_PATH) {
    // The parser runs a microtask checkpoint before each inline script, so the observer fixes the
    // input after it is parsed and before the script that reads it runs.
    const observer = new MutationObserver(() => {
      if (giveRezervaceInputItsId(document)) observer.disconnect();
    });
    observer.observe(document, { childList: true, subtree: true });
    document.addEventListener('DOMContentLoaded', () => observer.disconnect(), { once: true });
  }
  // Label exam date cells row by row while the page is still parsing (a row is complete once the
  // next one arrives), so long exam lists do not reflow after first paint.
  const now = Date.now();
  const rows = new MutationObserver((records) => {
    for (const record of records) {
      for (const node of record.addedNodes) {
        if (node.nodeName === 'TR') {
          const prev = (node as HTMLTableRowElement).previousElementSibling;
          if (prev?.nodeName === 'TR') labelWindowRow(prev as HTMLTableRowElement, now);
        }
      }
    }
  });
  rows.observe(document, { childList: true, subtree: true });
  document.addEventListener(
    'DOMContentLoaded',
    () => {
      rows.disconnect();
      for (const row of document.querySelectorAll<HTMLTableRowElement>('tr:not([data-isp-win])')) labelWindowRow(row, now);
      markSubjectCodeCells(document.querySelectorAll<HTMLTableCellElement>('td.odsazena:not([nowrap])'));
      if (location.pathname === SYLLABUS_PATH) addSyllabusTitle(document);
      // Same breakpoint as the phone layout in restyle.css; after the syllabus title, which reads main > table.
      const phone = matchMedia('(width < 768px)');
      const wrap = () => phone.matches && wrapWideTables(document);
      wrap();
      // Images and the icon sprite can still widen a table after this; a rotation can narrow the page. A box
      // left over after the page widens is unstyled (restyle.css sizes it only on a phone), so it never unwraps.
      addEventListener('load', wrap, { once: true });
      phone.addEventListener('change', wrap);
      if (isLoginPage(document)) {
        // Signed out: nothing the dashboard stored about the last student stays in this browser.
        purgePersonalData().catch((e) => console.error('IS Mendelu+: uložená osobní data se nepodařilo smazat.', e));
      }
      const home = document.querySelector('.zasadky-container');
      if (home) {
        stripHomeBullets(home);
        // The noticeboard fills its list from a script after load.
        new MutationObserver(() => stripHomeBullets(home)).observe(home, { childList: true, subtree: true });
      }
    },
    { once: true },
  );
}
