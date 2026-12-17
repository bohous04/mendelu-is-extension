import { afterEach, describe, expect, it, vi } from 'vitest';
import { assertSafeIsUrl, fetchIsBlob, IsHttpError, IsPageError, SessionExpiredError, UnsafeIsUrlError } from '../src/lib/is';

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
      signal: undefined,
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
