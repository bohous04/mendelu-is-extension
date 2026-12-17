// The campus's room catalogue as IS listed it when scripts/campus-rooms.mjs last ran (rooms.json): every
// room with its building, floor, capacity, passport number, department, kind and description, so the
// search answers at once instead of after ~60 IS pages. It ships inside the map chunk (leaflet-map.ts
// re-exports it), so it loads only with the Mapa tab. A room's live detail (equipment, a changed
// description) still comes from IS when its card opens.
import data from './rooms.json';
import type { IndexedRoom } from './data';

export type CatalogRoom = IndexedRoom & { kind: string | undefined; description: string | undefined };

/** When IS was read, as YYYY-MM-DD. */
export const CATALOG_DATE: string = data.generated;

// The generator writes exactly these fields (absent ones left out); catalog.test.ts checks the file's shape.
export const CATALOG = data.rooms as CatalogRoom[];
