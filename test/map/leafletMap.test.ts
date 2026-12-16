// The Leaflet map in headless Chromium: a selected building's outline must stay on its chip and its tiles
// however late the browser gets to animate. Tiles are not fetched (the test never touches the network).
import * as esbuild from 'esbuild';
import { chromium, type Browser, type Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const ENTRY = `
import { createCampusMap, leafletCss } from './src/features/map/leaflet-map';
import { FOOTPRINTS } from './src/features/map/buildings';
window.make = () => {
  window.map?.destroy();
  document.body.innerHTML = '';
  const style = document.createElement('style');
  style.textContent = leafletCss;
  document.head.append(style);
  const el = document.createElement('div');
  el.style.cssText = 'width: 634px; height: 591px';
  document.body.append(el);
  return (window.map = createCampusMap(el, FOOTPRINTS, () => {}));
};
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
