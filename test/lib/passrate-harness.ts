// Bundled into Chromium by passrate.test.ts: the parsers, plus passRate with IS answered from a map of
// path → synthetic page (an unknown path fails like a missing page would).
import { passRate } from '../../src/lib/passrate';

export * from '../../src/lib/passrate';

export function passRateWith(pages: Record<string, string>, id: string, code: string, today: string) {
  const load = async (path: string) => {
    if (!(path in pages)) throw new Error(`no page for ${path}`);
    return new DOMParser().parseFromString(pages[path], 'text/html');
  };
  return passRate(id, code, today, load);
}
