// An IS that accepts the connection and never answers (overloaded at an exam opening) must end in an error
// after a while, and must not hold a request slot: the visible tab and the prefetch both wait on those.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fetchIsBlob, fetchIsText, IS_TIMEOUT_MS, IsTimeoutError, markBackground, runningIsRequests } from '../../src/lib/is';

const path = (n: string) => `/auth/student/studium.pl?n=${n}`;

/** A fetch that never answers; like the real one it rejects when its signal aborts. `bodyHangs`: answers the headers, never the body. */
function stubHang(opts: { bodyHangs?: boolean } = {}) {
  const calls: { n: string; aborted: () => boolean }[] = [];
  vi.stubGlobal('fetch', (url: string, init: RequestInit) => {
    const n = new URL(url).searchParams.get('n')!;
    calls.push({ n, aborted: () => !!init.signal?.aborted });
    return new Promise((resolve, reject) => {
      init.signal?.addEventListener('abort', () => reject(init.signal!.reason));
      if (opts.bodyHangs) {
        const body = new ReadableStream({ start: (c) => init.signal?.addEventListener('abort', () => c.error(init.signal!.reason)) });
        resolve(new Response(body, { status: 200 }));
      }
    });
  });
  return calls;
}

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('a hung IS request', () => {
  it('ends in an IsTimeoutError, aborts the request and frees its slot', async () => {
    const calls = stubHang();
    const r = fetchIsText(path('a')).catch((e) => e);
    await vi.advanceTimersByTimeAsync(IS_TIMEOUT_MS - 1);
    expect(runningIsRequests()).toEqual({ foreground: 1, background: 0 });
    await vi.advanceTimersByTimeAsync(1);
    expect(await r).toBeInstanceOf(IsTimeoutError);
    expect(calls[0].aborted()).toBe(true);
    expect(runningIsRequests()).toEqual({ foreground: 0, background: 0 });
  });

  it('also ends when IS answers the headers and never the page', async () => {
    stubHang({ bodyHangs: true });
    const r = fetchIsText(path('b')).catch((e) => e);
    await vi.advanceTimersByTimeAsync(IS_TIMEOUT_MS);
    expect(await r).toBeInstanceOf(IsTimeoutError);
    expect(runningIsRequests()).toEqual({ foreground: 0, background: 0 });
  });

  it('lets the prefetch behind it go on once it has timed out', async () => {
    const calls = stubHang();
    const fg = fetchIsText(path('fg')).catch((e) => e);
    const c = new AbortController();
    markBackground(c.signal);
    const bg = fetchIsText(path('bg'), c.signal).catch((e) => e);
    await vi.advanceTimersByTimeAsync(IS_TIMEOUT_MS);
    expect(await fg).toBeInstanceOf(IsTimeoutError);
    await vi.advanceTimersByTimeAsync(0);
    expect(calls.map((x) => x.n)).toEqual(['fg', 'bg']);
    await vi.advanceTimersByTimeAsync(IS_TIMEOUT_MS);
    expect(await bg).toBeInstanceOf(IsTimeoutError);
  });

  it('is still an abort, not a timeout, when the caller gives up first', async () => {
    stubHang();
    const c = new AbortController();
    const r = fetchIsText(path('c'), c.signal).catch((e) => e);
    await vi.advanceTimersByTimeAsync(1000);
    c.abort(new DOMException('stop', 'AbortError'));
    const e = await r;
    expect(e).not.toBeInstanceOf(IsTimeoutError);
    expect((e as Error).name).toBe('AbortError');
  });

  it('gives a download longer than a page', async () => {
    stubHang();
    const r = fetchIsBlob('/auth/dok_server/slozka.pl?download=1;n=d').catch((e) => e);
    await vi.advanceTimersByTimeAsync(IS_TIMEOUT_MS);
    expect(runningIsRequests().foreground).toBe(1);
    await vi.advanceTimersByTimeAsync(4 * IS_TIMEOUT_MS);
    expect(await r).toBeInstanceOf(IsTimeoutError);
  });
});
