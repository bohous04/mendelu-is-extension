// The map chunk (map.js: Leaflet and the room catalogue), loaded once, when the Mapa tab first needs it.
import { useEffect, useState } from 'preact/hooks';
import type { CatalogRoom } from './catalog';

export type Chunk = typeof import('./leaflet-map');
let chunk: Promise<Chunk> | undefined;
// map.js is a web-accessible file of the extension (see build.mjs and manifest.json). The mobile app has no
// extension files: its isplus.js carries Leaflet inline (the dead branch is dropped from the other build).
export const loadChunk = () =>
  (chunk ??= (typeof ISPLUS_MOBILE !== 'undefined' && ISPLUS_MOBILE ? import('./leaflet-map') : import(chrome.runtime.getURL('map.js'))) as Promise<Chunk>);

export type Catalog = { rooms?: CatalogRoom[]; date?: string; error?: Error };

/** The room catalogue, which ships in the map chunk with Leaflet, so it loads only with this tab. */
export function useCatalog(): Catalog {
  const [state, setState] = useState<Catalog>({});
  useEffect(() => {
    let alive = true;
    loadChunk().then(
      (m) => alive && setState({ rooms: m.CATALOG, date: m.CATALOG_DATE }),
      (e: unknown) => {
        console.error('IS+: seznam místností se nepodařilo načíst', e);
        if (alive) setState({ error: e instanceof Error ? e : new Error(String(e)) });
      },
    );
    return () => {
      alive = false;
    };
  }, []);
  return state;
}
