// Generates src/features/map/buildings.json: footprints of the Brno – Černá Pole buildings that IS lists
// (/auth/mistnosti/index.pl?areal=1), taken from OpenStreetMap.
// Usage: node scripts/campus-buildings.mjs
//
// Data © OpenStreetMap contributors, licensed under the Open Database License (ODbL) 1.0
// (https://www.openstreetmap.org/copyright). The map view shows that attribution next to the footprints.
//
// Every IS building code is matched to exactly one OSM way by its tags; the evidence for each match is
// written into the output. A code without evidence goes into `unplaced` and the map says "poloha neznámá".
import fs from 'node:fs';

const OUT = 'src/features/map/buildings.json';
// Main OSM API (the Overpass mirrors were overloaded when this was written); the box covers the campus.
const BBOX = { minLon: 16.608, minLat: 49.206, maxLon: 16.62, maxLat: 49.214 };
const API = `https://api.openstreetmap.org/api/0.6/map.json?bbox=${BBOX.minLon},${BBOX.minLat},${BBOX.maxLon},${BBOX.maxLat}`;
// Candidates must lie in the campus block between Erbenova, Drobného, Lesnická and Zemědělská (plus
// building E across Lesnická). Outside it OSM has unrelated buildings named "A", "G" or "L".
const CAMPUS = { minLon: 16.611, minLat: 49.2085, maxLon: 16.6195, maxLat: 49.2130 };
const OFFICIAL_MAP = 'https://mendelu.cz/wp-content/uploads/2024/01/Mapa-kampusu-26.1.2024.pdf';

/** IS code → the OSM name the building carries, and why that is the same building. */
const PLACED = [
  { code: 'A', osmName: 'A', evidence: `OSM name=A, addr Zemědělská 1; labelled A on the official campus map (${OFFICIAL_MAP})` },
  { code: 'B', osmName: 'B', evidence: 'OSM name=B; labelled B on the official campus map' },
  { code: 'C', osmName: 'C', evidence: 'OSM name=C; labelled C on the official campus map' },
  {
    code: 'D_old',
    osmName: 'D',
    evidence:
      'OSM name=D; labelled D on the official campus map; IS describes D_old as "posluchárny D" and its classrooms are D01–D07 (no other building D in IS)',
  },
  { code: 'E', osmName: 'E', evidence: 'OSM name=E; labelled E on the official campus map (across Lesnická)' },
  { code: 'J', osmName: 'J', evidence: 'OSM name=J; labelled J on the official campus map' },
  { code: 'M', osmName: 'M', evidence: 'OSM name=M, ref=M; labelled M on the official campus map' },
  { code: 'N', osmName: 'N', evidence: 'OSM name=N (not labelled on the official campus map)' },
  { code: 'P', osmName: 'P', evidence: 'OSM name=P, ref=P; labelled P on the official campus map' },
  { code: 'Q', osmName: 'Q', evidence: 'OSM name="Q: Provozně ekonomická fakulta", addr Zemědělská 1; labelled Q on the official campus map' },
  { code: 'R', osmName: 'R', evidence: 'OSM name=R; labelled R on the official campus map' },
  { code: 'T', osmName: 'T', evidence: 'OSM name=T; labelled T on the official campus map' },
  { code: 'X', osmName: 'X', evidence: 'OSM name=X, ref=X; labelled X on the official campus map' },
];

const UNPLACED = [
  {
    code: 'F10',
    reason:
      'IS "Budova F" holds only the room "Design lab MENDELU". OSM has no building named F; the official campus map marks "dl." near building T, ' +
      'but two unnamed OSM buildings sit there (ways 1396081978 and 51743887), so the footprint is not certain.',
  },
];

const res = await fetch(API, { headers: { 'User-Agent': 'isplus-campus-buildings/1.0 (one-off footprint extraction)' } });
if (!res.ok) throw new Error(`OSM API: HTTP ${res.status}`);
const osm = await res.json();

const nodes = new Map(osm.elements.filter((e) => e.type === 'node').map((n) => [n.id, [n.lon, n.lat]]));
const ways = osm.elements.filter((e) => e.type === 'way' && e.tags?.building);

const ring = (way) => {
  const pts = way.nodes.map((id) => nodes.get(id));
  if (pts.some((p) => !p)) throw new Error(`way ${way.id}: node outside the downloaded box`);
  return pts.map(([lon, lat]) => [Number(lon.toFixed(6)), Number(lat.toFixed(6))]);
};
const centroid = (pts) => pts.slice(1).reduce((s, p) => [s[0] + p[0] / (pts.length - 1), s[1] + p[1] / (pts.length - 1)], [0, 0]);
const inCampus = ([lon, lat]) => lon > CAMPUS.minLon && lon < CAMPUS.maxLon && lat > CAMPUS.minLat && lat < CAMPUS.maxLat;
// "Q: Provozně ekonomická fakulta" names building Q.
const carriesName = (tags, name) => tags.name === name || tags.ref === name || tags.name?.startsWith(`${name}:`);

const features = PLACED.map(({ code, osmName, evidence }) => {
  const hits = ways.filter((w) => carriesName(w.tags, osmName)).filter((w) => inCampus(centroid(ring(w))));
  if (hits.length !== 1) throw new Error(`${code}: expected one OSM building named ${osmName} on the campus, found ${hits.length}`);
  const way = hits[0];
  return {
    type: 'Feature',
    properties: { code, osm: `way/${way.id}`, evidence },
    geometry: { type: 'Polygon', coordinates: [ring(way)] },
  };
});

const out = {
  type: 'FeatureCollection',
  attribution: '© OpenStreetMap contributors',
  license: 'ODbL 1.0, https://www.openstreetmap.org/copyright',
  source: API,
  generated: new Date().toISOString().slice(0, 10),
  campus: 'Brno - Černá Pole (IS areál 1)',
  unplaced: UNPLACED,
  features,
};
// One [lon,lat] pair per line keeps the file reviewable.
fs.writeFileSync(OUT, `${JSON.stringify(out, null, 1).replace(/\[\s+(-?[\d.]+),\s+(-?[\d.]+)\s+\]/g, '[$1,$2]')}\n`);
console.log(`${OUT}: ${features.length} buildings, unplaced: ${UNPLACED.map((u) => u.code).join(', ')}`);
