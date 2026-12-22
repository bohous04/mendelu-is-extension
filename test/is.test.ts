import { afterEach, describe, expect, it, vi } from 'vitest';
import { assertOpenableIsPage, assertSafeIsUrl, fetchIsBlob, fetchIsText, IsHttpError, IsPageError, SessionExpiredError, UnsafeIsUrlError } from '../src/lib/is';
import { searchUrl } from '../src/lib/people';
import { enrolHref } from '../src/features/subjects/plan';

const u = (s: string) => new URL(s, 'https://is.mendelu.cz/');

describe('assertSafeIsUrl', () => {
  it('allows read-only pages', () => {
    expect(() => assertSafeIsUrl(u('/auth/student/terminy_seznam.pl?studium=1;obdobi=2;lang=cz'))).not.toThrow();
    expect(() => assertSafeIsUrl(u('/auth/katalog/rozvrhy_view.pl?rozvrh_student=1;format=json'))).not.toThrow();
    expect(() => assertSafeIsUrl(u('/auth/vyveska/nove_prispevky.pl?zalozka=2;lang=cz'))).not.toThrow();
  });

  it.each([
    '/auth/student/terminy_seznam.pl?termin=5;prihlasit_ihned=1',
    '/auth/student/terminy_seznam.pl?termin=5;odhlasit_ihned=1',
    '/auth/student/terminy_seznam.pl?termin=5&aktivace=1',
    '/auth/student/list.pl?predmet_e=1;email_on=1',
    '/auth/student/terminy_seznam.pl?termin=5;PRIHLASIT_IHNED=1',
    // The new-posts page marks posts read through its own form, by POST or the same parameters in a GET.
    '/auth/vyveska/nove_prispevky.pl?oznacene=90001;oznacit_jako_prectene=1;lang=cz',
    '/auth/vyveska/nove_prispevky.pl?oznacit_vse_jako_prectene=1;lang=cz',
    '/auth/vyveska/nove_prispevky.pl?on=2;oznacene=90001',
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

  it('reads only the people list of the suggest script', () => {
    expect(() => assertSafeIsUrl(u(searchUrl('nov')))).not.toThrow();
    expect(() => assertSafeIsUrl(u('/auth/system/uissuggest.pl?_suggestKey=x&_suggestHandler=predmety'))).toThrow(/handler/);
    expect(() => assertSafeIsUrl(u('/auth/system/uissuggest.pl?_suggestKey=x&_suggestHandler=lidex'))).toThrow(/handler/);
  });

  it('reads the e-osnovy list, an outline’s details and its statistics', () => {
    for (const path of [
      '/auth/elis/student/seznam_osnov.pl?lang=cz',
      '/auth/elis/student/seznam_osnov.pl?studium=1;obdobi=2;lang=cz',
      '/auth/elis/student/seznam_osnov.pl?studium=1;obdobi=2;zobrazit=3;lang=cz',
      '/auth/elis/student/seznam_osnov.pl?studium=1;obdobi=2;statistiky=3;lang=cz',
    ])
      expect(() => assertSafeIsUrl(u(path))).not.toThrow();
  });

  it.each([
    // "Vstup" and where IS redirects it: opening the outline is the student's own step in IS.
    '/auth/elis/student/seznam_osnov.pl?studium=1;obdobi=2;osnova=3;lang=cz',
    '/auth/elis/student/seznam_osnov.pl?provest=1;omezit=4;osnova=3;obdobi=2;studium=1;lang=cz',
    '/auth/elis/student/seznam_osnov.pl?provest=1',
    '/auth/elis/student/seznam_osnov.pl?OSNOVA=3',
    '/auth/elis/student/seznam_osnov.pl?studium=1&osnova=3',
    '/auth/elis/student/seznam_osnov.pl?%6Fsnova=3',
    // osnova smuggled into another parameter's value, a statistics form submit, a per-activity detail.
    '/auth/elis/student/seznam_osnov.pl?studium=1;zpet=%2Fauth%2Felis%2Fstudent%2Fseznam_osnov.pl%3Fosnova%3D3',
    '/auth/elis/student/seznam_osnov.pl?statistiky=3;stat_provest=Prov%C3%A9st',
    '/auth/elis/student/seznam_osnov.pl?stat_menu_id=3;statistiky=3;studium=1;stat_student=5;stat_aktivita=6;lang=cz',
    '/auth/elis/student/seznam_osnov.pl?zobrazit=abc',
    '/auth/elis/student/seznam_osnov.pl',
  ])('refuses e-osnovy url %s', (path) => {
    expect(() => assertSafeIsUrl(u(path))).toThrow(UnsafeIsUrlError);
  });

  it('reads the study plan of one study, by period', () => {
    for (const q of ['?studium=1;obdobi=2;lang=cz', '?studium=1;razeni=obdobi;lang=cz', '?lang=cz']) expect(() => assertSafeIsUrl(u(`/auth/studijni/studijni_povinnosti.pl${q}`))).not.toThrow();
  });

  it.each(['', '?studium=abc', '?studium=1;razeni=plany', '?studium=1;ulozit=1', '?studium=1&obdobi=2;favourite=3', '?studium=1;zpet=%2Fauth%2F', '?STUDIUM=1', '?studium=1;aktivace=1'])(
    'refuses the study plan with "%s"',
    (q) => expect(() => assertSafeIsUrl(u(`/auth/studijni/studijni_povinnosti.pl${q}`))).toThrow(UnsafeIsUrlError),
  );

  it('never fetches the enrolment application, though the plan links to it', () => {
    expect(() => assertSafeIsUrl(u(enrolHref('1')))).toThrow(/allow-listed/);
    expect(() => assertOpenableIsPage(u(enrolHref('1')))).toThrow(UnsafeIsUrlError);
  });

  it('refuses osnova and provest on every script, also in links the student opens', () => {
    expect(() => assertSafeIsUrl(u('/auth/student/list.pl?osnova=3'))).toThrow(/mutating/);
    expect(() => assertSafeIsUrl(u('/auth/student/list.pl?provest=1'))).toThrow(/mutating/);
    expect(() => assertOpenableIsPage(u('/auth/elis/student/seznam_osnov.pl?studium=1;obdobi=2;osnova=3;lang=cz'))).toThrow(/mutating/);
    expect(() => assertOpenableIsPage(u('/auth/elis/student/seznam_osnov.pl?provest=1;osnova=3'))).toThrow(/mutating/);
    expect(() => assertOpenableIsPage(u('/auth/elis/student/seznam_osnov.pl?studium=1;obdobi=2;lang=cz'))).not.toThrow();
  });

  it('rejects the links that change the IS menu layout', () => {
    expect(() => assertSafeIsUrl(u('/auth/?_menuexpand=27'))).toThrow(/mutating/);
    expect(() => assertSafeIsUrl(u('/auth/?_menuexpandall=1'))).toThrow(/mutating/);
  });
});

describe('assertOpenableIsPage', () => {
  it('opens ordinary IS pages', () => {
    expect(() => assertOpenableIsPage(u('/auth/student/list.pl?studium=1'))).not.toThrow();
  });

  it.each(['/auth/student/registrace.pl?studium=1', '/auth/student/odevzdavarny_odevzdani.pl?odevzdavarna=1', '/auth/student/list.pl?export_do_xls=1', '/auth/student/terminy_seznam.pl?prihlasit_ihned=1'])(
    'refuses %s',
    (path) => expect(() => assertOpenableIsPage(u(path))).toThrow(UnsafeIsUrlError),
  );
});

describe('e-osnovy fetches', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('never follow a redirect (osnova= redirects to provest=1)', async () => {
    const fetch = vi.fn(async (_url: string, _init?: RequestInit) => new Response('<html></html>', { status: 200 }));
    vi.stubGlobal('fetch', fetch);
    await fetchIsText('/auth/elis/student/seznam_osnov.pl?studium=1;obdobi=2;statistiky=3;lang=cz');
    expect(fetch).toHaveBeenCalledWith(expect.any(String), expect.objectContaining({ redirect: 'error' }));
    await fetchIsText('/auth/student/list.pl?lang=cz');
    expect(fetch.mock.calls[1][1]).not.toHaveProperty('redirect');
  });
});

describe('fetchIsBlob', () => {
  const respond = (body: string, init: ResponseInit) => vi.fn(async () => new Response(body, init));
  afterEach(() => vi.unstubAllGlobals());

  it('returns the file of a plain GET with the session cookie', async () => {
    const fetch = respond('%PDF-1.4', { status: 200, headers: { 'content-type': 'application/pdf' } });
    vi.stubGlobal('fetch', fetch);
    const blob = await fetchIsBlob('/auth/dok_server/slozka.pl?download=1;id=2;z=1;lang=cz');
    expect(await blob.text()).toBe('%PDF-1.4');
    expect(fetch).toHaveBeenCalledWith('https://is.mendelu.cz/auth/dok_server/slozka.pl?download=1;id=2;z=1;lang=cz', {
      credentials: 'include',
      signal: expect.any(AbortSignal),
    });
  });

  it('refuses an unsafe URL before fetching', async () => {
    const fetch = vi.fn();
    vi.stubGlobal('fetch', fetch);
    await expect(fetchIsBlob('/auth/dok_server/slozka.pl?download=1;smazat=1')).rejects.toThrow(UnsafeIsUrlError);
    expect(fetch).not.toHaveBeenCalled();
  });

  it('reports an HTTP error with its status', async () => {
    vi.stubGlobal('fetch', respond('', { status: 500 }));
    const e = await fetchIsBlob('/auth/dok_server/slozka.pl?download=1').catch((x) => x);
    expect(e).toBeInstanceOf(IsHttpError);
    expect(e).toMatchObject({ status: 500, message: 'IS /auth/dok_server/slozka.pl: HTTP 500' });
  });

  it('reports an expired session and an HTML page instead of a file', async () => {
    vi.stubGlobal('fetch', respond('<form>', { status: 403 }));
    await expect(fetchIsBlob('/auth/dok_server/slozka.pl?download=1')).rejects.toThrow(SessionExpiredError);
    vi.stubGlobal('fetch', respond('<html>', { status: 200, headers: { 'content-type': 'text/html; charset=utf-8' } }));
    await expect(fetchIsBlob('/auth/dok_server/slozka.pl?download=1')).rejects.toThrow(IsPageError);
  });

  it('returns an uploaded HTML file, which IS sends as an attachment', async () => {
    vi.stubGlobal(
      'fetch',
      respond('<html>notes</html>', {
        status: 200,
        headers: { 'content-type': 'text/html; charset=UTF-8', 'content-disposition': 'attachment; filename="03_notes.html"' },
      }),
    );
    expect(await (await fetchIsBlob('/auth/dok_server/slozka.pl?download=1')).text()).toBe('<html>notes</html>');
  });

  it('still refuses an HTML page that IS shows inline', async () => {
    vi.stubGlobal(
      'fetch',
      respond('<html>', { status: 200, headers: { 'content-type': 'text/html', 'content-disposition': 'inline; filename="x.html"' } }),
    );
    await expect(fetchIsBlob('/auth/dok_server/slozka.pl?download=1')).rejects.toThrow(IsPageError);
  });
});
