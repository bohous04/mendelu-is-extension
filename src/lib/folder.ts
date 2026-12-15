// The one fetcher, parser and cache of an IS document folder (dok_server/slozka.pl): all its files
// (IS pages them 10 at a time) and its subfolders. Rozvrh and Předměty show the same folder from here.
import { personalKey, useCached } from './cache';
import { isPath, norm, param, readTable, type IsTable } from './html';
import { fetchIsDocument, IsPageError } from './is';
import { parseIsDate } from './time';

export type FolderFile = {
  name: string;
  comment: string;
  author: string;
  /** 'YYYY-MM-DD' of "Datum dokumentu" and "Modifikace", when IS fills them. */
  date: string | undefined;
  modified: string | undefined;
  /** Same-origin download path. */
  href: string | null;
  /** File extension as IS labels the icon: 'pdf', 'pptx', ... */
  type: string | undefined;
};

/** `total` is the document count IS states; undefined when the page does not state one. */
export type Folder = { files: FolderFile[]; total: number | undefined; subfolders: { id: string; name: string }[] };

/** A date IS may leave empty; anything else must parse. */
function optionalDate(text: string): string | undefined {
  if (!text) return undefined;
  const iso = parseIsDate(text);
  if (!iso) throw new IsPageError(`Složka: nečitelné datum „${text}“`);
  return iso;
}

/** One page of slozka.pl: its files, the folder's document count, page count and subfolders. */
export function parseFolderPage(doc: Document): Folder & { pages: number } {
  const tables = [...doc.querySelectorAll('table')].map(readTable).filter((t): t is IsTable => !!t);
  const fileTables = tables.filter((t) => t.col('Název') >= 0 && t.col('Vložil') >= 0);
  if (!fileTables.length) throw new IsPageError('Složka: chybí tabulka dokumentů');
  const files: FolderFile[] = [];
  for (const t of fileTables) {
    const cell = (row: HTMLTableRowElement, name: string) => (t.col(name) >= 0 ? norm(row.cells[t.col(name)].textContent) : '');
    for (const row of t.rows) {
      if (row.cells.length !== t.headers.length) throw new IsPageError('Složka: řádek tabulky neodpovídá záhlaví');
      const download = row.querySelector('a[href*="download="]');
      files.push({
        name: cell(row, 'Název'),
        comment: cell(row, 'Komentář'),
        author: cell(row, 'Vložil'),
        date: optionalDate(cell(row, 'Datum dokumentu')),
        modified: optionalDate(cell(row, 'Modifikace')),
        href: isPath(download?.getAttribute('href'), '/auth/dok_server/slozka.pl'),
        type: download?.querySelector('[data-mime]')?.getAttribute('data-mime')?.toLowerCase() || undefined,
      });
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

/** All pages (up to MAX_PAGES) of the folder `folderHref` links to. */
export async function fetchFolder(folderHref: string, signal: AbortSignal): Promise<Folder> {
  const id = param(folderHref, 'id');
  if (!id) throw new IsPageError(`Neznámá složka: ${folderHref}`);
  const page = (on: number) => fetchIsDocument(`/auth/dok_server/slozka.pl?id=${id};typ=mod;on=${on};lang=cz`, signal).then(parseFolderPage);
  const first = await page(0);
  const queue = Array.from({ length: Math.min(first.pages, MAX_PAGES) - 1 }, (_, i) => i + 1);
  const rest: FolderFile[][] = [];
  // Three requests at a time, as for the other per-item IS fetches.
  await Promise.all(
    [0, 1, 2].map(async () => {
      for (let on = queue.shift(); on !== undefined; on = queue.shift()) rest[on - 1] = (await page(on)).files;
    }),
  );
  return { files: [...first.files, ...rest.flat()], total: first.total, subfolders: first.subfolders };
}

export const useFolder = (uid: string, folderHref: string) =>
  useCached(personalKey(uid, `folder:v1:${folderHref}`), (signal) => fetchFolder(folderHref, signal), 60 * 60_000);
