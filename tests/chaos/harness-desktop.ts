// Offline harness for the chaos tests: the extension, built from the source, in a desktop Chromium, every request to IS
// answered from the synthetic fixtures the apps' demo mode and the store shots use. Nothing else is let out:
// any request that is not the extension's own, a fixture, or a refused mutation is recorded in `leaks`, and
// `mutations` holds every request the guard (scripts/is-guard.mjs) would have aborted.
import { chromium, type BrowserContext, type Page } from 'playwright';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import buildings from '../../src/features/map/buildings.json' with { type: 'json' };
import rooms from '../../src/features/map/rooms.json' with { type: 'json' };
import { demoFixtures, SHOT_NOW } from '../../src/mobile/demo/fixtures.ts';
// @ts-expect-error plain JS, shared with the screenshot scripts
import { MUTATING } from '../../scripts/is-guard.mjs';

export const NOW = SHOT_NOW;
const fx = demoFixtures(NOW, { buildings, rooms });

export type Chaos = {
  ctx: BrowserContext;
  page: Page;
  /** Requests to anything that is not IS or a menza fixture (aborted, never sent): must stay empty. */
  leaks: string[];
  /** IS addresses the fixtures have no page for (answered 404 here, nothing is sent). */
  unanswered: string[];
  /** Mutating requests the guard aborted (never reached anything). */
  mutations: string[];
  errors: string[];
  /** Pages a click opened (target=_blank): recorded, then closed; their address was answered by the fixtures like any other. */
  popups: string[];
  /** Milliseconds an answered IS request is held back, by its address (0: at once): for answers that arrive out of order. */
  slow?: (url: string) => number;
  /** True: every IS request fails like a lost connection, so the app has only what its storage holds. */
  offline: boolean;
  /** How long a refused mutating request is held before it fails, so a dialog stays busy meanwhile. */
  hold: number;
  open: (hash?: string, size?: { width: number; height: number }) => Promise<void>;
  close: () => Promise<void>;
};

export async function launchChaos(extra?: (url: string) => string | undefined): Promise<Chaos | string> {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'isplus-chaos-'));
  const ext = path.join(tmp, 'ext');
  // The extension as the source builds it now (0.2 s), never a stale dist/.
  execFileSync(process.execPath, ['scripts/build.mjs', '--outdir', ext], { stdio: 'pipe' });
  // Content scripts run in an isolated world out of reach of Playwright's clock: each starts with a Date that runs from NOW.
  const clock = `if(!Date.__shot){const R=Date,o=${NOW.getTime()}-R.now();class D extends R{constructor(...a){a.length?super(...a):super(R.now()+o)}static now(){return R.now()+o}}D.__shot=1;globalThis.Date=D}\n`;
  const manifest = JSON.parse(fs.readFileSync(path.join(ext, 'manifest.json'), 'utf8'));
  for (const file of new Set<string>(manifest.content_scripts.flatMap((c: { js: string[] }) => c.js))) {
    fs.writeFileSync(path.join(ext, file), clock + fs.readFileSync(path.join(ext, file), 'utf8'));
  }
  let ctx: BrowserContext;
  try {
    ctx = await chromium.launchPersistentContext(path.join(tmp, 'profile'), {
      channel: 'chromium',
      headless: true,
      viewport: { width: 1440, height: 900 },
      locale: 'cs-CZ',
      timezoneId: 'Europe/Prague',
      colorScheme: 'light',
      args: [`--disable-extensions-except=${ext}`, `--load-extension=${ext}`, '--host-resolver-rules=MAP * ~NOTFOUND'],
    });
  } catch (e) {
    fs.rmSync(tmp, { recursive: true, force: true });
    return `Chromium unavailable: ${(e as Error).message.split('\n')[0]}`;
  }
  const leaks: string[] = [];
  const unanswered: string[] = [];
  const mutations: string[] = [];
  const errors: string[] = [];
  const state = { hold: 0, offline: false };
  await ctx.route('**/*', async (route) => {
    const req = route.request();
    const url = req.url();
    if (url.startsWith('chrome-extension://') || url.startsWith('data:') || url.startsWith('blob:')) return route.continue();
    if (url.startsWith('https://is.mendelu.cz/')) {
      if (req.method() !== 'GET' || MUTATING.test(url)) {
        mutations.push(`${req.method()} ${url}`);
        if (state.hold) await new Promise((r) => setTimeout(r, state.hold));
        return route.abort('blockedbyclient');
      }
      if (state.offline && new URL(url).pathname !== '/auth/') return route.abort('internetdisconnected');
      const wait = self.slow?.(url) ?? 0;
      if (wait) await new Promise((r) => setTimeout(r, wait));
      const body = extra?.(url) ?? (new URL(url).pathname === '/auth/' ? fx.demoHome() : fx.isPage(url));
      if (body !== undefined) return route.fulfill({ contentType: body.startsWith('{') ? 'application/json' : 'text/html; charset=utf-8', body });
      unanswered.push(url);
      return route.fulfill({ status: 404, body: 'not found' });
    }
    const menza = fx.menzaPage(url);
    if (menza !== undefined) return route.fulfill({ contentType: 'text/html; charset=utf-8', body: menza });
    if (!url.startsWith('https://tile.openstreetmap.org/')) leaks.push(`${req.method()} ${url}`);
    return route.abort('blockedbyclient');
  });
  const popups: string[] = [];
  ctx.on('page', async (p) => {
    if (!(await p.opener().catch(() => null))) return;
    popups.push(p.url());
    await p.close().catch(() => undefined);
  });
  const watch = (p: Page) => {
    p.on('pageerror', (e) => errors.push(`pageerror: ${e.message}\n${(e.stack ?? "").split("\n").slice(1, 8).join("\n")}`));
    p.on('console', (m) => m.type() === 'error' && !m.text().startsWith('Failed to load resource') && errors.push(`console: ${m.text()}`));
  };
  const first = ctx.pages()[0] ?? (await ctx.newPage());
  watch(first);
  const self: Chaos = {
    ctx,
    page: first,
    leaks,
    unanswered,
    mutations,
    errors,
    popups,
    get offline() {
      return state.offline;
    },
    set offline(v: boolean) {
      state.offline = v;
    },
    get hold() {
      return state.hold;
    },
    set hold(ms: number) {
      state.hold = ms;
    },
    open: async (hash = '', size) => {
      // A fresh tab each time: no history of an earlier scenario to go Back into.
      const old = self.page;
      self.page = await ctx.newPage();
      watch(self.page);
      await old.close();
      if (size) await self.page.setViewportSize(size);
      await self.page.goto(`https://is.mendelu.cz/auth/${hash ? `#${hash}` : ''}`);
      await self.page.locator('#isplus-root').waitFor({ state: 'attached', timeout: 15000 });
      await self.page.waitForTimeout(1500);
    },
    close: async () => {
      await ctx.close();
      fs.rmSync(tmp, { recursive: true, force: true });
    },
  };
  return self;
}

/** Fills the page origin's localStorage down to the last byte, from the page's own world (the extension shares it). */
export async function fillStorage(page: Page): Promise<void> {
  const full = await page.evaluate(() => {
    for (const size of [1 << 20, 1 << 14, 256, 8, 1]) {
      try {
        for (let n = 0; ; n++) localStorage.setItem(`junk${size}_${n}`, 'x'.repeat(size));
      } catch {
        // Full for this size; a smaller one may still fit.
      }
    }
    // Single-character keys with an empty value use up the last few bytes too.
    for (let i = 0; i < 200; i++) {
      try {
        localStorage.setItem(String.fromCharCode(0x4e00 + i), '');
      } catch {
        // Full.
      }
    }
    try {
      localStorage.setItem('probe', 'xxxx');
      return false;
    } catch {
      return true;
    }
  });
  if (!full) throw new Error('localStorage did not fill up');
}
