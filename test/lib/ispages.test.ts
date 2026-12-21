// The IS page search: the index built from the student's own IS menu, and the matcher over it.
import { afterAll, describe, expect, it } from 'vitest';
import { dedupe, fold, matchPages, suggestedPages, pagesKey, PAGES_MAX_AGE_MS, pageUrl, refreshDue, RETRY_AFTER_MS, type IsPage } from '../../src/lib/ispages';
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

  it('keeps out people, form pages, menu layout links and links it cannot check', () => {
    expect(pageUrl('/auth/lide/clovek.pl?id=5', BASE)).toBeNull();
    expect(pageUrl('/auth/student/registrace.pl?studium=1', BASE)).toBeNull();
    expect(pageUrl('/auth/student/terminy_prihlaseni.pl?termin=1', BASE)).toBeNull();
    expect(pageUrl('/auth/student/list.pl?export_do_xls=1', BASE)).toBeNull();
    expect(pageUrl('/auth/?_menuexpandall=1', BASE)).toBeNull();
    expect(pageUrl('/auth/student/x.pl?%E0%A4%A=1', BASE)).toBeNull();
  });
});

describe('background refresh', () => {
  const day = PAGES_MAX_AGE_MS;
  const now = 10 * day;
  const fresh = { pages: [], fetchedAt: now - day / 2 };
  const old = { pages: [], fetchedAt: now - day };

  it('rebuilds a missing or day-old index, not a fresh one', () => {
    expect(refreshDue(undefined, undefined, now)).toBe(true);
    expect(refreshDue(old, undefined, now)).toBe(true);
    expect(refreshDue(fresh, undefined, now)).toBe(false);
  });

  it('rebuilds an index stamped in the future (stored while the clock was wrong), not for a year', () => {
    expect(refreshDue({ pages: [], fetchedAt: now + 365 * day }, undefined, now)).toBe(true);
    expect(refreshDue({ pages: [], fetchedAt: now + 1000 }, undefined, now)).toBe(false);
  });

  it('waits an hour after a failed rebuild before asking IS again', () => {
    expect(refreshDue(old, now - RETRY_AFTER_MS + 1, now)).toBe(false);
    expect(refreshDue(undefined, now - 1000, now)).toBe(false);
    expect(refreshDue(old, now - RETRY_AFTER_MS, now)).toBe(true);
  });

  it('keys the index by the student', () => {
    expect(pagesKey('42')).toBe('isplus:42:ispages');
    expect(() => pagesKey('')).toThrow();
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

describe('suggestedPages', () => {
  const page = (title: string, ...path: string[]): IsPage => ({ title, path, url: `https://is.mendelu.cz/auth/${title}` });
  const pages = [
    page('Rozvrhy', 'Portál veřejných informací'),
    page('Portál studenta', 'Moje studium'),
    page('Testy a zkoušení', 'eLearning'),
    page('Vývěska', 'Osobní management'),
    page('Hodnocení úspěšnosti předmětů', 'Moje studium'),
    page('E-index', 'Moje studium', 'Portál studenta'),
  ];

  it('puts the applications of the study sections first, then the links deeper in them, then the menu order', () => {
    expect(suggestedPages(pages, 10).map((p) => p.title)).toEqual([
      'Portál studenta',
      'Hodnocení úspěšnosti předmětů',
      'Testy a zkoušení',
      'E-index',
      'Rozvrhy',
      'Vývěska',
    ]);
  });

  it('stops at the limit', () => {
    expect(suggestedPages(pages, 2).map((p) => p.title)).toEqual(['Portál studenta', 'Hodnocení úspěšnosti předmětů']);
  });

  it('leaves out the pages an enrolled student rarely needs', () => {
    const more = [...pages, page('Přihláška ke studiu', 'Moje studium'), page('Přehled financování', 'Moje studium')];
    expect(suggestedPages(more, 10).map((p) => p.title)).not.toContain('Přihláška ke studiu');
    expect(suggestedPages(more, 10).map((p) => p.title)).not.toContain('Přehled financování');
  });
});

describe('matchPages', () => {
  it('finds Moji spolužáci by "spolužáci", with or without diacritics', () => {
    const pages: IsPage[] = [{ title: 'Moji spolužáci', path: ['Moje studium', 'Portál studenta'], url: 'https://is.mendelu.cz/auth/student/spoluzaci.pl' }];
    expect(matchPages('spolužáci', pages).map((p) => p.title)).toEqual(['Moji spolužáci']);
    expect(matchPages('spoluzaci', pages).map((p) => p.title)).toEqual(['Moji spolužáci']);
  });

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

  it('writes nothing of the first student once the second one has claimed the storage during a rebuild', async () => {
    const run = (fail: boolean) => (b as Exclude<typeof b, string>).call<{ outcome: string; keys: string[] }>('rebuildAcrossStudentSwitch', home, portal, fail);
    expect(await run(false)).toEqual({ outcome: 'built true', keys: ['isplus:uid'] });
    expect(await run(true)).toEqual({ outcome: 'failed Failed to fetch', keys: ['isplus:uid'] });
  });

  it('refuses a home page without the menu', async () => {
    expect(await parse('parseHomeMenu', '<p>jiná stránka</p>')).toMatchObject({ error: expect.stringMatching(/menu/), name: 'IsPageError' });
  });

  it("indexes a hub's menu table and icon tiles, titled by text or icon label; not per-row icons, people, form pages or broken links", async () => {
    const at = ['Moje studium', 'Portál studenta'];
    expect(await parse('portalLinks', portal)).toEqual([
      { title: 'E-index', path: at, url: 'https://is.mendelu.cz/auth/student/pruchod_studiem.pl?studium=111;obdobi=222' },
      { title: 'Moji spolužáci', path: at, url: 'https://is.mendelu.cz/auth/student/spoluzaci.pl?studium=111;obdobi=222' },
      { title: 'Osobní rozvrh', path: at, url: 'https://is.mendelu.cz/auth/katalog/rozvrhy_view.pl?zobraz=1;rozvrh_student=333' },
      { title: 'Omluvenky', path: at, url: 'https://is.mendelu.cz/auth/student/moje_omluvenky.pl?studium=111;obdobi=222' },
    ]);
  });

  it('refuses a hub page without application links and a menu without pages, as a layout change', async () => {
    expect(await parse('portalLinks', '<main><a href="/auth/student/x.pl">X</a></main>')).toMatchObject({ name: 'IsPageError' });
    expect(await parse('parseHomeMenu', '<div id="menitko"><div class="jine"></div></div>')).toMatchObject({ name: 'IsPageError' });
  });
});
