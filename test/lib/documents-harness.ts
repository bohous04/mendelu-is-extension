// Runs the confirmation download in Chromium (documents.test.ts) against a recording fetch stub: nothing
// here can reach IS.
import { confirmationLink, fetchConfirmation, type DocLang } from '../../src/lib/documents';

export const link = (html: string, lang: DocLang, sealed: boolean) => confirmationLink(new DOMParser().parseFromString(html, 'text/html'), lang, sealed)?.href;

/** One IS answer: body and content type, or an HTTP status. */
export type Reply = { status?: number; body?: string; type?: string };

/** fetchConfirmation with IS answering `page` for the documents page and `print` for the print link; what was sent and the outcome. */
export async function confirmation(page: Reply, print: Reply, lang: DocLang, sealed: boolean) {
  const sent: { url: string; cache: string }[] = [];
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    sent.push({ url, cache: init?.cache ?? 'default' });
    const r = /_tisk/.test(url) ? print : page;
    return new Response(r.body ?? '', { status: r.status ?? 200, headers: { 'content-type': r.type ?? 'text/html; charset=UTF-8' } });
  }) as typeof fetch;
  try {
    const pdf = await fetchConfirmation('111111', lang, sealed);
    return { sent, ok: { size: pdf.size } };
  } catch (e) {
    return { sent, error: { name: (e as Error).constructor.name, message: (e as Error).message } };
  }
}
