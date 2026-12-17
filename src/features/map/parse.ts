// Parsers for the public room catalogue (/auth/mistnosti/index.pl): a campus's buildings, a building's
// floors and rooms, building and room details. Pure functions of a Document, run in tests in Chromium.
import { IsPageError } from '../../lib/is';
import { cellLines, isPath, norm, param, readTable, type IsTable } from '../../lib/html';

const PAGE = '/auth/mistnosti/index.pl';

export type CampusBuilding = { id: string; code: string; name: string; roomCount: number | undefined };
export type Campus = { name: string; buildings: CampusBuilding[] };

/** A building's page lists either its floors (bigger buildings) or its rooms directly. */
export type FloorLink = { key: string; name: string };
/** number: the room's passport number ("N1037"); department: who runs it ("Ústav informatiky (ÚI)"). */
export type RoomRow = {
  id: string;
  code: string;
  capacity: number | undefined;
  floor: string | undefined;
  number: string | undefined;
  department: string | undefined;
};

export type BuildingInfo = { code: string; name: string; address: string | undefined; description: string | undefined; photo: string | undefined };

export type Equipment = { label: string; value: string };
export type RoomInfo = {
  code: string;
  kind: string | undefined;
  capacity: number | undefined;
  campus: { id: string; name: string } | undefined;
  building: { id: string; name: string } | undefined;
  floor: string | undefined;
  description: string | undefined;
  equipment: Equipment[];
};

const tables = (doc: Document) => [...doc.querySelectorAll('main table')].map((t) => readTable(t as HTMLTableElement)).filter((t): t is IsTable => !!t);

/** The label/value table above every catalogue table ("Areál: Brno - Černá Pole", "Podlaží: přízemí"). */
function infoRows(doc: Document): Map<string, string> {
  const out = new Map<string, string>();
  for (const t of doc.querySelectorAll('main table')) {
    if (t.querySelector('th')) continue;
    for (const r of (t as HTMLTableElement).rows) if (r.cells.length === 2) out.set(norm(r.cells[0].textContent).replace(/:$/, ''), norm(r.cells[1].textContent));
  }
  return out;
}

const int = (s: string) => (/^\d+$/.test(s) ? Number(s) : undefined);
// IS writes "nezadána" / "nezadán" (in italics) for a field nobody filled in.
const filled = (s: string | undefined) => (s && !/^nezadán[aoy]?$/.test(s) ? s : undefined);
function textParam(href: string | null | undefined, name: string): string | undefined {
  const raw = new RegExp(`[?;&]${name}=([^;&#]+)`).exec(href ?? '')?.[1];
  return raw === undefined ? undefined : decodeURIComponent(raw);
}

/** Index of a column the parser needs; a renamed column means IS changed the page. */
function required(t: IsTable, prefix: string): number {
  const i = t.col(prefix);
  if (i < 0) throw new IsPageError(`Tabulka v IS nemá sloupec „${prefix}“.`);
  return i;
}

export function parseCampus(doc: Document): Campus {
  const t = tables(doc).find((x) => x.col('Označení budovy') >= 0);
  if (!t) throw new IsPageError('Seznam budov areálu v IS nemá očekávanou podobu.');
  // The room count is shown when IS gives it; a building without one is still a building.
  const [code, name, count] = [t.col('Označení budovy'), required(t, 'Název'), t.col('Počet učeben')];
  const buildings = t.rows.map((r) => {
    const id = [...r.querySelectorAll('a')].map((a) => param(a.getAttribute('href'), 'budova')).find(Boolean);
    if (!id) throw new IsPageError(`Budova ${norm(r.cells[code]?.textContent)} nemá v IS odkaz na seznam místností.`);
    return { id, code: norm(r.cells[code].textContent), name: norm(r.cells[name]?.textContent), roomCount: count < 0 ? undefined : int(norm(r.cells[count]?.textContent)) };
  });
  const campus = infoRows(doc).get('Areál');
  if (!campus) throw new IsPageError('Seznam budov v IS neuvádí areál.');
  return { name: campus, buildings };
}

/** A building's room page or one floor of it. */
export function parseRoomList(doc: Document): { floors: FloorLink[]; rooms: RoomRow[] } {
  const all = tables(doc);
  const floorTable = all.find((t) => t.headers[0] === 'Podlaží');
  if (floorTable) {
    const floors = floorTable.rows.map((r) => {
      const key = [...r.querySelectorAll('a')].map((a) => textParam(a.getAttribute('href'), 'podlazi')).find(Boolean);
      if (!key) throw new IsPageError('Podlaží v IS nemá odkaz na své místnosti.');
      return { key, name: norm(r.cells[0].textContent) };
    });
    return { floors, rooms: [] };
  }
  const t = all.find((x) => x.col('Označení') >= 0 && x.col('Kapacita') >= 0);
  if (!t) throw new IsPageError('Seznam místností v IS nemá očekávanou podobu.');
  const floor = infoRows(doc).get('Podlaží');
  // Číslo and Pracoviště are extras for the search: a list without them is still a list of rooms.
  const [code, cap, num, dept] = [t.col('Označení'), t.col('Kapacita'), t.col('Číslo'), t.col('Pracoviště')];
  const optional = (r: HTMLTableRowElement, i: number) => (i < 0 ? undefined : norm(r.cells[i]?.textContent) || undefined);
  const rooms = t.rows.map((r) => {
    const id = [...r.querySelectorAll('a')].map((a) => param(a.getAttribute('href'), 'klic')).find(Boolean);
    if (!id) throw new IsPageError(`Místnost ${norm(r.cells[code]?.textContent)} nemá v IS odkaz na podrobnosti.`);
    return { id, code: norm(r.cells[code]?.textContent), capacity: int(norm(r.cells[cap]?.textContent)), floor, number: optional(r, num), department: optional(r, dept) };
  });
  return { floors: [], rooms };
}

/** Label/value rows of the "Název | Hodnota" tables; the first one is the detail, later ones the equipment. */
function valueTables(doc: Document): HTMLTableRowElement[][] {
  return tables(doc)
    .filter((t) => t.headers.join('|') === 'Název|Hodnota')
    .map((t) => t.rows);
}

const label = (r: HTMLTableRowElement) => norm(r.cells[0].textContent).replace(/:$/, '');

export function parseBuilding(doc: Document): BuildingInfo {
  const [rows] = valueTables(doc);
  if (!rows) throw new IsPageError('Podrobnosti budovy v IS nemají očekávanou podobu.');
  const get = (l: string) => rows.find((r) => label(r) === l)?.cells[1];
  const code = norm(get('Označení')?.textContent);
  if (!code) throw new IsPageError('Podrobnosti budovy v IS neuvádějí označení.');
  const address = get('Adresa');
  // The building photo is the catalogue's own image script; anything else in <main> is not the photo.
  const photo = [...doc.querySelectorAll('main img')].map((i) => isPath(i.getAttribute('src'), PAGE)).find((p): p is string => !!p?.startsWith('/auth/mistnosti/obrazek.pl?'));
  return {
    code,
    name: norm(get('Název')?.textContent),
    address: filled(address ? cellLines(address).join(', ') : undefined),
    description: filled(norm(get('Popis')?.textContent)),
    photo,
  };
}

export function parseRoom(doc: Document): RoomInfo {
  const [rows, ...rest] = valueTables(doc);
  if (!rows) throw new IsPageError('Podrobnosti místnosti v IS nemají očekávanou podobu.');
  const cell = (l: string) => rows.find((r) => label(r) === l)?.cells[1];
  const text = (l: string) => filled(norm(cell(l)?.textContent));
  const linked = (l: string) => {
    const c = cell(l);
    const id = param(c?.querySelector('a')?.getAttribute('href'), 'klic');
    return c && id ? { id, name: norm(c.textContent) } : undefined;
  };
  const code = text('Označení');
  if (!code) throw new IsPageError('Podrobnosti místnosti v IS neuvádějí označení.');
  return {
    code,
    kind: text('Druh místnosti'),
    capacity: int(text('Kapacita') ?? ''),
    campus: linked('Areál'),
    building: linked('Budova'),
    floor: text('Podlaží'),
    description: text('Popis'),
    equipment: rest.flat().map((r) => ({ label: label(r), value: norm(r.cells[1].textContent) })),
  };
}
