// Renders every product icon from one mark, Mřížka: a week's 3 x 3 grid whose middle row and column form a
// plus, in MENDELU green on a near-black tile. The dashboard draws the same mark (BrandMark in
// src/app/icons.tsx). Run after changing the design: node scripts/icons.mjs
import { chromium } from 'playwright';
import fs from 'node:fs';

const TILE = '#1c1c1c'; // also @color/icon_bg, the Android adaptive icon's background layer
const ON = '#79be15'; // --accent-fill in src/app/app.css
const OFF = '#3a3d3f';

/** The mark in a 1024 box: 3 x 3 cells of 128 with gaps of 28, scaled by k around the centre. */
function cells(k, { mono = false } = {}) {
  const cell = 128 * k;
  const gap = 28 * k;
  const o = 512 - (3 * cell + 2 * gap) / 2;
  let out = '';
  for (let r = 0; r < 3; r++) {
    for (let c = 0; c < 3; c++) {
      const on = r === 1 || c === 1;
      // The monochrome (themed) icon is one colour, so it keeps only the plus.
      if (mono && !on) continue;
      out += `<rect x="${o + c * (cell + gap)}" y="${o + r * (cell + gap)}" width="${cell}" height="${cell}" rx="${30 * k}" fill="${mono ? '#000' : on ? ON : OFF}"/>`;
    }
  }
  return out;
}

const svg = (body) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024" width="100%" height="100%">${body}</svg>`;
// Extension icons: a rounded tile, the grid larger at small sizes so the plus still reads at 16 px.
const rounded = (k) => svg(`<rect width="1024" height="1024" rx="224" fill="${TILE}"/>${cells(k)}`);
// iOS and Play: full bleed with no transparency; iOS rounds the corners itself and rejects an alpha channel.
// Play's listing icon is the same opaque square but must be a 32-bit PNG (rgba).
const square = (k) => svg(`<rect width="1024" height="1024" fill="${TILE}"/>${cells(k)}`);

const ANDROID_RES = 'mobile/android/app/src/main/res/drawable-xxxhdpi';
const ICONS = [
  ...[16, 32, 48].map((size) => ({ path: `src/static/icon${size}.png`, size, body: rounded(1.7), alpha: true })),
  { path: 'src/static/icon128.png', size: 128, body: rounded(1.6), alpha: true },
  // The iOS asset catalog's AppIcon links to this file.
  { path: 'mobile/icons/ios-1024.png', size: 1024, body: square(1.3) },
  { path: 'mobile/icons/play-512.png', size: 512, body: square(1.3), rgba: true },
  // Android adaptive icon (108 dp at xxxhdpi = 432 px): the grid stays inside the 66 dp safe circle (k = 1),
  // the tile colour is the background layer.
  { path: 'mobile/icons/android-foreground-432.png', size: 432, body: svg(cells(1)), alpha: true },
  { path: `${ANDROID_RES}/ic_launcher_foreground.png`, size: 432, body: svg(cells(1)), alpha: true },
  { path: `${ANDROID_RES}/ic_launcher_monochrome.png`, size: 432, body: svg(cells(1, { mono: true })), alpha: true },
];

// Chromium writes an opaque screenshot without an alpha channel; its canvas encoder always writes RGBA.
const withAlpha = async (page, png) =>
  Buffer.from(
    await page.evaluate(async (b64) => {
      const img = new Image();
      img.src = `data:image/png;base64,${b64}`;
      await img.decode();
      const c = Object.assign(document.createElement('canvas'), { width: img.width, height: img.height });
      c.getContext('2d').drawImage(img, 0, 0);
      return c.toDataURL('image/png').split(',')[1];
    }, png.toString('base64')),
    'base64',
  );

const browser = await chromium.launch({ channel: 'chromium', headless: true });
try {
  const page = await browser.newPage({ deviceScaleFactor: 1 });
  for (const { path, size, body, alpha, rgba } of ICONS) {
    await page.setViewportSize({ width: size, height: size });
    await page.setContent(`<html><body style="margin:0;background:${alpha ? 'transparent' : TILE}"><div style="width:${size}px;height:${size}px">${body}</div></body></html>`);
    const png = await page.screenshot({ omitBackground: Boolean(alpha) });
    fs.writeFileSync(path, rgba ? await withAlpha(page, png) : png);
    console.log(path);
  }
} finally {
  await browser.close();
}
