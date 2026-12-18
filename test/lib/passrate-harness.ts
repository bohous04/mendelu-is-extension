// Bundled into Chromium by passrate.test.ts: the parsers, plus passRate with IS answered from a map of
// path → synthetic page (an unknown path fails like a missing page would).
import { clearSharedForTest, parseSubjectFacts, passRate } from '../../src/lib/passrate';

export * from '../../src/lib/passrate';

const loader = (pages: Record<string, string>, reads?: string[]) => async (path: string) => {
  reads?.push(path);
  if (!(path in pages)) throw new Error(`no page for ${path}`);
  return new DOMParser().parseFromString(pages[path], 'text/html');
};
const factsOf = (load: (path: string) => Promise<Document>, id: string) => async () =>
  parseSubjectFacts(await load(`/auth/katalog/syllabus.pl?predmet=${id};lang=cz`));

export function passRateWith(pages: Record<string, string>, id: string, code: string, today: string, periodId?: string) {
  const load = loader(pages);
  return passRate(factsOf(load, id), code, today, load, load, periodId);
}

/** The pass rates of several subjects of one faculty at once, and every page read for them. */
export async function readsFor(pages: Record<string, string>, subjects: [string, string][], today: string) {
  clearSharedForTest();
  const reads: string[] = [];
  const load = loader(pages, reads);
  await Promise.all(subjects.map(([id, code]) => passRate(factsOf(load, id), code, today, load)));
  return reads;
}
