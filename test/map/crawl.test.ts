// crawlCatalog (what scripts/campus-rooms.mjs runs on is.mendelu.cz), in headless Chromium against the synthetic
// IS fixtures: every request to IS is answered from a fixture, nothing reaches the network.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import * as esbuild from 'esbuild';
import { chromium, type Browser, type Page } from 'playwright';
import buildingFloors from './fixtures/building-floors.html?raw';
import buildingRooms from './fixtures/building-rooms.html?raw';
import campus from './fixtures/campus.html?raw';
import floor from './fixtures/floor.html?raw';
import floorEmpty from './fixtures/floor-empty.html?raw';
import room from './fixtures/room.html?raw';
import roomOther from './fixtures/room-other.html?raw';

let browser: Browser;
let page: Page;
const requested: string[] = [];

/** The fixture IS would answer `url` with: campus.html lists A (901, split by floor), D_old (917, rooms on its page) and F10 (970, none). */
function answer(url: string): string {
  const id = /zobrazit_mistnost=(\d+)/.exec(url)?.[1];
  // Two rooms whose detail has no floor or kind: one listed without a floor (stays without), one with (keeps the list's).
  if (id) return id === '9202' || id === '9103' ? roomOther : room;
  if (/podlazi=0\b/.test(url)) return floor;
  if (/podlazi=/.test(url)) return floorEmpty;
  if (/budova=901\b/.test(url)) return buildingFloors;
  if (/budova=917\b/.test(url)) return buildingRooms;
  if (/budova=970\b/.test(url)) return floorEmpty;
  if (/areal=1\b/.test(url)) return campus;
  return '<html><body></body></html>';
}

beforeAll(async () => {
  const out = await esbuild.build({
    entryPoints: [new URL('../../src/features/map/catalog-crawl.ts', import.meta.url).pathname],
    bundle: true,
    write: false,
    format: 'iife',
    globalName: 'Crawl',
    target: 'chrome120',
    loader: { '.css': 'text', '.svg': 'text' },
    define: { ISPLUS_MOBILE: 'false' },
  });
  browser = await chromium.launch({ channel: 'chromium', headless: true });
  page = await browser.newPage();
  await page.route('**/*', (route) => {
    const url = route.request().url();
    if (!url.startsWith('https://is.mendelu.cz/')) return route.abort();
    requested.push(`${route.request().method()} ${url}`);
    return route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: answer(url) });
  });
  await page.goto('https://is.mendelu.cz/');
  await page.addScriptTag({ content: out.outputFiles[0].text });
}, 60_000);

afterAll(async () => {
  await browser?.close();
});

describe('crawlCatalog', () => {
  it('lists every room with its building, the floor from its detail when the list has none, and kind and description', async () => {
    requested.length = 0;
    const rooms = await page.evaluate(() => (globalThis as any).Crawl.crawlCatalog(new AbortController().signal));
    expect(rooms.map((r: any) => [r.id, r.code, r.building, r.buildingId, r.floor, r.kind])).toEqual([
      // D_old lists its rooms on the building page, without floors: the detail fills one in where it has it.
      ['9201', 'D01', 'D_old', '917', 'přízemí', 'Posluchárna velká'],
      ['9202', 'D02', 'D_old', '917', undefined, undefined],
      // A is split by floor: the list's floor stays.
      ['9101', 'A01', 'A', '901', 'přízemí', 'Posluchárna velká'],
      ['9102', 'Studovna Testů', 'A', '901', 'přízemí', 'Posluchárna velká'],
      ['9103', 'A03', 'A', '901', 'přízemí', undefined],
    ]);
    expect(rooms[0]).toMatchObject({ capacity: 18, description: 'Velká posluchárna pro testy' });
    // Read-only: only GETs, one detail page per room.
    expect(requested.every((r) => r.startsWith('GET '))).toBe(true);
    expect(requested.filter((r) => r.includes('zobrazit_mistnost=')).length).toBe(5);
  });
});
