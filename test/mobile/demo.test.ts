// The apps' demo mode end to end: the real mobile bundle (scripts/build.mjs --mobile) in headless Chromium with a
// stand-in for the Android shell (mobile/BRIDGE.md, "Demo mode"). From the login page into the demo, through every
// tab and panel, and out again: no request reaches IS, the native storage is never read or written, and nothing of
// the demo is left in the page's own storage afterwards.
import { execFileSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { chromium, type Browser, type Page } from 'playwright';
import login from '../app/fixtures/login.html?raw';

const ROOT = new URL('../..', import.meta.url).pathname;
const HOME = 'https://is.mendelu.cz/auth/';
const DEMO_URL = 'https://is.mendelu.cz/auth/?isplus-demo=1';
// What a real student left in the app before signing out (the login page purges it; the demo must not touch it).
const REAL_STORAGE = { 'isplus:uid': '111111', 'isplus:111111:rozvrh': { secret: 'real timetable' }, 'menza:skm': { day: 'real' } };

// Every host resolves to nothing: a request that got past the routes below still could not leave the machine.
const browser: Browser | string = await chromium
  .launch({ channel: 'chromium', headless: true, args: ['--host-resolver-rules=MAP * ~NOTFOUND'] })
  .catch((e: Error) => `Chromium unavailable: ${e.message.split('\n')[0]}`);
let bundle: string;
beforeAll(() => {
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'isplus-demo-'));
  try {
    execFileSync('node', ['scripts/build.mjs', '--mobile', '--outdir', out], { cwd: ROOT, stdio: 'ignore' });
    bundle = fs.readFileSync(new URL(`file://${path.join(out, 'isplus.js')}`), 'utf8');
  } finally {
    fs.rmSync(out, { recursive: true, force: true });
  }
}, 120_000);
afterAll(() => (typeof browser === 'string' ? undefined : browser.close()));

/** The Android shell as BRIDGE.md describes it, recording what reaches it. */
async function app(b: Browser) {
  const ctx = await b.newContext({ viewport: { width: 412, height: 860 }, isMobile: true, hasTouch: true, locale: 'cs-CZ', timezoneId: 'Europe/Prague', serviceWorkers: 'block' });
  const native = {
    demo: false,
    html: '',
    store: structuredClone(REAL_STORAGE) as Record<string, unknown>,
    /** Every bridge op, with whether the demo was on. */
    ops: [] as { op: string; demo: boolean }[],
    /** Every request the page sent, with whether the demo was on. */
    requests: [] as { url: string; demo: boolean }[],
    toasts: [] as string[],
  };
  let page: Page;
  await ctx.route('**/*', (route) => {
    const req = route.request();
    const url = req.url();
    // The native side serves the demo document from memory while the demo runs; it is not a request to IS.
    if (native.demo && url === DEMO_URL && req.isNavigationRequest()) return route.fulfill({ contentType: 'text/html; charset=utf-8', body: native.html });
    native.requests.push({ url, demo: native.demo });
    if (!native.demo && url === HOME) return route.fulfill({ status: 403, contentType: 'text/html; charset=utf-8', body: login });
    return route.abort('blockedbyclient');
  });
  await ctx.exposeFunction('__nativeBridge', (msg: string) => {
    const { id, op, args } = JSON.parse(msg);
    native.ops.push({ op, demo: native.demo });
    const reply = (r: object) => JSON.stringify({ id, ...r });
    switch (op) {
      case 'storage.get':
        return reply({ ok: true, value: Object.fromEntries(Object.entries(native.store).filter(([k]) => !args.keys || args.keys.includes(k))) });
      case 'storage.set':
        Object.assign(native.store, args.items);
        return reply({ ok: true });
      case 'storage.remove':
        for (const k of args.keys) delete native.store[k];
        return reply({ ok: true });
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
  await ctx.addInitScript(() => {
    (window as any).isplusAndroid = {
      onmessage: null,
      postMessage(msg: string) {
        (window as any).__nativeBridge(msg).then((data: string) => this.onmessage({ data }));
      },
    };
  });
  // Android injects at document start with <html> already there; Playwright's init scripts run earlier.
  await ctx.addInitScript(`(() => {
    const run = () => { ${bundle}\n };
    if (document.documentElement) return run();
    const o = new MutationObserver(() => document.documentElement && (o.disconnect(), run()));
    o.observe(document, { childList: true });
  })();`);
  page = await ctx.newPage();
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  // Map tiles are aborted here and the login page answers 403 as IS does: those loads failing is expected.
  page.on('console', (m) => ['error', 'warning'].includes(m.type()) && !m.text().startsWith('Failed to load resource') && errors.push(`${m.type()}: ${m.text()}`));
  return { page, native, errors, close: () => ctx.close() };
}

const shadowText = (page: Page) => page.locator('#isplus-root').evaluate((h) => h.shadowRoot!.textContent ?? '');

const TABS: Record<string, string> = { '#rozvrh': 'Rozvrh', '#zkousky': 'Zkoušky', '#predmety': 'Předměty', '#menza': 'Menza', '#mapa': 'Mapa' };

/** A tab by its button in the tab bar, anything else by its address. */
async function visit(page: Page, hash: string, expect: string | RegExp) {
  if (TABS[hash]) await page.locator('#isplus-root button.nav-item', { hasText: TABS[hash] }).click();
  else await page.evaluate((h) => (location.hash = h), hash);
  await page.waitForFunction(
    ([s, flags]) => new RegExp(s, flags).test(document.getElementById('isplus-root')?.shadowRoot?.textContent ?? ''),
    typeof expect === 'string' ? [expect.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), ''] : [expect.source, expect.flags],
    { timeout: 10_000 },
  ).catch(async (e) => {
    const text = await page.locator('#isplus-root .shell').innerText().catch(() => '(no shell)');
    throw new Error(`${hash}: "${expect}" not shown. Page ${page.url()} shows: ${text.slice(0, 600)}`, { cause: e });
  });
}

describe.skipIf(typeof browser === 'string')('demo mode in the app (Chromium, Android bridge)', () => {
  it('opens from the login page, shows every part from fixtures, sends nothing to IS and leaves no trace', async () => {
    const { page, native, errors, close } = await app(browser as Browser);
    try {
      await page.goto(HOME);
      // A real viewer's settings in the page's own storage, which the demo must neither read nor change.
      await page.evaluate(() => localStorage.setItem('isplus:tab', 'menza'));
      await page.locator('#isplus-demo-offer button').click();
      await page.waitForURL(DEMO_URL);
      await page.locator('#isplus-demo-banner').waitFor();

      // Every tab and the panels, each showing invented data.
      await visit(page, '#rozvrh', 'výukový týden');
      await visit(page, '#zkousky', 'Mikroekonomie I');
      // Testy a zkoušení: terms, submission boxes, the notebook's e-tests and the e-osnovy's tests together.
      await visit(page, '#zkousky:testy', 'Integrály – cvičný test');
      for (const shown of ['Návrh databáze (ER diagram)', 'SQL minitest', 'Průběžný test 1', 'Nemáš zapsáno']) expect(await shadowText(page)).toContain(shown);
      expect(await shadowText(page)).not.toContain('Něco se nenačetlo');
      await visit(page, '#predmety', 'Algoritmizace');
      // Studijní plán: opens on the next semester with what the plan offers, and one link to IS's enrolment application.
      await page.evaluate(() => {
        const w = window as any;
        const real = w.fetch;
        w.__fetched = [];
        w.fetch = (input: RequestInfo | URL, init?: RequestInit) => (w.__fetched.push(String(input instanceof Request ? input.url : input)), real.call(w, input, init));
      });
      await page.locator('#isplus-root .sv-switch a', { hasText: 'Studijní plán' }).click();
      await visit(page, '#predmety:plan', 'Povinné, zbývá zapsat');
      for (const shown of ['4 předměty, dohromady 22 kreditů.', 'Vyber aspoň 2 předměty. Máš zapsáno 1, zbývá vybrat 1.', 'Prezentační dovednosti', 'Filozofie', 'rozhoduje IS']) expect(await shadowText(page)).toContain(shown);
      expect(await shadowText(page)).not.toContain('Statistika');
      const enrol = page.locator('#isplus-root a[href*="registrace"]');
      expect(await enrol.count()).toBe(1);
      expect(await enrol.getAttribute('href')).toBe('/auth/student/registrace.pl?studium=154321;lang=cz');
      // The click stays in the demo (below for every IS link; here for the one that leads to a form).
      const before = native.toasts.length;
      await enrol.click();
      expect(page.url().startsWith(DEMO_URL)).toBe(true);
      expect(native.toasts.slice(before)).toEqual(['V ukázce se stránky IS neotevírají.']);
      // Only the plan's own pages were asked for, the enrolment application never.
      const fetched: string[] = await page.evaluate(() => (window as any).__fetched);
      expect(fetched.filter((x) => x.includes('studijni_povinnosti'))).toHaveLength(1);
      expect(fetched.filter((x) => x.includes('registrace'))).toEqual([]);
      // Volitelné navíc: nothing is read before it opens, then the faculty's list alone, a subject's facts once it is opened.
      // (The subject list left behind may still be reading its own seven syllabi, 610001-610007.)
      const lookups = async () => (await page.evaluate(() => (window as any).__fetched as string[])).filter((x) => /hodnoceni\.pl|syllabus\.pl\?predmet=(?!61000)/.test(x));
      expect(await lookups()).toEqual([]);
      await page.locator('#isplus-root .stp-extra h2 button').click();
      await visit(page, '#predmety:plan', 'Vývoj mobilních aplikací');
      expect(await shadowText(page)).toContain('Co PEF učila v semestru LS ');
      expect(await page.locator('#isplus-root .stp-extras li').count()).toBe(20);
      expect((await lookups()).map((x) => new URL(x, HOME).pathname.split('/').pop())).toEqual(['hodnoceni.pl', 'hodnoceni.pl']);
      await page.locator('#isplus-root .stp-search').fill('latex');
      expect(await page.locator('#isplus-root .stp-extras li').count()).toBe(1);
      expect(await lookups()).toHaveLength(2);
      await page.locator('#isplus-root .stp-extras li > button').click();
      await visit(page, '#predmety:plan', /Úspěšnost \d+ % z \d+ studentů/);
      expect((await lookups()).slice(2).every((x) => /hodnoceni\.pl|predmet=610213;/.test(x))).toBe(true);
      await visit(page, '#predmety:plan-4', 'Uznaný předmět ze zahraničního výjezdu');
      expect(await shadowText(page)).not.toContain('999 kr.');
      expect(await enrol.count()).toBe(0);
      await visit(page, '#predmety:plan-6', 'Bakalářská práce');
      await visit(page, '#predmety:plan-cely', 'Psychologie práce');
      await visit(page, '#predmety:plan-9', 'Plán 9. semestr nemá.');
      // Odevzdávárny: boxes in every state, one tap from the subjects.
      await visit(page, '#predmety', 'Kredity za semestr');
      await page.locator('#isplus-root .sv-switch a', { hasText: 'Odevzdávárny' }).click();
      await visit(page, '#predmety:odevzdavarny', 'Zavřené bez odevzdání');
      for (const shown of ['K odevzdání', 'téma: Heapsort', 'Do názvu souboru napiš svůj login.', '9,5 b.', 'zatím bez bodů', 'Seminární práce (dobrovolná)']) expect(await shadowText(page)).toContain(shown);
      expect(await page.locator('#isplus-root a[href*="odevzdani"]').count()).toBe(0);
      await visit(page, '#predmety:610001', 'Průběžné úkoly');
      // The detail's tabs: the pass rate from the demo's hodnoceni.pl pages, the seminar group's list.
      await visit(page, '#predmety:610001-uspesnost', 'Předmět udělalo');
      await visit(page, '#predmety:610005-uspesnost', 'Zápočet získalo');
      await visit(page, '#predmety:610001-spoluzaci', 'Dvořák Adam');
      await visit(page, '#menza', 'Hovězí vývar s nudlemi');
      await visit(page, '#mapa', 'OpenStreetMap');
      await visit(page, '#mapa:446', 'Q11');
      // The map runs under the tab bar; its card stands above whatever floats there, the notice card included.
      const gap = (over: string) =>
        page.waitForFunction((sel) => {
          const r = document.getElementById('isplus-root')!.shadowRoot!;
          const card = r.querySelector('.mp-panel')?.getBoundingClientRect();
          const top = r.querySelector(sel)?.getBoundingClientRect().top;
          return card && top !== undefined && Math.abs(top - card.bottom - 8) <= 1;
        }, over, { timeout: 5_000 });
      await gap('.toast');
      while (await page.locator('#isplus-root .toast').count()) await page.locator('#isplus-root .toast-close').click();
      await gap('.nav');
      expect(await page.evaluate(() => document.documentElement.scrollHeight - innerHeight), 'the map page scrolls').toBeLessThanOrEqual(0);
      await visit(page, '#upozorneni', 'Vánoční turnaj');
      await visit(page, '#profil', 'xukazko@mendelu.cz');
      expect(await shadowText(page)).toContain('V ukázce se potvrzení nevytváří.');
      // Nastavení works in the demo, on the demo's in-memory storage (checked after Ukončit below).
      await page.locator('#isplus-root dialog select[aria-label="Vzhled"]').selectOption('dark');
      await page.waitForFunction(() => document.getElementById('isplus-root')?.shadowRoot?.querySelector('.root')?.getAttribute('data-theme') === 'dark');
      await page.locator('#isplus-root dialog select[aria-label="Rozvrh"]').selectOption('rows');
      expect(await page.evaluate(() => [localStorage.getItem('isplus:theme'), localStorage.getItem('isplus:rozvrh-telefon'), localStorage.getItem('isplus:rozvrh-dny')])).toEqual(['dark', 'week', 'rows']);
      await visit(page, '#eduroam', 'V ukázce se eduroam nenastavuje');
      await visit(page, '#hledat', 'Z tvého menu IS');
      await page.locator('#isplus-root input[type="search"], #isplus-root dialog input').first().fill('Dvoř');
      await visit(page, '#hledat', 'Dvořák Adam');

      // Registration: the confirm step shows, its button stays off.
      await page.evaluate(() => (location.hash = '#zkousky'));
      await visit(page, '#zkousky', 'Mikroekonomie I');
      // Angličtina I has a free term open for registration; its card shows the button.
      const register = page.locator('#isplus-root button', { hasText: /^Přihlásit/ }).first();
      await register.click();
      await page.locator('#isplus-root dialog.ex-dlg').waitFor();
      expect(await page.locator('#isplus-root dialog.ex-dlg').innerText()).toContain('V ukázce se na termíny nepřihlašuje.');
      expect(await page.locator('#isplus-root dialog.ex-dlg .btn-primary').isDisabled()).toBe(true);
      await page.keyboard.press('Escape');
      // Below the dialog: the fetch layer answers the term list, but a one-click link fails instead of "succeeding".
      const get = (url: string) => page.evaluate((u) => fetch(u).then(() => 'answered', (e: Error) => e.message), url);
      expect(await get('/auth/student/terminy_seznam.pl?termin=1;lang=cz')).toBe('answered');
      expect(await get('/auth/student/terminy_seznam.pl?termin=1;prihlasit_ihned=1;lang=cz')).toBe('Tohle v ukázce není.');
      // The refusal is logged, and up to here nothing else was.
      expect(errors.splice(0)).toEqual([expect.stringContaining('GET /auth/student/terminy_seznam.pl')]);

      // A link into IS stays put and says why.
      const toasts = native.toasts.length;
      await visit(page, '#profil', 'Otevřít klasický IS');
      await page.locator('#isplus-root dialog a[href*="klasicky"]').click();
      expect(page.url().startsWith(DEMO_URL)).toBe(true);
      expect(native.toasts.slice(toasts)).toEqual(['V ukázce se stránky IS neotevírají.']);

      const demoOps = native.ops.filter((o) => o.demo).map((o) => o.op);
      expect(demoOps.filter((op) => op.startsWith('storage.') || op === 'fetchText' || op === 'theme.set')).toEqual([]);
      expect(native.requests.filter((r) => r.demo && new URL(r.url).hostname === 'is.mendelu.cz')).toEqual([]);

      // Ukončit: back on the sign-in page, the real data where they were, nothing of the demo left.
      await page.locator('#isplus-demo-banner').evaluate((h) => (h.shadowRoot!.querySelector('button') as HTMLButtonElement).click());
      await page.waitForURL(HOME);
      await page.locator('#isplus-demo-offer').waitFor();
      expect(native.demo).toBe(false);
      expect(await page.evaluate(() => ({ ...localStorage }))).toEqual({ 'isplus:tab': 'menza' });
      expect(await page.evaluate(() => ({ ...sessionStorage }))).toEqual({});
      // In the whole demo the page asked only for map tiles (the one other site the dashboard loads), never IS.
      expect(native.requests.filter((r) => r.demo && !r.url.startsWith('https://tile.openstreetmap.org/'))).toEqual([]);
      expect(errors).toEqual([]);
    } finally {
      await close();
    }
  }, 120_000);

  it('reads each syllabus once for Zkoušky, Předměty and the pass rates, and the submission boxes once', async () => {
    const { page, errors, close } = await app(browser as Browser);
    try {
      await page.goto(HOME);
      await page.locator('#isplus-demo-offer button').click();
      await page.waitForURL(DEMO_URL);
      await page.locator('#isplus-demo-banner').waitFor();
      const reads = await page.evaluateHandle(() => {
        const real = window.fetch;
        const urls: string[] = [];
        window.fetch = (input: RequestInfo | URL, init?: RequestInit) => (urls.push(String(input instanceof Request ? input.url : input)), real.call(window, input, init));
        return urls;
      });
      await visit(page, '#zkousky', 'Mikroekonomie I');
      await page.waitForTimeout(1500); // the badges of Zkoušky load in the background
      await visit(page, '#predmety', 'Algoritmizace');
      await visit(page, '#predmety:610005-uspesnost', 'Zápočet získalo');
      await visit(page, '#predmety:610001-sylabus', 'Algoritmizace');
      await page.waitForTimeout(500);
      const urls = await reads.jsonValue();
      const syllabi = urls.filter((u) => u.includes('syllabus.pl'));
      expect(syllabi.length).toBeGreaterThanOrEqual(7);
      expect(syllabi.length).toBe(new Set(syllabi).size);
      expect(urls.filter((u) => u.includes('odevzdavarny.pl')).length).toBeLessThanOrEqual(1);
      expect(errors).toEqual([]);
    } finally {
      await close();
    }
  }, 60_000);

  it('follows a finger gliding over the tab bar and opens the tab it lets go on, none on the way', async () => {
    const { page, errors, close } = await app(browser as Browser);
    try {
      await page.goto(HOME);
      await page.locator('#isplus-demo-offer button').click();
      await page.waitForURL(DEMO_URL);
      await visit(page, '#rozvrh', 'výukový týden');
      const cdp = await page.context().newCDPSession(page);
      const boxes = await Promise.all((await page.locator('#isplus-root [data-tab]').all()).map((t) => t.boundingBox()));
      const middle = (i: number) => ({ x: boxes[i]!.x + boxes[i]!.width / 2, y: boxes[i]!.y + boxes[i]!.height / 2 });
      const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd' | 'touchCancel', at?: { x: number; y: number }) =>
        cdp.send('Input.dispatchTouchEvent', { type, touchPoints: at ? [at] : [] });
      const bar = () =>
        page.locator('#isplus-root nav.nav').evaluate(async (nav: HTMLElement) => {
          await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
          const name = (sel: string) => nav.querySelector(sel)?.textContent;
          return { tab: Number(nav.style.getPropertyValue('--tab')), under: name('[data-under]'), open: name('[data-tab][aria-current]'), hash: location.hash };
        });
      const glide = async (from: number, to: number) => {
        await touch('touchStart', middle(from));
        for (let k = 1; k <= 8; k++) await touch('touchMove', { x: middle(from).x + ((middle(to).x - middle(from).x) * k) / 8, y: middle(from).y - k });
      };

      // Without it two quick taps zoom the page in WebKit, and a glide may be taken for scrolling.
      expect(await page.locator('#isplus-root nav.nav').evaluate((nav) => getComputedStyle(nav).touchAction)).toBe('none');

      await glide(0, 3);
      const held = await bar();
      expect(held).toMatchObject({ under: 'Menza', open: 'Rozvrh', hash: '#rozvrh' });
      expect(held.tab).toBeCloseTo(3, 1);
      await touch('touchEnd');
      await visit(page, '#menza', 'Hovězí vývar s nudlemi');
      expect(await bar()).toEqual({ tab: 3, under: undefined, open: 'Menza', hash: '#menza' });

      // Past the bar's end the pill stops at the last tab; a glide taken away by the system opens nothing.
      await glide(3, 4);
      await touch('touchMove', { x: 411, y: middle(4).y });
      expect(await bar()).toMatchObject({ tab: 4, under: 'Mapa' });
      await touch('touchCancel');
      expect(await bar()).toEqual({ tab: 3, under: undefined, open: 'Menza', hash: '#menza' });

      // A thumb's arc starts upwards: still a glide. Let go far above the bar, it opens nothing.
      const arc = async (up: number) => {
        const a = middle(3);
        await touch('touchStart', a);
        await touch('touchMove', { x: a.x - 4, y: a.y - 12 });
        await touch('touchMove', { x: middle(2).x, y: a.y - 20 });
        await touch('touchMove', { x: middle(2).x, y: a.y - up });
        const held = await bar();
        await touch('touchEnd');
        return held;
      };
      expect((await arc(200)).under).toBe('Předměty');
      expect(await bar()).toEqual({ tab: 3, under: undefined, open: 'Menza', hash: '#menza' });
      expect((await arc(20)).under).toBe('Předměty');
      await visit(page, '#predmety', 'Algoritmizace');

      // A plain tap still opens a tab.
      await page.waitForTimeout(450);
      await page.touchscreen.tap(middle(1).x, middle(1).y);
      await visit(page, '#zkousky', 'Mikroekonomie I');
      expect(await bar()).toMatchObject({ tab: 1, open: 'Zkoušky' });
      expect(errors).toEqual([]);
    } finally {
      await close();
    }
  }, 60_000);

  it('never runs the demo on the demo address unless the native side says the demo is on', async () => {
    const { page, native, close } = await app(browser as Browser);
    try {
      await page.route(DEMO_URL, (r) => r.fulfill({ status: 403, contentType: 'text/html', body: login }));
      await page.goto(DEMO_URL);
      await page.locator('#isplus-demo-offer').waitFor();
      expect(await page.evaluate(() => (window as any).__isplusMobile.demo)).toBe(false);
      expect(await page.locator('#isplus-demo-banner').count()).toBe(0);
      expect(native.ops.some((o) => o.op === 'demo.active')).toBe(true);
    } finally {
      await close();
    }
  }, 60_000);

  it('never runs the demo on a real IS page, even while the native side says the demo is on', async () => {
    const { page, native, close } = await app(browser as Browser);
    try {
      native.demo = true;
      await page.route(HOME, (r) => r.fulfill({ status: 403, contentType: 'text/html', body: login }));
      await page.goto(HOME);
      await page.locator('#isplus-demo-offer').waitFor();
      expect(await page.evaluate(() => (window as any).__isplusMobile.demo)).toBe(false);
      expect(await page.locator('#isplus-demo-banner').count()).toBe(0);
      // Only the demo address is worth asking about.
      expect(native.ops.some((o) => o.op === 'demo.active')).toBe(false);
    } finally {
      await close();
    }
  }, 60_000);
});

describe('demo code placement', () => {
  it('ships in the apps bundle only, not in the extension', () => {
    const out = fs.mkdtempSync(path.join(os.tmpdir(), 'isplus-ext-'));
    try {
      execFileSync('node', ['scripts/build.mjs', '--outdir', out], { cwd: ROOT, stdio: 'ignore' });
      // The invented student's login and the demo address (ASCII: esbuild escapes other characters).
      for (const file of ['app.js', 'search.js', 'search-sheet.js', 'map.js', 'restyle.js', 'background.js']) {
        const js = fs.readFileSync(new URL(`file://${path.join(out, file)}`), 'utf8');
        expect(js, file).not.toContain('xukazko');
        expect(js, file).not.toContain('isplus-demo');
      }
      expect(bundle).toContain('xukazko');
    } finally {
      fs.rmSync(out, { recursive: true, force: true });
    }
  }, 60_000);
});
