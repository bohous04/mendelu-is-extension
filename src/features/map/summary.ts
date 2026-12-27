// The line over the bottom of a phone's map that the folded card leaves behind.
import { labelOf, titleOf } from './buildings';
import { roomFloor } from './indoor/plan';
import type { IndoorPlan } from './indoor/types';
import type { CampusBuilding, RoomInfo } from './parse';
import type { Planned } from './nav/chunk';
import { metresText, minutesText } from './nav/steps';
import { roomsWord, seats } from './text';

/** The navigation's line over the phone's map: the step on show, or the route's length before one is picked. */
export function navSummary(planned: Planned | undefined, step: number | undefined) {
  if (!planned) return undefined;
  const { steps } = planned;
  if (step === undefined) return `${metresText(planned.route.metres)} · ${minutesText(planned.route.seconds)} chůze`;
  return `${step + 1}/${steps.length} · ${steps[step].text}`;
}

/**
 * One line about the selection, shown over the bottom of the map on a phone, where the card is below
 * the map: "Q02 · Budova Q · přízemí · 170 míst", "Q · Provozně ekonomická fakulta · 42 místností".
 */
export function summaryOf(room: RoomInfo | undefined | null, code: string | undefined, buildings: CampusBuilding[] | undefined, plan: IndoorPlan | undefined) {
  // null: no room is open; undefined: its detail is still loading.
  if (room !== null) {
    return room && [room.code, code && `Budova ${labelOf(code)}`, roomFloor(plan, room.code, room.floor).floor, room.capacity !== undefined && seats(room.capacity)].filter(Boolean).join(' · ');
  }
  const building = buildings?.find((b) => b.code === code);
  if (!building) return undefined;
  return [titleOf(building.code), building.roomCount !== undefined && roomsWord(building.roomCount)].filter(Boolean).join(' · ');
}
