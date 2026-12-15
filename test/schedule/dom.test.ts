// HTML parsers, run against synthetic IS fixtures in a real browser DOM (see browser.ts).
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startParsers, type Parsers } from './browser';
import type { ExamTerm, Folder, TeachingWeek } from '../../src/features/schedule/model';
import terminy from './fixtures/terminy.html?raw';
import terminyPrazdne from './fixtures/terminy-prazdne.html?raw';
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

describe('parseRegisteredExams', () => {
  it('reads only the "Kde jsem přihlášen?" table, columns by header', async (ctx) => {
    const exams = await run<ExamTerm[]>('parseRegisteredExams', terminy, ctx);
    expect(exams).toEqual([
      {
        kind: 'exam',
        termId: '800001',
        date: '2026-12-16',
        start: 15 * 60,
        subjectId: '900001',
        code: 'EBC-TST',
        name: 'Testovací předmět',
        type: 'zápočet - průběžný',
        room: 'Učebna X1 (ČP)',
        roomId: '501',
        teacher: { name: 'J. Novák', id: '700001' },
        occupancy: '75/75',
        deregisterBy: '15.12.2026 12:00',
      },
      {
        kind: 'exam',
        termId: '800002',
        date: '2027-01-06',
        start: 9 * 60 + 5,
        subjectId: '900002',
        code: 'EBC-ZKU',
        name: 'Zkušební předmět',
        type: 'zkouška',
        form: 'písemná',
        room: 'Mimo areál',
        teacher: { name: 'P. Svoboda', id: '700002' },
        occupancy: '24/25',
      },
    ]);
  });

  it('returns no terms when IS lists none', async (ctx) => {
    expect(await run('parseRegisteredExams', terminyPrazdne, ctx)).toEqual([]);
  });

  it('throws on a page without the table instead of reporting no exams', async (ctx) => {
    await expect(run('parseRegisteredExams', '<p>Něco jiného</p>', ctx)).rejects.toThrow(/Kde jsem přihlášen/);
  });
});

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
