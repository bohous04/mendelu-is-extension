// People in IS: the search suggest endpoint and the participant lists (classmates of a subject, people
// registered for an exam term), against synthetic answers and pages.
import { afterAll, describe, expect, it } from 'vitest';
import { assertSafeIsUrl } from '../../src/lib/is';
import { parseSuggest, personUrl, searchUrl } from '../../src/lib/people';
import { openBundle } from './browser';
import classmates from './fixtures/spoluzaci-predmet.html?raw';
import examTerm from './fixtures/termin-spoluzaci.html?raw';
import noTable from './fixtures/termin-bez-tabulky.html?raw';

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

  it('says the page changed when there is no list of people on it', async () => {
    expect(await parse(noTable)).toMatchObject({ name: 'IsPageError' });
  });
});
