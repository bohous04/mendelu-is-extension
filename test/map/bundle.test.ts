// The room catalogue (rooms.json, ~100 KB) must ship only in the map chunk, which loads with the Mapa tab, and the
// indoor plans (~510 KB) only as the extension's own files, not in app.js, which every IS home page loads.
import { describe, expect, it } from 'vitest';
import * as esbuild from 'esbuild';
import { indoorStub } from '../../scripts/indoor-stub.mjs';

const build = async (entry: string, plugins: esbuild.Plugin[] = []) =>
  (
    await esbuild.build({
      entryPoints: [new URL(`../../${entry}`, import.meta.url).pathname],
      bundle: true,
      write: false,
      format: 'esm',
      target: 'chrome120',
      jsx: 'automatic',
      jsxImportSource: 'preact',
      loader: { '.css': 'text', '.svg': 'text' },
      define: { ISPLUS_MOBILE: 'false' },
      plugins,
    })
  ).outputFiles[0].text;

// A passport number that exists only in rooms.json (ASCII: esbuild escapes other characters).
const MARKER = 'N1017';

describe('room catalogue placement', () => {
  it('is in map.js and not in app.js', async () => {
    expect(await build('src/features/map/leaflet-map.ts')).toContain(MARKER);
    expect(await build('src/content/app.tsx')).not.toContain(MARKER);
  }, 60_000);
});

// Building A's plan origin (src/features/map/indoor/data/A.json).
const PLAN = '16.616102';

describe('indoor plan placement', () => {
  it('is not in app.js as build.mjs builds it', async () => {
    expect(await build('src/content/app.tsx', [indoorStub])).not.toContain(PLAN);
  }, 60_000);
});
