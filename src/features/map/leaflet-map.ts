// The Leaflet part of the map, built as its own file (map.js) and imported only when the Mapa tab
// opens, so Leaflet (~150 KB) never loads or parses with the other tabs. Imperative on purpose: the
// view owns the panel, this owns the map.
import * as L from 'leaflet';
import leafletCss from 'leaflet/dist/leaflet.css';
import type { Footprint } from './buildings';
import { labelPoint, type LonLat } from './geometry';
import type { IndoorFeature, IndoorPlan } from './indoor/types';

export { leafletCss };

/** One floor of a building's indoor plan, `selected` (a feature id) highlighted and labelled. */
export type IndoorView = { plan: IndoorPlan; floor: number; selected?: number; fit?: boolean };

export type CampusMap = {
  /** Highlights a building (undefined: none) and, with `fly`, moves the map to it. */
  select: (code: string | undefined, fly: boolean) => void;
  /** Draws one floor of a building inside its outline (undefined: none); `fit` brings the selected room, or the building, into view. */
  showIndoor: (view: IndoorView | undefined) => void;
  /**
   * The Leaflet map, for layers of other features: the indoor routing draws into the pane ROUTE_PANE, above the
   * rooms and under the labels.
   */
  leaflet: L.Map;
  destroy: () => void;
};

export type CampusMapEvents = {
  /** A building's outline or chip was clicked. */
  onPick: (code: string) => void;
  /** A room or corridor of the shown floor was clicked. */
  onIndoorPick?: (feature: IndoorFeature) => void;
  /** The view settled after a pan or zoom: the map's centre and zoom. */
  onView?: (centre: LonLat, zoom: number) => void;
};

export const INDOOR_PANE = 'isp-indoor';
export const ROUTE_PANE = 'isp-route';
const INDOOR_LABEL_PANE = 'isp-indoor-labels';
// My MENDELU's data and the permission to use it, adapted (docs/DATA-SOURCES.md).
const INDOOR_ATTRIBUTION = 'Data místností: © MENDELU (My MENDELU), upraveno';

const TILES = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
const ATTRIBUTION = '© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a> contributors';

const latLng = ([lon, lat]: LonLat): L.LatLngTuple => [lat, lon];

/** Rooms under this many m² get their label only from zoom 20. */
const SMALL_ROOM = 25;
/** A ring's area in m² (shoelace on a local equirectangular projection: a building is far too small to need more). */
function ringArea(ring: LonLat[]) {
  const lat0 = (ring[0]?.[1] ?? 0) * (Math.PI / 180);
  const kx = 111320 * Math.cos(lat0);
  const ky = 110540;
  let sum = 0;
  for (let i = 0; i < ring.length; i++) {
    const [x1, y1] = ring[i];
    const [x2, y2] = ring[(i + 1) % ring.length];
    sum += x1 * kx * (y2 * ky) - x2 * kx * (y1 * ky);
  }
  return Math.abs(sum) / 2;
}
const glyph = (d: string) =>
  `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${d}"/></svg>`;
const CORE_GLYPH = {
  stairs: glyph('M4 20h4v-4h4v-4h4V8h4'),
  elevator: glyph('M6 3h12v18H6zM9.5 10L12 7.5 14.5 10M9.5 14l2.5 2.5 2.5-2.5'),
} as const;
const escape = (s: string) => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);

export function createCampusMap(el: HTMLElement, footprints: Footprint[], events: CampusMapEvents): CampusMap {
  const { onPick } = events;
  // Whole zoom levels only: OSM tiles scaled to a fractional zoom show hairline seams between them. Past 19 (OSM's
  // last level) the tiles are scaled up, so the rooms of a floor can be read.
  const map = L.map(el, { minZoom: 14, maxZoom: 21, attributionControl: false });
  L.control.attribution({ prefix: false }).addAttribution(ATTRIBUTION).addTo(map);
  L.tileLayer(TILES, { maxZoom: 21, maxNativeZoom: 19 }).addTo(map);
  // Above the building outlines (overlayPane, 400), under the markers (600).
  map.createPane(INDOOR_PANE).style.zIndex = '410';
  map.createPane(ROUTE_PANE).style.zIndex = '420';
  map.createPane(INDOOR_LABEL_PANE).style.zIndex = '590';
  // How much of a floor shows (see map.css): the floor from 17, room codes from 19, other names from 20.
  const zoomClass = () => {
    const z = map.getZoom();
    el.classList.toggle('isp-z17', z >= 17);
    el.classList.toggle('isp-z19', z >= 19);
    el.classList.toggle('isp-z20', z >= 20);
  };
  let zooming = false;
  map.on('zoomanim', () => (zooming = true));
  map.on('zoomend', () => {
    zooming = false;
    zoomClass();
  });
  map.on('moveend', () => {
    const c = map.getCenter();
    events.onView?.([c.lng, c.lat], map.getZoom());
  });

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

  let indoor: L.LayerGroup | undefined;
  let indoorBuilding: string | undefined;
  const showIndoor = (view: IndoorView | undefined) => {
    indoor?.remove();
    indoor = undefined;
    if (indoorBuilding) {
      const old = shapes.get(indoorBuilding);
      old?.label.getElement()?.classList.remove('mp-label--indoor');
      old?.polygon.getElement()?.classList.remove('mp-b--indoor');
    }
    indoorBuilding = view?.plan.building;
    if (!view) return;
    // The building's own chip would sit on its rooms, and OSM's name for it would show through them: an opaque
    // base under the floor hides both.
    const own = shapes.get(view.plan.building);
    own?.label.getElement()?.classList.add('mp-label--indoor');
    own?.polygon.getElement()?.classList.add('mp-b--indoor');
    const group = L.layerGroup([], { attribution: INDOOR_ATTRIBUTION });
    const order = { corridor: 0, room: 1, stairs: 2, elevator: 2, ramp: 2, door: 3, window: 3 } as const;
    const features = view.plan.features.filter((f) => f.floor === view.floor).sort((p, q) => order[p.kind] - order[q.kind]);
    let chosen: L.Layer | undefined;
    for (const f of features) {
      const pts = f.ring.map(latLng);
      const area = f.kind === 'room' || f.kind === 'corridor';
      const on = f.id === view.selected;
      const cls = ['ir', `ir--${f.kind}`, f.category && `ir--${f.category}`, f.emergency && 'ir--emergency', on && 'ir--on'].filter(Boolean).join(' ');
      const opts = { pane: INDOOR_PANE, className: cls, interactive: area, weight: 1 };
      const layer =
        pts.length === 1
          ? L.circleMarker(pts[0], { ...opts, radius: 3 })
          : pts.length === 2 || f.kind === 'door' || f.kind === 'window'
            ? L.polyline(pts, opts)
            : L.polygon(pts, opts);
      if (area) layer.on('click', () => events.onIndoorPick?.(f));
      group.addLayer(layer);
      if (on) chosen = layer;
      const text = f.code ?? f.name;
      if (area && text && pts.length >= 3) {
        const level = on ? 'ir-label--on' : f.code ? 'ir-label--code' : 'ir-label--name';
        // A small room's label would run over its neighbours' at 19: it shows from 20 (map.css).
        const small = !on && ringArea(f.ring) < SMALL_ROOM;
        group.addLayer(
          L.marker(latLng(labelPoint(f.ring)), {
            pane: INDOOR_LABEL_PANE,
            icon: L.divIcon({ className: `ir-label ${level}${small ? ' ir-label--small' : ''}`, html: `<span>${escape(text)}</span>`, iconSize: [0, 0] }),
            keyboard: false,
            interactive: false,
          }),
        );
      }
      // Stairs and lifts read as what they are, not as grey boxes: a glyph in the middle (from zoom 19).
      if ((f.kind === 'stairs' || f.kind === 'elevator') && pts.length >= 3) {
        group.addLayer(
          L.marker(latLng(labelPoint(f.ring)), {
            pane: INDOOR_LABEL_PANE,
            icon: L.divIcon({ className: 'ir-label ir-label--core', html: `<span title="${f.kind === 'stairs' ? 'Schodiště' : 'Výtah'}">${CORE_GLYPH[f.kind]}</span>`, iconSize: [0, 0] }),
            keyboard: false,
            interactive: false,
          }),
        );
      }
    }
    group.addTo(map);
    indoor = group;
    if (view.fit) {
      const target =
        chosen instanceof L.Polygon ? chosen.getBounds() : shapes.get(view.plan.building)?.polygon.getBounds();
      const fit = () => {
        if (indoor !== group || !target) return;
        // The panel beside the map may have changed the map's box since the ResizeObserver last told Leaflet.
        map.invalidateSize({ pan: false });
        map.fitBounds(target, { maxZoom: chosen ? 20 : 19, padding: [48, 48], animate: !still(), duration: 0.6 });
      };
      // Leaflet 1.9 drops a zoom asked for during a zoom animation (select() flying to the building, say): fit after it.
      if (zooming) map.once('zoomend', fit);
      else fit();
    }
  };

  zoomClass();
  return {
    showIndoor,
    leaflet: map,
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
// The indoor navigation's router and route layer ride in this chunk too (nav/chunk.ts).
export { planRoute, drawRoute, fitRoute, RouteError } from './nav/chunk';
