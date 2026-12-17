// The room catalogue (rooms.json, ~100 KB) must ship only in the map chunk, which loads with the Mapa tab, not in
// app.js, which every IS home page loads.
import { describe, expect, it } from 'vitest';
import * as esbuild from 'esbuild';

const build = async (entry: string) =>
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
