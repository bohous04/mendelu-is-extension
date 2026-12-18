// Profil: the student's own data read from synthetic IS pages (in Chromium), and the person page allowed.
import { afterAll, describe, expect, it } from 'vitest';
import { assertSafeIsUrl } from '../../src/lib/is';
import { openBundle } from './browser';
import clovek from './fixtures/clovek-vlastni.html?raw';
import studium from './fixtures/studium-info.html?raw';

it('reads a person page', () => {
  expect(() => assertSafeIsUrl(new URL('https://is.mendelu.cz/auth/lide/clovek.pl?id=123456;lang=cz'))).not.toThrow();
});

const b = await openBundle('src/lib/profile.ts');
afterAll(() => (typeof b === 'string' ? undefined : b.close()));

describe.skipIf(typeof b === 'string')('profile pages in Chromium', () => {
  const bundle = () => b as Exclude<typeof b, string>;

  it('reads the login and programme from the own person page, not the private e-mail', async () => {
    expect(await bundle().parse('parsePerson', clovek)).toEqual({ login: 'xtestov', programme: 'B0000X000000 Testovací program B-XX' });
    expect(await bundle().parse('parsePerson', clovek.replace('xtestov [at] node.mendelu.cz', ''))).toMatchObject({ name: 'IsPageError' });
  });

  it('reads the study id and card number of studium.pl', async () => {
    expect(await bundle().parse('parseStudyFacts', studium)).toEqual({ studium: '111111', card: 'S 000 111 222 333' });
    expect(await bundle().parse('parseStudyFacts', studium.replace(/<tr[^>]*><td[^>]*>Číslo karty:.*?<\/tr>/, ''))).toEqual({ studium: '111111', card: null });
  });
});
