// Chaos run of the built extension (dist/) in headless Chromium against a synthetic IS: every request to
// is.mendelu.cz is answered here from the test fixtures, and the browser cannot resolve any other host
// (--host-resolver-rules), so nothing can reach the real IS, the canteens or anything else.
// Usage: npm run build && node test/chaos/e2e.mjs   (HOME / XDG_* must point to a writable directory)
import { chromium } from 'playwright';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const ext = path.resolve('dist');
const fx = (f) => fs.readFileSync(f, 'utf8');
const HOME_HTML = fx('test/app/fixtures/home.html');
const LOGIN_HTML = fx('test/app/fixtures/login.html');
const PAGES = {
  '/auth/student/terminy_seznam.pl': fx('test/exams/fixtures/terminy.html'),
  '/auth/ca/prehled_tydnu.pl': fx('test/schedule/fixtures/tydny.html'),
  '/auth/vyveska/nove_prispevky.pl': fx('test/app/fixtures/vyveska-nove.html'),
  '/auth/student/pruchod_studiem.pl': fx('test/subjects/fixtures/eindex-pending.html'),
  '/auth/student/studium.pl': fx('test/subjects/fixtures/studium.html'),
  '/auth/student/odevzdavarny.pl': fx('test/subjects/fixtures/submissions.html'),
};
const JSON_LESSONS = fx('test/schedule/fixtures/rozvrh.json');

const failures = [];
// The extension itself asks the two public canteen sites (through its background script); the browser cannot reach them here.
const MENZA = new Set(['skm.mendelu.cz', 'sklubpixie.cz']);
const escapedHosts = (log) => log.filter((l) => l.escaped && !MENZA.has(new URL(l.escaped).host));
const check = (name, ok, detail = '') => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok ? '' : ` ${detail}`}`);
  if (!ok) failures.push(name);
};

async function launch() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'isplus-chaos-'));
  const ctx = await chromium.launchPersistentContext(dir, {
    channel: 'chromium',
    headless: true,
    locale: 'cs-CZ',
    args: [`--disable-extensions-except=${ext}`, `--load-extension=${ext}`, '--host-resolver-rules=MAP * ~NOTFOUND , EXCLUDE localhost'],
  });
  return { ctx, dir };
}

/** A synthetic IS. `world` is read at every request, so a scenario changes it between steps. */
async function serve(ctx, world) {
  const log = [];
  await ctx.route(/^https?:\/\//, async (route) => {
    const url = new URL(route.request().url());
    if (url.origin !== 'https://is.mendelu.cz') {
      log.push({ escaped: url.href });
      return route.abort('blockedbyclient');
    }
    log.push({ path: url.pathname + url.search });
    const hook = world.hold?.[url.pathname];
    if (hook) await hook;
    if (world.mode === 'hung') return; // never answered
    if (world.mode === 'expired' || world.signedOut) return route.fulfill({ status: 403, contentType: 'text/html; charset=UTF-8', body: LOGIN_HTML });
    if (world.mode === '500') return route.fulfill({ status: 500, contentType: 'text/html', body: '<h1>Internal Server Error</h />' });
    if (url.pathname === '/auth/' || url.pathname === '/auth/index.pl')
      return route.fulfill({ status: 200, contentType: 'text/html; charset=UTF-8', body: HOME_HTML.replace('id=123456', `id=${world.uid}`) });
    if (url.pathname === '/auth/katalog/rozvrhy_view.pl') return route.fulfill({ status: 200, contentType: 'application/json', body: JSON_LESSONS });
    const body = PAGES[url.pathname];
    if (body !== undefined) return route.fulfill({ status: 200, contentType: 'text/html; charset=UTF-8', body: body.replace(/id=123456/g, `id=${world.uid}`) });
    return route.fulfill({ status: 404, contentType: 'text/html', body: 'not in the synthetic IS' });
  });
  return log;
}

const shadowText = (page) => page.evaluate(() => document.querySelector('#isplus-root')?.shadowRoot?.querySelector('.root')?.textContent ?? null);
const store = async (ctx) => {
  const sw = ctx.serviceWorkers()[0] ?? (await ctx.waitForEvent('serviceworker', { timeout: 10_000 }));
  return sw.evaluate(() => chrome.storage.local.get(null));
};
const settle = (ms = 2500) => new Promise((r) => setTimeout(r, ms));

// ---------------------------------------------------------------- 1. baseline
{
  const { ctx } = await launch();
  const world = { uid: '111', mode: 'ok' };
  const log = await serve(ctx, world);
  const page = await ctx.newPage();
  await page.goto('https://is.mendelu.cz/auth/');
  await settle(4000);
  const text = await shadowText(page);
  check('baseline: dashboard renders', !!text && /IS\+/.test(text), String(text).slice(0, 80));
  const s = await store(ctx);
  check('baseline: storage claimed by the student', s['isplus:uid'] === '111', JSON.stringify(Object.keys(s)));
  check('baseline: no request left IS', !escapedHosts(log).length, JSON.stringify(escapedHosts(log)));
  await ctx.close();
}

// ---------------------------------------------------------------- 2. student switch while a load is in flight
{
  const { ctx } = await launch();
  let release;
  const world = { uid: '111', mode: 'ok', hold: { '/auth/student/terminy_seznam.pl': new Promise((r) => (release = r)) } };
  const log = await serve(ctx, world);
  const a = await ctx.newPage();
  await a.goto('https://is.mendelu.cz/auth/');
  await settle(3000);
  check('switch: dashboard of student 111 is up', /IS\+/.test((await shadowText(a)) ?? ''));
  // Another tab: IS shows its login form (purge), then student 222 signs in.
  const b = await ctx.newPage();
  world.signedOut = true;
  await b.goto('https://is.mendelu.cz/auth/');
  await settle(1500);
  world.signedOut = false;
  world.uid = '222';
  world.hold = {};
  await b.goto('https://is.mendelu.cz/auth/');
  await settle(3000);
  // The first student's request finally answers.
  release();
  await settle(2500);
  const s = await store(ctx);
  const leaked = Object.keys(s).filter((k) => k.startsWith('isplus:111:'));
  check('switch: nothing of student 111 on disk', leaked.length === 0, JSON.stringify(leaked));
  check('switch: storage belongs to student 222', s['isplus:uid'] === '222', String(s['isplus:uid']));
  const t = (await shadowText(a)) ?? '';
  check('switch: the open tab of student 111 shows only the notice', /Přihlášení do IS se změnilo/.test(t) && !/Zkoušky|Rozvrh/.test(t), t.slice(0, 120));
  check('switch: no request left IS', !escapedHosts(log).length);
  await ctx.close();
}

// ---------------------------------------------------------------- 3. session expires while the dashboard prefetches
{
  const { ctx } = await launch();
  const world = { uid: '111', mode: 'ok' };
  const log = await serve(ctx, world);
  const page = await ctx.newPage();
  await page.goto('https://is.mendelu.cz/auth/');
  await settle(1200);
  world.mode = 'expired';
  await settle(5000);
  const before = log.length;
  await settle(4000);
  const t = (await shadowText(page)) ?? '';
  check('expiry: dashboard stays up', /IS\+/.test(t));
  check('expiry: no flood of requests after the first 403', log.length - before <= 3, `${log.length - before} more`);
  check('expiry: no request left IS', !escapedHosts(log).length);
  await ctx.close();
}

// ---------------------------------------------------------------- 4. IS answers 500 to every data page
{
  const { ctx } = await launch();
  const world = { uid: '111', mode: 'ok' };
  const log = await serve(ctx, world);
  const page = await ctx.newPage();
  // The home itself must come, so only data pages fail.
  await ctx.unroute(/^https?:\/\//);
  await ctx.route(/^https?:\/\//, async (route) => {
    const url = new URL(route.request().url());
    if (url.origin !== 'https://is.mendelu.cz') return route.abort('blockedbyclient');
    log.push({ path: url.pathname });
    if (url.pathname === '/auth/') return route.fulfill({ status: 200, contentType: 'text/html; charset=UTF-8', body: HOME_HTML.replace('id=123456', 'id=111') });
    return route.fulfill({ status: 500, contentType: 'text/html', body: '<h1>Internal Server Error</h1>' });
  });
  await page.goto('https://is.mendelu.cz/auth/');
  await settle(5000);
  const t = (await shadowText(page)) ?? '';
  check('500: the view says it failed', /selhalo|HTTP 500|Nepodařilo|chyb/i.test(t), t.slice(0, 200));
  const s = await store(ctx);
  check('500: nothing stored as data', !Object.keys(s).some((k) => /terms|lessons|core/.test(k)), JSON.stringify(Object.keys(s)));
  await ctx.close();
}

// ---------------------------------------------------------------- 5. IS accepts the connection and never answers (takes IS_TIMEOUT_MS)
if (process.env.CHAOS_SLOW) {
  const { ctx } = await launch();
  const world = { uid: '111', mode: 'ok', hold: { '/auth/student/terminy_seznam.pl': new Promise(() => undefined) } };
  await serve(ctx, world);
  const page = await ctx.newPage();
  await page.goto('https://is.mendelu.cz/auth/');
  await settle(30_000);
  const during = await page.evaluate(() => document.querySelector('#isplus-root').shadowRoot.querySelector('.fresh-text')?.textContent ?? null);
  check('hang: says it is loading while IS is silent', /Načítám/.test(during ?? ''), String(during));
  await settle(45_000);
  const after = await page.evaluate(() => ({
    text: document.querySelector('#isplus-root').shadowRoot.querySelector('.fresh-text')?.textContent ?? null,
    refreshDisabled: document.querySelector('#isplus-root').shadowRoot.querySelector('.fresh-btn')?.disabled,
  }));
  check('hang: ends in an error after a minute and the refresh button works again', /selhalo/.test(after.text ?? '') && after.refreshDisabled === false, JSON.stringify(after));
  await ctx.close();
}

console.log(failures.length ? `\n${failures.length} FAILED` : '\nall passed');
process.exit(failures.length ? 1 : 0);
