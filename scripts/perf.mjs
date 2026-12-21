// Runtime performance of the built extension, offline, on the synthetic IS of src/mobile/demo/fixtures.ts.
// Usage: npm run build && node scripts/perf.mjs [--ext dist] [--throttle 4] [--runs 3] [--only <scenario>] [--json <file>]
//        [--profile <dir>] (writes a .cpuprofile per scenario, for DevTools)
//
// Loads the extension in an isolated headless Chromium (as store-shots.mjs --cws does: every is.mendelu.cz request is
// answered from the fixtures, everything else aborted, the host resolver maps every name to nothing), throttles the
// CPU (default 4x, a slow laptop) and records a trace per scenario: main-thread long tasks, total blocking time, and
// the time spent in script, style recalculation and layout (with counts).
import { chromium } from 'playwright';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import buildings from '../src/features/map/buildings.json' with { type: 'json' };
import rooms from '../src/features/map/rooms.json' with { type: 'json' };
import { demoFixtures, SHOT_NOW as NOW } from '../src/mobile/demo/fixtures.ts';

const argv = process.argv.slice(2);
const arg = (name, def) => (argv.includes(name) ? argv[argv.indexOf(name) + 1] : def);
const THROTTLE = Number(arg('--throttle', 4));
const RUNS = Number(arg('--runs', 3));
const only = arg('--only');
const profileDir = arg('--profile');
const traceDir = arg('--trace');
if (traceDir) fs.mkdirSync(traceDir, { recursive: true });

const { isPage, menzaPage, demoHome } = demoFixtures(NOW, { buildings, rooms });

// Content scripts run in the extension's isolated world, out of reach of Playwright's clock (see store-shots.mjs).
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'isplus-perf-'));
const ext = path.join(tmp, 'ext');
fs.cpSync(path.resolve(arg('--ext', 'dist')), ext, { recursive: true });
const clock = `if(!Date.__shot){const R=Date,o=${NOW.getTime()}-R.now();class D extends R{constructor(...a){a.length?super(...a):super(R.now()+o)}static now(){return R.now()+o}}D.__shot=1;globalThis.Date=D}\n`;
const manifest = JSON.parse(fs.readFileSync(path.join(ext, 'manifest.json'), 'utf8'));
for (const file of new Set(manifest.content_scripts.flatMap((c) => c.js))) {
  fs.writeFileSync(path.join(ext, file), clock + fs.readFileSync(path.join(ext, file), 'utf8'));
}

const HOME = 'https://is.mendelu.cz/auth/';
const shadow = (sel) => `#isplus-root >> ${sel}`;

// Each scenario starts from the state the previous one left (the dashboard open, storage warm), except where it
// navigates itself. `run` does the interaction; the trace covers it plus `settle` ms of quiet afterwards.
const SCENARIOS = [
  { name: 'open-cold', settle: 4000, run: async (page) => (await clearStorage(page), page.goto(`${HOME}#rozvrh`)) },
  { name: 'open-warm', settle: 4000, run: (page) => page.goto(`${HOME}#rozvrh`) },
  { name: 'tab-zkousky', run: (page) => clickTab(page, 'Zkoušky') },
  { name: 'scroll-zkousky', run: scroll },
  { name: 'tab-predmety', run: (page) => clickTab(page, 'Předměty') },
  { name: 'scroll-predmety', run: scroll },
  { name: 'subject-detail', run: (page) => page.evaluate(() => (location.hash = 'predmety:610001')) },
  { name: 'tab-menza', run: (page) => clickTab(page, 'Menza') },
  { name: 'tab-mapa', settle: 3000, run: (page) => clickTab(page, 'Mapa') },
  { name: 'tab-rozvrh', run: (page) => clickTab(page, 'Rozvrh') },
  { name: 'scroll-rozvrh', run: scroll },
  {
    name: 'search-typing',
    run: async (page) => {
      await page.keyboard.press('Control+k');
      await page.waitForTimeout(500);
      await page.keyboard.type('horak', { delay: 80 });
    },
    after: async (page) => {
      await page.keyboard.press('Escape');
      await page.waitForTimeout(300);
    },
  },
  { name: 'classic-terminy', settle: 2500, run: (page) => page.goto('https://is.mendelu.cz/auth/student/terminy_seznam.pl?lang=cz') },
  { name: 'classic-eindex', settle: 2500, run: (page) => page.goto('https://is.mendelu.cz/auth/student/pruchod_studiem.pl?lang=cz') },
  { name: 'classic-long-list', settle: 2500, run: (page) => page.goto('https://is.mendelu.cz/auth/perf/long-list.pl') },
  // What the parser does to a long table, in fixed steps: `restyled` (elements whose style was recalculated) does not
  // depend on the machine's load. Ten batches of ten rows restyle ~3,300 elements when only the new rows are
  // restyled; a rule that makes every inserted row invalidate the whole table restyles it all again each time.
  {
    name: 'classic-append-rows',
    run: (page) =>
      page.evaluate(() => {
        const body = document.querySelector('#table_1 > tbody');
        const row = body.rows[1];
        for (let b = 0; b < 10; b++) {
          for (let i = 0; i < 10; i++) body.append(row.cloneNode(true));
          document.body.offsetTop;
        }
      }),
  },
];

async function clearStorage(page) {
  await page.goto('https://is.mendelu.cz/auth/perf/blank.pl');
  // chrome.storage is the extension's; the service worker clears it.
  const [sw] = page.context().serviceWorkers();
  await sw.evaluate(() => chrome.storage.local.clear());
}

async function clickTab(page, label) {
  await page.locator(shadow(`nav >> text="${label}"`)).first().click();
}

async function scroll(page) {
  await page.mouse.move(800, 500);
  for (let i = 0; i < 16; i++) {
    await page.mouse.wheel(0, i < 8 ? 400 : -400);
    await page.waitForTimeout(60);
  }
}

// A long exam list: the term table of test/exams/fixtures/terminy.html (IS's own markup, fake data) with its first row
// repeated 150 times, about what a student with a full semester of subjects sees on "Přihlašování na zkoušky".
function bigTable() {
  const html = fs.readFileSync('test/exams/fixtures/terminy.html', 'utf8');
  const row = /<tr class=" uis-hl-table lbn" >.*?<\/tr>/s.exec(html)[0];
  const at = html.indexOf(row);
  return html.slice(0, at) + row.repeat(150) + html.slice(at + row.length);
}

const ctx = await chromium.launchPersistentContext(path.join(tmp, 'profile'), {
  channel: 'chromium',
  headless: true,
  viewport: { width: Number(arg('--width', 1440)), height: Number(arg('--height', 900)) },
  locale: 'cs-CZ',
  timezoneId: 'Europe/Prague',
  colorScheme: 'light',
  args: [`--disable-extensions-except=${ext}`, `--load-extension=${ext}`, '--host-resolver-rules=MAP * ~NOTFOUND'],
});
const unanswered = [];
const errors = [];
const results = {};
try {
  await ctx.route('**/*', (route) => {
    const url = route.request().url();
    if (url.startsWith('chrome-extension://')) return route.continue();
    const u = new URL(url);
    let body;
    if (u.pathname === '/auth/perf/blank.pl') body = '<!DOCTYPE html><title>blank</title>';
    else if (u.pathname === '/auth/perf/long-list.pl') body = bigTable();
    else if (url.startsWith('https://is.mendelu.cz/')) body = u.pathname === '/auth/' ? demoHome() : isPage(url);
    else body = menzaPage(url);
    if (body !== undefined) return route.fulfill({ contentType: body.startsWith('{') ? 'application/json' : 'text/html; charset=utf-8', body });
    if (!url.startsWith('https://tile.openstreetmap.org/') && !url.endsWith('/icons.svg')) unanswered.push(url);
    return route.abort('blockedbyclient');
  });
  if (!ctx.serviceWorkers().length) await ctx.waitForEvent('serviceworker');
  const page = ctx.pages()[0] ?? (await ctx.newPage());
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && !m.text().startsWith('Failed to load resource') && errors.push(m.text()));
  const cdp = await ctx.newCDPSession(page);
  await cdp.send('Performance.enable');
  if (profileDir) {
    fs.mkdirSync(profileDir, { recursive: true });
    await cdp.send('Profiler.enable');
    await cdp.send('Profiler.setSamplingInterval', { interval: 200 });
  }
  await page.goto(`${HOME}#rozvrh`);
  await page.waitForTimeout(3000);

  for (let run = 0; run < RUNS; run++) {
    for (const s of SCENARIOS) {
      if (only && !s.name.startsWith(only)) continue;
      await cdp.send('Emulation.setCPUThrottlingRate', { rate: THROTTLE });
      const events = [];
      const onData = (e) => events.push(...e.value);
      cdp.on('Tracing.dataCollected', onData);
      await cdp.send('Tracing.start', { categories: '__metadata,toplevel,devtools.timeline,disabled-by-default-devtools.timeline,v8.execute', transferMode: 'ReportEvents' });
      if (profileDir && run === 0) await cdp.send('Profiler.start');
      const t0 = Date.now();
      await s.run(page);
      await page.waitForTimeout(s.settle ?? 1500);
      const wall = Date.now() - t0;
      if (profileDir && run === 0) {
        const { profile } = await cdp.send('Profiler.stop');
        fs.writeFileSync(path.join(profileDir, `${s.name}.cpuprofile`), JSON.stringify(profile));
      }
      const done = new Promise((resolve) => cdp.once('Tracing.tracingComplete', resolve));
      await cdp.send('Tracing.end');
      await done;
      cdp.off('Tracing.dataCollected', onData);
      const heapMB = Math.round((await metrics(cdp)).JSHeapUsedSize / 1e5) / 10;
      await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
      if (s.after) await s.after(page);
      if (traceDir && run === 0) fs.writeFileSync(path.join(traceDir, `${s.name}.json`), JSON.stringify({ traceEvents: events }));
      const r = { ...summarize(events), wallMs: wall, heapMB };
      (results[s.name] ??= []).push(r);
    }
  }
} finally {
  await ctx.close();
  fs.rmSync(tmp, { recursive: true, force: true });
}

// Median of each number over the runs.
const median = (xs) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)];
const table = Object.fromEntries(
  Object.entries(results).map(([name, runs]) => [name, Object.fromEntries(Object.keys(runs[0]).map((k) => [k, typeof runs[0][k] === 'number' ? median(runs.map((r) => r[k])) : runs[0][k]]))]),
);
const cols = ['longTasks', 'tbtMs', 'maxTaskMs', 'busyMs', 'scriptMs', 'styleMs', 'restyled', 'layoutMs', 'layoutCount', 'heapMB'];
console.log(['scenario'.padEnd(18), ...cols.map((c) => c.padStart(12))].join(''));
for (const [name, r] of Object.entries(table)) console.log([name.padEnd(18), ...cols.map((c) => String(r[c]).padStart(12))].join(''));
if (arg('--json')) fs.writeFileSync(arg('--json'), JSON.stringify(table, null, 2));
if (errors.length) console.error('page errors:', [...new Set(errors)]);
if (unanswered.length) {
  console.error('requests without a fixture (aborted):', [...new Set(unanswered)]);
  process.exitCode = 1;
}

async function metrics(cdp) {
  const { metrics } = await cdp.send('Performance.getMetrics');
  return Object.fromEntries(metrics.map((m) => [m.name, m.value]));
}

// Main-thread tasks of the busiest renderer (the IS tab's), from the trace.
function summarize(events) {
  const mainThreads = new Set(events.filter((e) => e.name === 'thread_name' && e.args.name === 'CrRendererMain').map((e) => `${e.pid}:${e.tid}`));
  const onMain = (e) => mainThreads.has(`${e.pid}:${e.tid}`) && e.ph === 'X' && e.dur;
  const busy = new Map();
  for (const e of events) if (onMain(e) && e.name === 'RunTask') busy.set(e.pid, (busy.get(e.pid) ?? 0) + e.dur);
  const pid = [...busy].sort((a, b) => b[1] - a[1])[0]?.[0];
  const mine = events.filter((e) => onMain(e) && e.pid === pid);
  const tasks = mine.filter((e) => e.name === 'RunTask').map((e) => e.dur / 1000);
  const sum = (name) => Math.round(mine.filter((e) => e.name === name).reduce((s, e) => s + e.dur, 0) / 1000);
  const long = tasks.filter((d) => d > 50);
  return {
    longTasks: long.length,
    tbtMs: Math.round(long.reduce((s, d) => s + d - 50, 0)),
    maxTaskMs: Math.round(Math.max(0, ...tasks)),
    busyMs: Math.round(tasks.reduce((s, d) => s + d, 0)),
    scriptMs: sum('FunctionCall') + sum('EvaluateScript'),
    styleMs: sum('UpdateLayoutTree'),
    restyled: mine.filter((e) => e.name === 'UpdateLayoutTree').reduce((s, e) => s + (e.args?.elementCount ?? 0), 0),
    layoutMs: sum('Layout'),
    layoutCount: mine.filter((e) => e.name === 'Layout').length,
  };
}
