// The campus's room catalogue as IS listed it when scripts/campus-rooms.mjs last ran (rooms.json): every
// room with its building, floor, capacity, passport number, department, kind and description, so the
// search answers at once instead of after ~60 IS pages. It ships inside the map chunk (leaflet-map.ts
// re-exports it), so it loads only with the Mapa tab. A room's live detail (equipment, a changed
// description) still comes from IS when its card opens.
import data from './rooms.json';
import type { IndexedRoom } from './data';

export type CatalogRoom = IndexedRoom & { kind: string | undefined; description: string | undefined };

type Raw = { id: string; code: string; buildingId: string; building: string } & Partial<Record<'floor' | 'number' | 'department' | 'kind' | 'description', string>> & {
    capacity?: number;
  };

/** When IS was read, as YYYY-MM-DD. */
export const CATALOG_DATE: string = data.generated;

export const CATALOG: CatalogRoom[] = (data.rooms as Raw[]).map((r) => ({
  id: r.id,
  code: r.code,
  buildingId: r.buildingId,
  building: r.building,
  floor: r.floor,
  capacity: r.capacity,
  number: r.number,
  department: r.department,
  kind: r.kind,
  description: r.description,
}));
