import { afterAll, describe, expect, it } from 'vitest';
import { parseDuration, type TermDetail } from '../../src/features/exams/parse';
import { openParserHarness } from './browser';
import duvod from './fixtures/duvod.html?raw';
import terminy from './fixtures/terminy.html?raw';
import terminyInfo from './fixtures/terminy_info.html?raw';
import terminyInfoBez from './fixtures/terminy_info_bez.html?raw';

describe('parseDuration', () => {
  it.each([
    ['70 minut', 70],
    ['1 hodina 30 minut', 90],
    ['2 hodiny', 120],
    ['3 hodiny', 180],
    ['5 hodin', 300],
    ['1 hodina', 60],
    ['1 minuta', 1],
    ['2 minuty', 2],
    ['1\u00a0hodina 30\u00a0minut', 90],
    ['5 hodin 1 minuta', 301],
    ['2 hodiny 5 minut', 125],
    ['-- nezadáno --', undefined],
    ['', undefined],
    // Anything but IS's own "N hodin M minut" shows nothing rather than a guess.
    ['0 minut', undefined],
    ['1,5 hodiny', undefined],
    ['asi 90 minut', undefined],
    ['90 min.', undefined],
  ])('%s', (text, want) => expect(parseDuration(text)).toBe(want));
});

const harness = await openParserHarness();
afterAll(() => harness?.close());

describe.skipIf(!harness)('parsers in Chromium (synthetic IS pages)', () => {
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
