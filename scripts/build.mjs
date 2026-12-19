// Builds the unpacked extension, or with --mobile the single isplus.js the mobile apps inject, or with --firefox the
// Firefox extension (dist-firefox/; its manifest is derived from src/static/manifest.json, see firefoxManifest).
// Usage: node scripts/build.mjs [--mobile|--firefox] [--outdir dir] [--watch]
import * as esbuild from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import { indoorStub } from './indoor-stub.mjs';
import zlib from 'node:zlib';

const argv = process.argv.slice(2);
const outIdx = argv.indexOf('--outdir');
const mobile = argv.includes('--mobile');
const firefox = argv.includes('--firefox');
if (mobile && firefox) throw new Error('--mobile and --firefox exclude each other');
const outdir = path.resolve(outIdx === -1 ? (mobile ? 'mobile/www' : firefox ? 'dist-firefox' : 'dist') : argv[outIdx + 1]);
const watch = argv.includes('--watch');

fs.rmSync(outdir, { recursive: true, force: true });
fs.mkdirSync(outdir, { recursive: true });

const common = {
  bundle: true,
  minify: true,
  target: firefox ? 'firefox140' : 'chrome120',
  jsx: 'automatic',
  jsxImportSource: 'preact',
  legalComments: 'none',
  logLevel: 'warning',
  // CSS imported from TS is inlined as text so it can go into a shadow root.
  loader: { '.css': 'text', '.svg': 'text' },
  define: { ISPLUS_MOBILE: String(mobile), ISPLUS_FIREFOX: String(firefox) },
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
      { entryPoints: { background: firefox ? 'src/firefox/background.ts' : 'src/background.ts' }, format: 'esm' },
      // Leaflet, imported by app.js only when the Mapa tab opens (web-accessible, see manifest.json).
      { entryPoints: { map: 'src/features/map/leaflet-map.ts' }, format: 'esm' },
      // The page that asks for the optional WebISKAM permission (src/static/webiskam.html, src/lib/webiskam-bg.ts).
      { entryPoints: { webiskam: 'src/webiskam-grant.ts' }, format: 'iife' },
      // Firefox: the page src/firefox/background.ts opens when the add-on lacks its host permissions.
      ...(firefox ? [{ entryPoints: { grant: 'src/firefox/grant.ts' }, format: 'iife' }] : []),
    ];

// Firefox has no extension service worker: the same module runs as an event page (background.scripts). The id is
// the add-on's identity on AMO and in every profile it is installed in: it must never change.
// 140 is the first Firefox that reads data_collection_permissions, which AMO requires of new add-ons; on Android
// that is 142, said in gecko_android so the linter does not warn that Android 140 would ignore the key.
function firefoxManifest(m) {
  const { minimum_chrome_version, background, ...rest } = m;
  return {
    ...rest,
    background: { scripts: [background.service_worker], type: background.type },
    browser_specific_settings: {
      gecko: { id: 'isplus@bohous04.github.io', strict_min_version: '140.0', data_collection_permissions: { required: ['none'] } },
      gecko_android: { strict_min_version: '142.0' },
    },
  };
}

if (!mobile) {
  fs.cpSync('src/static', outdir, { recursive: true });
  if (firefox) {
    const manifest = JSON.parse(fs.readFileSync('src/static/manifest.json', 'utf8'));
    fs.writeFileSync(path.join(outdir, 'manifest.json'), `${JSON.stringify(firefoxManifest(manifest), null, 2)}\n`);
    fs.copyFileSync('src/firefox/grant.html', path.join(outdir, 'grant.html'));
  }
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
