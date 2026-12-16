// ZIP of a subject's files: names, folder structure, failures and cancelling, with synthetic files.
import { describe, expect, it } from 'vitest';
import { unzipSync, strFromU8 } from 'fflate';
import { archiveGaps, archiveGroups, archivePlan, buildZip, collect, failReason, safeName, zipName, type Progress } from '../../src/lib/archive';
import { IsHttpError, IsPageError, SessionExpiredError, UnsafeIsUrlError } from '../../src/lib/is';
import type { Folder, FolderFile } from '../../src/lib/folder';

let n = 0;
const file = (name: string, type: string | null = 'pdf', href: string | null = `/auth/dok_server/slozka.pl?download=${++n};id=1;z=1;lang=cz`): FolderFile => ({
  name,
  comment: '',
  author: 'A. Autor',
  date: '2030-10-01',
  modified: undefined,
  href,
  view: null,
  type: type ?? undefined,
});

describe('zipName', () => {
  it('names the archive after the subject code', () => {
    expect(zipName('EBC-KOM', 'all')).toBe('EBC-KOM soubory.zip');
    expect(zipName('EBC-KOM', 'selected')).toBe('EBC-KOM vybrané.zip');
  });

  it('drops a missing code instead of leaving a leading space, and sanitises the code', () => {
    expect(zipName('', 'all')).toBe('soubory.zip');
    expect(zipName('A/B', 'all')).toBe('A-B soubory.zip');
  });
});

describe('safeName', () => {
  it('keeps Czech letters and replaces what file systems refuse', () => {
    expect(safeName('Přednáška 4: Techniky a styly')).toBe('Přednáška 4 - Techniky a styly');
    expect(safeName('a/b\\c*d?e"f<g>h|i')).toBe('a-b-c-d-e-f-g-h-i');
    expect(safeName('  tečka na konci.  ')).toBe('tečka na konci');
    expect(safeName('..')).toBe('soubor');
    expect(safeName('x'.repeat(300))).toHaveLength(120);
  });

  it('composes accents (NFC), so names that look the same are de-duplicated and match on macOS', () => {
    expect(safeName('U\u0301vod')).toBe('Úvod');
  });

  it('renames the device names Windows refuses to create', () => {
    expect(safeName('CON')).toBe('CON_');
    expect(safeName('nul')).toBe('nul_');
    expect(safeName('COM1')).toBe('COM1_');
    expect(safeName('Console')).toBe('Console');
  });

  it('never cuts a character in half', () => {
    expect(safeName('x'.repeat(119) + '😀😀')).toBe('x'.repeat(119) + '😀');
  });
});

describe('archivePlan', () => {
  it('puts the folder’s own files at the top and each subfolder in its own directory, with the type as extension', () => {
    const plan = archivePlan([
      { dir: null, files: [file('Sylabus', 'pdf')] },
      { dir: 'Materiály z přednášek', files: [file('Úvod', 'pptx'), file('Tabulka', 'xlsx')] },
    ]);
    expect(plan.map((p) => p.path)).toEqual(['Sylabus.pdf', 'Materiály z přednášek/Úvod.pptx', 'Materiály z přednášek/Tabulka.xlsx']);
    expect(plan.every((p) => p.href.includes('download='))).toBe(true);
  });

  it('numbers files and directories whose names clash, ignoring case', () => {
    const plan = archivePlan([
      { dir: null, files: [file('Úvod'), file('úvod'), file('Úvod'), file('Úvod', 'docx')] },
      { dir: 'Cvičení', files: [file('Úvod')] },
      { dir: 'cvičení', files: [file('Úvod')] },
    ]);
    expect(plan.map((p) => p.path)).toEqual(['Úvod.pdf', 'úvod (2).pdf', 'Úvod (3).pdf', 'Úvod.docx', 'Cvičení/Úvod.pdf', 'cvičení (2)/Úvod.pdf']);
  });

  it('does not repeat an extension the IS file name already has, and numbers clashing attachments', () => {
    const att = (name: string, type: string) => ({ ...file(name, type), attachmentOf: 'Přednáška 3' });
    const plan = archivePlan([{ dir: null, files: [file('Přednáška 3', 'html'), att('03_graphs.pdf', 'pdf'), att('03_graphs.PDF', 'pdf'), att('notes', 'txt')] }]);
    expect(plan.map((p) => p.path)).toEqual(['Přednáška 3.html', '03_graphs.pdf', '03_graphs (2).pdf', 'notes.txt']);
  });

  it('leaves out records without a file and keeps a file without a known type extension-less', () => {
    const plan = archivePlan([{ dir: null, files: [file('Záznam', null, null), file('Data', null)] }]);
    expect(plan.map((p) => p.path)).toEqual(['Data']);
  });
});

const bytes = (s: string) => new TextEncoder().encode(s);

const folder = (files: FolderFile[], more: Partial<Folder> = {}): Folder => ({ files, total: files.length, capped: false, subfolders: [], ...more });

describe('archiveGroups', () => {
  it('takes the loaded subfolders in order, newest file first, and skips the rest', () => {
    const old = { ...file('Starý'), date: '2030-01-01' };
    const groups = archiveGroups(folder([old, file('Nový')]), [
      { name: 'Cvičení', folder: folder([file('A')]) },
      { name: 'Chyba', folder: new Error('HTTP 500') },
      { name: 'Načítá se', folder: undefined },
    ]);
    expect(groups.map((g) => [g.dir, g.files.map((f) => f.name)])).toEqual([
      [null, ['Nový', 'Starý']],
      ['Cvičení', ['A']],
    ]);
  });
});

describe('archiveGaps', () => {
  it('is empty when every folder is complete', () => {
    expect(archiveGaps(folder([file('A')]), [{ name: 'Cvičení', folder: folder([file('B')]) }])).toEqual([]);
  });

  it('names every folder whose files cannot all go into the ZIP, and why', () => {
    const gaps = archiveGaps(folder([file('A')], { total: 80, capped: true }), [
      { name: 'Chyba', folder: new Error('HTTP 500') },
      { name: 'Načítá se', folder: undefined },
      { name: 'Velká', folder: folder([file('B')], { total: undefined, capped: true }) },
      { name: 'Přednášky', folder: folder([file('C')], { subfolders: [{ id: '9', name: 'Týden 1' }] }) },
    ]);
    expect(gaps).toEqual([
      { name: 'Hlavní složka', reason: 'načteno 1 z 80 souborů' },
      { name: 'Složka Chyba', reason: 'nenačetla se (HTTP 500)' },
      { name: 'Složka Načítá se', reason: 'ještě se načítá' },
      { name: 'Složka Velká', reason: 'v IS je víc než 1 načtených souborů' },
      { name: 'Složka Přednášky/Týden 1', reason: 'je jen v IS, rozšíření ji nestahuje' },
    ]);
  });
});

describe('collect', () => {
  const plan = archivePlan([{ dir: null, files: [file('A'), file('B'), file('C')] }]);

  it('fetches every file, reports progress with the file being fetched, and returns them in plan order', async () => {
    const progress: Progress[] = [];
    const r = await collect(plan, async (href) => bytes(href), (p) => progress.push(p), new AbortController().signal);
    expect(r.failed).toEqual([]);
    expect(r.ok.map((o) => o.path)).toEqual(['A.pdf', 'B.pdf', 'C.pdf']);
    expect(progress[0]).toEqual({ done: 0, total: 3, current: 'A' });
    expect(progress.at(-1)).toMatchObject({ done: 3, total: 3 });
    expect(progress.map((p) => p.current)).toContain('C');
  });

  it('keeps at most three files in flight, so other IS requests can get in between', async () => {
    const many = archivePlan([{ dir: null, files: Array.from({ length: 10 }, (_, i) => file(`F${i}`)) }]);
    let now = 0;
    let peak = 0;
    const r = await collect(
      many,
      async () => {
        peak = Math.max(peak, ++now);
        await new Promise((res) => setTimeout(res, 5));
        now--;
        return bytes('x');
      },
      () => undefined,
      new AbortController().signal,
    );
    expect(peak).toBe(3);
    expect(r.ok).toHaveLength(10);
  });

  it('reports each failed file by name and reason, and still returns the others', async () => {
    const r = await collect(
      plan,
      async (href) => {
        if (href === plan[1].href) throw new Error('HTTP 500');
        return bytes('x');
      },
      () => undefined,
      new AbortController().signal,
    );
    expect(r.failed).toEqual([{ ...plan[1], error: new Error('HTTP 500') }]);
    expect((r.failed[0].error as Error).message).toBe('HTTP 500');
    expect(r.ok.map((o) => o.path)).toEqual(['A.pdf', 'C.pdf']);
  });

  it('throws on cancel instead of returning a partial result, and starts and counts nothing more', async () => {
    const ctrl = new AbortController();
    const progress: number[] = [];
    let started = 0;
    const many = archivePlan([{ dir: null, files: Array.from({ length: 6 }, (_, i) => file(`F${i}`)) }]);
    const run = collect(
      many,
      (_href, signal) =>
        new Promise<Uint8Array>((resolve, reject) => {
          started++;
          signal.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')));
          setTimeout(() => resolve(bytes('x')), 50);
        }),
      (p) => progress.push(p.done),
      ctrl.signal,
    );
    ctrl.abort();
    await expect(run).rejects.toThrow(/zrušeno/);
    expect(started).toBe(3);
    // Only the three starts before the cancel; no file is counted as done after it.
    expect(progress).toEqual([0, 0, 0]);
  });
});

describe('failReason', () => {
  it('says in plain Czech why IS did not give the file, keeping the technical detail apart', () => {
    expect(failReason(new IsHttpError('IS /auth/dok_server/slozka.pl: HTTP 500', 500))).toEqual({
      text: 'IS ho teď nevydal (chyba serveru)',
      detail: 'IS /auth/dok_server/slozka.pl: HTTP 500',
    });
    expect(failReason(new IsHttpError('x', 503)).text).toBe('IS ho teď nevydal (chyba serveru)');
    expect(failReason(new IsHttpError('x', 404)).text).toBe('IS ho nenašel');
    expect(failReason(new IsPageError('IS místo souboru vrátil stránku')).text).toBe('IS místo souboru vrátil stránku');
    expect(failReason(new SessionExpiredError()).text).toBe('přihlášení do IS vypršelo');
    expect(failReason(new TypeError('Failed to fetch')).text).toBe('spojení s IS selhalo');
    expect(failReason(new UnsafeIsUrlError('mutating parameter: x')).text).toBe('odkaz neprošel bezpečnostní kontrolou');
    expect(failReason(new Error('něco jiného'))).toEqual({ text: 'něco jiného', detail: 'něco jiného' });
  });
});

describe('buildZip', () => {
  it('stores the files under their paths, folders included', () => {
    const zip = buildZip([
      { path: 'Sylabus.pdf', data: bytes('%PDF sylabus') },
      { path: 'Cvičení/Úvod.pdf', data: bytes('%PDF úvod') },
    ]);
    const out = unzipSync(zip);
    expect(Object.keys(out).sort()).toEqual(['Cvičení/Úvod.pdf', 'Sylabus.pdf']);
    expect(strFromU8(out['Cvičení/Úvod.pdf'])).toBe('%PDF úvod');
  });
});
