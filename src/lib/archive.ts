// One ZIP of a subject's files ("Stáhnout vše", "Stáhnout vybrané"), built in the page from files fetched
// one by one from IS. fflate is pinned to 0.8.3: we only create archives (zipSync), so CVE-2026-45820
// (an unzip loop, fixed in 0.8.3) does not reach us either way, and 0.8.4 was under two weeks old when
// this was written. Files are stored, not recompressed: PDFs and Office files are compressed already.
import { zipSync } from 'fflate';
import type { FolderFile } from './folder';

export class ArchiveCancelled extends Error {}

export const zipName = (code: string, kind: 'all' | 'selected') => `${code} ${kind === 'all' ? 'soubory' : 'vybrané'}.zip`;

/** A file or folder name every file system takes: no path separators or reserved characters, no trailing dots. */
export function safeName(s: string): string {
  const out = s
    .replace(/:\s*/g, ' - ')
    .replace(/[\\/*?"<>|\u0000-\u001f]/g, '-')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 120)
    .replace(/[. ]+$/, '');
  return out || 'soubor';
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
    return g.files.flatMap((f) =>
      f.href ? [{ path: dir + unique(names, safeName(f.name), f.type ? `.${safeName(f.type.toLowerCase())}` : ''), href: f.href, name: f.name }] : [],
    );
  });
}

export type Collected = { ok: { path: string; data: Uint8Array }[]; failed: { name: string; path: string; reason: string }[] };

/** Fetches every planned file. A failed file is reported by name, never dropped; cancelling throws. */
export async function collect(
  items: ArchiveItem[],
  fetchFile: (href: string, signal: AbortSignal) => Promise<Uint8Array>,
  onProgress: (done: number, total: number) => void,
  signal: AbortSignal,
): Promise<Collected> {
  let done = 0;
  const results = await Promise.allSettled(
    items.map(async (it) => {
      try {
        return await fetchFile(it.href, signal);
      } finally {
        onProgress(++done, items.length);
      }
    }),
  );
  if (signal.aborted) throw new ArchiveCancelled('Stahování zrušeno');
  const out: Collected = { ok: [], failed: [] };
  results.forEach((r, i) => {
    if (r.status === 'fulfilled') out.ok.push({ path: items[i].path, data: r.value });
    else out.failed.push({ name: items[i].name, path: items[i].path, reason: (r.reason as Error).message });
  });
  return out;
}

export const buildZip = (files: { path: string; data: Uint8Array }[]) => zipSync(Object.fromEntries(files.map((f) => [f.path, f.data])), { level: 0 });
