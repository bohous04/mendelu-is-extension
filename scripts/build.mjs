// Builds the unpacked extension, or with --mobile the single isplus.js the mobile apps inject.
// Usage: node scripts/build.mjs [--mobile] [--outdir dir] [--watch]
import * as esbuild from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import { indoorStub } from './indoor-stub.mjs';
import zlib from 'node:zlib';

const argv = process.argv.slice(2);
const outIdx = argv.indexOf('--outdir');
const mobile = argv.includes('--mobile');
const outdir = path.resolve(outIdx === -1 ? (mobile ? 'mobile/www' : 'dist') : argv[outIdx + 1]);
const watch = argv.includes('--watch');

fs.rmSync(outdir, { recursive: true, force: true });
fs.mkdirSync(outdir, { recursive: true });

const common = {
  bundle: true,
  minify: true,
  target: 'chrome120',
  jsx: 'automatic',
  jsxImportSource: 'preact',
  legalComments: 'none',
  logLevel: 'warning',
  // CSS imported from TS is inlined as text so it can go into a shadow root.
  loader: { '.css': 'text', '.svg': 'text' },
  define: { ISPLUS_MOBILE: String(mobile) },
};

// The indoor plans (src/features/map/indoor/plan.ts): the extension fetches them as files of its own, one per
// building; the app's single isplus.js carries them gzipped as base64 text (~150 KB for ~520 KB of JSON).
const INDOOR = 'src/features/map/indoor/data';
const indoorGzip = {
  name: 'indoor-gzip',
  setup(b) {
    b.onLoad({ filter: /[\\/]indoor[\\/]data[\\/][A-Z]+\.json$/ }, (a) => ({
      contents: `export default ${JSON.stringify(zlib.gzipSync(fs.readFileSync(a.path), { level: 9 }).toString('base64'))}`,
      loader: 'js',
    }));
  },
};

const builds = mobile
  ? // One classic script with everything, Leaflet included: an app WebView has no extension files to import.
    // Safari 16.4 is the oldest WebView the iOS app supports (iOS 16.4+); Android's WebView is evergreen Chromium.
    [{ entryPoints: { isplus: 'src/mobile/entry.ts' }, format: 'iife', target: ['chrome120', 'safari16.4'], plugins: [indoorGzip] }]
  : [
      // Content scripts must be classic scripts, hence IIFE.
      { entryPoints: { app: 'src/content/app.tsx' }, format: 'iife', plugins: [indoorStub] },
      { entryPoints: { restyle: 'src/content/restyle.ts' }, format: 'iife' },
      // The IS search on classic IS pages (button in IS's header, Ctrl/Cmd+K); small, it runs on every IS page.
      { entryPoints: { search: 'src/content/search.ts' }, format: 'iife' },
      // Its sheet, imported by search.js the first time the search opens (web-accessible, see manifest.json).
      { entryPoints: { 'search-sheet': 'src/app/search-sheet.tsx' }, format: 'esm' },
      { entryPoints: { background: 'src/background.ts' }, format: 'esm' },
      // Leaflet, imported by app.js only when the Mapa tab opens (web-accessible, see manifest.json).
      { entryPoints: { map: 'src/features/map/leaflet-map.ts' }, format: 'esm' },
    ];

if (!mobile) {
  fs.cpSync('src/static', outdir, { recursive: true });
  fs.mkdirSync(path.join(outdir, 'indoor'));
  for (const f of fs.readdirSync(INDOOR).filter((f) => /^[A-Z]+\.json$/.test(f))) fs.copyFileSync(path.join(INDOOR, f), path.join(outdir, 'indoor', f));
}
const ctxs = await Promise.all(builds.map((b) => esbuild.context({ ...common, ...b, outdir })));
// The restyle stylesheet is injected declaratively (manifest css) to apply before first paint.
if (!mobile) await esbuild.build({ ...common, loader: {}, entryPoints: { restyle: 'src/content/restyle.css' }, outdir, bundle: true });

if (watch) {
  await Promise.all(ctxs.map((c) => c.watch()));
  console.log(`watching -> ${outdir}`);
} else {
  await Promise.all(ctxs.map((c) => c.rebuild()));
  await Promise.all(ctxs.map((c) => c.dispose()));
  const size = fs
    .readdirSync(outdir, { recursive: true })
    .map((f) => path.join(outdir, f))
    .filter((f) => fs.statSync(f).isFile())
    .reduce((s, f) => s + fs.statSync(f).size, 0);
  console.log(`built -> ${outdir} (${(size / 1024).toFixed(1)} KiB)`);
}
