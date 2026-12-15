import { afterAll, describe, expect, it } from 'vitest';
import { parseDuration, parseIsDateTime, type ExamList, type TermDetail } from '../../src/features/exams/parse';
import { openParserHarness } from './browser';
import duvod from './fixtures/duvod.html?raw';
import terminy from './fixtures/terminy.html?raw';
import terminyInfo from './fixtures/terminy_info.html?raw';
import terminyInfoBez from './fixtures/terminy_info_bez.html?raw';
import terminyPrazdne from './fixtures/terminy_prazdne.html?raw';
import terminyZmenene from './fixtures/terminy_zmenene.html?raw';

describe('parseIsDateTime', () => {
  it.each([
    ['16.12.2030 15:00 (po)', '2030-12-16T15:00'],
    ['5.1.2031 9:30 (ne)', '2031-01-05T09:30'],
    ['5. 1. 2031, 9:30 (ne)', '2031-01-05T09:30'],
    ['--', undefined],
    ['', undefined],
  ])('%s', (text, want) => expect(parseIsDateTime(text)).toBe(want));
});

describe('parseDuration', () => {
  it.each([
    ['70 minut', 70],
    ['1 hodina 30 minut', 90],
    ['2 hodiny', 120],
    ['-- nezadáno --', undefined],
  ])('%s', (text, want) => expect(parseDuration(text)).toBe(want));
});

const harness = await openParserHarness();
afterAll(() => harness?.close());

describe.skipIf(!harness)('parsers in Chromium (synthetic IS pages)', () => {
  const list = async (html: string) => {
    const r = await harness!.parse('parseExamList', html);
    if (!('ok' in r)) throw new Error(r.error);
    return r.ok as ExamList;
  };

  it('splits the three sections and reads every column by header', async () => {
    const l = await list(terminy);
    expect(l.registered.map((t) => t.id)).toEqual(['1001', '1002']);
    expect(l.available.map((t) => t.id)).toEqual(['1003', '1004']); // sorted by date, not page order
    expect(l.blocked.map((t) => t.id)).toEqual(['1005']);
    expect(l.studium).toBe('111111');
    expect(l.obdobi).toBe('222');

    expect(l.registered[1]).toEqual({
      id: '1002',
      code: 'XYZ-BBB',
      subject: 'Testovací předmět B',
      start: '2031-01-05T09:30',
      room: 'Místnost 2 (XX)',
      kind: 'zkouška',
      form: 'písemná',
      teacher: 'P. Svobodová',
      taken: 12,
      capacity: 25,
      attempts: ['řádný', '1. opravný', '2. opravný'],
      regFrom: '2030-12-01T08:00',
      regTo: '2031-01-04T12:00',
      unregTo: '2031-01-03T23:59',
      hasApp: true,
      canActNow: true,
      suitable: undefined,
      hasReason: false,
    });
  });

  it('marks rows without an IS action and with "--" dates', async () => {
    const [first] = (await list(terminy)).registered;
    expect(first).toMatchObject({ hasApp: false, canActNow: false, regFrom: undefined, unregTo: '2030-12-15T12:00', kind: 'zápočet - průběžný', form: undefined });
    const [blocked] = (await list(terminy)).blocked;
    expect(blocked).toMatchObject({ hasApp: false, hasReason: true, unregTo: undefined, attempts: ['1. opravný'] });
  });

  it('reads the suitability and waiting-room state of available terms', async () => {
    const [open, full] = (await list(terminy)).available;
    expect(open).toMatchObject({ suitable: true, hasApp: true, canActNow: true, hasReason: false, taken: 18, capacity: 30 });
    expect(full).toMatchObject({ suitable: false, hasApp: true, canActNow: false, hasReason: true, taken: 30, capacity: 30 });
  });

  it('never keeps the URLs of mutating links', async () => {
    const json = JSON.stringify(await list(terminy));
    expect(json).not.toMatch(/ihned|aktivace|terminy_prihlaseni|href/);
  });

  it('treats a section without a table as empty', async () => {
    const l = await list(terminyPrazdne);
    expect(l).toMatchObject({ registered: [], available: [], blocked: [] });
  });

  it('fails loudly when the page is not the exams page or rows are not understood', async () => {
    expect(await harness!.parse('parseExamList', duvod)).toMatchObject({ pageError: true });
    expect(await harness!.parse('parseExamList', terminyZmenene)).toMatchObject({ pageError: true });
  });

  it('reads duration, full teacher name and note from the term detail', async () => {
    expect(await harness!.parse('parseTermDetail', terminyInfo)).toEqual({
      ok: { durationMin: 90, teacher: 'Ing. Petra Svobodová, Ph.D.', note: 'Přineste si kalkulačku.' } satisfies TermDetail,
    });
    expect(await harness!.parse('parseTermDetail', terminyInfoBez)).toEqual({
      ok: { durationMin: undefined, teacher: undefined, note: undefined },
    });
    expect(await harness!.parse('parseTermDetail', terminy)).toMatchObject({ pageError: true });
  });

  it('reads every line of the block reason', async () => {
    expect(await harness!.parse('parseBlockReason', duvod)).toEqual({
      ok: ['Na tento termín se již nelze přihlašovat.', 'Jste přihlášeni na termínu stejného druhu, ze kterého se nemůžete odhlásit.'],
    });
    expect(await harness!.parse('parseBlockReason', terminyInfo)).toMatchObject({ pageError: true });
  });
});
