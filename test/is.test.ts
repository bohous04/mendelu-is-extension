import { describe, expect, it } from 'vitest';
import { assertSafeIsUrl } from '../src/lib/is';

const u = (s: string) => new URL(s, 'https://is.mendelu.cz/');

describe('assertSafeIsUrl', () => {
  it('allows read-only pages', () => {
    expect(() => assertSafeIsUrl(u('/auth/student/terminy_seznam.pl?studium=1;obdobi=2;lang=cz'))).not.toThrow();
    expect(() => assertSafeIsUrl(u('/auth/katalog/rozvrhy_view.pl?rozvrh_student=1;format=json'))).not.toThrow();
  });

  it.each([
    '/auth/student/terminy_seznam.pl?termin=5;prihlasit_ihned=1',
    '/auth/student/terminy_seznam.pl?termin=5;odhlasit_ihned=1',
    '/auth/student/terminy_seznam.pl?termin=5&aktivace=1',
    '/auth/student/list.pl?predmet_e=1;email_on=1',
    '/auth/student/terminy_seznam.pl?termin=5;PRIHLASIT_IHNED=1',
  ])('rejects mutating parameter in %s', (path) => {
    expect(() => assertSafeIsUrl(u(path))).toThrow(/mutating/);
  });

  it('rejects scripts outside the allow-list', () => {
    expect(() => assertSafeIsUrl(u('/auth/student/terminy_prihlaseni.pl?termin=5'))).toThrow(/allow-listed/);
    expect(() => assertSafeIsUrl(u('/system/logout.pl'))).toThrow(/allow-listed/);
  });

  it('rejects other origins', () => {
    expect(() => assertSafeIsUrl(new URL('https://example.com/auth/student/list.pl'))).toThrow(/not an IS url/);
  });
});
