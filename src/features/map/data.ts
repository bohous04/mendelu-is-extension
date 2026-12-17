// Room catalogue fetchers. The catalogue is public (the same for every student), so it is cached under
// plain "mapa:" keys, not personalKey, and kept long: buildings and rooms change a few times a year.
import { useCached, useQuery, type Query } from '../../lib/cache';
import { fetchIsDocument } from '../../lib/is';
import { parseBuilding, parseCampus, parseRoom, parseRoomList, type Campus, type RoomRow } from './parse';

/** Brno – Černá Pole, the campus the footprints cover. */
export const CAMPUS_ID = '1';
const PAGE = '/auth/mistnosti/index.pl';
const DAY = 24 * 60 * 60_000;
const MAX_AGE = { campus: 14 * DAY, details: 30 * DAY };

/** buildingId: IS's id of the building; building: its code ("Q", "D_old"). */
export type IndexedRoom = RoomRow & { buildingId: string; building: string };

/** fn over items, `limit` at a time; after the first failure no further item starts. */
export async function mapLimit<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  let failed = false;
  const worker = async () => {
    while (next < items.length && !failed) {
      const i = next++;
      try {
        out[i] = await fn(items[i]);
      } catch (e) {
        failed = true;
        throw e;
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return out;
}

// IS answers these in ~0.25 s; four at a time load the whole campus (about 50 pages) in a few seconds.
const PARALLEL = 4;

const fetchCampus = async (signal: AbortSignal): Promise<Campus> => parseCampus(await fetchIsDocument(`${PAGE}?areal=${CAMPUS_ID};lang=cz`, signal));

/** Every room of the campus: one page per building, plus one per floor for buildings IS splits by floor (for the catalogue crawl). */
export async function fetchRoomIndex(signal: AbortSignal): Promise<IndexedRoom[]> {
  const { buildings } = await fetchCampus(signal);
  const lists = await mapLimit(buildings, PARALLEL, async (b) => ({
    building: b,
    list: parseRoomList(await fetchIsDocument(`${PAGE}?areal=${CAMPUS_ID};budova=${b.id};lang=cz`, signal)),
  }));
  const floorPages = lists.flatMap(({ building, list }) => list.floors.map((f) => ({ building, floor: f })));
  const floors = await mapLimit(floorPages, PARALLEL, async ({ building, floor }) => ({
    building,
    rooms: parseRoomList(
      await fetchIsDocument(`${PAGE}?areal=${CAMPUS_ID};budova=${building.id};podlazi=${encodeURIComponent(floor.key)};lang=cz`, signal),
    ).rooms,
  }));
  return [...lists.map(({ building, list }) => ({ building, rooms: list.rooms })), ...floors].flatMap(({ building, rooms }) =>
    rooms.map((r) => ({ ...r, buildingId: building.id, building: building.code })),
  );
}

/** The campus's buildings (one page), so the map and a room deep link need not wait for the room index. */
export const campusQuery: Query<Campus> = { key: `mapa:campus:v2:${CAMPUS_ID}`, fetch: fetchCampus, fresh: MAX_AGE.campus };
export const useCampus = () => useQuery(campusQuery);

export const useBuildingInfo = (buildingId: string) =>
  useCached(
    `mapa:building:v1:${buildingId}`,
    async (signal) => parseBuilding(await fetchIsDocument(`${PAGE}?areal=${CAMPUS_ID};budovapodrobne=1;klic=${buildingId};lang=cz`, signal)),
    MAX_AGE.details,
  );

export const useRoomInfo = (roomId: string) =>
  useCached(`mapa:room:v1:${roomId}`, async (signal) => parseRoom(await fetchIsDocument(`${PAGE}?zobrazit_mistnost=${roomId};lang=cz`, signal)), MAX_AGE.details);

export const roomHref = (roomId: string) => `https://is.mendelu.cz${PAGE}?zobrazit_mistnost=${roomId};lang=cz`;
/** The campus's room catalogue in IS, for rooms added since rooms.json was generated. */
export const CATALOG_HREF = `https://is.mendelu.cz${PAGE}?areal=${CAMPUS_ID};lang=cz`;
export const buildingHref = (buildingId: string) => `https://is.mendelu.cz${PAGE}?areal=${CAMPUS_ID};budovapodrobne=1;klic=${buildingId};lang=cz`;
