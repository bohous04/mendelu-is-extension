// Generates the indoor plans (src/features/map/indoor/data/<IS building code>.json and index.json) from MENDELU's
// My MENDELU map: per floor the rooms, corridors, doors, windows, stairs and elevators (ramps when allowed, see
// OTHER_KINDS), in the format of
// src/features/map/indoor/types.ts.
//
// What may be taken is limited by the permission recorded in docs/DATA-SOURCES.md: no walls and no building
// interior outlines, and the data adapted rather than copied 1:1. Hence the allowlist of types below, the
// simplified outlines (Douglas-Peucker, 0.3 m) on a 1e-6° grid, and only the attributes the map needs.
//
// Usage: node scripts/mm-indoor.mjs [dir]
//   dir: a folder with map_buildings_.json, map_floors_.json and map_places_.json saved from
//   https://api.mm.mendelu.cz/v1/map/{buildings,floors,places}/. Without it, the script makes those three
//   anonymous GETs itself.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { simplifyRing } from './indoor-geometry.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const API = 'https://api.mm.mendelu.cz/v1/map';
const OUT = path.join(root, 'src/features/map/indoor/data');
const TOLERANCE_M = 0.3;

// The building part of the property-register ("passport") number My MENDELU gives each room; IS lists the
// rest as the room's number (A35: P4104 in IS, BA01P4104 in My MENDELU).
const PASSPORT_PREFIX = { A: 'BA01', B: 'BA04', C: 'BA03', E: 'BA05', X: 'BA25', M: 'BA27', Q: 'BA39' };
// The My MENDELU level IS calls "přízemí". Q, A and C number their ground floor 0, B, E and X 1; M has no
// level 0 and its level 2 holds IS's "3. podlaží", so its (missing) ground is 0 as well. test/map/indoor.test.ts
// checks the floor names this gives (plan.ts floorLabel) against the rooms both sources know.
const GROUND = { Q: 0, A: 0, C: 0, M: 0, B: 1, E: 1, X: 1 };

const CATEGORY = {
  class: ['classroom_and_laboratory', 'study_room', 'library', 'boardroom', 'representative_space', 'cultural_spaces'],
  office: ['office', 'department', 'daily_room'],
  wc: ['toilet', 'toilet_female', 'toilet_male', 'toilet_handicapped', 'bathroom', 'shower'],
  food: ['kitchen', 'dining_room', 'food_serving', 'bistro', 'cafeteria', 'wine_shop', 'food_storage', 'dish_washing_room'],
  other: [
    'storage', 'utility_room', 'coatroom', 'preparatory', 'room', 'engine_room', 'substation', 'archive', 'workshop',
    'garage', 'server_room', 'gatehouse', 'regulatory_station', 'takings', 'not_used', 'shaft',
  ],
};
const ROOM_TYPES = new Map(Object.entries(CATEGORY).flatMap(([c, types]) => types.map((t) => [t, c])));
const OTHER_KINDS = {
  floor: 'corridor', lobby: 'corridor', hall: 'corridor',
  door: 'door', window_frame: 'window',
  stairs: 'stairs', emergency_stairs: 'stairs', elevator: 'elevator',
  // Ramps are not in My MENDELU's permission yet (docs/DATA-SOURCES.md). Once it covers them, adding
  // `ramp: 'ramp',` here is all it takes: the plan format, the map and the routing already handle them.
};
// Never taken, whatever else changes: the permission excludes them.
const FORBIDDEN = new Set(['wall', 'outline', 'base']);

async function load(name, dir) {
  if (dir) return JSON.parse(fs.readFileSync(path.join(dir, `map_${name}_.json`), 'utf8')).items;
  const res = await fetch(`${API}/${name}/`, { headers: { accept: 'application/json' } });
  if (!res.ok) throw new Error(`${name}: HTTP ${res.status}`);
  return (await res.json()).items;
}

const dir = process.argv[2];
const buildings = await load('buildings', dir);
const floors = await load('floors', dir);
const places = await load('places', dir);
const rooms = JSON.parse(fs.readFileSync(path.join(root, 'src/features/map/rooms.json'), 'utf8')).rooms;
const generated = new Date().toISOString().slice(0, 10);

const roomByPassport = new Map();
const roomByCode = new Map();
for (const r of rooms) {
  const prefix = PASSPORT_PREFIX[r.building];
  if (prefix && r.number) roomByPassport.set(`${prefix}${r.number}`.toUpperCase(), r);
  roomByCode.set(`${r.building}:${r.code.toUpperCase()}`, r);
}
const passportLike = /^BA\d{2}[A-Z]\d{4}$/i;

fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(OUT, { recursive: true });
const written = [];
let total = 0;
for (const b of buildings) {
  const code = b.localizedAttributes.cz.name;
  if (!(code in GROUND)) throw new Error(`budova ${code}: chybí v GROUND/PASSPORT_PREFIX`);
  const bFloors = floors.filter((f) => f.buildingId === b.id).sort((p, q) => p.level - q.level);
  const floorIds = new Set(bFloors.map((f) => f.id));
  const origin = [Number(b.centroid.lon.toFixed(6)), Number(b.centroid.lat.toFixed(6))];
  const ox = Math.round(origin[0] * 1e6);
  const oy = Math.round(origin[1] * 1e6);
  const mx = 111320 * Math.cos((origin[1] * Math.PI) / 180) * 1e-6; // metres per 1e-6° of longitude
  const my = 110540 * 1e-6;
  const features = [];
  for (const p of places) {
    if (p.buildingId !== b.id || !floorIds.has(p.floorId) || FORBIDDEN.has(p.type)) continue;
    const category = ROOM_TYPES.get(p.type);
    const kind = category ? 'room' : OTHER_KINDS[p.type];
    if (!kind || !p.position?.length) continue;
    // Rooms and corridors are areas; a room My MENDELU has only as a point says nothing about its shape.
    if ((kind === 'room' || kind === 'corridor') && p.position.length < 3) continue;
    const pts = [...p.position].sort((s, t) => s.order - t.order).map((q) => [Math.round(q.lon * 1e6) - ox, Math.round(q.lat * 1e6) - oy]);
    if (pts.length > 1 && pts[0][0] === pts.at(-1)[0] && pts[0][1] === pts.at(-1)[1]) pts.pop();
    const metres = pts.map(([x, y]) => [x * mx, y * my]);
    let simple = simplifyRing(metres, TOLERANCE_M);
    // An area thinner than the tolerance keeps its outline rather than collapsing to a line.
    if ((kind === 'room' || kind === 'corridor') && simple.length < 3) simple = metres;
    const ring = simple.map(([x, y]) => [Math.round(x / mx), Math.round(y / my)]);
    const g = [];
    let [px, py] = [0, 0];
    for (const [x, y] of ring) {
      g.push(x - px, y - py);
      [px, py] = [x, y];
    }
    const cz = p.localizedAttributes?.cz ?? {};
    const name = (cz.name ?? '').trim();
    const nick = (cz.nickname ?? '').trim();
    const isRoom =
      kind === 'room' || kind === 'corridor'
        ? ((p.passportNumber && roomByPassport.get(p.passportNumber.toUpperCase())) ||
          (code === 'Q' && name && roomByCode.get(`Q:${name.toUpperCase()}`)) ||
          undefined)
        : undefined;
    const f = { id: p.id, f: p.floorId, k: kind };
    if (category) f.c = category;
    if (isRoom) f.code = isRoom.code;
    const label = nick || (passportLike.test(name) ? '' : name);
    if (label && label !== f.code) f.n = label;
    if (kind === 'room' && p.numberOfSeats > 0) f.s = p.numberOfSeats;
    if (p.type === 'emergency_stairs') f.e = 1;
    f.g = g;
    features.push(f);
  }
  features.sort((p, q) => p.f - q.f || p.id - q.id);
  const raw = { v: 1, b: code, generated, ground: GROUND[code], origin, floors: bFloors.map((f) => [f.id, f.level]), features };
  const file = path.join(OUT, `${code}.json`);
  fs.writeFileSync(file, `${JSON.stringify(raw)}\n`);
  const size = fs.statSync(file).size;
  total += size;
  written.push(code);
  const kinds = {};
  for (const f of features) kinds[f.k] = (kinds[f.k] ?? 0) + 1;
  const matched = new Set(features.filter((f) => f.code).map((f) => f.code)).size;
  const inIs = rooms.filter((r) => r.building === code).length;
  console.log(
    `${code}\t${(size / 1024).toFixed(0)} KB\tIS rooms ${matched}/${inIs}\t${JSON.stringify(kinds)}`,
  );
}
written.sort();
fs.writeFileSync(path.join(OUT, 'index.json'), `${JSON.stringify({ source: 'https://mm.mendelu.cz', generated, buildings: written })}\n`);
console.log(`total ${(total / 1024).toFixed(0)} KB -> ${path.relative(root, OUT)}`);
