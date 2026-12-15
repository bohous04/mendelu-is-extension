// The one parser of slozka.pl (document folder), against synthetic IS pages.
import { afterAll, describe, expect, it } from 'vitest';
import type { Folder } from '../../src/lib/folder';
import { openBundle } from './browser';
import paged from './fixtures/slozka-strankovana.html?raw';
import withSubfolders from './fixtures/slozka-podslozky.html?raw';

const b = await openBundle('src/lib/folder.ts');
afterAll(() => (typeof b === 'string' ? undefined : b.close()));

type Page = Folder & { pages: number };

describe.skipIf(typeof b === 'string')('parseFolderPage in Chromium', () => {
  const parse = (html: string) => (b as Exclude<typeof b, string>).parse<Page>('parseFolderPage', html);
  const page = async (html: string) => {
    const r = await parse(html);
    if ('error' in r) throw new Error(r.error);
    return r;
  };

  it('reads files, download links, the document count and the page count', async () => {
    const f = await page(paged);
    expect(f.pages).toBe(2);
    expect(f.total).toBe(12);
    expect(f.subfolders).toEqual([]);
    expect(f.files).toEqual([
      {
        name: 'Přednáška 1 -- Úvod',
        comment: 'slajdy',
        author: 'P. Druhý',
        date: '2030-09-21',
        modified: '2030-09-22',
        href: '/auth/dok_server/slozka.pl?download=800001;id=700001;z=1;lang=cz',
        type: 'pdf',
      },
      {
        name: 'Zadání projektu',
        comment: '',
        author: 'C. První',
        date: '2030-10-05',
        modified: '2030-10-05',
        href: '/auth/dok_server/slozka.pl?download=800002;id=700001;z=1;lang=cz',
        type: 'docx',
      },
    ]);
  });

  it('reads subfolders and a folder on one page', async () => {
    const f = await page(withSubfolders);
    expect(f.pages).toBe(1);
    expect(f.total).toBe(14);
    expect(f.subfolders).toEqual([{ id: '600002', name: 'Cvičení' }]);
    expect(f.files.map((x) => [x.name, x.author, x.date, x.type, x.href])).toEqual([
      ['Přednáška 3: Úvod', 'J. Novák', '2026-12-09', 'pptx', '/auth/dok_server/slozka.pl?download=1001;id=600001;z=1;lang=cz'],
      ['Sylabus', 'P. Svoboda', '2026-09-17', 'pdf', '/auth/dok_server/slozka.pl?download=1002;id=600001;z=1;lang=cz'],
    ]);
  });

  it('says nothing about the count when IS does not state it', async () => {
    expect((await page(withSubfolders.replace(/Následující tabulka zobrazuje dokumenty[^<]*/, ''))).total).toBeUndefined();
  });

  it('fails on an unreadable document date and on a page without the documents table', async () => {
    expect(await parse(paged.replace('21.09.2030', 'včera'))).toMatchObject({ name: 'IsPageError', error: expect.stringMatching(/včera/) });
    expect(await parse('<p>nic</p>')).toMatchObject({ name: 'IsPageError' });
  });
});
