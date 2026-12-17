// IS's own scripts on the home page the dashboard replaces: silenced from document start for a normal
// (200) answer, so the parser reaches the student header without waiting for them; left alone otherwise.
import * as esbuild from 'esbuild';
import { chromium, type Browser } from 'playwright';
import { afterAll, describe, expect, it } from 'vitest';

const PAGE = `<!doctype html><html><head>
<script src="/slow.js"></script>
<script>window.inlineRan = true</script>
</head><body><div class="user-info">header</div>
<script>window.bodyInlineRan = true</script>
</body></html>`;

let browser: Browser | string;
try {
  browser = await chromium.launch({ channel: 'chromium', headless: true });
} catch (e) {
  browser = `Chromium unavailable: ${(e as Error).message.split('\n')[0]}`;
}
afterAll(() => (typeof browser === 'string' ? undefined : browser.close()));

const bundle = (
  await esbuild.build({
    stdin: { contents: `import { silenceHomeScripts } from './src/lib/home-scripts'; window.silenced = silenceHomeScripts(document, { ios: !!window.asIos });`, resolveDir: new URL('../..', import.meta.url).pathname, loader: 'ts' },
    bundle: true,
    write: false,
    format: 'iife',
    target: 'chrome120',
  })
).outputFiles[0].text;

/** Loads PAGE with the given status, /slow.js answering after 1.5 s; reports what ran and when the header was there. */
async function load(status: number, before = '') {
  const page = await (browser as Browser).newPage();
  let slowRequested = false;
  await page.route('https://is.test/**', async (route) => {
    if (route.request().url().endsWith('/slow.js')) {
      slowRequested = true;
      await new Promise((r) => setTimeout(r, 1500));
      return route.fulfill({ contentType: 'text/javascript', body: 'window.slowRan = true' });
    }
    return route.fulfill({ status, contentType: 'text/html', body: PAGE });
  });
  if (before) await page.addInitScript(before);
  await page.addInitScript(bundle);
  const t0 = Date.now();
  await page.goto('https://is.test/auth/', { waitUntil: 'domcontentloaded' });
  const dclMs = Date.now() - t0;
  const ran = await page.evaluate(() => {
    const w = window as any;
    let flag: string | null | 'unavailable';
    try {
      flag = sessionStorage.getItem('isplus-unsilenced');
    } catch {
      flag = 'unavailable';
    }
    return { silenced: w.silenced, slow: !!w.slowRan, inline: !!w.inlineRan, bodyInline: !!w.bodyInlineRan, header: !!document.querySelector('.user-info'), flag };
  });
  await page.close();
  return { ...ran, dclMs, slowRequested };
}

describe.skipIf(typeof browser === 'string')('IS scripts on the replaced home page', () => {
  it('runs none of them on a normal answer and reaches the header without waiting for them', async () => {
    const r = await load(200);
    expect(r).toMatchObject({ silenced: true, slow: false, inline: false, bodyInline: false, header: true });
    expect(r.dclMs).toBeLessThan(1200);
    // Chrome's preload scanner still downloads it: silencing stops the wait, not the download.
    expect(r.slowRequested).toBe(true);
  });

  it('keeps them for the one load the dashboard asked for, and clears that request', async () => {
    const r = await load(200, `sessionStorage.setItem('isplus-unsilenced', '1')`);
    expect(r).toMatchObject({ silenced: false, slow: true, inline: true, bodyInline: true, flag: null });
  });

  it('keeps them in the iOS app', async () => {
    const r = await load(200, `window.asIos = true`);
    expect(r).toMatchObject({ silenced: false, slow: true, inline: true });
  });

  it('keeps them when sessionStorage is unavailable', async () => {
    const r = await load(200, `Object.defineProperty(window, 'sessionStorage', { get() { throw new DOMException('blocked', 'SecurityError'); } })`);
    expect(r.silenced).toBe(false);
    expect(r.slow).toBe(true);
  });

  it('leaves the login form IS answers with 403 as it is', async () => {
    const r = await load(403);
    expect(r).toMatchObject({ silenced: false, slow: true, inline: true, bodyInline: true, header: true });
    expect(r.dclMs).toBeGreaterThanOrEqual(1400);
  });
});
