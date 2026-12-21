// The service worker's fetch of the canteens' pages for the menza view: a site that never answers must end in an
// error, not leave the view loading until the worker is killed.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

type Handler = (msg: unknown, sender: unknown, send: (r: unknown) => void) => boolean | undefined;
const handlers: Handler[] = [];

beforeEach(async () => {
  vi.useFakeTimers();
  handlers.length = 0;
  (globalThis as any).chrome = {
    runtime: { id: 'x', onMessage: { addListener: (h: Handler) => handlers.push(h) } },
    storage: { local: {}, onChanged: { addListener: () => undefined } },
  };
  vi.resetModules();
  await import('../../src/background');
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const ask = (url: string) =>
  new Promise<any>((resolve) => {
    for (const h of handlers) if (h({ type: 'fetchText', url }, {}, resolve)) return;
    setTimeout(() => resolve('unanswered'), 0);
  });

describe('fetchText in the background script', () => {
  it('gives up on a site that never answers', async () => {
    vi.stubGlobal('fetch', (_url: string, init: RequestInit) => new Promise((_, reject) => init.signal?.addEventListener('abort', () => reject(init.signal!.reason))));
    const answer = ask('https://skm.mendelu.cz/stravovani/28603-jidelni-listek');
    await vi.advanceTimersByTimeAsync(60_000);
    expect(await answer).toMatchObject({ ok: false, error: expect.stringMatching(/neodpovídá/) });
  });

  it('answers a page that comes in time', async () => {
    vi.stubGlobal('fetch', async () => new Response('menu', { status: 200 }));
    expect(await ask('https://skm.mendelu.cz/x')).toEqual({ ok: true, text: 'menu' });
  });

  it('still refuses an origin outside the list without fetching', async () => {
    const fetch = vi.fn();
    vi.stubGlobal('fetch', fetch);
    expect(await ask('https://example.org/x')).toMatchObject({ ok: false, error: expect.stringMatching(/not allowed/) });
    expect(fetch).not.toHaveBeenCalled();
  });
});
