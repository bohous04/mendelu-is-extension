import { describe, expect, it } from 'vitest';
import { appUrl, detailUrl, extrasBasis, reasonUrl } from '../../src/features/exams/data';
import { assertSafeIsUrl } from '../../src/lib/is';
import type { ExamList } from '../../src/features/exams/parse';

const list = { registered: [], available: [], blocked: [], studium: '111111', obdobi: '222' } as ExamList;

describe('IS links', () => {
  it('fetches only allow-listed read-only pages', () => {
    expect(() => assertSafeIsUrl(new URL(detailUrl(list, '5')))).not.toThrow();
    expect(() => assertSafeIsUrl(new URL(reasonUrl(list, '5')))).not.toThrow();
    expect(reasonUrl(list, '5')).toBe('https://is.mendelu.cz/auth/student/terminy_seznam.pl?termin=5;studium=111111;obdobi=222;lang=cz;zobraz_duvod=1');
  });

  it('links registration to the IS app, which the extension itself can never fetch', () => {
    const url = appUrl(list, '5');
    expect(url).toBe('https://is.mendelu.cz/auth/student/terminy_prihlaseni.pl?termin=5;studium=111111;obdobi=222;lang=cz');
    expect(url).not.toMatch(/ihned|aktivace/);
    expect(() => assertSafeIsUrl(new URL(url))).toThrow(/allow-listed/);
  });

  it('leaves out unknown study ids instead of guessing', () => {
    expect(detailUrl({ ...list, studium: undefined, obdobi: undefined }, '5')).toBe('https://is.mendelu.cz/auth/student/terminy_info.pl?termin=5;lang=cz');
  });
});

describe('extrasBasis', () => {
  it('changes when the registered or explained terms change', () => {
    const t = (id: string, hasReason = false) => ({ id, hasReason }) as ExamList['registered'][number];
    const a = extrasBasis({ ...list, registered: [t('1')], blocked: [t('2', true), t('3')] });
    expect(a).toBe('d:1|r:2');
    expect(extrasBasis({ ...list, registered: [t('1')], blocked: [t('2', true), t('4', true)] })).not.toBe(a);
  });
});
