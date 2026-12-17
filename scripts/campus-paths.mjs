// Generates src/features/map/nav/paths.json: the campus's outdoor walking network and the building entrances
// OpenStreetMap knows, for the indoor navigation (src/features/map/nav) to walk between buildings.
// Usage: node scripts/campus-paths.mjs [--in saved-osm-map.json]
//
// Data © OpenStreetMap contributors, licensed under the Open Database License (ODbL) 1.0
// (https://www.openstreetmap.org/copyright). The map shows that attribution.
import fs from 'node:fs';

const OUT = 'src/features/map/nav/paths.json';
const BBOX = { minLon: 16.608, minLat: 49.206, maxLon: 16.62, maxLat: 49.214 };
const API = `https://api.openstreetmap.org/api/0.6/map.json?bbox=${BBOX.minLon},${BBOX.minLat},${BBOX.maxLon},${BBOX.maxLat}`;
// Ways a student walks on. Roads count because the campus has sidewalks OSM does not draw separately.
const WALK = new Set(['footway', 'path', 'pedestrian', 'steps', 'service', 'living_street', 'residential', 'cycleway', 'unclassified', 'tertiary', 'secondary', 'secondary_link', 'track']);
// An entrance this close to a building's footprint (buildings.json) belongs to that building.
const ENTRANCE_TO_FOOTPRINT_M = 3;

const args = process.argv.slice(2);
const inIdx = args.indexOf('--in');
const osm =
  inIdx === -1
    ? await (async () => {
        const res = await fetch(API, { headers: { 'User-Agent': 'isplus-campus-paths/1.0' } });
        if (!res.ok) throw new Error(`OSM API: HTTP ${res.status}`);
        return res.json();
      })()
    : JSON.parse(fs.readFileSync(args[inIdx + 1], 'utf8'));

const footprints = JSON.parse(fs.readFileSync('src/features/map/buildings.json', 'utf8')).features.map((f) => ({
  code: f.properties.code,
  ring: f.geometry.coordinates[0],
}));

const LAT0 = 49.21;
const KX = 111320 * Math.cos((LAT0 * Math.PI) / 180);
const KY = 110574;
const metres = ([lon, lat], [lon2, lat2]) => Math.hypot((lon2 - lon) * KX, (lat2 - lat) * KY);
function distToRing(p, ring) {
  let best = Infinity;
  const px = p[0] * KX;
  const py = p[1] * KY;
  for (let i = 0; i < ring.length - 1; i++) {
    const ax = ring[i][0] * KX, ay = ring[i][1] * KY, bx = ring[i + 1][0] * KX, by = ring[i + 1][1] * KY;
    const dx = bx - ax, dy = by - ay;
    const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy || 1)));
    best = Math.min(best, Math.hypot(px - ax - t * dx, py - ay - t * dy));
  }
  return best;
}

const nodes = new Map(osm.elements.filter((e) => e.type === 'node').map((e) => [e.id, e]));
const ways = osm.elements.filter((e) => e.type === 'way' && WALK.has(e.tags?.highway) && e.tags.foot !== 'no' && e.tags.access !== 'no' && e.tags.area !== 'yes');

// Only nodes that ways use, renumbered; a node shared by two ways is one node, so the ways join.
const index = new Map();
const coords = [];
const idOf = (osmId) => {
  let i = index.get(osmId);
  if (i === undefined) {
    const n = nodes.get(osmId);
    i = coords.length;
    index.set(osmId, i);
    coords.push([n.lon, n.lat]);
  }
  return i;
};
// [a, b, steps ? 1 : 0]; lengths are computed at load time from the coordinates.
const edges = [];
for (const w of ways) {
  const steps = w.tags.highway === 'steps' ? 1 : 0;
  for (let i = 0; i + 1 < w.nodes.length; i++) {
    if (!nodes.has(w.nodes[i]) || !nodes.has(w.nodes[i + 1])) continue;
    edges.push([idOf(w.nodes[i]), idOf(w.nodes[i + 1]), steps]);
  }
}

const entrances = [];
for (const n of nodes.values()) {
  if (!n.tags?.entrance) continue;
  const p = [n.lon, n.lat];
  const near = footprints.map((f) => ({ code: f.code, d: distToRing(p, f.ring) })).sort((a, b) => a.d - b.d)[0];
  if (!near || near.d > ENTRANCE_TO_FOOTPRINT_M) continue;
  entrances.push({ building: near.code, at: p, osm: n.id, ...(n.tags.entrance === 'main' ? { main: true } : {}), ...(n.tags.wheelchair === 'yes' ? { wheelchair: true } : {}) });
}

const round = (v) => Math.round(v * 1e6) / 1e6;
const out = {
  source: API,
  attribution: '© OpenStreetMap contributors',
  license: 'ODbL 1.0, https://www.openstreetmap.org/copyright',
  generated: new Date().toISOString().slice(0, 10),
  nodes: coords.map(([lon, lat]) => [round(lon), round(lat)]),
  edges,
  entrances: entrances.sort((a, b) => a.building.localeCompare(b.building) || a.osm - b.osm),
};
fs.mkdirSync('src/features/map/nav', { recursive: true });
fs.writeFileSync(OUT, JSON.stringify(out) + '\n');
const length = edges.reduce((s, [a, b]) => s + metres(coords[a], coords[b]), 0);
console.log(`${OUT}: ${coords.length} nodes, ${edges.length} edges (${(length / 1000).toFixed(1)} km), entrances: ${entrances.map((e) => e.building).join(' ') || 'none'}`);
