// The built extension on fake IS home pages: where the dashboard silences IS's scripts and then has to
// step aside, the same URL loads exactly once more with them. Nothing leaves the machine: every request
// is answered by a route and DNS resolves nothing.
import { execFileSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { chromium } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const ROOT = new URL('../..', import.meta.url).pathname;
const mark = (k: string) => `<script>document.documentElement.setAttribute('data-ran-${k}','1')</script>`;
const HOME = `<!doctype html><html><head><script src="/js/slow.js"></script>${mark('headinline')}</head><body>
<div id="header"><div class="right"><div class="user-info"><a href="/auth/lide/clovek.pl?id=12345">Test</a></div></div></div>
<div id="menitko"><a href="/auth/x.pl">x</a></div>${mark('bodyinline')}</body></html>`;
const NOT_HOME = `<!doctype html><html><head><script src="/js/slow.js"></script>${mark('headinline')}</head><body><h1>Prohlížeč není podporován</h1>${mark('bodyinline')}</body></html>`;
const LOGIN = `<!doctype html><html><head><script src="/js/slow.js"></script>${mark('headinline')}</head><body><form action="/system/login.pl"><input name="credential_1"></form>${mark('bodyinline')}</body></html>`;

let ext = '';
let skip: string | undefined;
const dirs: string[] = [];

beforeAll(() => {
  ext = fs.mkdtempSync(path.join(os.tmpdir(), 'isplus-ext-'));
  dirs.push(ext);
  execFileSync('node', ['scripts/build.mjs', '--outdir', ext], { cwd: ROOT, stdio: 'ignore' });
}, 60_000);
afterAll(() => dirs.forEach((d) => fs.rmSync(d, { recursive: true, force: true })));

/** Opens `url` answered with `status` and `body`; reports the navigations and the final page state. */
async function open(url: string, status: number, body: string) {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'isplus-pw-'));
  dirs.push(profile);
  let ctx;
  try {
    ctx = await chromium.launchPersistentContext(profile, {
      channel: 'chromium',
      headless: true,
      args: [`--disable-extensions-except=${ext}`, `--load-extension=${ext}`, '--host-resolver-rules=MAP * ~NOTFOUND'],
    });
  } catch (e) {
    skip = `Chromium unavailable: ${(e as Error).message.split('\n')[0]}`;
    return undefined;
  }
  const navs: string[] = [];
  let slowFetched = 0;
  await ctx.route('**/*', async (route) => {
    const u = new URL(route.request().url());
    if (u.hostname !== 'is.mendelu.cz') return route.abort();
    if (u.pathname === '/js/slow.js') {
      slowFetched++;
      await new Promise((r) => setTimeout(r, 300));
      return route.fulfill({ contentType: 'text/javascript', body: `document.documentElement.setAttribute('data-ran-slow','1')` });
    }
    if (route.request().isNavigationRequest()) {
      navs.push(u.pathname + u.search);
      return route.fulfill({ status, contentType: 'text/html', body });
    }
    // The dashboard's own data requests: an empty IS page is enough here.
    return route.fulfill({ status: 200, contentType: 'text/html', body: '<!doctype html><html><body></body></html>' });
  });
  const page = ctx.pages()[0] ?? (await ctx.newPage());
  await page.goto(url, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(2500);
  const state = await page.evaluate(() => ({
    url: location.pathname + location.search,
    ran: [...document.documentElement.attributes].filter((a) => a.name.startsWith('data-ran-')).map((a) => a.name.slice(9)).sort(),
    dashboard: !!document.getElementById('isplus-root'),
    flag: sessionStorage.getItem('isplus-unsilenced'),
  }));
  await ctx.close();
  return { navs, slowFetched, ...state };
}

describe('IS home with the extension', () => {
  it('silences IS on the normal home and shows the dashboard', async () => {
    const r = await open('https://is.mendelu.cz/auth/', 200, HOME);
    if (!r) return console.warn(skip);
    expect(r.navs).toEqual(['/auth/']);
    expect(r.dashboard).toBe(true);
    expect(r.ran).toEqual([]);
    // The preload scanner still fetches the script; only its run (and the parser's wait) is gone.
    expect(r.slowFetched).toBe(1);
  }, 30_000);

  it('loads a 200 page that is not the home once more, same URL and query, with its scripts', async () => {
    const r = await open('https://is.mendelu.cz/auth/?lang=en', 200, NOT_HOME);
    if (!r) return console.warn(skip);
    expect(r.navs).toEqual(['/auth/?lang=en', '/auth/?lang=en']);
    expect(r.url).toBe('/auth/?lang=en');
    expect(r.dashboard).toBe(false);
    expect(r.ran).toEqual(['bodyinline', 'headinline', 'slow']);
    expect(r.flag).toBeNull();
  }, 30_000);

  it('leaves the 403 login form alone: no silencing, no reload', async () => {
    const r = await open('https://is.mendelu.cz/auth/', 403, LOGIN);
    if (!r) return console.warn(skip);
    expect(r.navs).toEqual(['/auth/']);
    expect(r.ran).toEqual(['bodyinline', 'headinline', 'slow']);
  }, 30_000);
});
