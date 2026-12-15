// HTML parsers, run against synthetic IS fixtures in a real browser DOM (see browser.ts).
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startParsers, type Parsers } from './browser';
import type { Folder, TeachingWeek } from '../../src/features/schedule/model';
import tydny from './fixtures/tydny.html?raw';
import list from './fixtures/list.html?raw';
import slozka from './fixtures/slozka.html?raw';

let p: Parsers | undefined;
let skip: string | undefined;
beforeAll(async () => {
  const started = await startParsers();
  if (typeof started === 'string') skip = started;
  else p = started;
}, 60_000);
afterAll(() => p?.close());

const run = async <T>(fn: string, html: string, ctx: { skip: (note?: string) => void }) => {
  if (!p) ctx.skip(skip);
  return p!.run<T>(fn, html);
};

describe('parseTeachingWeeks', () => {
  it('reads week numbers and ranges, including the bold current week', async (ctx) => {
    expect(await run<TeachingWeek[]>('parseTeachingWeeks', tydny, ctx)).toEqual([
      { week: 1, from: '2026-09-21', to: '2026-09-27' },
      { week: 2, from: '2026-09-28', to: '2026-10-04' },
      { week: 13, from: '2026-12-14', to: '2026-12-20' },
    ]);
  });

  it('throws when IS shows no weeks table', async (ctx) => {
    await expect(run('parseTeachingWeeks', '<p>Nebylo nalezeno žádné období, ve kterém běží výuková část.</p>', ctx)).rejects.toThrow(/týdny/);
  });
});

describe('parseSubjectFolders', () => {
  it('maps subject id to its document folder', async (ctx) => {
    expect(await run('parseSubjectFolders', list, ctx)).toEqual({ '900001': '600001' });
  });
});

describe('parseFolder', () => {
  it('reads documents, the total count and subfolders', async (ctx) => {
    const f = await run<Folder>('parseFolder', slozka, ctx);
    expect(f.total).toBe(14);
    expect(f.docs).toEqual([
      {
        name: 'Přednáška 3: Úvod',
        author: 'J. Novák',
        date: '2026-12-09',
        href: 'https://is.mendelu.cz/auth/dok_server/slozka.pl?download=1001;id=600001;z=1;lang=cz',
        mime: 'pptx',
      },
      {
        name: 'Sylabus',
        comment: 'Stručný přehled',
        author: 'P. Svoboda',
        date: '2026-09-17',
        href: 'https://is.mendelu.cz/auth/dok_server/slozka.pl?download=1002;id=600001;z=1;lang=cz',
        mime: 'pdf',
      },
    ]);
    expect(f.subfolders).toEqual([{ id: '600002', name: 'Cvičení' }]);
  });
});
