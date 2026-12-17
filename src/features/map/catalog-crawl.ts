// Reads the whole room catalogue of the campus from IS, for scripts/campus-rooms.mjs, which runs this in a
// page on is.mendelu.cz and writes rooms.json. Not part of the extension: the map ships the generated file.
import { fetchIsDocument } from '../../lib/is';
import { fetchRoomIndex, mapLimit, roomHref } from './data';
import { parseRoom } from './parse';
import type { CatalogRoom } from './catalog';

// The same pace as the index: four pages at a time.
const PARALLEL = 4;

/**
 * Every room of the campus with its list facts and, from its detail page, its kind and description, and its
 * floor where the building's page lists rooms without floors.
 */
export async function crawlCatalog(signal: AbortSignal): Promise<CatalogRoom[]> {
  const index = await fetchRoomIndex(signal);
  const details = await mapLimit(index, PARALLEL, async (r) => parseRoom(await fetchIsDocument(roomHref(r.id), signal)));
  return index.map((r, i) => ({ ...r, floor: r.floor ?? details[i].floor, kind: details[i].kind, description: details[i].description }));
}
