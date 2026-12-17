// Generates src/features/map/rooms.json: every room IS lists for the Brno – Černá Pole campus
// (/auth/mistnosti/index.pl?areal=1), with its building, floor, capacity, passport number, department,
// kind and description. Runs the map's own parsers (src/features/map/catalog-crawl.ts) in a headless,
// isolated Chromium page on is.mendelu.cz, with the IS session from ~/mendelu-cookies.txt (never printed).
// Read-only: scripts/is-guard.mjs aborts every non-GET and every mutating IS request, and paces the rest.
// Usage: node scripts/campus-rooms.mjs
import * as esbuild from 'esbuild';
import { chromium } from 'playwright';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { guardIs } from './is-guard.mjs';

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

/** IS's floor names in building order: "2. suterén", "1. suterén", "přízemí", "2. podlaží", …, then any other name, then none. */
function floorRank(floor) {
  if (!floor) return 1000;
  const below = /^(\d+)\. suterén$/i.exec(floor);
  if (below) return -Number(below[1]);
  if (/^přízemí$/i.test(floor)) return 0;
  const above = /^(\d+)\. (podlaží|patro)$/i.exec(floor);
  return above ? Number(above[1]) : 999;
}

const browser = await chromium.launch({ channel: 'chromium', headless: true });
let blocked = [];
try {
  const ctx = await browser.newContext({ locale: 'cs-CZ' });
  // ~300 pages: a short pause before each keeps the crawl gentle on IS (about 4 pages per second at most).
  blocked = await guardIs(ctx, { delayMs: 150 });
  // Nothing but IS: the crawl must not reach anywhere else.
  await ctx.route((url) => url.origin !== 'https://is.mendelu.cz', (route) => route.abort('blockedbyclient'));
  await ctx.addCookies(cookies);
  const page = await ctx.newPage();
  await page.goto(START, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.addScriptTag({ content: bundle.outputFiles[0].text });
  const rooms = await page.evaluate(() => globalThis.Crawl.crawlCatalog(new AbortController().signal));
  // A blocked request also fails the in-page fetch, so the evaluate above throws first; the finally below
  // still names what was blocked.
  if (blocked.length) throw new Error('blocked requests during the crawl');
  if (rooms.length < 100) throw new Error(`only ${rooms.length} rooms: IS answered something else than the catalogue`);
  // Absent fields stay out of the file (JSON has no undefined); a room's key order is fixed for clean diffs.
  const KEYS = ['id', 'code', 'buildingId', 'building', 'floor', 'capacity', 'number', 'department', 'kind', 'description'];
  // Sorted by building, floor and code, so the file only changes when IS's rooms do, not when IS lists them in another order.
  rooms.sort((a, b) => a.building.localeCompare(b.building, 'cs') || floorRank(a.floor) - floorRank(b.floor) || a.code.localeCompare(b.code, 'cs', { numeric: true }));
  const out = {
    source: START,
    // The Prague date, as students read it.
    generated: new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Prague' }).format(new Date()),
    campus: 'Brno - Černá Pole (IS areál 1)',
    rooms: rooms.map((r) => Object.fromEntries(KEYS.filter((k) => r[k] !== undefined && r[k] !== null).map((k) => [k, r[k]]))),
  };
  fs.writeFileSync(OUT, `${JSON.stringify(out, null, 1)}\n`);
  const withFloor = rooms.filter((r) => r.floor).length;
  console.log(`${OUT}: ${rooms.length} rooms in ${new Set(rooms.map((r) => r.building)).size} buildings, ${withFloor} with a floor`);
} finally {
  if (blocked.length) console.error(`blocked: ${blocked.join(', ')}`);
  await browser.close();
}
