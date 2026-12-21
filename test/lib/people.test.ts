// People in IS: the search suggest endpoint and the participant lists (classmates of a subject, people
// registered for an exam term), against synthetic answers and pages.
import { afterAll, describe, expect, it, vi } from 'vitest';
import { assertSafeIsUrl } from '../../src/lib/is';
import { fetchPeoplePage, pageUrl, parseSuggest, personUrl, searchUrl } from '../../src/lib/people';
import { termPeopleUrl } from '../../src/lib/terms';
import { openBundle } from './browser';
import classmates from './fixtures/spoluzaci-predmet.html?raw';
import examTerm from './fixtures/termin-spoluzaci.html?raw';
import noTable from './fixtures/termin-bez-tabulky.html?raw';
import overview from './fixtures/spoluzaci-prehled.html?raw';

describe('parseSuggest', () => {
  it('reads name, id and study/workplace from the suggest answer', () => {
    const text = '{"data":[[ "Alfa Adam","900101","","PEF B-OI-ZBOI prez [sem 1, roč 1]" ],[ "Beta Božena, Ing.","800002","","zam LDF" ]], "more":1}';
    expect(parseSuggest(text)).toEqual({
      people: [
        { id: '900101', name: 'Alfa Adam', info: 'PEF B-OI-ZBOI prez [sem 1, roč 1]' },
        { id: '800002', name: 'Beta Božena, Ing.', info: 'zam LDF' },
      ],
      more: true,
    });
  });

  it('knows an empty answer from nobody found', () => {
    expect(parseSuggest('{"data":[], "more":0}')).toEqual({ people: [], more: false });
  });

  it('refuses an answer it does not understand instead of showing nobody', () => {
    expect(() => parseSuggest('<html><body>Chyba</body></html>')).toThrow(/nečekan/);
    expect(() => parseSuggest('{"items":[]}')).toThrow(/nečekan/);
    expect(() => parseSuggest('{"data":[["Alfa Adam"]], "more":0}')).toThrow(/nečekan/);
  });
});

describe('urls', () => {
  it('searches through an allow-listed read-only url, query encoded', () => {
    const u = new URL(searchUrl('Novák P&x'), 'https://is.mendelu.cz/');
    expect(() => assertSafeIsUrl(u)).not.toThrow();
    expect(u.searchParams.get('_suggestKey')).toBe('Novák P&x');
    expect(u.searchParams.get('_suggestHandler')).toBe('lide');
  });

  it('links a person to their IS page', () => {
    expect(personUrl('900101')).toBe('/auth/lide/clovek.pl?id=900101;lang=cz');
  });
});

const b = await openBundle('src/lib/people.ts');
afterAll(() => (typeof b === 'string' ? undefined : b.close()));

type Rows = { people: { id: string; name: string; info: string }[]; pages: number; total: number };

describe.skipIf(typeof b === 'string')('parsePeopleList in Chromium', () => {
  const parse = (html: string) => (b as Exclude<typeof b, string>).parse<Rows>('parsePeopleList', html);

  it('lists the classmates of a subject, without the signed-in student from the menu, and counts the pages', async () => {
    expect(await parse(classmates)).toEqual({
      people: [
        { id: '900101', name: 'Alfa Adam', info: 'PEF B-OI-ZBOI prez [sem 1, roč 1]' },
        { id: '900102', name: 'Beta Božena, Bc.', info: 'PEF N-EM komb [sem 3, roč 2]' },
        { id: '900103', name: 'Gama Čeněk', info: '' },
      ],
      pages: 4,
      total: 125,
    });
  });

  it('lists the people registered for an exam term, not the examiner', async () => {
    expect(await parse(examTerm)).toEqual({
      people: [
        { id: '900201', name: 'Delta Dana', info: 'PEF B-OI prez [sem 1, roč 1]' },
        { id: '900202', name: 'Epsilon Emil', info: 'PEF B-EM komb [sem 1, roč 1]' },
      ],
      pages: 1,
      total: 2,
    });
  });

  it('says the page changed when IS counts people but no row can be read', async () => {
    const rowsGone = classmates.replace(/<a [^>]*clovek\.pl\?id=[^>]*>/g, '<a href="/x">');
    expect(rowsGone).not.toBe(classmates);
    expect(await parse(rowsGone)).toMatchObject({ name: 'IsPageError', error: expect.stringMatching(/lid/) });
  });

  it('says the page changed when there is no list of people on it', async () => {
    expect(await parse(noTable)).toMatchObject({ name: 'IsPageError' });
  });
});

describe.skipIf(typeof b === 'string')('parseClassmateLinks in Chromium', () => {
  it('finds, per subject, the list of everyone and of the student’s own seminar group, never the e-mail form', async () => {
    expect(await (b as Exclude<typeof b, string>).parse('parseClassmateLinks', overview)).toEqual({
      '111': {
        all: '/auth/student/spoluzaci.pl?predmet=111;;studium=222;obdobi=333;lang=cz',
        groups: [{ label: 'Cv Po 15.00-16.50 Q05', href: '/auth/student/spoluzaci.pl?predmet=111;;studium=222;obdobi=333;skupina=444;lang=cz' }],
      },
      '112': { all: '/auth/student/spoluzaci.pl?predmet=112;;studium=222;obdobi=333;lang=cz', groups: [] },
    });
  });

  it('never takes an e-mail form link for the list of everyone, even when it comes first', async () => {
    const list = '<td class="odsazena"><a href="/auth/student/spoluzaci.pl?predmet=112;;studium=222;obdobi=333;lang=cz">';
    expect(overview).toContain(list);
    const html = overview.replace(list, '<td class="odsazena"><a href="/auth/student/spoluzaci.pl?predmet=112;;studium=222;obdobi=333;email=1;lang=cz">e-mail</a> ' + list.slice('<td class="odsazena">'.length));
    expect(await (b as Exclude<typeof b, string>).parse('parseClassmateLinks', html)).toMatchObject({
      '112': { all: '/auth/student/spoluzaci.pl?predmet=112;;studium=222;obdobi=333;lang=cz' },
    });
  });

  it('says the page changed when it lists no subjects', async () => {
    expect(await (b as Exclude<typeof b, string>).parse('parseClassmateLinks', noTable)).toMatchObject({ name: 'IsPageError' });
  });
});

describe('fetchPeoplePage', () => {
  it('reads a list of other people past the HTTP cache (no-store), so it is never kept there', async () => {
    const seen: RequestInit[] = [];
    vi.stubGlobal('fetch', async (_url: string, init: RequestInit) => {
      seen.push(init);
      return new Response('<html><body></body></html>', { status: 200, headers: { 'content-type': 'text/html' } });
    });
    // Node has no DOMParser; what the page says does not matter here, only how it was requested.
    vi.stubGlobal('DOMParser', class { parseFromString = () => ({ querySelector: () => null, querySelectorAll: () => [], body: null }) });
    try {
      await fetchPeoplePage('/auth/student/spoluzaci.pl?predmet=111;;studium=222;obdobi=333;lang=cz', 1, new AbortController().signal).catch(() => undefined);
    } finally {
      vi.unstubAllGlobals();
    }
    expect(seen).toHaveLength(1);
    expect(seen[0].cache).toBe('no-store');
  });
});

describe('list urls', () => {
  it('reads the people of a term and the pages of a classmates list through allow-listed urls, never the e-mail form', () => {
    const term = new URL(termPeopleUrl({ studium: '222', obdobi: '333' }, '555'), 'https://is.mendelu.cz/');
    expect(term.pathname + term.search).toBe('/auth/student/terminy_info.pl?termin=555;studium=222;obdobi=333;lang=cz;spoluzaci=1');
    expect(() => assertSafeIsUrl(term)).not.toThrow();
    const all = '/auth/student/spoluzaci.pl?predmet=111;;studium=222;obdobi=333;lang=cz';
    expect(pageUrl(all, 0)).toBe(all);
    expect(pageUrl(all, 2)).toBe(`${all};on=2`);
    expect(() => assertSafeIsUrl(new URL(pageUrl(all, 2), 'https://is.mendelu.cz/'))).not.toThrow();
    expect(() => assertSafeIsUrl(new URL(`${all};email=1`, 'https://is.mendelu.cz/'))).toThrow();
  });
});
