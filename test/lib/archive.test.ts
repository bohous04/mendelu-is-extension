// ZIP of a subject's files: names, folder structure, failures and cancelling, with synthetic files.
import { describe, expect, it } from 'vitest';
import { unzipSync, strFromU8 } from 'fflate';
import { archivePlan, buildZip, collect, safeName, zipName } from '../../src/lib/archive';
import type { FolderFile } from '../../src/lib/folder';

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
});

describe('safeName', () => {
  it('keeps Czech letters and replaces what file systems refuse', () => {
    expect(safeName('Přednáška 4: Techniky a styly')).toBe('Přednáška 4 - Techniky a styly');
    expect(safeName('a/b\\c*d?e"f<g>h|i')).toBe('a-b-c-d-e-f-g-h-i');
    expect(safeName('  tečka na konci.  ')).toBe('tečka na konci');
    expect(safeName('..')).toBe('soubor');
    expect(safeName('x'.repeat(300))).toHaveLength(120);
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

  it('leaves out records without a file and keeps a file without a known type extension-less', () => {
    const plan = archivePlan([{ dir: null, files: [file('Záznam', null, null), file('Data', null)] }]);
    expect(plan.map((p) => p.path)).toEqual(['Data']);
  });
});

const bytes = (s: string) => new TextEncoder().encode(s);

describe('collect', () => {
  const plan = archivePlan([{ dir: null, files: [file('A'), file('B'), file('C')] }]);

  it('fetches every file, reports progress and returns them in plan order', async () => {
    const progress: number[] = [];
    const r = await collect(plan, async (href) => bytes(href), (done) => progress.push(done), new AbortController().signal);
    expect(r.failed).toEqual([]);
    expect(r.ok.map((o) => o.path)).toEqual(['A.pdf', 'B.pdf', 'C.pdf']);
    expect(progress.sort()).toEqual([1, 2, 3]);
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
    expect(r.failed).toEqual([{ name: 'B', path: 'B.pdf', reason: 'HTTP 500' }]);
    expect(r.ok.map((o) => o.path)).toEqual(['A.pdf', 'C.pdf']);
  });

  it('throws on cancel instead of returning a partial result', async () => {
    const ctrl = new AbortController();
    const run = collect(
      plan,
      (_href, signal) =>
        new Promise<Uint8Array>((resolve, reject) => {
          signal.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')));
          setTimeout(() => resolve(bytes('x')), 50);
        }),
      () => undefined,
      ctrl.signal,
    );
    ctrl.abort();
    await expect(run).rejects.toThrow(/zrušeno/);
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
