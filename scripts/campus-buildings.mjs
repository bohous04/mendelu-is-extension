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

// What each building is, for the list, the map tooltip and the search ("knihovna", "PEF"). `about` is the
// building's "Popis" in IS (/auth/mistnosti/index.pl?budovapodrobne=1;klic=<id>, read 2026-12-16), verbatim;
// `caption` is a short form of it (or of the named source). `label` is the code students know, where IS
// uses an internal one. Buildings IS leaves without a description get no caption rather than a guess.
const IS_POPIS = 'IS Popis of the building';
const BUILDINGS = [
  {
    code: 'A',
    caption: 'Rektorát, aula, knihovna, studovna',
    about:
      'Rektorát, aula, auditorium maximum, Ústav výpočetní techniky, knihovna, ediční středisko, audiovizuální centrum, informační centrum, studovna, ústavy Agronomické fakulty, posluchárny A.',
    source: IS_POPIS,
  },
  {
    code: 'B',
    caption: 'Děkanát LDF, ústav matematiky, ústav jazyků',
    about: 'Děkanát Lesnické a dřevařské fakulty, ústavy lesnických sborů, ústav matematiky, ústav jazyků, posluchárny B.',
    source: IS_POPIS,
  },
  {
    code: 'C',
    caption: 'Děkanát Agronomické fakulty, ústavy AF a PEF',
    about: 'AVC, Děkanát Agronomické fakulty, ústavy agronomické fakulty a provozně ekonomické fakulty, posluchárny C.',
    source: IS_POPIS,
  },
  {
    code: 'D_old',
    label: 'D',
    caption: 'Ústav chemie a biochemie',
    about: 'Ústav chemie a biochemie, ASŘ, posluchárny D, výměníková stanice. - v pasportizaci vedena společně s budovou J',
    source: `${IS_POPIS}; label D from the official campus map and IS "posluchárny D"`,
  },
  { code: 'E', caption: 'ICŽV, ÚJKS, posluchárny E', about: 'ICŽV, ÚJKS, sklad MTZ, posluchárny E.', source: IS_POPIS },
  { code: 'F10', caption: 'Design lab MENDELU', about: '', source: 'IS room list of building F10: its only room is "Design lab MENDELU" (IS Popis: nezadán)' },
  {
    code: 'J',
    caption: 'Agronomická fakulta, strojní hala',
    about: 'Agronomická fakulta, strojní hala - v pasportizaci vedena společně s budovou D',
    source: IS_POPIS,
  },
  { code: 'M', about: '', source: 'IS Popis: nezadán' },
  { code: 'N', caption: 'AF – technologie potravin', about: 'AF (technologie potravin)', source: IS_POPIS },
  { code: 'P', caption: 'LDF – dřevařské dílny', about: 'LDF (dřevařské dílny).', source: IS_POPIS },
  {
    code: 'Q',
    caption: 'Provozně ekonomická fakulta',
    about: 'PEF, AF, UIKT, IC, ES, archívy',
    source: `OSM name of way/51743869 ("Q: Provozně ekonomická fakulta"); ${IS_POPIS}`,
  },
  { code: 'R', caption: 'AF – provoz techniky, hala mechanizace', about: 'AF (provoz tecniky), Hala mechanizace.', source: IS_POPIS },
  { code: 'T', caption: 'Lesnická a dřevařská fakulta', about: 'Lesnická a dřevařská fakulta, dřevařské a nábytkářské obory, posluchárny I.', source: IS_POPIS },
  { code: 'X', about: '', source: 'IS Popis: nezadán' },
];
for (const { code } of [...PLACED, ...UNPLACED]) if (!BUILDINGS.some((b) => b.code === code)) throw new Error(`${code}: no BUILDINGS entry`);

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
  buildings: BUILDINGS,
  features,
};
// One [lon,lat] pair per line keeps the file reviewable.
fs.writeFileSync(OUT, `${JSON.stringify(out, null, 1).replace(/\[\s+(-?[\d.]+),\s+(-?[\d.]+)\s+\]/g, '[$1,$2]')}\n`);
console.log(`${OUT}: ${features.length} buildings, unplaced: ${UNPLACED.map((u) => u.code).join(', ')}`);
