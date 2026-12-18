// The navigation's entry points in the map chunk (map.js, re-exported by leaflet-map.ts): routing and the route
// layer load with Leaflet, only when the Mapa tab opens. The view hands in the plans (indoor/plan.ts) and the
// footprints, because this chunk must not import buildings.json.
import * as L from 'leaflet';
import type { LonLat } from '../geometry';
import type { IndoorPlan } from '../indoor/types';
import { toXY } from './geo';
import { buildIndoor, type BuildingGraph } from './indoor';
import { outdoor } from './outdoor';
import { findRoute, type Endpoint, type Route } from './route';
import { describe, type Named, type Step } from './steps';

export type { Endpoint, Route, Step, Named };
export { RouteError } from './route';

const graphs = new WeakMap<IndoorPlan, BuildingGraph>();
const graphOf = (plan: IndoorPlan, footprint: LonLat[] | undefined) => {
  let g = graphs.get(plan);
  if (!g) {
    const entrances = outdoor()
      .entrances.filter((e) => e.building === plan.building)
      .map((e) => e.at);
    g = buildIndoor(plan, footprint?.map(toXY), entrances);
    graphs.set(plan, g);
  }
  return g;
};

export type Planned = { route: Route; steps: Step[] };

/**
 * The route between two places and its steps. `plans`: the indoor plans of the endpoints' buildings that have one;
 * `footprints`: IS building code → outline; `names`: what the steps call the endpoints.
 */
export function planRoute(
  from: Endpoint,
  to: Endpoint,
  opts: { plans: IndoorPlan[]; footprint: (code: string) => LonLat[] | undefined; names: [Named, Named]; labelOf: (code: string) => string; noStairs: boolean },
): Planned {
  const map = new Map(opts.plans.map((p) => [p.building, graphOf(p, opts.footprint(p.building))]));
  const route = findRoute(from, to, { graphs: map, outdoor: outdoor(), footprint: (c) => opts.footprint(c)?.map(toXY) }, opts.noStairs);
  return { route, steps: describe(route, opts.names[0], opts.names[1], opts.labelOf) };
}

/** The map pane the route is drawn into; leaflet-map.ts creates it above the rooms and under the labels. */
export const ROUTE_PANE = 'isp-route';

const latLng = ([lon, lat]: LonLat): L.LatLngTuple => [lat, lon];

/**
 * Draws the route into ROUTE_PANE: the outdoor parts always, the indoor parts of the floor on show (building and
 * My MENDELU floor id) solid, other floors' parts not at all; `active` (a leg index) is drawn stronger. Returns
 * the layer, to be removed before the next draw.
 */
export function drawRoute(
  map: L.Map,
  route: Route,
  shown: { building: string; floor: number } | undefined,
  active: number | undefined,
  /** What the destination is called ("Q16"), for its marker. */
  endName?: string,
): L.Layer {
  const group = L.layerGroup();
  const pane = ROUTE_PANE;
  const legs = route.legs;
  legs.forEach((leg, i) => {
    if (leg.kind === 'floor') return;
    if (leg.kind === 'indoor' && (leg.building !== shown?.building || leg.floor.id !== shown.floor)) return;
    const cls = ['nv-line', leg.kind === 'outdoor' && 'nv-line--out', leg.kind === 'outdoor' && leg.approx && 'nv-line--approx', i === active && 'nv-line--on'].filter(Boolean).join(' ');
    group.addLayer(L.polyline(leg.points.map(latLng), { pane, className: cls, interactive: false }));
  });
  // The start and the end, and where the route changes floors, on the floors where they are.
  const mark = (at: LonLat, cls: string, html = '') =>
    group.addLayer(L.marker(latLng(at), { pane, icon: L.divIcon({ className: `nv-mark ${cls}`, html, iconSize: [0, 0] }), keyboard: false, interactive: false }));
  const onShown = (leg: (typeof legs)[number]) => leg.kind === 'outdoor' || (leg.kind === 'indoor' && leg.building === shown?.building && leg.floor.id === shown.floor);
  const first = legs[0];
  const last = legs[legs.length - 1];
  if (first && first.kind !== 'floor' && onShown(first)) mark(first.points[0], 'nv-mark--start');
  // The destination is always marked, with its room and floor, so the route's overview shows where it ends; quieter when
  // its floor is not the one on show.
  if (last && last.kind !== 'floor') {
    const where = [endName, last.kind === 'indoor' ? last.floor.label : undefined].filter(Boolean).join(' · ');
    const html = where ? `<span>${where.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`)}</span>` : '';
    mark(last.points[last.points.length - 1], `nv-mark--end${onShown(last) ? '' : ' nv-mark--off'}`, html);
  }
  legs.forEach((leg, i) => {
    if (leg.kind !== 'floor') return;
    const before = legs[i - 1];
    const after = legs[i + 1];
    const up = leg.to.level > leg.from.level;
    if (before?.kind === 'indoor' && onShown(before)) mark(before.points[before.points.length - 1], 'nv-mark--floor', `<span>${up ? '↑' : '↓'} ${leg.to.short}</span>`);
    if (after?.kind === 'indoor' && onShown(after)) mark(after.points[0], 'nv-mark--floor', `<span>${up ? '↑' : '↓'} z ${leg.from.short}</span>`);
  });
  group.addTo(map);
  return group;
}

let fitToken = 0;

/** Fits the map to a leg (indoor or outdoor), or with `leg` undefined to the whole route; `padding` keeps it clear of panels over the map. */
export function fitRoute(map: L.Map, route: Route, leg: number | undefined, padding: L.FitBoundsOptions = { padding: [40, 40] }) {
  const legs = leg === undefined ? route.legs : [route.legs[leg]];
  const pts = legs.flatMap((l) => (l && l.kind !== 'floor' ? l.points : []));
  if (!pts.length) return;
  const token = ++fitToken;
  const fit = () => {
    if (token !== fitToken) return;
    map.invalidateSize({ pan: false });
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
    map.fitBounds(L.latLngBounds(pts.map(latLng)), { maxZoom: 20, ...padding, animate: !still, duration: 0.5 });
  };
  // Leaflet 1.9 drops a zoom asked for during a zoom animation (the map flying to the target's building), and starts
  // an animation a frame after it is asked for: look two frames later, and fit after the animation if one runs.
  requestAnimationFrame(() =>
    requestAnimationFrame(() => {
      if ((map as unknown as { _animatingZoom?: boolean })._animatingZoom) map.once('zoomend', fit);
      else fit();
    }),
  );
}
