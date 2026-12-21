// A phone-sized Chromium running the apps' real bundle (scripts/build.mjs --mobile) against a fake native shell
// that can inject faults (mobile/BRIDGE.md). Offline by construction: every request is answered from the synthetic
// fixtures or aborted, and the host resolver maps every name to nothing as a second fence. Nothing here ever talks
// to IS, WebISKAM or any other real host.
import { execFileSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { chromium, type Browser, type BrowserContext, type CDPSession, type Page } from 'playwright';
import buildings from '../../src/features/map/buildings.json';
import rooms from '../../src/features/map/rooms.json';
import { demoFixtures, SHOT_NOW } from '../../src/mobile/demo/fixtures';
import login from '../../test/app/fixtures/login.html?raw';

const ROOT = new URL('../..', import.meta.url).pathname;
export const HOME = 'https://is.mendelu.cz/auth/';
export const DEMO_URL = 'https://is.mendelu.cz/auth/?isplus-demo=1';

export const fixtures = demoFixtures(SHOT_NOW, { buildings, rooms });

export async function launch(): Promise<Browser | string> {
  return chromium
    .launch({ channel: 'chromium', headless: true, args: ['--host-resolver-rules=MAP * ~NOTFOUND'] })
    .catch((e: Error) => `Chromium unavailable: ${e.message.split('\n')[0]}`);
}

let bundleText: string | undefined;
export function bundle(): string {
  if (bundleText) return bundleText;
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'isplus-chaos-'));
  try {
    execFileSync('node', ['scripts/build.mjs', '--mobile', '--outdir', out], { cwd: ROOT, stdio: 'ignore' });
    return (bundleText = fs.readFileSync(path.join(out, 'isplus.js'), 'utf8'));
  } finally {
    fs.rmSync(out, { recursive: true, force: true });
  }
}

export type Reply = { ok: true; value?: unknown } | { ok: false; error: string };
/** What a fault does with one request: undefined lets the fake shell answer normally. */
export type Fault = (op: string, args: any, n: number) => undefined | 'hang' | { delay: number; reply?: Reply } | Reply | 'garbage';

export type Options = {
  width: number;
  height: number;
  /** Platform bridge flavour. */
  platform?: 'android' | 'ios';
  fault?: Fault;
  store?: Record<string, unknown>;
  scheme?: 'light' | 'dark';
  /** Pretend this much safe area (CSS env()) by overriding via CDP. */
  insets?: { top?: number; bottom?: number; left?: number; right?: number };
  /** Start signed in (real dashboard on fixtures) or on the login page. */
  signedIn?: boolean;
  /** Rewrites an IS page the fixtures answer (very long names, hostile text). */
  mutate?: (body: string, url: string) => string;
};

export async function phone(browser: Browser, o: Options) {
  const ctx: BrowserContext = await browser.newContext({
    viewport: { width: o.width, height: o.height },
    isMobile: true,
    hasTouch: true,
    locale: 'cs-CZ',
    timezoneId: 'Europe/Prague',
    colorScheme: o.scheme ?? 'light',
    serviceWorkers: 'block',
  });
  const native = {
    demo: false,
    html: '',
    store: structuredClone(o.store ?? {}) as Record<string, unknown>,
    ops: [] as { op: string; demo: boolean; args: any }[],
    requests: [] as { url: string; demo: boolean }[],
    toasts: [] as string[],
    /** Requests that left the synthetic world: must stay empty. */
    leaked: [] as string[],
    fault: o.fault,
    n: 0,
  };
  let page!: Page;
  await ctx.route('**/*', (route) => {
    const req = route.request();
    const url = req.url();
    if (native.demo && url === DEMO_URL && req.isNavigationRequest()) return route.fulfill({ contentType: 'text/html; charset=utf-8', body: native.html });
    native.requests.push({ url, demo: native.demo });
    const u = new URL(url);
    if (u.hostname !== 'is.mendelu.cz') {
      if (u.protocol !== 'data:' && u.protocol !== 'blob:' && !/tile\.openstreetmap\.org$/.test(u.hostname)) native.leaked.push(url);
      return route.abort('blockedbyclient');
    }
    if (native.demo) return route.abort('blockedbyclient'); // IS gets nothing while the demo runs
    if (o.signedIn === false) return url === HOME ? route.fulfill({ status: 403, contentType: 'text/html; charset=utf-8', body: login }) : route.abort('blockedbyclient');
    const body = fixtures.isPage(url);
    if (body === undefined) return route.abort('blockedbyclient');
    const text = o.mutate && !body.startsWith('{') ? o.mutate(body, url) : body;
    return route.fulfill({ contentType: body.startsWith('{') ? 'application/json' : 'text/html; charset=utf-8', body: text });
  });
  await ctx.exposeFunction('__nativeBridge', async (msg: string | { op: string; args: any }) => {
    const m = typeof msg === 'string' ? JSON.parse(msg) : msg;
    const { id, op, args } = m;
    native.ops.push({ op, demo: native.demo, args });
    const reply = (r: object) => (typeof msg === 'string' ? JSON.stringify({ id, ...r }) : r);
    const fault = native.fault?.(op, args, native.n++);
    if (fault === 'hang') return new Promise(() => {});
    if (fault === 'garbage') return typeof msg === 'string' ? 'not json {' : null;
    if (fault && 'delay' in fault) {
      await new Promise((r) => setTimeout(r, fault.delay));
      if (fault.reply) return reply(fault.reply);
    } else if (fault) return reply(fault);
    switch (op) {
      case 'storage.get':
        return reply({ ok: true, value: Object.fromEntries(Object.entries(native.store).filter(([k]) => !args.keys || args.keys.includes(k))) });
      case 'storage.set':
        Object.assign(native.store, args.items);
        return reply({ ok: true });
      case 'storage.remove':
        for (const k of args.keys) delete native.store[k];
        return reply({ ok: true });
      case 'fetchText': {
        const text = fixtures.menzaPage(args.url);
        return reply(text === undefined ? { ok: false, error: 'HTTP 404' } : { ok: true, value: { text } });
      }
      case 'demo.start':
        native.demo = true;
        native.html = args.html;
        setTimeout(() => page.goto(DEMO_URL).catch(() => {}));
        return reply({ ok: true });
      case 'demo.active':
        return reply({ ok: true, value: native.demo });
      case 'demo.stop':
        native.demo = false;
        native.html = '';
        setTimeout(() => page.goto(HOME).catch(() => {}));
        return reply({ ok: true });
      case 'toast':
        native.toasts.push(args.text);
        return reply({ ok: true });
      case 'theme.set':
        return reply({ ok: true });
      default:
        return reply({ ok: false, error: `unsupported op ${op}` });
    }
  });
  if ((o.platform ?? 'android') === 'android') {
    await ctx.addInitScript(() => {
      (window as any).isplusAndroid = {
        onmessage: null,
        postMessage(msg: string) {
          (window as any).__nativeBridge(msg).then((data: string) => this.onmessage({ data }));
        },
      };
    });
  } else {
    await ctx.addInitScript(() => {
      (window as any).webkit = { messageHandlers: { isplus: { postMessage: (msg: any) => (window as any).__nativeBridge(msg) } } };
    });
  }
  // The apps inject at document start with <html> already there; Playwright's init scripts run earlier.
  await ctx.addInitScript(`(() => {
    const run = () => { ${bundle()}\n };
    if (document.documentElement) return run();
    const o = new MutationObserver(() => document.documentElement && (o.disconnect(), run()));
    o.observe(document, { childList: true });
  })();`);
  page = await ctx.newPage();
  await page.clock.setFixedTime(SHOT_NOW);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('console', (m) => ['error', 'warning'].includes(m.type()) && !m.text().startsWith('Failed to load resource') && errors.push(`${m.type()}: ${m.text()}`));
  const cdp: CDPSession = await ctx.newCDPSession(page);
  const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd' | 'touchCancel', pts: { x: number; y: number; id?: number }[] = []) =>
    cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' || type === 'touchCancel' ? pts : pts.map((p, i) => ({ x: p.x, y: p.y, id: p.id ?? i })) });
  return { ctx, page, native, errors, cdp, touch, close: () => ctx.close() };
}

export type Phone = Awaited<ReturnType<typeof phone>>;

export const shadow = (page: Page) => page.locator('#isplus-root').evaluate((h) => h.shadowRoot!.textContent ?? '');
export const waitShell = (page: Page, timeout = 15_000) => page.locator('#isplus-root .shell').waitFor({ timeout });

/** Elements of the dashboard poking out of the viewport sideways (outside any clipping or scrolling ancestor), plus the page's own scroll width. */
export const overflowReport = (page: Page) =>
  page.evaluate(() => {
    const root = document.getElementById('isplus-root')!.shadowRoot!;
    const vw = innerWidth;
    const bad: string[] = [];
    root.querySelectorAll('*').forEach((e) => {
      const b = e.getBoundingClientRect();
      if (!b.width || (b.right <= vw + 1 && b.left >= -1)) return;
      if (getComputedStyle(e).position === 'fixed' || getComputedStyle(e).visibility === 'hidden') return;
      for (let n = e.parentElement; n; n = n.parentElement) {
        const o = getComputedStyle(n).overflowX;
        if ((o === 'auto' || o === 'scroll' || o === 'hidden' || o === 'clip') && n.getBoundingClientRect().right <= vw + 1) return;
      }
      bad.push(`${e.tagName.toLowerCase()}.${String(e.className).slice(0, 40)} ${Math.round(b.left)}..${Math.round(b.right)}`);
    });
    return { scrollWidth: document.documentElement.scrollWidth, vw, bad: bad.slice(0, 6) };
  });
