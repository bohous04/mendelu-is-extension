// Screenshot is.mendelu.cz with an extension loaded, in an isolated headless Chromium.
// Usage: node scripts/shot.mjs --ext <dir|none> --url <url> --out <png> [--width 1440 --height 900] [--wait 6000] [--full]
// Prints JSON: { out, ms_to_ready, console_errors, final_url }.
// The IS session cookie is read from ~/mendelu-cookies.txt (Netscape format) and never printed.
import { chromium } from 'playwright';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const argv = process.argv.slice(2);
const arg = (name, def) => {
  const i = argv.indexOf(`--${name}`);
  if (i === -1) return def;
  const v = argv[i + 1];
  return v === undefined || v.startsWith('--') ? true : v;
};

const ext = arg('ext');
const url = arg('url', 'https://is.mendelu.cz/auth/');
const out = arg('out');
const width = Number(arg('width', 1440));
const height = Number(arg('height', 900));
const wait = Number(arg('wait', 6000));
const full = Boolean(arg('full', false));
const readySelector = arg('ready'); // optional CSS selector that marks "content rendered"
if (!ext || !out) {
  console.error('missing --ext or --out');
  process.exit(2);
}

const cookieFile = path.join(os.homedir(), 'mendelu-cookies.txt');
const cookies = fs
  .readFileSync(cookieFile, 'utf8')
  .split('\n')
  .filter((l) => l.trim() && !l.startsWith('#'))
  .map((l) => {
    const [domain, , cpath, secure, , name, value] = l.split('\t');
    return { name, value, domain, path: cpath, secure: secure === 'TRUE', httpOnly: true, sameSite: 'Lax' };
  });

const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mendelu-shot-'));
const args = [];
if (ext !== 'none') {
  const abs = path.resolve(ext);
  args.push(`--disable-extensions-except=${abs}`, `--load-extension=${abs}`);
}

const ctx = await chromium.launchPersistentContext(userDataDir, {
  channel: 'chromium',
  headless: true,
  viewport: { width, height },
  locale: 'cs-CZ',
  colorScheme: arg('scheme', 'light'),
  // --touch: a touch screen, so (pointer: coarse) and (hover: none) match as on a phone.
  hasTouch: Boolean(arg('touch', false)),
  args,
});
const errors = [];
// Network guard: this tool runs with the real IS session, and some plain GET links in IS change
// state (exam registration, watchdogs, e-mail settings, logout). Abort every non-GET request to IS
// and every URL carrying a mutating parameter or script, whatever --url or --steps ask for.
const MUTATING = /(prihlasit_ihned|odhlasit_ihned|aktivace|email_on|logout|_odeslat|terminy_prihlaseni\.pl|odevzdavarny_odevzdani\.pl|registrace\.pl|oblibeny_predmet_conf\.pl|zadani_zadosti\.pl|oznacit_|oznacene)/i;
const blocked = [];
await ctx.route(/^https:\/\/is\.mendelu\.cz\//, (route) => {
  const req = route.request();
  if (req.method() !== 'GET' || MUTATING.test(req.url())) {
    blocked.push(`${req.method()} ${req.url().replace(/[?;].*/, '')}`);
    return route.abort('blockedbyclient');
  }
  return route.continue();
});
if (MUTATING.test(url)) {
  console.error('refusing a mutating IS url');
  process.exit(2);
}
try {
  await ctx.addCookies(cookies);
  const page = ctx.pages()[0] ?? (await ctx.newPage());
  page.on('pageerror', (e) => errors.push(String(e.message).slice(0, 300)));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text().slice(0, 300)));
  const t0 = performance.now();
  await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 60000 });
  let msToReady = null;
  if (typeof readySelector === 'string') {
    // The selector may live inside an extension iframe, so search all frames.
    const deadline = t0 + 30000;
    while (performance.now() < deadline && msToReady === null) {
      for (const f of page.frames()) {
        if (await f.$(readySelector).catch(() => null)) {
          msToReady = Math.round(performance.now() - t0);
          break;
        }
      }
      if (msToReady === null) await page.waitForTimeout(100);
    }
  }
  await page.waitForTimeout(wait);
  // --steps '[{"click":"Teď ne"},{"wait":1500},{"key":"Escape"},{"type":"Q02"}]' — clicks search every frame by
  // visible text; type types into the focused element; back is the browser's Back button.
  const steps = typeof arg('steps') === 'string' ? JSON.parse(arg('steps')) : [];
  const measures = [];
  // The first match of `css` in any frame (Playwright's CSS pierces open shadow roots).
  const first = async (css) => {
    for (const f of page.frames()) {
      const loc = f.locator(css).first();
      if (await loc.count().catch(() => 0)) return loc;
    }
  };
  for (const s of steps) {
    if (s.wait) await page.waitForTimeout(s.wait);
    if (s.key) await page.keyboard.press(s.key);
    if (s.type) await page.keyboard.type(s.type, { delay: 30 });
    if (s.back) await page.goBack({ waitUntil: 'commit' }).catch((e) => errors.push(`step back: ${e.message.slice(0, 120)}`));
    if (s.click) {
      let done = false;
      for (const f of page.frames()) {
        const loc = f.getByText(s.click, { exact: s.exact ?? false }).first();
        if (await loc.count().catch(() => 0)) {
          await loc.click({ timeout: 5000 }).catch((e) => errors.push(`step click "${s.click}": ${e.message.slice(0, 120)}`));
          done = true;
          break;
        }
      }
      if (!done) errors.push(`step click "${s.click}": not found`);
      await page.waitForTimeout(s.after ?? 1500);
    }
    // {"hover":"<selector>"} moves the mouse over the first match.
    if (s.hover) {
      const loc = await first(s.hover);
      if (loc) await loc.hover({ timeout: 5000 }).catch((e) => errors.push(`step hover "${s.hover}": ${e.message.slice(0, 120)}`));
      else errors.push(`step hover "${s.hover}": not found`);
      await page.waitForTimeout(s.after ?? 300);
    }
    // {"measure":{"name":"<selector>"}} records each first match's box (CSS px) in the output's `measures`.
    if (s.measure) {
      const boxes = {};
      for (const [name, css] of Object.entries(s.measure)) {
        const loc = await first(css);
        const b = loc && (await loc.boundingBox().catch(() => null));
        boxes[name] = b && { x: Math.round(b.x * 10) / 10, y: Math.round(b.y * 10) / 10, w: Math.round(b.width * 10) / 10, h: Math.round(b.height * 10) / 10 };
      }
      measures.push(boxes);
    }
    // {"track":"<selector>","ms":3000,"clickText":"Mapa"} records every change of the first match's top edge,
    // frame by frame, for `ms` (layout shift); the element may appear only later. clickText first clicks the
    // button or link with that text, from inside the page, so the log starts before the click's first frame.
    if (s.track) {
      const loc = await first('.root');
      const seen = loc
        ? await loc.evaluate(
            (root, [css, ms, clickText]) =>
              new Promise((done) => {
                const t0 = performance.now();
                const log = [];
                const tick = () => {
                  const el = root.querySelector(css);
                  const top = el ? Math.round(el.getBoundingClientRect().top) : null;
                  if (!log.length || log[log.length - 1].top !== top) log.push({ ms: Math.round(performance.now() - t0), top });
                  if (performance.now() - t0 < ms) requestAnimationFrame(tick);
                  else done(log);
                };
                tick();
                if (clickText) [...root.querySelectorAll('button, a')].find((b) => b.textContent.trim() === clickText)?.click();
              }),
            [s.track, s.ms ?? 3000, s.clickText],
          )
        : null;
      measures.push({ track: s.track, seen });
    }
    // {"css":"<selector>","nth":0} clicks by CSS selector (any frame), for icon-only buttons.
    if (s.css) {
      let done = false;
      for (const f of page.frames()) {
        const loc = f.locator(s.css).nth(s.nth ?? 0);
        if (await loc.count().catch(() => 0)) {
          await loc.click({ timeout: 5000 }).catch((e) => errors.push(`step css "${s.css}": ${e.message.slice(0, 120)}`));
          done = true;
          break;
        }
      }
      if (!done) errors.push(`step css "${s.css}": not found`);
      await page.waitForTimeout(s.after ?? 1500);
    }
  }
  fs.mkdirSync(path.dirname(path.resolve(out)), { recursive: true });
  await page.screenshot({ path: out, fullPage: full });
  console.log(JSON.stringify({ out, ms_to_ready: msToReady, console_errors: errors.slice(0, 20), measures, blocked_requests: blocked, final_url: page.url() }));
} finally {
  await ctx.close();
  fs.rmSync(userDataDir, { recursive: true, force: true });
}
