// Google Play screenshots of the mobile app's dashboard, rendered offline from synthetic data.
// Usage: node scripts/build.mjs --mobile && node scripts/store-shots.mjs --out <dir>
//
// Runs the app's own bundle (mobile/www/isplus.js) in an isolated headless Chromium at a phone viewport,
// with a stand-in for the Android bridge (storage in memory, menza pages from scripts/store-fixtures.mjs).
// No request leaves the machine: every is.mendelu.cz request is answered from the fixtures, everything
// else is aborted, and the host resolver maps every name to nothing as a second fence.
import { chromium } from 'playwright';
import fs from 'node:fs';
import path from 'node:path';
import { isPage, menzaPage, NOW } from './store-fixtures.mjs';

const argv = process.argv.slice(2);
const outIdx = argv.indexOf('--out');
if (outIdx === -1) {
  console.error('missing --out <dir>');
  process.exit(2);
}
const out = path.resolve(argv[outIdx + 1]);
const bundle = fs.readFileSync('mobile/www/isplus.js', 'utf8');

// 412 CSS px is the common Android phone width; 1080 px wide at this ratio.
const W = 412;
const DPR = 1080 / W;
const BAND = 296; // caption band above the screen, in final pixels
const H = Math.round((1920 - BAND) / DPR);

// scroll: a selector (in the dashboard's open shadow root) brought to the top of the screen before the shot.
const SHOTS = [
  { name: '1-rozvrh', hash: 'rozvrh', title: 'Rozvrh na celý týden', sub: 'Přednášky, cvičení a učebny přehledně' },
  { name: '2-zkousky', hash: 'zkousky', title: 'Zkoušky bez hledání', sub: 'Přehled přihlášených i volných termínů' },
  { name: '3-predmety', hash: 'predmety', title: 'Předměty a známky', sub: 'Výsledky a kredity za celý semestr' },
  { name: '4-predmet', hash: 'predmety:610001', title: 'Vše k předmětu', sub: 'Známka a průběžné body z cvičení' },
  { name: '5-menza', hash: 'menza', scroll: '.mz-cols', title: 'Co je dnes v menze', sub: 'Jídelníčky menz a S-klubu' },
  { name: '6-mapa', hash: 'mapa:511', scroll: 'h1', title: 'Najdeš každou učebnu', sub: 'Mapa kampusu Černá Pole' },
];

const browser = await chromium.launch({ headless: true, args: ['--host-resolver-rules=MAP * ~NOTFOUND'] });
const unanswered = [];
try {
  const ctx = await browser.newContext({
    viewport: { width: W, height: H },
    deviceScaleFactor: DPR,
    isMobile: true,
    hasTouch: true,
    locale: 'cs-CZ',
    timezoneId: 'Europe/Prague',
    colorScheme: 'light',
    serviceWorkers: 'block',
  });
  await ctx.route('**/*', (route) => {
    const url = route.request().url();
    const body = url.startsWith('https://is.mendelu.cz/') ? isPage(url) : undefined;
    if (body !== undefined) return route.fulfill({ contentType: body.startsWith('{') ? 'application/json' : 'text/html; charset=utf-8', body });
    // Map tiles are left out on purpose: the campus is drawn from the bundled building footprints.
    if (!url.startsWith('https://tile.openstreetmap.org/')) unanswered.push(url);
    return route.abort('blockedbyclient');
  });

  // The Android bridge (mobile/BRIDGE.md), answered here instead of by the native shell.
  const storage = new Map();
  await ctx.exposeFunction('__storeShotsBridge', (msg) => {
    const { id, op, args } = JSON.parse(msg);
    const reply = (r) => JSON.stringify({ id, ...r });
    if (op === 'storage.get') return reply({ ok: true, value: Object.fromEntries([...storage].filter(([k]) => !args.keys || args.keys.includes(k))) });
    if (op === 'storage.set') Object.entries(args.items).forEach(([k, v]) => storage.set(k, v));
    else if (op === 'storage.remove') args.keys.forEach((k) => storage.delete(k));
    else if (op === 'fetchText') {
      const text = menzaPage(args.url);
      if (text === undefined) unanswered.push(args.url);
      return reply(text === undefined ? { ok: false, error: 'HTTP 404' } : { ok: true, value: { text } });
    } else if (op !== 'toast') return reply({ ok: false, error: `unsupported op ${op}` });
    return reply({ ok: true });
  });
  await ctx.addInitScript(() => {
    window.isplusAndroid = {
      onmessage: null,
      postMessage(msg) {
        window.__storeShotsBridge(msg).then((data) => this.onmessage({ data }));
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

  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && !m.text().startsWith('Failed to load resource') && errors.push(m.text()));
  await page.clock.setFixedTime(NOW);

  const frame = await browser.newPage({ viewport: { width: 1080, height: 1920 }, deviceScaleFactor: 1 });
  fs.mkdirSync(out, { recursive: true });
  const screens = {};
  for (const shot of SHOTS) {
    await page.goto(`https://is.mendelu.cz/auth/#${shot.hash}`);
    await page.waitForTimeout(2500);
    if (shot.scroll) {
      await page.locator(shot.scroll).first().evaluate((el) => scrollTo(0, el.getBoundingClientRect().top + scrollY - 16));
      await page.waitForTimeout(300);
    }
    const screen = (screens[shot.name] = (await page.screenshot()).toString('base64'));
    await frame.setContent(framed(shot, screen));
    await frame.evaluate(() => document.fonts.ready);
    const file = path.join(out, `${shot.name}.png`);
    await frame.screenshot({ path: file });
    console.log(file);
  }

  // Feature graphic: 1024×500, opaque (Play wants a 24-bit PNG), the Play icon and the real Rozvrh screen.
  await frame.setViewportSize({ width: 1024, height: 500 });
  await frame.setContent(feature(fs.readFileSync('mobile/icons/play-512.png').toString('base64'), screens['1-rozvrh']));
  await frame.evaluate(() => document.fonts.ready);
  await frame.screenshot({ path: path.join(out, 'feature-1024x500.png') });
  console.log(path.join(out, 'feature-1024x500.png'));
  if (errors.length) console.error('page errors:', errors);
} finally {
  await browser.close();
}
if (unanswered.length) {
  console.error('requests without a fixture (aborted):', [...new Set(unanswered)]);
  process.exitCode = 1;
}

function framed(shot, png) {
  return `<!doctype html><html><head><meta charset="utf-8"><style>
    body { margin: 0; width: 1080px; height: 1920px; display: flex; flex-direction: column; background: #f3f4ef;
      font-family: ui-sans-serif, system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif; -webkit-font-smoothing: antialiased; }
    header { flex: 1; display: flex; flex-direction: column; justify-content: center; padding: 0 72px; background: #e4f0d3; color: #181b15; }
    h1 { margin: 0; font-size: 68px; line-height: 1.08; font-weight: 750; letter-spacing: -0.02em; }
    p { margin: 18px 0 0; font-size: 34px; line-height: 1.25; color: #3f4a37; }
    img { display: block; width: 1080px; border-top: 2px solid #c9cebf; }
  </style></head><body><header><h1>${shot.title}</h1><p>${shot.sub}</p></header><img src="data:image/png;base64,${png}"></body></html>`;
}

function feature(icon, screen) {
  return `<!doctype html><html><head><meta charset="utf-8"><style>
    body { margin: 0; width: 1024px; height: 500px; overflow: hidden; position: relative; background: #f3f4ef; color: #181b15;
      font-family: ui-sans-serif, system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif; -webkit-font-smoothing: antialiased; }
    .panel { position: absolute; left: 560px; top: 0; right: 0; bottom: 0; background: #e4f0d3; }
    .text { position: absolute; left: 64px; top: 0; bottom: 0; width: 470px; display: flex; flex-direction: column; justify-content: center; }
    .icon { width: 76px; height: 76px; border-radius: 18px; }
    h1 { margin: 26px 0 0; font-size: 58px; line-height: 1; font-weight: 750; letter-spacing: -0.02em; }
    h1 span { color: #3d7a0c; }
    p { margin: 18px 0 0; font-size: 25px; line-height: 1.3; color: #3f4a37; }
    .tag { align-self: flex-start; margin-top: 28px; padding: 6px 16px; border: 2px solid #8b9283; border-radius: 999px; font-size: 22px; font-weight: 600; color: #3f4a37; }
    .screen { position: absolute; left: 632px; top: 54px; width: 330px; border-radius: 26px; border: 1px solid #c9cebf; box-shadow: 0 18px 50px rgb(15 22 8 / 0.18); }
  </style></head><body>
    <div class="panel"></div>
    <div class="text">
      <img class="icon" src="data:image/png;base64,${icon}">
      <h1>IS Mendelu<span>+</span></h1>
      <p>Rozvrh, známky, zkoušky a menza<br>na jednom místě</p>
      <span class="tag">neoficiální aplikace</span>
    </div>
    <img class="screen" src="data:image/png;base64,${screen}">
  </body></html>`;
}
