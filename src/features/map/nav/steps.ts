// The step list of a route, in Czech, one step per thing the student does: walk and turn, change floors,
// go out and in. Each step names the leg it belongs to, so the map can show that leg's floor.
import type { IndoorFloor } from '../indoor/types';
import { dist, toXY, type XY } from './geo';
import type { Route, RouteLeg } from './route';

export type StepIcon = 'start' | 'walk' | 'left' | 'right' | 'up' | 'down' | 'elevator' | 'out' | 'in' | 'arrive';
export type Step = { text: string; leg: number; icon: StepIcon };

/** What the step list calls the start and the target. */
export type Named = { code?: string; building: string; floor?: string };

/** A turn sharper than this (degrees) is worth saying; a shorter segment than MIN_SEGMENT is not. */
const TURN = 35;
const MIN_SEGMENT = 2;

/** "8 m", "asi 35 m", "asi 120 m". */
export function metresText(m: number): string {
  if (m < 10) return `${Math.max(1, Math.round(m))} m`;
  return `asi ${Math.round(m / 5) * 5} m`;
}

/** "1 min", "asi 4 min". */
export function minutesText(seconds: number): string {
  const min = Math.max(1, Math.round(seconds / 60));
  return min === 1 ? 'asi minuta' : `asi ${min} min`;
}

/** "přízemí", "3. podlaží", "1. suterénu": IS's floor name after "do". */
export function toFloor(f: Pick<IndoorFloor, 'label'>): string {
  return f.label.replace(/suterén$/, 'suterénu');
}

/** "v přízemí", "ve 2. podlaží", "v 1. suterénu" from IS's floor name; undefined for a name IS has no floor for. */
export function inFloor(label: string): string | undefined {
  if (label === 'přízemí') return 'v přízemí';
  const m = /^(\d+)\. (podlaží|suterén)$/.exec(label);
  if (!m) return undefined;
  // "ve druhém, třetím, čtvrtém", but "v prvním, pátém, …".
  const ve = ['2', '3', '4'].includes(m[1]) ? 've' : 'v';
  return `${ve} ${m[1]}. ${m[2] === 'suterén' ? 'suterénu' : 'podlaží'}`;
}

/** Signed turn from direction a to b, degrees; positive is left (x east, y north). */
function turn(a: XY, b: XY): number {
  const cross = a[0] * b[1] - a[1] * b[0];
  const dot = a[0] * b[0] + a[1] * b[1];
  return (Math.atan2(cross, dot) * 180) / Math.PI;
}
const sub = (p: XY, q: XY): XY => [p[0] - q[0], p[1] - q[1]];

/** Walking along a polyline: "Jdi 12 m", "Zahni doleva a jdi 8 m", …; `goal` finishes the last one ("ke schodišti"). */
function walk(points: XY[], leg: number, goal: string): Step[] {
  // Segments, with the short ones folded into the next (a jog around a pillar is no turn).
  const segs: { from: XY; to: XY; m: number }[] = [];
  for (let i = 1; i < points.length; i++) {
    const m = dist(points[i - 1], points[i]);
    if (m === 0) continue;
    segs.push({ from: points[i - 1], to: points[i], m });
  }
  const steps: Step[] = [];
  let run = 0;
  let pendingTurn = 0;
  let prevDir: XY | undefined;
  for (const [k, s] of segs.entries()) {
    const dir = sub(s.to, s.from);
    const angle = prevDir ? turn(prevDir, dir) : 0;
    if (prevDir && Math.abs(angle) >= TURN && s.m >= MIN_SEGMENT && run >= MIN_SEGMENT) {
      steps.push(walkStep(run, pendingTurn, leg));
      run = 0;
      pendingTurn = angle;
    }
    run += s.m;
    if (s.m >= MIN_SEGMENT || k === 0) prevDir = dir;
  }
  if (run > 0 || !steps.length) steps.push(walkStep(run, pendingTurn, leg));
  const last = steps[steps.length - 1];
  last.text = last.text.replace(/\.$/, goal ? ` ${goal}.` : '.');
  return steps;
}

function walkStep(m: number, angle: number, leg: number): Step {
  if (angle >= TURN) return { text: `Zahni doleva a jdi ${metresText(m)}.`, leg, icon: 'left' };
  if (angle <= -TURN) return { text: `Zahni doprava a jdi ${metresText(m)}.`, leg, icon: 'right' };
  return { text: `Jdi ${metresText(m)}.`, leg, icon: 'walk' };
}

/** Where the room is from the end of the walk: left, right or ahead. */
function side(points: XY[], target: XY): string {
  const end = points[points.length - 1];
  let i = points.length - 2;
  while (i > 0 && dist(points[i], end) < 1) i--;
  if (i < 0) return 'je tady';
  const a = turn(sub(end, points[i]), sub(target, end));
  if (a > 30 && a < 150) return 'je vlevo';
  if (a < -30 && a > -150) return 'je vpravo';
  return Math.abs(a) <= 30 ? 'je před tebou' : 'je za tebou';
}

const goalOf = (next: RouteLeg | undefined, last: boolean): string => {
  if (next?.kind === 'floor') return next.via === 'elevator' ? 'k výtahu' : next.via === 'ramp' ? 'k rampě' : 'ke schodišti';
  if (next?.kind === 'outdoor') return 'k východu';
  return last ? 'k cíli' : '';
};

export function describe(route: Route, from: Named, to: Named, labelOf: (code: string) => string): Step[] {
  const steps: Step[] = [];
  const { legs } = route;
  const startText = from.code ? `Vyjdi z místnosti ${from.code}.` : `Začni u vchodu do budovy ${labelOf(from.building)}.`;
  steps.push({ text: startText, leg: 0, icon: 'start' });
  legs.forEach((leg, i) => {
    const next = legs[i + 1];
    const last = i === legs.length - 1;
    if (leg.kind === 'indoor') {
      const pts = leg.points.map(toXY);
      if (pts.length >= 2) steps.push(...walk(pts, i, goalOf(next, last)));
      if (next?.kind === 'outdoor') steps.push({ text: `Vyjdi z budovy ${labelOf(leg.building)} ven.`, leg: i, icon: 'out' });
    } else if (leg.kind === 'floor') {
      const up = leg.to.level > leg.from.level;
      const where = toFloor(leg.to);
      if (leg.via === 'elevator') steps.push({ text: `Jeď výtahem do ${where}.`, leg: i + 1, icon: 'elevator' });
      else if (leg.via === 'ramp') steps.push({ text: `Jdi po rampě do ${where}.`, leg: i + 1, icon: up ? 'up' : 'down' });
      else steps.push({ text: `${up ? 'Vyjdi' : 'Sejdi'} po schodech do ${where}.`, leg: i + 1, icon: up ? 'up' : 'down' });
    } else {
      const m = leg.points.map(toXY).reduce((s, p, k, all) => (k ? s + dist(all[k - 1], p) : 0), 0);
      const dest = leg.to && leg.to !== leg.from ? ` k budově ${labelOf(leg.to)}` : '';
      steps.push({
        text: `Jdi venku ${metresText(m)}${dest}.${leg.approx ? ` Část cesty mapa nezná, čárkovaně je vzdušnou čarou${route.noStairs ? ' a schody na ní vyloučit neumí' : ''}.` : ''}`,
        leg: i,
        icon: 'walk',
      });
      if (next?.kind === 'indoor') steps.push({ text: `Vejdi do budovy ${labelOf(next.building)}.`, leg: i + 1, icon: 'in' });
    }
  });
  const lastLeg = legs.length - 1;
  if (route.toBuildingOnly) {
    const floor = to.floor ? inFloor(to.floor) : undefined;
    steps.push({
      text: `Jsi u budovy ${labelOf(to.building)}.${to.code ? ` ${to.code} je ${floor ?? 'uvnitř'}, dovnitř tě mapa nedovede.` : ''}`,
      leg: lastLeg,
      icon: 'arrive',
    });
  } else if (to.code) {
    const end = legs[lastLeg];
    const where = route.target && end?.kind === 'indoor' && end.points.length ? ` ${side(end.points.map(toXY), route.target)}` : '';
    steps.push({ text: `${to.code}${where}.`, leg: lastLeg, icon: 'arrive' });
  } else steps.push({ text: `Jsi u budovy ${labelOf(to.building)}.`, leg: lastLeg, icon: 'arrive' });
  return steps;
}
