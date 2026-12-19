// The Leaflet map in headless Chromium: a selected building's outline must stay on its chip and its tiles
// however late the browser gets to animate. Tiles are not fetched (the test never touches the network).
import * as esbuild from 'esbuild';
import { readFileSync } from 'node:fs';
import { chromium, type Browser, type Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const ENTRY = `
import { createCampusMap, leafletCss } from './src/features/map/leaflet-map';
import { FOOTPRINTS } from './src/features/map/buildings';
import { decodePlan } from './src/features/map/indoor/plan';
window.make = () => {
  window.map?.destroy();
  document.body.innerHTML = '';
  const style = document.createElement('style');
  style.textContent = leafletCss;
  document.head.append(style);
  const el = document.createElement('div');
  el.style.cssText = 'width: 634px; height: 591px';
  document.body.append(el);
  return (window.map = createCampusMap(el, FOOTPRINTS, { onPick: () => {}, onIndoorPick: (f) => (window.picked = f) }));
};
window.decodePlan = decodePlan;
`;

let browser: Browser;
let page: Page;

beforeAll(async () => {
  const out = await esbuild.build({
    stdin: { contents: ENTRY, resolveDir: new URL('../..', import.meta.url).pathname, loader: 'ts' },
    bundle: true,
    write: false,
    format: 'iife',
    target: 'chrome120',
    loader: { '.css': 'text' },
    define: { ISPLUS_MOBILE: 'false' },
  });
  browser = await chromium.launch({ channel: 'chromium', headless: true });
  page = await browser.newPage();
  await page.route(/tile\.openstreetmap\.org/, (r) => r.abort());
  await page.setContent('<!doctype html><html><body style="margin:0"></body></html>');
  await page.addScriptTag({ content: out.outputFiles[0].text });
}, 60_000);

afterAll(async () => {
  await browser?.close();
});

/** Selects Q, optionally holding the main thread for `stallMs` first, and reports where it ended up. */
async function selectQ(stallMs: number) {
  return page.evaluate(async (stall) => {
    const w = window as any;
    w.make();
    w.map.select('Q', true);
    // A busy page (IS still loading) can hold the first animation frame past the whole animation.
    const until = performance.now() + stall;
    while (performance.now() < until);
    await new Promise((r) => setTimeout(r, 1500));
    const box = (sel: string) => document.querySelector(sel)!.getBoundingClientRect();
    const poly = box('.mp-b--on');
    const chip = box('.mp-label--on');
    return {
      // The chip sits on the outline's label point, which for Q is well inside its box.
      chipOnOutline: chip.x > poly.left && chip.x < poly.right && chip.y > poly.top && chip.y < poly.bottom,
      // The map moved to Q: its outline is centred in the 634x591 map.
      centred: Math.abs(poly.x + poly.width / 2 - 317) < 40 && Math.abs(poly.y + poly.height / 2 - 296) < 40,
      poly: [poly.x, poly.y, poly.width, poly.height].map(Math.round),
      chip: [chip.x, chip.y].map(Math.round),
    };
  }, stallMs);
}

describe('campus map', () => {
  it('moves to the selected building with its outline on its chip', async () => {
    const r = await selectQ(0);
    expect(r, JSON.stringify(r)).toMatchObject({ chipOnOutline: true, centred: true });
  });

  it('keeps the outline on its chip when the first animation frame comes after the whole animation', async () => {
    const r = await selectQ(800);
    expect(r, JSON.stringify(r)).toMatchObject({ chipOnOutline: true, centred: true });
  });
});

describe('indoor floor', () => {
  const raw = JSON.parse(readFileSync(new URL('../../src/features/map/indoor/data/A.json', import.meta.url), 'utf8'));

  it('draws the floor of the room, flies to the room and labels it on the room', async () => {
    const r = await page.evaluate(async (data) => {
      const w = window as any;
      const map = w.make();
      const plan = w.decodePlan(data);
      const room = plan.features.find((f: any) => f.code === 'A35');
      map.showIndoor({ plan, floor: room.floor, selected: room.id, fit: true });
      // Until the fly has ended (a loaded test machine can take far longer than its 0.6 s), then a frame more.
      for (let t = 0; t < 100 && map.leaflet.getZoom() !== 20; t++) await new Promise((res) => setTimeout(res, 100));
      await new Promise((res) => setTimeout(res, 300));
      const poly = document.querySelector('.ir--on')!.getBoundingClientRect();
      const label = document.querySelector('.ir-label--on')!.getBoundingClientRect();
      const otherFloors = plan.features.filter((f: any) => f.floor !== room.floor).length;
      return {
        zoom: map.leaflet.getZoom(),
        drawn: document.querySelectorAll('.ir').length,
        onFloor: plan.features.filter((f: any) => f.floor === room.floor).length,
        otherFloors,
        labelOnRoom: label.x > poly.left && label.x < poly.right && label.y > poly.top && label.y < poly.bottom,
        roomInView: poly.left > 0 && poly.right < 634 && poly.top > 0 && poly.bottom < 591,
        attribution: document.querySelector('.leaflet-control-attribution')!.textContent,
      };
    }, raw);
    expect(r.zoom).toBe(20);
    expect(r.drawn).toBe(r.onFloor);
    expect(r.otherFloors).toBeGreaterThan(0);
    expect(r).toMatchObject({ labelOnRoom: true, roomInView: true });
    // The My MENDELU permission asks for no credit, only that the plan does not look like theirs (docs/DATA-SOURCES.md).
    expect(r.attribution).not.toContain('MENDELU');
  });

  it('throws nothing when the map goes away in the middle of the zoom to a room', async () => {
    const errors = await page.evaluate(async (data) => {
      const w = window as any;
      const seen: string[] = [];
      const onError = (e: ErrorEvent) => seen.push(e.message);
      addEventListener('error', onError);
      const map = w.make();
      const plan = w.decodePlan(data);
      const room = plan.features.find((f: any) => f.code === 'A35');
      map.showIndoor({ plan, floor: room.floor, selected: room.id, fit: true });
      // The student leaves Mapa while the zoom animates; Leaflet's transition-end timer is still pending then.
      for (let t = 0; t < 100 && !map.leaflet._animatingZoom; t++) await new Promise((res) => setTimeout(res, 20));
      if (!map.leaflet._animatingZoom) seen.push('no zoom animation started');
      map.destroy();
      w.map = undefined;
      await new Promise((res) => setTimeout(res, 600));
      removeEventListener('error', onError);
      return seen;
    }, raw);
    expect(errors).toEqual([]);
  });

  it('reports a clicked room and removes the floor again', async () => {
    const r = await page.evaluate(async (data) => {
      const w = window as any;
      const map = w.make();
      const plan = w.decodePlan(data);
      const room = plan.features.find((f: any) => f.code === 'A35');
      map.showIndoor({ plan, floor: room.floor, selected: room.id });
      (document.querySelector('.ir--on') as SVGElement).dispatchEvent(new MouseEvent('click', { bubbles: true }));
      const picked = w.picked?.code;
      map.showIndoor(undefined);
      return { picked, left: document.querySelectorAll('.ir').length, attribution: document.querySelector('.leaflet-control-attribution')!.textContent };
    }, raw);
    expect(r.picked).toBe('A35');
    expect(r.left).toBe(0);
    expect(r.attribution).not.toContain('My MENDELU');
  });
});
