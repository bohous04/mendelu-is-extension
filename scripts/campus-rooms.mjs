// Generates src/features/map/rooms.json: every room IS lists for the Brno – Černá Pole campus
// (/auth/mistnosti/index.pl?areal=1), with its building, floor, capacity, passport number, department,
// kind and description. Runs the map's own parsers (src/features/map/catalog-crawl.ts) in a headless,
// isolated Chromium page on is.mendelu.cz, with the IS session from ~/mendelu-cookies.txt (never printed).
// Read-only: the same guard as scripts/shot.mjs aborts every non-GET and every mutating IS request.
// Usage: node scripts/campus-rooms.mjs
import * as esbuild from 'esbuild';
import { chromium } from 'playwright';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const OUT = 'src/features/map/rooms.json';
const START = 'https://is.mendelu.cz/auth/mistnosti/index.pl?areal=1;lang=cz';

const bundle = await esbuild.build({
  entryPoints: ['src/features/map/catalog-crawl.ts'],
  bundle: true,
  write: false,
  format: 'iife',
  globalName: 'Crawl',
  target: 'chrome120',
  loader: { '.css': 'text', '.svg': 'text' },
  define: { ISPLUS_MOBILE: 'false' },
});

const cookies = fs
  .readFileSync(path.join(os.homedir(), 'mendelu-cookies.txt'), 'utf8')
  .split('\n')
  .filter((l) => l.trim() && !l.startsWith('#'))
  .map((l) => {
    const [domain, , cpath, secure, , name, value] = l.split('\t');
    return { name, value, domain, path: cpath, secure: secure === 'TRUE', httpOnly: true, sameSite: 'Lax' };
  });

const MUTATING = /(prihlasit_ihned|odhlasit_ihned|aktivace|email_on|logout|_odeslat|terminy_prihlaseni\.pl|odevzdavarny_odevzdani\.pl|registrace\.pl|oblibeny_predmet_conf\.pl|zadani_zadosti\.pl|oznacit_|oznacene)/i;
const browser = await chromium.launch({ channel: 'chromium', headless: true });
try {
  const ctx = await browser.newContext({ locale: 'cs-CZ' });
  const blocked = [];
  await ctx.route(/^https:\/\/is\.mendelu\.cz\//, (route) => {
    const req = route.request();
    if (req.method() !== 'GET' || MUTATING.test(req.url())) {
      blocked.push(`${req.method()} ${req.url().replace(/[?;].*/, '')}`);
      return route.abort('blockedbyclient');
    }
    return route.continue();
  });
  // Nothing but IS: the crawl must not reach anywhere else.
  await ctx.route((url) => url.origin !== 'https://is.mendelu.cz', (route) => route.abort('blockedbyclient'));
  await ctx.addCookies(cookies);
  const page = await ctx.newPage();
  await page.goto(START, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.addScriptTag({ content: bundle.outputFiles[0].text });
  const rooms = await page.evaluate(() => globalThis.Crawl.crawlCatalog(new AbortController().signal));
  if (blocked.length) throw new Error(`blocked requests during the crawl: ${blocked.join(', ')}`);
  if (rooms.length < 100) throw new Error(`only ${rooms.length} rooms: IS answered something else than the catalogue`);
  // Absent fields stay out of the file (JSON has no undefined); a room's key order is fixed for clean diffs.
  const KEYS = ['id', 'code', 'buildingId', 'building', 'floor', 'capacity', 'number', 'department', 'kind', 'description'];
  const out = {
    source: START,
    generated: new Date().toISOString().slice(0, 10),
    campus: 'Brno - Černá Pole (IS areál 1)',
    rooms: rooms.map((r) => Object.fromEntries(KEYS.filter((k) => r[k] !== undefined && r[k] !== null).map((k) => [k, r[k]]))),
  };
  fs.writeFileSync(OUT, `${JSON.stringify(out, null, 1)}\n`);
  const withFloor = rooms.filter((r) => r.floor).length;
  console.log(`${OUT}: ${rooms.length} rooms in ${new Set(rooms.map((r) => r.building)).size} buildings, ${withFloor} with a floor`);
} finally {
  await browser.close();
}
