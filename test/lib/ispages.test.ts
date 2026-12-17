// The IS page search: the index built from the student's own IS menu, and the matcher over it.
import { afterAll, describe, expect, it } from 'vitest';
import { dedupe, fold, matchPages, pageUrl, type IsPage } from '../../src/lib/ispages';
import { openBundle } from './browser';
import home from './fixtures/menu-home.html?raw';
import portal from './fixtures/menu-portal.html?raw';

const BASE = 'https://is.mendelu.cz/auth/';

describe('pageUrl', () => {
  it('drops the menu tracking and language parameters, whatever the separator', () => {
    expect(pageUrl('/auth/student/hodnoceni.pl?_m=3167;lang=cz', BASE)).toBe('https://is.mendelu.cz/auth/student/hodnoceni.pl');
    expect(pageUrl('/auth/student/list.pl?studium=1;obdobi=2;lang=cz', BASE)).toBe('https://is.mendelu.cz/auth/student/list.pl?studium=1;obdobi=2');
    expect(pageUrl('../student/spoluzaci.pl?studium=1&lang=cz', 'https://is.mendelu.cz/auth/student/x.pl')).toBe('https://is.mendelu.cz/auth/student/spoluzaci.pl?studium=1');
  });

  it('keeps out what is not an IS page to open', () => {
    expect(pageUrl('javascript:void(0)', BASE)).toBeNull();
    expect(pageUrl('https://example.org/x', BASE)).toBeNull();
    expect(pageUrl('/auth/system/logout.pl?_m=6;lang=cz', BASE)).toBeNull();
    expect(pageUrl('/auth/student/terminy_seznam.pl?prihlasit_ihned=5', BASE)).toBeNull();
    expect(pageUrl('/auth/personalizace/menu_indiv.pl?sekce=24', BASE)).toBeNull();
    expect(pageUrl('/auth/index.pl?_menuexpand=27', BASE)).toBeNull();
    expect(pageUrl(null, BASE)).toBeNull();
  });
});

const page = (title: string, path: string[], url = `https://is.mendelu.cz/auth/${fold(title).replace(/\W+/g, '_')}.pl`): IsPage => ({ title, path, url });
const PAGES = [
  page('Portál studenta', ['Moje studium']),
  page('Testy a zkoušení', ['E-learning']),
  page('Přihlašování na zkoušky', ['Moje studium', 'Portál studenta']),
  page('Hodnocení úspěšnosti předmětů', ['Moje studium']),
  page('Osobní rozvrh', ['Moje studium', 'Portál studenta']),
  page('Rozvrhy', ['Informace o studiu']),
];
const titles = (q: string) => matchPages(q, PAGES).map((p) => p.title);

describe('matchPages', () => {
  it('ignores case and diacritics', () => {
    expect(titles('TESTY A ZKOUSENI')).toEqual(['Testy a zkoušení']);
    expect(titles('portal')).toEqual(['Portál studenta', 'Osobní rozvrh', 'Přihlašování na zkoušky']);
  });

  it('puts a title that starts with the query before word matches and path matches', () => {
    expect(titles('rozvrh')).toEqual(['Rozvrhy', 'Osobní rozvrh']);
    expect(titles('zkou')).toEqual(['Testy a zkoušení', 'Přihlašování na zkoušky']);
  });

  it('needs every word, each as a word prefix, in the title or the path', () => {
    expect(titles('portal rozvrh')).toEqual(['Osobní rozvrh']);
    expect(titles('ortál')).toEqual([]);
    expect(titles('  ')).toEqual([]);
  });

  it('keeps the first of two entries with the same url', () => {
    const a = page('Moje operace', ['Systém'], 'https://is.mendelu.cz/auth/system/zobraz_wlog.pl?current=1');
    expect(dedupe([a, { ...a, path: ['Nápověda'] }])).toEqual([a]);
  });
});

const b = await openBundle('test/lib/ispages-harness.ts');
afterAll(() => (typeof b === 'string' ? undefined : b.close()));

describe.skipIf(typeof b === 'string')('menu parsers in Chromium', () => {
  const parse = (fn: string, html: string) => (b as Exclude<typeof b, string>).parse<IsPage[]>(fn, html);

  it('lists every application of the home menu under its section, hidden ones too, without set-up, logout or foreign links', async () => {
    expect(await parse('parseHomeMenu', home)).toEqual([
      { title: 'Portál studenta', path: ['Moje studium'], url: 'https://is.mendelu.cz/auth/student/moje_studium.pl' },
      { title: 'Hodnocení úspěšnosti předmětů', path: ['Moje studium'], url: 'https://is.mendelu.cz/auth/student/hodnoceni.pl' },
      { title: 'Testy a zkoušení', path: ['E-learning'], url: 'https://is.mendelu.cz/auth/elis/ot/psani_testu.pl' },
      { title: 'Elektronické studijní materiály', path: ['E-learning'], url: 'https://is.mendelu.cz/auth/eknihovna/' },
      { title: 'Moje operace', path: ['Systém'], url: 'https://is.mendelu.cz/auth/system/zobraz_wlog.pl?current=1' },
      { title: 'Moje operace', path: ['Nápověda'], url: 'https://is.mendelu.cz/auth/system/zobraz_wlog.pl?current=1' },
    ]);
  });

  it('refuses a home page without the menu', async () => {
    expect(await parse('parseHomeMenu', '<p>jiná stránka</p>')).toMatchObject({ error: expect.stringMatching(/menu/) });
  });

  it("indexes a hub's content links one level down, titled by text or icon label, not the page header", async () => {
    expect(await parse('portalLinks', portal)).toEqual([
      { title: 'E-index', path: ['Moje studium', 'Portál studenta'], url: 'https://is.mendelu.cz/auth/student/pruchod_studiem.pl?studium=111;obdobi=222' },
      { title: 'Moji spolužáci', path: ['Moje studium', 'Portál studenta'], url: 'https://is.mendelu.cz/auth/student/spoluzaci.pl?studium=111;obdobi=222' },
      { title: 'Přihlašování na zkoušky', path: ['Moje studium', 'Portál studenta'], url: 'https://is.mendelu.cz/auth/student/terminy_seznam.pl?studium=111;obdobi=222' },
      { title: 'Osobní rozvrh', path: ['Moje studium', 'Portál studenta'], url: 'https://is.mendelu.cz/auth/katalog/rozvrhy_view.pl?zobraz=1;rozvrh_student=333' },
    ]);
  });
});
