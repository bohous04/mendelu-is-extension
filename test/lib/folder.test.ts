// The one parser of slozka.pl (document folder), against synthetic IS pages.
import { afterAll, describe, expect, it } from 'vitest';
import { filesWord, fileUrl, folderCount, folderName, lessonLabel, limited, newestFirst, firstDocuments, incomplete, openGroups, recordUrl, subfolderHref, type Folder, type FolderFile } from '../../src/lib/folder';
import { assertSafeIsUrl } from '../../src/lib/is';
import { openBundle } from './browser';
import paged from './fixtures/slozka-strankovana.html?raw';
import withSubfolders from './fixtures/slozka-podslozky.html?raw';
import withAttachments from './fixtures/slozka-prilohy.html?raw';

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

  it('lists each attachment (pril=1) as its own file right after its document, under the name IS gives it', async () => {
    const f = await page(withAttachments);
    expect(f.total).toBe(3);
    expect(f.files.map((x) => [x.name, x.type, x.attachmentOf ?? null, x.href?.replace(/;id=.*/, '')])).toEqual([
      ['Přednáška 2 -- Řazení', 'pdf', null, '/auth/dok_server/slozka.pl?download=800021'],
      ['02_sort.html', 'html', 'Přednáška 2 -- Řazení', '/auth/dok_server/slozka.pl?download=90021'],
      ['Přednáška 3 -- Grafy', 'html', null, '/auth/dok_server/slozka.pl?download=800031'],
      ['03_graphs.pdf', 'pdf', 'Přednáška 3 -- Grafy', '/auth/dok_server/slozka.pl?download=90031'],
      ['03_graf.png', 'png', 'Přednáška 3 -- Grafy', '/auth/dok_server/slozka.pl?download=90032'],
      ['Přednáška 4 -- Stromy', 'pdf', null, '/auth/dok_server/slozka.pl?download=800041'],
      ['Příloha k „Přednáška 4 -- Stromy“', 'pdf', 'Přednáška 4 -- Stromy', '/auth/dok_server/slozka.pl?download=90041'],
    ]);
    // An attachment belongs to its document: same comment (lesson number), author, dates and record page.
    expect(f.files[3]).toMatchObject({ comment: 'Přednáška 3', author: 'P. Druhý', date: '2030-10-19', view: f.files[2].view });
    expect(f.files[3].href).toContain('pril=1');
  });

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
        view: '/auth/dok_server/dokumenty_cteni.pl?id=700001;dok=1;lang=cz',
        type: 'pdf',
      },
      {
        name: 'Zadání projektu',
        comment: '',
        author: 'C. První',
        date: '2030-10-05',
        modified: '2030-10-05',
        href: '/auth/dok_server/slozka.pl?download=800002;id=700001;z=1;lang=cz',
        view: null,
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

const file = (name: string, date?: string, modified?: string, comment = ''): FolderFile => ({
  name,
  comment,
  author: 'A. Autor',
  date,
  modified,
  href: `/auth/dok_server/slozka.pl?download=${name.length};id=1;z=1;lang=cz`,
  view: null,
  type: 'pdf',
});
const folder = (files: FolderFile[], total?: number, capped = false): Folder => ({ files, total, capped, subfolders: [] });

describe('incomplete with attachments', () => {
  it('compares the document count IS states with documents only, not their attachments', () => {
    const withAtt = [file('A'), { ...file('a.html'), attachmentOf: 'A' }, file('B'), { ...file('b.html'), attachmentOf: 'B' }];
    expect(incomplete(folder(withAtt, 4))).toEqual({ shown: 2, total: 4 });
    expect(incomplete(folder(withAtt, 2))).toBeUndefined();
  });
});

describe('newestFirst', () => {
  it('keeps an attachment right after its document', () => {
    const doc = (n: number) => file(`Přednáška ${n}`, `2030-10-0${n}`, undefined, `Přednáška ${n}`);
    const att = (n: number, name: string) => ({ ...doc(n), name, attachmentOf: `Přednáška ${n}` });
    const files = [doc(1), att(1, 'a_slides.html'), doc(2), att(2, '02.html'), att(2, 'Z.png')];
    expect(newestFirst(files).map((f) => f.name)).toEqual(['Přednáška 2', '02.html', 'Z.png', 'Přednáška 1', 'a_slides.html']);
    const dated = [file('Úvod', '2030-10-01'), { ...file('úvod.html', '2030-10-01'), attachmentOf: 'Úvod' }, file('Ámos', '2030-10-01')];
    expect(newestFirst(dated).map((f) => f.name)).toEqual(['Ámos', 'Úvod', 'úvod.html']);
  });

  it('orders by document date, then modification date, undated last, ties by name', () => {
    const files = [
      file('Bez data'),
      file('Starý', '2030-09-01', '2030-12-01'),
      file('Nový', '2030-12-09'),
      file('Jen modifikace', undefined, '2030-10-01'),
      file('Ámos', '2030-11-11'),
      file('Zadání', '2030-11-11'),
      file('Čtení', '2030-11-11'),
    ];
    expect(newestFirst(files).map((f) => f.name)).toEqual(['Nový', 'Ámos', 'Čtení', 'Zadání', 'Jen modifikace', 'Starý', 'Bez data']);
  });

  it('does not reorder the input', () => {
    const files = [file('A', '2030-01-01'), file('B', '2030-02-01')];
    newestFirst(files);
    expect(files.map((f) => f.name)).toEqual(['A', 'B']);
  });
});

describe('firstDocuments', () => {
  const doc = (n: number) => file(`D${n}`);
  const att = (n: number, name: string) => ({ ...file(name), attachmentOf: `D${n}` });

  it('keeps the first n documents with their attachments and counts the rest', () => {
    const files = [doc(1), att(1, 'a'), doc(2), doc(3), att(3, 'b'), att(3, 'c'), doc(4)];
    const r = firstDocuments(files, 2);
    expect(r.shown.map((f) => f.name)).toEqual(['D1', 'a', 'D2']);
    expect(r.hidden).toBe(4);
  });

  it('hides nothing when there are at most n documents', () => {
    const files = [doc(1), att(1, 'a'), doc(2)];
    expect(firstDocuments(files, 2)).toEqual({ shown: files, hidden: 0 });
    expect(firstDocuments([], 5)).toEqual({ shown: [], hidden: 0 });
  });
});

describe('counts', () => {
  it('counts what IS states, and says what the fetch did not reach', () => {
    const capped = folder([file('a'), file('b')], 75);
    expect(folderCount([capped])).toBe(75);
    expect(incomplete(capped)).toEqual({ shown: 2, total: 75 });
  });

  it('counts fetched files when IS states no total, with nothing missing', () => {
    const f = folder([file('a'), file('b')]);
    expect(folderCount([f])).toBe(2);
    expect(incomplete(f)).toBeUndefined();
  });

  it('says a capped folder without a stated total is incomplete', () => {
    const f = folder([file('a'), file('b')], undefined, true);
    expect(incomplete(f)).toEqual({ shown: 2, total: undefined });
  });

  it('counts each fetched attachment as a file on top of the documents IS counts', () => {
    const att = { ...file('a.html'), attachmentOf: 'a' };
    expect(folderCount([folder([file('a'), att], 5)])).toBe(6);
    expect(folderCount([folder([file('a'), att])])).toBe(2);
  });

  it('sums the folder and its loaded subfolders', () => {
    expect(folderCount([folder([file('a')], 11), folder([file('b'), file('c')]), folder([])])).toBe(13);
  });
});

describe('subfolderHref', () => {
  it('is a same-origin folder path that passes the IS URL check', () => {
    expect(subfolderHref('600002')).toBe('/auth/dok_server/slozka.pl?id=600002;lang=cz');
    expect(() => assertSafeIsUrl(new URL(subfolderHref('600002'), 'https://is.mendelu.cz/'))).not.toThrow();
  });
});

describe('fileUrl', () => {
  it('accepts an IS folder download link', () => {
    expect(fileUrl('/auth/dok_server/slozka.pl?download=800001;id=700001;z=1;lang=cz').href).toBe(
      'https://is.mendelu.cz/auth/dok_server/slozka.pl?download=800001;id=700001;z=1;lang=cz',
    );
  });

  it.each([
    ['another origin', 'https://example.com/auth/dok_server/slozka.pl?download=1;id=2'],
    ['a script outside the allow-list', '/auth/student/terminy_prihlaseni.pl?download=1'],
    ['a mutating parameter', '/auth/dok_server/slozka.pl?download=1;id=2;smazat=1'],
    ['a folder link that is no download', '/auth/dok_server/slozka.pl?id=2;lang=cz'],
    ['another allow-listed script', '/auth/student/list.pl?download=1'],
  ])('rejects %s', (_, href) => {
    expect(() => fileUrl(href)).toThrow();
  });
});

describe('limited', () => {
  it('runs at most three tasks at once, every task once, and passes results and errors through', async () => {
    let running = 0;
    let peak = 0;
    const started: number[] = [];
    const task = (i: number) => async () => {
      started.push(i);
      running++;
      peak = Math.max(peak, running);
      await new Promise((r) => setTimeout(r, 5 + (i % 3)));
      running--;
      if (i === 4) throw new Error('boom');
      return i;
    };
    const results = await Promise.allSettled(Array.from({ length: 8 }, (_, i) => limited(task(i))));
    expect(peak).toBe(3);
    expect(started.sort()).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
    expect(results.map((r) => (r.status === 'fulfilled' ? r.value : (r.reason as Error).message))).toEqual([0, 1, 2, 3, 'boom', 5, 6, 7]);
  });

  it('frees the slot of a failed task', async () => {
    await Promise.allSettled([1, 2, 3].map(() => limited(async () => Promise.reject(new Error('x')))));
    expect(await limited(async () => 'next')).toBe('next');
  });
});

const h = await openBundle('test/lib/folder-harness.ts');
afterAll(() => (typeof h === 'string' ? undefined : h.close()));

describe.skipIf(typeof h === 'string')('fetchFolder in Chromium', () => {
  const call = (fn: string) => (h as Exclude<typeof h, string>).call<any>(fn);

  it('fetches at most six pages and marks a longer folder as capped', async () => {
    expect(await call('capped')).toEqual({ asked: [0, 1, 2, 3, 4, 5], files: 60, capped: true, total: undefined });
  });

  it('is not capped when every page was fetched', async () => {
    expect(await call('notCapped')).toEqual({ files: 12, capped: false, total: 12 });
  });

  it('drops a file listed twice and keeps records without a file', async () => {
    expect(await call('dedupe')).toEqual(['A', 'Záznam', 'B', 'Záznam', 'C']);
  });
});

describe('filesWord', () => {
  it.each([
    [1, '1 soubor'],
    [2, '2 soubory'],
    [4, '4 soubory'],
    [5, '5 souborů'],
    [0, '0 souborů'],
    [21, '21 souborů'],
  ])('%i → %s', (n, word) => expect(filesWord(n)).toBe(word));
});

describe('lessons numbered in the comment', () => {
  it('reads "Přednáška N" and "Cvičení N" as a short label, nothing else', () => {
    expect(lessonLabel('Přednáška 10')).toEqual({ kind: 'Př.', n: 10, label: 'Př. 10' });
    expect(lessonLabel('Cvičení3')).toEqual({ kind: 'Cv.', n: 3, label: 'Cv. 3' });
    expect(lessonLabel(' Cvičení 3 ')).toEqual({ kind: 'Cv.', n: 3, label: 'Cv. 3' });
    expect(lessonLabel('Přednáška 3 a 4')).toBeUndefined();
    expect(lessonLabel('Stručný úvod na první přednášku')).toBeUndefined();
    expect(lessonLabel('')).toBeUndefined();
  });

  it('orders a folder of numbered lessons by number, highest first, whatever the dates', () => {
    const files = [
      file('Vnitřní reprezentace dat I', '2030-10-03', undefined, 'Přednáška 3'),
      file('Přenos a kódování dat', '2030-10-03', undefined, 'Přednáška 5'),
      file('Úvod', '2030-09-21', undefined, 'Přednáška 1'),
      file('Vnitřní reprezentace dat II', '2030-10-03', undefined, 'Přednáška 4'),
      file('Teorie informace', '2030-10-04', undefined, 'Přednáška 2'),
    ];
    expect(newestFirst(files).map((f) => f.comment)).toEqual(['Přednáška 5', 'Přednáška 4', 'Přednáška 3', 'Přednáška 2', 'Přednáška 1']);
  });

  it('keeps date order in a mixed folder, numbers breaking ties of one day', () => {
    const files = [
      file('Sylabus', '2030-09-17'),
      file('Kódování', '2030-09-17', undefined, 'Cvičení 4'),
      file('Organizace dat', '2030-09-17', undefined, 'Cvičení 1'),
      file('Hamming', '2030-12-04'),
    ];
    expect(newestFirst(files).map((f) => f.name)).toEqual(['Hamming', 'Kódování', 'Organizace dat', 'Sylabus']);
  });
});

describe('folderName', () => {
  it('drops the subject code IS puts in front of a subfolder name', () => {
    expect(folderName('EBC-TZI / Materiály z přednášek', 'EBC-TZI')).toEqual({ name: 'Materiály z přednášek' });
  });
  it('keeps another subject code as a tag', () => {
    expect(folderName('EBC-ALG / Cvičení', 'EBC-TZI')).toEqual({ name: 'Cvičení', tag: 'EBC-ALG' });
  });
  it('leaves names without a code prefix alone', () => {
    expect(folderName('Materiály / 2026', 'EBC-TZI')).toEqual({ name: 'Materiály / 2026' });
    expect(folderName('Cvičení', undefined)).toEqual({ name: 'Cvičení' });
  });
});

describe('openGroups', () => {
  const sub = (id: string, files: FolderFile[], total?: number) => ({ id, folder: folder(files, total) });

  it('opens every subfolder when the whole folder has at most 25 files', () => {
    const subs = [sub('1', [file('a', '2030-01-01')], 10), sub('2', [file('b', '2030-02-01')], 14)];
    expect(openGroups(folder([file('r', '2030-03-01')]), subs)).toEqual(new Set(['1', '2']));
  });

  it('opens only the subfolder with the newest file in a bigger folder', () => {
    const subs = [sub('1', [file('a', '2030-01-01')], 20), sub('2', [file('b', '2030-02-01')], 20)];
    expect(openGroups(folder([file('r', '2029-12-01')]), subs)).toEqual(new Set(['2']));
  });

  it('opens none when the newest file of a bigger folder is in the folder itself', () => {
    const subs = [sub('1', [file('a', '2030-01-01')], 30)];
    expect(openGroups(folder([file('r', '2030-03-01')]), subs)).toEqual(new Set());
  });
});

describe('recordUrl', () => {
  it('accepts the IS page of a record without a file', () => {
    expect(recordUrl('/auth/dok_server/dokumenty_cteni.pl?id=1;dok=2;lang=cz').href).toBe('https://is.mendelu.cz/auth/dok_server/dokumenty_cteni.pl?id=1;dok=2;lang=cz');
  });
  it.each(['https://example.com/auth/dok_server/dokumenty_cteni.pl?id=1', '/auth/dok_server/slozka.pl?id=1', '/auth/dok_server/dokumenty_cteni.pl?id=1;smazat=1'])(
    'rejects %s',
    (href) => expect(() => recordUrl(href)).toThrow(),
  );
});
