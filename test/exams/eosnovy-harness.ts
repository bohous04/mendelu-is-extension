// Bundled into Chromium by eosnovy.test.ts: the parsers, plus the whole load with IS answered from a map of
// path+query → synthetic page (an unknown address fails like a missing page would, a 403 like an expired session).
import { eosnovyQuery } from '../../src/features/exams/eosnovy';

export * from '../../src/features/exams/eosnovy';

export async function loadWith(pages: Record<string, string | 403>) {
  const reads: string[] = [];
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = new URL(String(input));
    reads.push(url.pathname + url.search);
    const page = pages[url.pathname + url.search];
    if (page === 403) return new Response('<form action="/system/login.pl"></form>', { status: 403 });
    return page === undefined ? new Response('', { status: 404 }) : new Response(page, { status: 200, headers: { 'content-type': 'text/html' } });
  }) as typeof fetch;
  try {
    return { ok: await eosnovyQuery('1').fetch(new AbortController().signal), reads };
  } catch (e) {
    return { error: (e as Error).message, name: (e as Error).constructor.name, reads };
  }
}
