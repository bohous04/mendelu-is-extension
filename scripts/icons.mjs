// Renders the extension icons (src/static/icon<size>.png) from the same mark as the dashboard brand
// (green rounded square with "IS"). Run after changing the design: node scripts/icons.mjs
import { chromium } from 'playwright';
import fs from 'node:fs';

const SIZES = [16, 32, 48, 128];
const FILL = '#79be15'; // --accent-fill in src/app/app.css
const INK = '#0f1a06';

// Small sizes get a tighter corner and a relatively larger, heavier "IS" so it stays legible,
// and drop the "+" which would only blur at 16-32 px.
function mark(size) {
  const small = size <= 32;
  const radius = Math.round(size * (small ? 0.22 : 0.26));
  const font = size * (small ? 0.74 : 0.5);
  const plus = small
    ? ''
    : `<span style="position:absolute;right:${size * 0.12}px;top:${size * 0.06}px;font-size:${size * 0.3}px;font-weight:800;line-height:1">+</span>`;
  return `<div style="position:relative;width:${size}px;height:${size}px;border-radius:${radius}px;background:${FILL};color:${INK};
    display:grid;place-items:center;font:800 ${font}px/1 system-ui,-apple-system,'Segoe UI',sans-serif;letter-spacing:${small ? -0.02 : 0}em">
    <span style="transform:translate(${small ? 0 : -size * 0.04}px,${small ? size * 0.02 : size * 0.03}px)">IS</span>${plus}</div>`;
}

// The mobile apps get the same mark full-bleed, with no corner and no transparency: iOS rounds the
// corners itself and rejects an alpha channel; Android masks its adaptive icon to the launcher's shape
// and keeps the mark inside the 66% safe zone of the 108 dp foreground.
function appIcon(size, scale) {
  return `<div style="width:${size}px;height:${size}px;background:${FILL};display:grid;place-items:center">
    <div style="transform:scale(${scale})">${mark(size).replace(/border-radius:[^;]+;/, '').replace(`background:${FILL};`, '')}</div></div>`;
}
// Google Play's listing icon is the same full square (Play masks it), but must be a 32-bit PNG.
const APP_ICONS = [
  { path: 'mobile/icons/ios-1024.png', size: 1024, scale: 1 },
  { path: 'mobile/icons/android-foreground-432.png', size: 432, scale: 0.62 },
  { path: 'mobile/icons/play-512.png', size: 512, scale: 1, alpha: true },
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
  for (const size of SIZES) {
    await page.setViewportSize({ width: size, height: size });
    await page.setContent(`<html><body style="margin:0;background:transparent">${mark(size)}</body></html>`);
    await page.screenshot({ path: `src/static/icon${size}.png`, omitBackground: true });
    console.log(`src/static/icon${size}.png`);
  }
  for (const { path, size, scale, alpha } of APP_ICONS) {
    await page.setViewportSize({ width: size, height: size });
    await page.setContent(`<html><body style="margin:0">${appIcon(size, scale)}</body></html>`);
    const png = await page.screenshot();
    fs.writeFileSync(path, alpha ? await withAlpha(page, png) : png);
    console.log(path);
  }
} finally {
  await browser.close();
}
