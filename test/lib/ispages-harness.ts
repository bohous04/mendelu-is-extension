// parseHubLinks with a fixed hub, so the test can call it like any single-argument page parser.
import { parseHubLinks } from '../../src/lib/ispages';

export { parseHomeMenu } from '../../src/lib/ispages';

export const portalLinks = (doc: Document) =>
  parseHubLinks(doc, { title: 'Portál studenta', path: ['Moje studium'], url: 'https://is.mendelu.cz/auth/student/moje_studium.pl' });

/**
 * The second student claims the storage while the first one's index is being rebuilt: nothing of the first
 * may be written afterwards, neither the index nor the note that the rebuild failed.
 */
export async function rebuildAcrossStudentSwitch(homeHtml: string, portalHtml: string, fail: boolean) {
  const store: Record<string, unknown> = { 'isplus:uid': '111' };
  (globalThis as any).chrome = {
    storage: {
      local: {
        get: async (k: string | string[]) => Object.fromEntries((Array.isArray(k) ? k : [k]).filter((key) => key in store).map((key) => [key, store[key]])),
        set: async (o: Record<string, unknown>) => void Object.assign(store, o),
        remove: async (keys: string[]) => keys.forEach((key) => delete store[key]),
      },
    },
  };
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    // Another tab signs the second student in while IS answers.
    for (const k of Object.keys(store)) delete store[k];
    store['isplus:uid'] = '222';
    if (fail) throw new TypeError('Failed to fetch');
    return new Response(String(input).includes('moje_studium') ? portalHtml : homeHtml, { status: 200 });
  }) as typeof fetch;
  const { refreshIndex } = await import('../../src/lib/ispages');
  const outcome = await refreshIndex('111').then(
    (i) => `built ${i.pages.length > 0}`,
    (e) => `failed ${(e as Error).message}`,
  );
  return { outcome, keys: Object.keys(store) };
}
