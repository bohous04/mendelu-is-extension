// Which building's indoor plan the map shows, and on which floor. Zoomed in on a building that has a plan, the
// student sees its floor without picking anything; the route's, the room's and a hand-picked floor win over the
// ground floor. Pure, so MapBox (MapBox.tsx) only feeds it the view.
import type { Footprint } from './buildings';
import { inside, type LonLat } from './geometry';
import type { IndoorPlan } from './indoor/types';

/** From this zoom the plan of the building in view shows by itself: the floor's layout from here, room codes from 19. */
export const AUTO_ZOOM = 18;

/** The map's view: south-west and north-east corners. */
export type Bounds = [LonLat, LonLat];

/** A floor of a building's plan (floor: the plan's floor id). */
export type BuildingFloor = { building: string; floor: number };

/** Area in squared degrees of the part of a ring's bounding box inside `bounds`: enough to rank buildings by. */
function boxInView(ring: LonLat[], [[w, s], [e, n]]: Bounds) {
  const xs = ring.map((p) => p[0]);
  const ys = ring.map((p) => p[1]);
  const dx = Math.min(e, Math.max(...xs)) - Math.max(w, Math.min(...xs));
  const dy = Math.min(n, Math.max(...ys)) - Math.max(s, Math.min(...ys));
  return dx > 0 && dy > 0 ? dx * dy : 0;
}

/**
 * The building (of `footprints`, those with a plan) the student is looking at: the one under the map's centre, else
 * `prefer` (the selected building) while any of it is in view, else the one with the most of it in view.
 */
export function buildingInView(footprints: Footprint[], centre: LonLat, bounds: Bounds, prefer?: string): string | undefined {
  const under = footprints.find((f) => inside(centre, f.ring));
  if (under) return under.code;
  const seen = footprints.map((f) => ({ code: f.code, area: boxInView(f.ring, bounds) })).filter((x) => x.area > 0);
  if (seen.some((x) => x.code === prefer)) return prefer;
  return seen.sort((a, b) => b.area - a.area)[0]?.code;
}

/**
 * Whose plan to show and on which floor (undefined: the ground floor, see groundFloor). Zoomed in to AUTO_ZOOM, the
 * building in view; further out, the route's building, else the selected one. The floor: picked by hand in that
 * building, else the route's floor there (the focused leg first), else the selected room's, else the ground floor.
 */
export function indoorChoice(s: {
  zoom: number;
  /** buildingInView's answer. */
  inView: string | undefined;
  /** The selected building, when it has a plan. */
  selected: string | undefined;
  /** The selected room's floor, once its building's plan is known. */
  room?: BuildingFloor;
  /** The route's indoor legs, the focused one first. */
  route?: BuildingFloor[];
  /** A floor picked in the switcher. */
  manual?: BuildingFloor;
}): { building: string; floor: number | undefined } | undefined {
  const building = (s.zoom >= AUTO_ZOOM ? s.inView : undefined) ?? s.route?.[0]?.building ?? s.selected;
  if (!building) return undefined;
  const at = (f: BuildingFloor | undefined) => (f?.building === building ? f.floor : undefined);
  return { building, floor: at(s.manual) ?? s.route?.map(at).find((f) => f !== undefined) ?? at(s.room) };
}

/** The floor the switcher starts on: the ground floor (IS's "přízemí"), or the one nearest it. */
export const groundFloor = (plan: IndoorPlan) =>
  plan.floors.reduce((best, f) => (Math.abs(f.level - plan.ground) < Math.abs(best.level - plan.ground) ? f : best)).id;
