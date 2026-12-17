import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { parse, parseError, startParsers, stopParsers } from './browser';
import building from './fixtures/building.html?raw';
import buildingEmpty from './fixtures/building-empty.html?raw';
import buildingFloors from './fixtures/building-floors.html?raw';
import buildingRooms from './fixtures/building-rooms.html?raw';
import campus from './fixtures/campus.html?raw';
import changed from './fixtures/changed.html?raw';
import floor from './fixtures/floor.html?raw';
import floorEmpty from './fixtures/floor-empty.html?raw';
import room from './fixtures/room.html?raw';
import roomOther from './fixtures/room-other.html?raw';

beforeAll(startParsers, 60_000);
afterAll(stopParsers);

describe('parseCampus', () => {
  it('reads the campus name and its buildings with ids and room counts', async () => {
    expect(await parse('parseCampus', campus)).toEqual({
      name: 'Testov - Hlavní areál',
      buildings: [
        { id: '901', code: 'A', name: 'Budova A', roomCount: 12 },
        { id: '917', code: 'D_old', name: 'Budova D_old', roomCount: 3 },
        // The code is not always the letter of the name.
        { id: '970', code: 'F10', name: 'Budova F', roomCount: undefined },
      ],
    });
  });

  it('fails loudly on a page without the building table', async () => {
    expect(await parseError('parseCampus', changed)).toMatch(/^IsPageError: /);
  });

  it('fails loudly when IS renames a column it needs', async () => {
    expect(await parseError('parseCampus', campus.replace('>Název<', '>Jméno<'))).toMatch(/^IsPageError: .*Název/);
  });
});

describe('parseRoomList', () => {
  it('reads the floors of a building IS splits by floor', async () => {
    expect(await parse('parseRoomList', buildingFloors)).toEqual({
      floors: [
        { key: '-1', name: '1. suterén' },
        { key: '0', name: 'přízemí' },
        { key: 'neurcene', name: 'Neurčené podlaží' },
      ],
      rooms: [],
    });
  });

  it('reads the rooms of one floor with that floor', async () => {
    const { floors, rooms } = await parse('parseRoomList', floor);
    expect(floors).toEqual([]);
    expect(rooms).toEqual([
      { id: '9101', code: 'A01', capacity: 120, floor: 'přízemí', number: 'T1001', department: 'Ústav testování (ÚT)' },
      { id: '9102', code: 'Studovna Testů', capacity: 40, floor: 'přízemí', number: 'T1002', department: 'Děkanát testů (DT)' },
      { id: '9103', code: 'A03', capacity: undefined, floor: 'přízemí', number: 'T1003', department: 'Ústav testování (ÚT)' },
    ]);
  });

  it('still reads the rooms when IS drops the optional Číslo and Pracoviště columns', async () => {
    const bare = floor.replace('>Číslo<', '>Jiné<').replace('>Pracoviště<', '>Útvar<');
    const { rooms } = await parse('parseRoomList', bare);
    expect(rooms.map((r) => [r.code, r.number, r.department])).toEqual([
      ['A01', undefined, undefined],
      ['Studovna Testů', undefined, undefined],
      ['A03', undefined, undefined],
    ]);
  });

  it('reads rooms listed directly on the building page, without a floor', async () => {
    const { rooms } = await parse('parseRoomList', buildingRooms);
    expect(rooms.map((r) => [r.id, r.code, r.capacity, r.floor])).toEqual([
      ['9201', 'D01', 18, undefined],
      ['9202', 'D02', 24, undefined],
    ]);
  });

  it('decodes a percent-encoded floor key, so the fetch encodes it only once', async () => {
    const { floors } = await parse('parseRoomList', buildingFloors.replace('podlazi=neurcene', 'podlazi=1.%20patro'));
    expect(floors[2].key).toBe('1. patro');
  });

  it('reads an empty floor as no rooms', async () => {
    expect(await parse('parseRoomList', floorEmpty)).toEqual({ floors: [], rooms: [] });
  });

  it('fails loudly on a page without a floor or room table', async () => {
    expect(await parseError('parseRoomList', changed)).toMatch(/^IsPageError: /);
  });
});

describe('parseBuilding', () => {
  it('reads address lines, description and the photo', async () => {
    expect(await parse('parseBuilding', building)).toEqual({
      code: 'A',
      name: 'Budova A',
      address: 'Testovací 1, Testov 13, 99900',
      description: 'Rektorát testů, aula, posluchárny A.',
      photo: '/auth/mistnosti/obrazek.pl?id=901;objekt=budova;nahled=1;hrana_nahledu=200;typ=pohled;lang=cz',
    });
  });

  it('takes only the catalogue image script as the photo', async () => {
    const other = building.replace('src="obrazek.pl?', 'src="/auth/jine/obrazek.pl?');
    expect((await parse('parseBuilding', other)).photo).toBeUndefined();
  });

  it('treats IS "nezadána" / "nezadán" as not filled in', async () => {
    expect(await parse('parseBuilding', buildingEmpty)).toEqual({ code: 'F10', name: 'Budova F', address: undefined, description: undefined, photo: undefined });
  });

  it('fails loudly on a changed page', async () => {
    expect(await parseError('parseBuilding', changed)).toMatch(/^IsPageError: /);
  });
});

describe('parseRoom', () => {
  it('reads the room facts, its campus and building ids and the equipment table', async () => {
    expect(await parse('parseRoom', room)).toEqual({
      code: 'A01',
      kind: 'Posluchárna velká',
      capacity: 120,
      campus: { id: '9', name: 'Testov - Hlavní areál' },
      building: { id: '901', name: 'Budova A' },
      floor: 'přízemí',
      description: 'Velká posluchárna pro testy',
      equipment: [
        { label: 'Počet tabulí na fixy', value: '1' },
        { label: 'Počet dataprojektorů', value: '2' },
        { label: 'Počet studentských počítačů', value: '0' },
        { label: 'Počet hologramů', value: '3' },
        { label: 'Internet', value: 'ano' },
        { label: 'Klimatizace', value: 'ne' },
      ],
    });
  });

  it('reads a room of another campus without floor, kind or equipment', async () => {
    const r = await parse('parseRoom', roomOther);
    expect(r).toMatchObject({ code: 'Mimo areál TST', campus: { id: '67' }, building: { id: '166', name: 'Testovací koleje' }, capacity: 300, equipment: [] });
    expect([r.floor, r.kind, r.description]).toEqual([undefined, undefined, undefined]);
  });

  it('fails loudly on a changed page', async () => {
    expect(await parseError('parseRoom', changed)).toMatch(/^IsPageError: /);
  });
});
