// The one fetcher, parser and cache of an IS document folder (dok_server/slozka.pl): all its files
// (IS pages them 10 at a time) and its subfolders. Rozvrh and Předměty show the same folder from here.
import { personalKey, useCached } from './cache';
import { isPath, norm, param, readTable, type IsTable } from './html';
import { assertIsUrlWithoutMutation, assertSafeIsUrl, fetchIsDocument, IsPageError, UnsafeIsUrlError } from './is';
import { parseIsDate } from './time';

export type FolderFile = {
  name: string;
  comment: string;
  author: string;
  /** 'YYYY-MM-DD' of "Datum dokumentu" and "Modifikace", when IS fills them. */
  date: string | undefined;
  modified: string | undefined;
  /** Same-origin download path; null for a record without a file. */
  href: string | null;
  /** Same-origin path of the record's page in IS (dokumenty_cteni.pl), the only way to read a record without a file. */
  view: string | null;
  /** File extension as IS labels the icon: 'pdf', 'pptx', ... */
  type: string | undefined;
  /** Set on an attachment (a second download of a document, `pril=1`): the name of its document. */
  attachmentOf?: string;
};

/**
 * `total` is the document count IS states; undefined when the page does not state one. `capped`: IS has
 * more pages than fetchFolder reads (MAX_PAGES), so files may be missing even without a stated total.
 */
export type Folder = { files: FolderFile[]; total: number | undefined; capped: boolean; subfolders: { id: string; name: string }[] };

/** A date IS may leave empty; anything else must parse. */
function optionalDate(text: string): string | undefined {
  if (!text) return undefined;
  const iso = parseIsDate(text);
  if (!iso) throw new IsPageError(`Složka: nečitelné datum „${text}“`);
  return iso;
}

/** One page of slozka.pl: its files, the folder's document count, page count and subfolders. */
export function parseFolderPage(doc: Document): Omit<Folder, 'capped'> & { pages: number } {
  const tables = [...doc.querySelectorAll('table')].map(readTable).filter((t): t is IsTable => !!t);
  const fileTables = tables.filter((t) => t.col('Název') >= 0 && t.col('Vložil') >= 0);
  if (!fileTables.length) throw new IsPageError('Složka: chybí tabulka dokumentů');
  const files: FolderFile[] = [];
  for (const t of fileTables) {
    const cell = (row: HTMLTableRowElement, name: string) => (t.col(name) >= 0 ? norm(row.cells[t.col(name)].textContent) : '');
    for (const row of t.rows) {
      if (row.cells.length !== t.headers.length) throw new IsPageError('Složka: řádek tabulky neodpovídá záhlaví');
      const download = row.querySelector('a[href*="download="]:not([href*="pril="])');
      const mime = (a: Element | null) => a?.querySelector('[data-mime]')?.getAttribute('data-mime')?.toLowerCase() || undefined;
      const doc: FolderFile = {
        name: cell(row, 'Název'),
        comment: cell(row, 'Komentář'),
        author: cell(row, 'Vložil'),
        date: optionalDate(cell(row, 'Datum dokumentu')),
        modified: optionalDate(cell(row, 'Modifikace')),
        href: isPath(download?.getAttribute('href'), '/auth/dok_server/slozka.pl'),
        view: isPath(row.querySelector('a[href*="dokumenty_cteni.pl"]')?.getAttribute('href'), '/auth/dok_server/slozka.pl'),
        type: mime(download),
      };
      files.push(doc);
      // Attachments: further downloads of the same document (e.g. slides as HTML next to the PDF). IS names
      // each one on its icon; one it does not name is labelled after its document, never left out.
      for (const a of row.querySelectorAll('a[href*="download="][href*="pril="]')) {
        const named = a.querySelector('[data-mime]');
        const name = norm(named?.getAttribute('title') || named?.getAttribute('aria-label') || '');
        files.push({
          ...doc,
          name: name || `Příloha k „${doc.name}“`,
          href: isPath(a.getAttribute('href'), '/auth/dok_server/slozka.pl'),
          type: mime(a),
          attachmentOf: doc.name,
        });
      }
    }
  }
  const sub = tables.find((t) => t.col('Název') >= 0 && t.col('Vstup do složky') >= 0);
  const subfolders = (sub?.rows ?? []).flatMap((row) => {
    const id = param(row.querySelector('a[href*="slozka.pl"]')?.getAttribute('href'), 'id');
    const name = norm(row.cells[sub!.col('Název')].textContent);
    return id && name ? [{ id, name }] : [];
  });
  const total = /dokumenty \(\d+ - \d+ z (\d+)\)/.exec(norm(doc.body?.textContent))?.[1];
  const pageNums = [...doc.querySelectorAll('ul.paginator a[href*="on="]')].flatMap((a) => param(a.getAttribute('href'), 'on') ?? []).map(Number);
  return { files, total: total ? Number(total) : undefined, pages: pageNums.length ? Math.max(...pageNums) + 1 : 1, subfolders };
}

// 60 files: enough for a subject's materials without walking a huge shared folder.
const MAX_PAGES = 6;

// Three slozka.pl requests at a time across every folder on screen (pages and subfolders alike), as
// for the other per-item IS fetches.
const MAX_IN_FLIGHT = 3;
let inFlight = 0;
const waiting: (() => void)[] = [];

/** Runs `task` once a request slot is free. A finished task hands its slot straight to the next waiting one. */
export async function limited<T>(task: () => Promise<T>): Promise<T> {
  if (inFlight < MAX_IN_FLIGHT) inFlight++;
  else await new Promise<void>((r) => waiting.push(r));
  try {
    return await task();
  } finally {
    const next = waiting.shift();
    if (next) next();
    else inFlight--;
  }
}

/** All pages (up to MAX_PAGES) of the folder `folderHref` links to. */
export async function fetchFolder(folderHref: string, signal: AbortSignal): Promise<Folder> {
  const id = param(folderHref, 'id');
  if (!id) throw new IsPageError(`Neznámá složka: ${folderHref}`);
  const page = (on: number) =>
    limited(() => fetchIsDocument(`/auth/dok_server/slozka.pl?id=${id};typ=mod;on=${on};lang=cz`, signal)).then(parseFolderPage);
  const first = await page(0);
  const rest = await Promise.all(Array.from({ length: Math.min(first.pages, MAX_PAGES) - 1 }, (_, i) => page(i + 1)));
  // A file uploaded while the pages load shifts them, so one file can show up on two pages.
  const seen = new Set<string>();
  const files = [...first.files, ...rest.flatMap((p) => p.files)].filter((f) => {
    if (!f.href) return true;
    if (seen.has(f.href)) return false;
    seen.add(f.href);
    return true;
  });
  return { files, total: first.total, capped: first.pages > MAX_PAGES, subfolders: first.subfolders };
}

/** Same-origin path of a subfolder, for fetchFolder and for opening it in IS. */
export const subfolderHref = (id: string) => `/auth/dok_server/slozka.pl?id=${id};lang=cz`;

/** The date a file is listed under: the document date, else the modification date. */
export const fileDate = (f: FolderFile) => f.date ?? f.modified;

/** A lesson number teachers put in the comment ("Přednáška 10", "Cvičení 3"), with its short label. */
export function lessonLabel(comment: string): { kind: 'Př.' | 'Cv.'; n: number; label: string } | undefined {
  const m = /^(Přednáška|Cvičení)\s*(\d+)$/.exec(comment.trim());
  if (!m) return undefined;
  const kind = m[1] === 'Přednáška' ? 'Př.' : 'Cv.';
  return { kind, n: Number(m[2]), label: `${kind} ${m[2]}` };
}

/**
 * Newest first; undated files last; files of one day by lesson number, then by name. A folder where every
 * file is a numbered lesson of one kind goes by the number alone: teachers often upload several at once.
 */
export function newestFirst(files: FolderFile[]): FolderFile[] {
  const no = new Map(files.map((f) => [f, lessonLabel(f.comment)]));
  const kinds = new Set([...no.values()].map((l) => l?.kind));
  const byNumber = files.length > 1 && kinds.size === 1 && !kinds.has(undefined);
  const num = (a: FolderFile, b: FolderFile) => (no.get(b)?.n ?? 0) - (no.get(a)?.n ?? 0);
  const date = (a: FolderFile, b: FolderFile) => (fileDate(b) ?? '').localeCompare(fileDate(a) ?? '');
  // An attachment sorts as its document; the stable sort then keeps it right after it, in IS order.
  const key = (f: FolderFile) => f.attachmentOf ?? f.name;
  return [...files].sort((a, b) => (byNumber ? num(a, b) || date(a, b) : date(a, b) || num(a, b)) || key(a).localeCompare(key(b), 'cs'));
}

/**
 * The first `n` documents of an ordered list, each with the attachments that follow it, so a shortened list
 * never cuts a document from its attachments. `hidden` counts every file left out, attachments included.
 */
export function firstDocuments(files: FolderFile[], n: number): { shown: FolderFile[]; hidden: number } {
  let docs = 0;
  const cut = files.findIndex((f) => !f.attachmentOf && ++docs > n);
  return cut < 0 ? { shown: files, hidden: 0 } : { shown: files.slice(0, cut), hidden: files.length - cut };
}

/** A subfolder name without the "EBC-TZI / " IS puts in front; another subject's code is kept as a tag. */
export function folderName(name: string, code: string | undefined): { name: string; tag?: string } {
  const m = /^([A-Z][A-Z0-9]*(?:-[A-Z0-9]+)+) \/ (.+)$/.exec(name);
  if (!m) return { name };
  return m[1] === code ? { name: m[2] } : { name: m[2], tag: m[1] };
}

// Up to this many files the whole folder is shown open; beyond it only the subfolder with the newest file.
const OPEN_ALL_UP_TO = 25;

/** The subfolders to show open once all of them are loaded. */
export function openGroups(root: Folder, subs: { id: string; folder: Folder }[]): Set<string> {
  if (folderCount([root, ...subs.map((s) => s.folder)]) <= OPEN_ALL_UP_TO) return new Set(subs.map((s) => s.id));
  const newest = (f: Folder) => f.files.map((x) => fileDate(x) ?? '').reduce((a, b) => (a > b ? a : b), '');
  let best: string | undefined;
  let date = newest(root);
  for (const s of subs) {
    if (newest(s.folder) > date) [best, date] = [s.id, newest(s.folder)];
  }
  return new Set(best ? [best] : []);
}

/** Files in the given folders: documents as IS counts them (or as fetched, when IS states no count), plus
 * the attachments fetched, each of which the panel lists as a file. */
export function folderCount(folders: Folder[]): number {
  return folders.reduce((n, f) => {
    const attachments = f.files.filter((x) => x.attachmentOf).length;
    return n + (f.total ?? f.files.length - attachments) + attachments;
  }, 0);
}

/** The IS page of a record without a file (dokumenty_cteni.pl), for a link the user opens. */
export function recordUrl(href: string): URL {
  const url = new URL(href, 'https://is.mendelu.cz/');
  assertIsUrlWithoutMutation(url);
  if (url.pathname !== '/auth/dok_server/dokumenty_cteni.pl') throw new UnsafeIsUrlError(`not a record page: ${url.pathname}`);
  return url;
}

/** "1 soubor", "3 soubory", "5 souborů". */
export const filesWord = (n: number) => `${n} ${n === 1 ? 'soubor' : n >= 2 && n <= 4 ? 'soubory' : 'souborů'}`;

/** How much of a folder was fetched, when not all of it was (past MAX_PAGES); `total` when IS states it. */
/** IS counts documents, so attachments are left out of `shown`. */
export function incomplete(f: Folder): { shown: number; total: number | undefined } | undefined {
  const shown = f.files.filter((x) => !x.attachmentOf).length;
  return f.capped || (f.total ?? 0) > shown ? { shown, total: f.total } : undefined;
}

/** The absolute URL of a file download, checked like every IS fetch; throws for anything but a slozka.pl download. */
export function fileUrl(href: string): URL {
  const url = new URL(href, 'https://is.mendelu.cz/');
  assertSafeIsUrl(url);
  if (url.pathname !== '/auth/dok_server/slozka.pl' || !param(url.search, 'download')) throw new UnsafeIsUrlError(`not a file download: ${url.pathname}`);
  return url;
}

export const useFolder = (uid: string, folderHref: string) =>
  useCached(personalKey(uid, `folder:v3:${folderHref}`), (signal) => fetchFolder(folderHref, signal), 60 * 60_000);
