// One ZIP of a subject's files ("Stáhnout vše", "Stáhnout vybrané"), built in the page from files fetched
// one by one from IS. fflate is pinned to 0.8.3: we only create archives (zipSync), so CVE-2026-45820
// (an unzip loop, fixed in 0.8.3) does not reach us either way, and 0.8.4 was under two weeks old when
// this was written. Files are stored, not recompressed: PDFs and Office files are compressed already.
import { zipSync } from 'fflate';
import { incomplete, newestFirst, type Folder, type FolderFile } from './folder';
import { IsHttpError, IsPageError, SessionExpiredError, UnsafeIsUrlError } from './is';

export class ArchiveCancelled extends Error {}

/** The schedule has no code for a lesson IS lists without one (parse.ts maps it to ''), so the name goes without it. */
export const zipName = (code: string, kind: 'all' | 'selected') =>
  `${[code.trim() && safeName(code), kind === 'all' ? 'soubory' : 'vybrané'].filter(Boolean).join(' ')}.zip`;

/**
 * A file or folder name every file system takes: no path separators or reserved characters, no trailing dots,
 * no Windows device names, accents composed (NFC) as macOS stores them, at most 120 characters.
 */
export function safeName(s: string): string {
  const clean = s
    .normalize('NFC')
    .replace(/:\s*/g, ' - ')
    .replace(/[\\/*?"<>|\u0000-\u001f]/g, '-')
    .replace(/\s+/g, ' ')
    .trim();
  const out = [...clean].slice(0, 120).join('').replace(/[. ]+$/, '');
  if (!out) return 'soubor';
  return /^(con|prn|aux|nul|com\d|lpt\d)$/i.test(out) ? `${out}_` : out;
}

export type ArchiveItem = { path: string; href: string; name: string };

/** Names within one directory are unique regardless of case (Windows and macOS ignore it). */
function unique(taken: Set<string>, base: string, ext: string): string {
  let name = base + ext;
  for (let i = 2; taken.has(name.toLocaleLowerCase('cs')); i++) name = `${base} (${i})${ext}`;
  taken.add(name.toLocaleLowerCase('cs'));
  return name;
}

/**
 * Where each file goes in the archive: the folder's own files at the top, each subfolder (`dir`) in a
 * directory of its own. Files are named as the panel shows them, with their type as the extension.
 * Records without a file have nothing to download and are left out.
 */
export function archivePlan(groups: { dir: string | null; files: FolderFile[] }[]): ArchiveItem[] {
  const dirs = new Set<string>();
  return groups.flatMap((g) => {
    const dir = g.dir === null ? '' : `${unique(dirs, safeName(g.dir), '')}/`;
    const names = new Set<string>();
    return g.files.flatMap((f) => {
      if (!f.href) return [];
      const ext = f.type ? `.${safeName(f.type.toLowerCase())}` : '';
      // An attachment carries its IS file name, extension included.
      let base = safeName(f.name);
      if (ext && base.toLowerCase().endsWith(ext)) base = base.slice(0, -ext.length);
      return [{ path: dir + unique(names, base, ext), href: f.href, name: f.name }];
    });
  });
}

/** A first-level subfolder as the panel has it: still loading, failed, or loaded. */
export type Sub = { name: string; folder: Folder | Error | undefined };

/** What "Stáhnout vše" packs: the folder's own files, then each loaded subfolder, newest file first. */
export function archiveGroups(root: Folder, subs: Sub[]): { dir: string | null; files: FolderFile[] }[] {
  return [
    { dir: null, files: newestFirst(root.files) },
    ...subs.flatMap((s) => (s.folder && !(s.folder instanceof Error) ? [{ dir: s.name, files: newestFirst(s.folder.files) }] : [])),
  ];
}

/**
 * Every folder whose files cannot all go into "Stáhnout vše": a subfolder that failed or is still loading,
 * a folder cut at MAX_PAGES, and the deeper subfolders the panel only links to IS. Listed to the user
 * before anything is saved.
 */
export function archiveGaps(root: Folder, subs: Sub[]): { name: string; reason: string }[] {
  const cut = (name: string, f: Folder) => {
    const c = incomplete(f);
    if (!c) return [];
    return [{ name, reason: c.total === undefined ? `v IS je víc než ${c.shown} načtených souborů` : `načteno ${c.shown} z ${c.total} souborů` }];
  };
  return [
    ...cut('Hlavní složka', root),
    ...subs.flatMap((s) => {
      const name = `Složka ${s.name}`;
      if (s.folder === undefined) return [{ name, reason: 'ještě se načítá' }];
      if (s.folder instanceof Error) return [{ name, reason: `nenačetla se (${s.folder.message})` }];
      return [...cut(name, s.folder), ...s.folder.subfolders.map((d) => ({ name: `${name}/${d.name}`, reason: 'je jen v IS, rozšíření ji nestahuje' }))];
    }),
  ];
}

export type Collected = { ok: { path: string; data: Uint8Array }[]; failed: (ArchiveItem & { error: unknown })[] };
/** `current`: the file fetched last started, named in the progress line. */
export type Progress = { done: number; total: number; current: string };

/** Files in flight at once. The IS limiter allows three too, but queueing a whole subject there would hold
 * back every preview and folder page until the ZIP is done. */
const IN_FLIGHT = 3;

/** Fetches every planned file. A failed file is reported with its error, never dropped; cancelling throws. */
export async function collect(
  items: ArchiveItem[],
  fetchFile: (href: string, signal: AbortSignal) => Promise<Uint8Array>,
  onProgress: (p: Progress) => void,
  signal: AbortSignal,
): Promise<Collected> {
  const results: PromiseSettledResult<Uint8Array>[] = [];
  let next = 0;
  let done = 0;
  let current = '';
  const worker = async () => {
    while (next < items.length && !signal.aborted) {
      const i = next++;
      current = items[i].name;
      onProgress({ done, total: items.length, current });
      try {
        results[i] = { status: 'fulfilled', value: await fetchFile(items[i].href, signal) };
      } catch (reason) {
        results[i] = { status: 'rejected', reason };
      }
      if (!signal.aborted) onProgress({ done: ++done, total: items.length, current });
    }
  };
  await Promise.all(Array.from({ length: IN_FLIGHT }, worker));
  if (signal.aborted) throw new ArchiveCancelled('Stahování zrušeno');
  const out: Collected = { ok: [], failed: [] };
  results.forEach((r, i) => {
    if (r.status === 'fulfilled') out.ok.push({ path: items[i].path, data: r.value });
    else out.failed.push({ ...items[i], error: r.reason });
  });
  return out;
}

/** Why a file did not come, for people; `detail` is the technical message, for a tooltip. */
export function failReason(e: unknown): { text: string; detail: string } {
  const detail = e instanceof Error ? e.message : String(e);
  const say = (text: string) => ({ text, detail });
  if (e instanceof IsHttpError) {
    if (e.status >= 500) return say('IS ho teď nevydal (chyba serveru)');
    return say(e.status === 404 ? 'IS ho nenašel' : `IS ho nevydal (HTTP ${e.status})`);
  }
  if (e instanceof SessionExpiredError) return say('přihlášení do IS vypršelo');
  if (e instanceof UnsafeIsUrlError) return say('odkaz neprošel bezpečnostní kontrolou');
  if (e instanceof IsPageError) return say(e.message);
  // fetch() rejects with a TypeError when the connection fails; any other TypeError is a bug, shown as is.
  if (e instanceof TypeError && /fetch|network/i.test(e.message)) return say('spojení s IS selhalo');
  return say(detail);
}

export const buildZip = (files: { path: string; data: Uint8Array }[]) => zipSync(Object.fromEntries(files.map((f) => [f.path, f.data])), { level: 0 });
