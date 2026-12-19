// Google Play and App Store screenshots of the mobile app's dashboard, rendered offline from synthetic data.
// Usage: node scripts/build.mjs --mobile && node scripts/store-shots.mjs --out <dir> [--ios] [--only <shot name>|feature]
//        npm run build && node scripts/store-shots.mjs --cws --out <dir> [--ext <dir>] [--only <shot name>|promo]
//
// Runs the app's own bundle (mobile/www/isplus.js) in an isolated headless Chromium at a phone viewport,
// with a stand-in for the Android bridge, or the iOS one with --ios (storage in memory, menza pages from
// src/mobile/demo/fixtures.ts, the synthetic data the apps' demo mode shows too).
// --cws renders the Chrome Web Store set instead: the built extension itself in a desktop window (1280×800
// screenshots, the 440×280 small promo tile and the 1400×560 marquee), on the same fixtures.
// No request leaves the machine: every is.mendelu.cz request is answered from the fixtures, everything
// else is aborted, and the host resolver maps every name to nothing as a second fence.
import { chromium } from 'playwright';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import buildings from '../src/features/map/buildings.json' with { type: 'json' };
import rooms from '../src/features/map/rooms.json' with { type: 'json' };
import { demoFixtures, SHOT_NOW as NOW } from '../src/mobile/demo/fixtures.ts';

const { isPage, menzaPage, demoHome } = demoFixtures(NOW, { buildings, rooms });

const argv = process.argv.slice(2);
const arg = (name) => (argv.includes(name) ? argv[argv.indexOf(name) + 1] : undefined);
if (!arg('--out')) {
  console.error('missing --out <dir>');
  process.exit(2);
}
const out = path.resolve(arg('--out'));
const only = arg('--only');
const ios = argv.includes('--ios');

// Final 1080×1920 (Play) or 1320×2868 (App Store, 6.9" iPhone): a caption band on top, the phone screen below it,
// inset and running off the bottom edge. 412 CSS px is the common Android phone width, 440 the iPhone Pro Max's.
const [OUT_W, OUT_H, W] = ios ? [1320, 2868, 440] : [1080, 1920, 412];
// The band, inset and type are drawn for 1080 px and grow with the canvas.
const K = OUT_W / 1080;
const BAND = Math.round(300 * K);
const INSET = Math.round(60 * K);
const SCREEN_W = OUT_W - 2 * INSET;
const DPR = SCREEN_W / W;
const H = Math.round((OUT_H - BAND) / DPR);

// The app's own tokens (src/app/app.css): a light shot sits on --accent-bg, a dark one on OLED black.
const SCHEMES = {
  light: { bg: '#e8f3da', text: '#000000', muted: '#3d3d3d', edge: '#c6d9ae' },
  dark: { bg: '#000000', text: '#ffffff', muted: '#b5b5b5', edge: '#2e2e2e' },
};

// On the Chrome Web Store promo images; the Play feature graphic says "aplikace", this is an extension.
const UNOFFICIAL_PROMO = 'Neoficiální · není spojeno s Mendelovou univerzitou v Brně';
const FONT = "ui-sans-serif, system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif";

if (argv.includes('--cws')) {
  await cwsShots();
  process.exit();
}
const bundle = fs.readFileSync('mobile/www/isplus.js', 'utf8');

// scroll: a selector (in the dashboard's open shadow root) brought to the top of the screen before the shot;
// swipeDown: a sheet handle dragged down first, so the sheet folds away.
const SHOTS = [
  { name: '1-rozvrh', hash: 'rozvrh', title: 'Rozvrh na celý týden', sub: 'Co tě čeká teď, další hodina i volno mezi nimi' },
  { name: '2-zkousky', hash: 'zkousky', title: 'Zkoušky bez hledání', sub: 'Tvoje termíny i volná místa podle předmětů' },
  { name: '3-predmety', hash: 'predmety', title: 'Předměty a známky', sub: 'Kredity, výsledky a průměr za semestr' },
  { name: '4-predmet', hash: 'predmety:610001', title: 'Vše k předmětu', sub: 'Známka a průběžné body ze cvičení' },
  { name: '5-menza', hash: 'menza', title: 'Co je dnes v menze', sub: 'Jídelníčky menz a S-klubu s cenami' },
  { name: '6-mapa', hash: 'mapa:446', scheme: 'dark', swipeDown: '.mp-panel .sheet-handle', title: 'Najdeš každou učebnu', sub: 'Mapa kampusu i s plány pater' },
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

  // The native bridge (mobile/BRIDGE.md), answered here instead of by the native shell.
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
    } else if (op !== 'toast' && op !== 'theme.set') return reply({ ok: false, error: `unsupported op ${op}` });
    return reply({ ok: true });
  });
  await ctx.addInitScript(
    ios
      ? () => {
          window.webkit = {
            messageHandlers: { isplus: { postMessage: (msg) => window.__storeShotsBridge(JSON.stringify({ id: 0, ...msg })).then(JSON.parse) } },
          };
        }
      : () => {
          window.isplusAndroid = {
            onmessage: null,
            postMessage(msg) {
              window.__storeShotsBridge(msg).then((data) => this.onmessage({ data }));
            },
          };
        },
  );
  // The apps inject at document start with <html> already there; Playwright's init scripts run earlier.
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
  const cdp = await ctx.newCDPSession(page);

  const frame = await browser.newPage({ viewport: { width: OUT_W, height: OUT_H }, deviceScaleFactor: 1 });
  fs.mkdirSync(out, { recursive: true });
  const screens = {};
  for (const shot of SHOTS.filter((s) => !only || s.name === only || only === 'feature')) {
    await page.emulateMedia({ colorScheme: shot.scheme ?? 'light' });
    await page.goto(`https://is.mendelu.cz/auth/#${shot.hash}`);
    await page.waitForTimeout(2500);
    // IS notices float over the page as a card on a phone; they are not what a store shot is about.
    await page.locator('#isplus-root').evaluate((host) => {
      const s = document.createElement('style');
      s.textContent = '.toast { display: none !important; }';
      host.shadowRoot.append(s);
    });
    if (shot.swipeDown) {
      // A finger dragging the sheet's handle down (the sheets listen to touch events only).
      const box = await page.locator(shot.swipeDown).first().boundingBox();
      const x = box.x + box.width / 2;
      const touch = (type, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
      await touch('touchStart', box.y + 4);
      for (let dy = 20; dy <= 300; dy += 20) await touch('touchMove', box.y + 4 + dy);
      await touch('touchEnd');
      await page.waitForTimeout(800);
    }
    if (shot.scroll) {
      await page.locator(shot.scroll).first().evaluate((el) => scrollTo(0, el.getBoundingClientRect().top + scrollY - 16));
    }
    await page.waitForTimeout(400);
    const screen = (screens[shot.name] = (await page.screenshot()).toString('base64'));
    if (only === 'feature') continue;
    await frame.setContent(framed(shot, screen));
    await frame.evaluate(() => document.fonts.ready);
    const file = path.join(out, `${shot.name}.png`);
    await frame.screenshot({ path: file });
    console.log(file);
  }

  if (!ios && (!only || only === 'feature')) {
    // Feature graphic: 1024×500, opaque (Play wants a 24-bit PNG), the Play icon and the real Rozvrh screen.
    await frame.setViewportSize({ width: 1024, height: 500 });
    await frame.setContent(feature(fs.readFileSync('mobile/icons/play-512.png').toString('base64'), screens['1-rozvrh'], screens['6-mapa']));
    await frame.evaluate(() => document.fonts.ready);
    await frame.screenshot({ path: path.join(out, 'feature-1024x500.png') });
    console.log(path.join(out, 'feature-1024x500.png'));
  }
  if (errors.length) console.error('page errors:', errors);
} finally {
  await browser.close();
}
if (unanswered.length) {
  console.error('requests without a fixture (aborted):', [...new Set(unanswered)]);
  process.exitCode = 1;
}

function framed(shot, png) {
  const c = SCHEMES[shot.scheme ?? 'light'];
  return `<!doctype html><html><head><meta charset="utf-8"><style>
    body { margin: 0; width: ${OUT_W}px; height: ${OUT_H}px; overflow: hidden; display: flex; flex-direction: column; background: ${c.bg}; color: ${c.text};
      font-family: ui-sans-serif, system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif; -webkit-font-smoothing: antialiased; }
    header { height: ${BAND}px; box-sizing: border-box; display: flex; flex-direction: column; justify-content: center; padding: 0 ${INSET + 8 * K}px; }
    h1 { margin: 0; font-size: ${70 * K}px; line-height: 1.06; font-weight: 760; letter-spacing: -0.025em; }
    p { margin: ${18 * K}px 0 0; font-size: ${33 * K}px; line-height: 1.25; color: ${c.muted}; }
    img { display: block; box-sizing: border-box; width: ${SCREEN_W}px; margin: 0 ${INSET}px; border: ${3 * K}px solid ${c.edge}; border-bottom: 0;
      border-radius: ${48 * K}px ${48 * K}px 0 0; }
  </style></head><body><header><h1>${shot.title}</h1><p>${shot.sub}</p></header><img src="data:image/png;base64,${png}"></body></html>`;
}

function feature(icon, light, dark) {
  return `<!doctype html><html><head><meta charset="utf-8"><style>
    body { margin: 0; width: 1024px; height: 500px; overflow: hidden; position: relative; background: #000; color: #fff;
      font-family: ui-sans-serif, system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif; -webkit-font-smoothing: antialiased; }
    .text { position: absolute; left: 64px; top: 0; bottom: 0; width: 470px; display: flex; flex-direction: column; justify-content: center; }
    .icon { width: 84px; height: 84px; border-radius: 20px; box-shadow: 0 0 0 1px #2e2e2e; }
    h1 { margin: 28px 0 0; font-size: 64px; line-height: 1; font-weight: 760; letter-spacing: -0.025em; }
    h1 span { color: #79be15; }
    p { margin: 18px 0 0; font-size: 26px; line-height: 1.3; color: #b5b5b5; }
    small { position: absolute; left: 64px; bottom: 26px; font-size: 15px; color: #8a8a8a; }
    .screen { position: absolute; width: 270px; border-radius: 26px 26px 0 0; border: 2px solid #2e2e2e; border-bottom: 0; }
    .a { left: 536px; top: 92px; }
    .b { left: 728px; top: 52px; box-shadow: -18px 0 40px rgb(0 0 0 / 0.6); }
  </style></head><body>
    <div class="text">
      <img class="icon" src="data:image/png;base64,${icon}">
      <h1>IS<span>+</span></h1>
      <p>Rozvrh, zkoušky, známky, menza<br>a mapa kampusu v kapse</p>
    </div>
    <small>Neoficiální aplikace · není spojena s Mendelovou univerzitou v Brně</small>
    <img class="screen a" src="data:image/png;base64,${light}">
    <img class="screen b" src="data:image/png;base64,${dark}">
  </body></html>`;
}

// Chrome Web Store (--cws): the extension as built into --ext (default dist/), loaded into a desktop Chromium on the
// fixtures. Menza pages reach it through the extension's service worker, which the same route answers.
async function cwsShots() {
  const [OUT_W, OUT_H, BAND, INSET] = [1280, 800, 112, 40];
  // The page is laid out at a 1440 px wide desktop window (narrower, the Rozvrh header's Teď/Další chips shorten to a
  // few letters), shot at 2x and drawn into the 1200 px slot.
  const W = 1440;
  const H = Math.round(((OUT_H - BAND) * W) / (OUT_W - 2 * INSET));
  const SHOTS = [
    { name: '1-rozvrh', hash: 'rozvrh', title: 'Rozvrh na celý týden', sub: 'Co tě čeká teď, další hodina i volno mezi nimi' },
    { name: '2-zkousky', hash: 'zkousky', title: 'Zkoušky bez hledání', sub: 'Tvoje termíny i volná místa podle předmětů' },
    { name: '3-predmety', hash: 'predmety', title: 'Předměty a známky', sub: 'Kredity, výsledky a průměr za semestr' },
    { name: '4-menza', hash: 'menza', title: 'Co je dnes v menze', sub: 'Jídelníčky menz a S-klubu s cenami' },
    { name: '5-mapa', hash: 'mapa:446', scheme: 'dark', title: 'Najdeš každou učebnu', sub: 'Mapa kampusu i s plány pater' },
    // The store takes five; this one is a stand-in for any of them.
    { name: 'alt-hledat', hash: 'rozvrh', scheme: 'dark', search: 'hor', title: 'Celý IS na Ctrl+K', sub: 'Stránky z tvého menu i lidé z celé univerzity' },
  ];

  // Content scripts run in the extension's isolated world, out of reach of Playwright's clock, so a copy of the
  // extension starts each one with a Date that runs from NOW.
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'isplus-cws-'));
  const ext = path.join(tmp, 'ext');
  fs.cpSync(path.resolve(arg('--ext') ?? 'dist'), ext, { recursive: true });
  const clock = `if(!Date.__shot){const R=Date,o=${NOW.getTime()}-R.now();class D extends R{constructor(...a){a.length?super(...a):super(R.now()+o)}static now(){return R.now()+o}}D.__shot=1;globalThis.Date=D}\n`;
  const manifest = JSON.parse(fs.readFileSync(path.join(ext, 'manifest.json'), 'utf8'));
  for (const file of new Set(manifest.content_scripts.flatMap((c) => c.js))) {
    fs.writeFileSync(path.join(ext, file), clock + fs.readFileSync(path.join(ext, file), 'utf8'));
  }

  const ctx = await chromium.launchPersistentContext(path.join(tmp, 'profile'), {
    channel: 'chromium',
    headless: true,
    viewport: { width: W, height: H },
    deviceScaleFactor: 2,
    locale: 'cs-CZ',
    timezoneId: 'Europe/Prague',
    colorScheme: 'light',
    args: [`--disable-extensions-except=${ext}`, `--load-extension=${ext}`, '--host-resolver-rules=MAP * ~NOTFOUND'],
  });
  const unanswered = [];
  const errors = [];
  try {
    await ctx.route('**/*', (route) => {
      const url = route.request().url();
      if (url.startsWith('chrome-extension://')) return route.continue();
      // The home is the demo's, with the student's menu (the IS search lists its pages).
      const body = url.startsWith('https://is.mendelu.cz/') ? (new URL(url).pathname === '/auth/' ? demoHome() : isPage(url)) : menzaPage(url);
      if (body !== undefined) return route.fulfill({ contentType: body.startsWith('{') ? 'application/json' : 'text/html; charset=utf-8', body });
      if (!url.startsWith('https://tile.openstreetmap.org/')) unanswered.push(url);
      return route.abort('blockedbyclient');
    });
    const page = ctx.pages()[0] ?? (await ctx.newPage());
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => m.type() === 'error' && !m.text().startsWith('Failed to load resource') && errors.push(m.text()));
    const frame = await ctx.newPage();
    fs.mkdirSync(out, { recursive: true });
    const save = async (html, name, size, omitBackground = false) => {
      await frame.setViewportSize(size);
      await frame.setContent(html);
      await frame.evaluate(() => document.fonts.ready);
      const file = path.join(out, `${name}.png`);
      await frame.screenshot({ path: file, scale: 'css', omitBackground });
      console.log(file);
    };

    const screens = {};
    const promo = !only || only === 'promo';
    for (const shot of SHOTS.filter((s) => !only || s.name === only || (only === 'promo' && ['1-rozvrh', '5-mapa'].includes(s.name)))) {
      await page.bringToFront();
      await page.emulateMedia({ colorScheme: shot.scheme ?? 'light' });
      await page.goto('about:blank');
      await page.goto(`https://is.mendelu.cz/auth/#${shot.hash}`);
      await page.waitForTimeout(2500);
      // The demo home's notice ("the data are invented") is not what a store shot is about.
      await page.locator('#isplus-root').evaluate((host) => {
        const s = document.createElement('style');
        s.textContent = '.toast { display: none !important; }';
        host.shadowRoot.append(s);
      });
      if (shot.search) {
        await page.keyboard.press('Control+k');
        await page.waitForTimeout(600);
        await page.keyboard.type(shot.search, { delay: 60 });
        await page.waitForTimeout(1200);
      }
      await page.waitForTimeout(400);
      screens[shot.name] = (await page.screenshot()).toString('base64');
      if (only !== 'promo') await save(cwsFramed(shot, screens[shot.name], { OUT_W, OUT_H, BAND, INSET }), shot.name, { width: OUT_W, height: OUT_H });
    }
    if (promo) {
      const mark = fs.readFileSync('src/static/favicon.svg', 'utf8');
      // The listing's icon: the store wants the art at 96×96 with 16 px of transparent margin.
      await save(`<body style="margin:0;padding:16px;background:transparent"><div style="width:96px;height:96px">${mark}</div></body>`, 'store-icon-128', { width: 128, height: 128 }, true);
      await save(cwsTile(mark), 'promo-small-440x280', { width: 440, height: 280 });
      await save(cwsMarquee(mark, screens['1-rozvrh'], screens['5-mapa']), 'promo-marquee-1400x560', { width: 1400, height: 560 });
    }
  } finally {
    await ctx.close();
    fs.rmSync(tmp, { recursive: true, force: true });
  }
  if (errors.length) console.error('page errors:', errors);
  if (unanswered.length) {
    console.error('requests without a fixture (aborted):', [...new Set(unanswered)]);
    process.exitCode = 1;
  }
}

// A desktop shot: a caption line on top, the browser's page below it, inset and running off the bottom edge.
function cwsFramed(shot, png, { OUT_W, OUT_H, BAND, INSET }) {
  const c = SCHEMES[shot.scheme ?? 'light'];
  return `<!doctype html><html><head><meta charset="utf-8"><style>
    body { margin: 0; width: ${OUT_W}px; height: ${OUT_H}px; overflow: hidden; display: flex; flex-direction: column; background: ${c.bg}; color: ${c.text};
      font-family: ${FONT}; -webkit-font-smoothing: antialiased; }
    header { height: ${BAND}px; box-sizing: border-box; display: flex; align-items: baseline; gap: 20px; padding: 46px ${INSET + 4}px 0; }
    h1 { margin: 0; font-size: 36px; line-height: 1.1; font-weight: 760; letter-spacing: -0.02em; }
    p { margin: 0; font-size: 20px; line-height: 1.3; color: ${c.muted}; }
    img { display: block; box-sizing: border-box; width: ${OUT_W - 2 * INSET}px; margin: 0 ${INSET}px; border: 1px solid ${c.edge}; border-bottom: 0;
      border-radius: 14px 14px 0 0; }
  </style></head><body><header><h1>${shot.title}</h1><p>${shot.sub}</p></header><img src="data:image/png;base64,${png}"></body></html>`;
}

function wordmark(size) {
  return `<span class="wm" style="font-size:${size}px">IS<span style="color:#79be15">+</span></span>`;
}

function cwsTile(mark) {
  return `<!doctype html><html><head><meta charset="utf-8"><style>
    body { margin: 0; width: 440px; height: 280px; overflow: hidden; position: relative; background: #000; color: #fff; font-family: ${FONT}; -webkit-font-smoothing: antialiased; }
    .row { position: absolute; left: 36px; top: 40px; display: flex; align-items: center; gap: 18px; }
    .mark { width: 72px; height: 72px; }
    .wm { font-weight: 760; letter-spacing: -0.025em; line-height: 1; }
    p { position: absolute; left: 36px; top: 138px; margin: 0; font-size: 21px; line-height: 1.3; color: #d0d0d0; }
    small { position: absolute; left: 36px; bottom: 20px; font-size: 11px; color: #8a8a8a; }
  </style></head><body>
    <div class="row"><div class="mark">${mark}</div>${wordmark(64)}</div>
    <p>Rozvrh, zkoušky, známky, menza<br>a mapa kampusu v jednom</p>
    <small>${UNOFFICIAL_PROMO}</small>
  </body></html>`;
}

function cwsMarquee(mark, light, dark) {
  return `<!doctype html><html><head><meta charset="utf-8"><style>
    body { margin: 0; width: 1400px; height: 560px; overflow: hidden; position: relative; background: #000; color: #fff; font-family: ${FONT}; -webkit-font-smoothing: antialiased; }
    .text { position: absolute; left: 80px; top: 0; bottom: 0; width: 480px; display: flex; flex-direction: column; justify-content: center; }
    .row { display: flex; align-items: center; gap: 22px; }
    .mark { width: 92px; height: 92px; }
    .wm { font-weight: 760; letter-spacing: -0.025em; line-height: 1; }
    p { margin: 28px 0 0; font-size: 30px; line-height: 1.3; color: #d0d0d0; }
    small { position: absolute; left: 80px; bottom: 30px; font-size: 15px; color: #8a8a8a; }
    .screen { position: absolute; overflow: hidden; border-radius: 14px 14px 0 0; border: 1px solid #2e2e2e; border-bottom: 0; }
    .screen img { display: block; }
    .a { left: 600px; top: 64px; width: 860px; height: 496px; }
    .a img { width: 860px; }
    /* Only the map of the dark shot, without its side nav and header. */
    .b { left: 930px; top: 250px; width: 470px; height: 310px; box-shadow: -24px -12px 48px rgb(0 0 0 / 0.7); }
    .b img { width: 864px; margin: -58px 0 0 -154px; }
  </style></head><body>
    <div class="text">
      <div class="row"><div class="mark">${mark}</div>${wordmark(84)}</div>
      <p>Rychlejší a přehlednější IS:<br>rozvrh, zkoušky, známky, menza<br>a mapa kampusu</p>
    </div>
    <small>${UNOFFICIAL_PROMO}</small>
    <div class="screen a"><img src="data:image/png;base64,${light}"></div>
    <div class="screen b"><img src="data:image/png;base64,${dark}"></div>
  </body></html>`;
}
