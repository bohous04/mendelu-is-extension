// Builds the unpacked extension. Usage: node scripts/build.mjs [--outdir dist] [--watch]
import * as esbuild from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';

const argv = process.argv.slice(2);
const outIdx = argv.indexOf('--outdir');
const outdir = path.resolve(outIdx === -1 ? 'dist' : argv[outIdx + 1]);
const watch = argv.includes('--watch');

fs.rmSync(outdir, { recursive: true, force: true });
fs.mkdirSync(outdir, { recursive: true });
fs.cpSync('src/static', outdir, { recursive: true });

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
};

const builds = [
  // Content scripts must be classic scripts, hence IIFE.
  { entryPoints: { app: 'src/content/app.tsx' }, format: 'iife' },
  { entryPoints: { restyle: 'src/content/restyle.ts' }, format: 'iife' },
  { entryPoints: { background: 'src/background.ts' }, format: 'esm' },
  // Leaflet, imported by app.js only when the Mapa tab opens (web-accessible, see manifest.json).
  { entryPoints: { map: 'src/features/map/leaflet-map.ts' }, format: 'esm' },
];

const ctxs = await Promise.all(builds.map((b) => esbuild.context({ ...common, ...b, outdir })));
// The restyle stylesheet is injected declaratively (manifest css) to apply before first paint.
await esbuild.build({ ...common, loader: {}, entryPoints: { restyle: 'src/content/restyle.css' }, outdir, bundle: true });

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
