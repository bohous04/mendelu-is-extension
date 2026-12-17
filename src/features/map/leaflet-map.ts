// The Leaflet part of the map, built as its own file (map.js) and imported only when the Mapa tab
// opens, so Leaflet (~150 KB) never loads or parses with the other tabs. Imperative on purpose: the
// view owns the panel, this owns the map.
import * as L from 'leaflet';
import leafletCss from 'leaflet/dist/leaflet.css';
import type { Footprint } from './buildings';
import { labelPoint, type LonLat } from './geometry';

export { leafletCss };

export type CampusMap = {
  /** Highlights a building (undefined: none) and, with `fly`, moves the map to it. */
  select: (code: string | undefined, fly: boolean) => void;
  destroy: () => void;
};

const TILES = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
const ATTRIBUTION = '© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a> contributors';

const latLng = ([lon, lat]: LonLat): L.LatLngTuple => [lat, lon];
const escape = (s: string) => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);

export function createCampusMap(el: HTMLElement, footprints: Footprint[], onPick: (code: string) => void): CampusMap {
  // Whole zoom levels only: OSM tiles scaled to a fractional zoom show hairline seams between them.
  const map = L.map(el, { minZoom: 14, maxZoom: 19, attributionControl: false });
  L.control.attribution({ prefix: false }).addAttribution(ATTRIBUTION).addTo(map);
  L.tileLayer(TILES, { maxZoom: 19 }).addTo(map);

  const shapes = new Map<string, { polygon: L.Polygon; label: L.Marker }>();
  for (const f of footprints) {
    const polygon = L.polygon(f.ring.map(latLng), { className: 'mp-b', weight: 1.5 }).addTo(map);
    // An SVG path has no title attribute; a <title> child is its tooltip.
    const tip = document.createElementNS('http://www.w3.org/2000/svg', 'title');
    tip.textContent = f.title;
    polygon.getElement()?.append(tip);
    const label = L.marker(latLng(labelPoint(f.ring)), {
      icon: L.divIcon({ className: 'mp-label', html: `<span>${escape(f.label)}</span>`, iconSize: [0, 0] }),
      keyboard: false,
      title: f.title,
    }).addTo(map);
    polygon.on('click', () => onPick(f.code));
    label.on('click', () => onPick(f.code));
    shapes.set(f.code, { polygon, label });
  }
  const all = L.featureGroup([...shapes.values()].map((s) => s.polygon));
  map.fitBounds(all.getBounds(), { padding: [16, 16] });

  // The map's box changes with the panel and the window; Leaflet only watches the window.
  const resize = new ResizeObserver(() => map.invalidateSize());
  resize.observe(el);

  const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
  let selected: string | undefined;
  return {
    select(code, fly) {
      if (selected) {
        const old = shapes.get(selected);
        old?.polygon.getElement()?.classList.remove('mp-b--on');
        old?.label.getElement()?.classList.remove('mp-label--on');
      }
      selected = code;
      const s = code ? shapes.get(code) : undefined;
      if (!s) return;
      s.polygon.getElement()?.classList.add('mp-b--on');
      s.label.getElement()?.classList.add('mp-label--on');
      s.polygon.bringToFront();
      if (fly) {
        const bounds = s.polygon.getBounds();
        const opts = { maxZoom: 17, padding: [48, 48] as L.PointTuple };
        // Not flyToBounds: when its first animation frame comes after its whole duration (a page still busy
        // loading), Leaflet 1.9 jumps to the end without a 'zoom' event, so the chips and the tiles keep the
        // old view while the outlines move. An animated pan or zoom always ends with all layers in place.
        map.fitBounds(bounds, { ...opts, animate: !still(), duration: 0.6 });
      }
    },
    destroy() {
      resize.disconnect();
      map.remove();
    },
  };
}

// The room catalogue rides in this chunk, so its ~40 KB load only with the Mapa tab (see catalog.ts).
export { CATALOG, CATALOG_DATE } from './catalog';
