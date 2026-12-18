// One-finger swipes on touch screens, shared by the bottom sheets (sheet-drag.ts), the notice card and the
// timetable's week swipe. The mouse never starts one: these are touch events only.
//
// Touch events and not pointer events: whether a move is the gesture or the browser's own scrolling is only
// known at the first move past the slop, and only a cancelable touchmove can still keep the browser from
// scrolling then. Pointer events would need touch-action fixed before the touch starts, which takes the
// content's own scrolling away.

/** Finger travel before a move counts as a gesture, so a tap that wobbles is still a tap. */
export const SLOP = 8;
/** px/ms: a flick at least this fast commits the gesture whatever the distance. */
export const FLICK = 0.5;
/** Release speed is measured over this last stretch of movement (ms); a finger that stopped first has none. */
const VELOCITY_WINDOW = 100;

export type Axis = 'x' | 'y';

/** The axis a move of (dx, dy) from the touch's start locks to: undefined while still within the slop, `none`
 * when it is too diagonal to tell. `ratio` is how much the axis must dominate the other (1: any majority,
 * ties go to y, which is the page's own scrolling). */
export function lockAxis(dx: number, dy: number, ratio = 1): Axis | 'none' | undefined {
  const ax = Math.abs(dx);
  const ay = Math.abs(dy);
  if (ax < SLOP && ay < SLOP) return undefined;
  if (ax > ratio * ay) return 'x';
  if (ay >= ratio * ax) return 'y';
  return 'none';
}

export type Sample = { t: number; x: number; y: number };

/** Speed (px/ms, per axis) over the moves of the last VELOCITY_WINDOW ms before `t`. */
export function releaseVelocity(samples: Sample[], t: number): { vx: number; vy: number } {
  const recent = samples.filter((s) => t - s.t < VELOCITY_WINDOW);
  const a = recent[0];
  const b = recent[recent.length - 1];
  if (!a || b.t <= a.t) return { vx: 0, vy: 0 };
  return { vx: (b.x - a.x) / (b.t - a.t), vy: (b.y - a.y) / (b.t - a.t) };
}

/** Whether a release `d` px along the gesture's direction at `v` px/ms (positive: that direction) commits it
 * on something `size` px long: past a quarter of it (at most `cap` px, so a big one does not need a long
 * drag), or a flick that has moved more than `flickMin`. */
export function commits(d: number, v: number, size: number, cap: number, flickMin = SLOP): boolean {
  if (d <= 0) return false;
  if (v >= FLICK && d > flickMin) return true;
  return d >= Math.min(size / 4, cap);
}

export type Settle = { ms: number; easing: string };

/** The animation that carries something the last `distance` px after the finger let go at `speed` px/ms
 * towards its end: it starts at the finger's speed and decelerates into place, never past it (the curve
 * stays within 0..1, so no overshoot). A faster release or a shorter way is quicker, within 160..260 ms. */
export function settleCurve(distance: number, speed: number): Settle {
  const d = Math.max(1, Math.abs(distance));
  const v = Math.max(0, speed);
  // A finger that had (nearly) stopped is timed as a slow one, so a short way back stays short.
  const ms = Math.round(Math.min(260, Math.max(160, (2.5 * d) / Math.max(v, 0.4))));
  // Initial slope of a cubic-bezier is y1/x1 (progress per time, both normalised); match the finger's speed,
  // and at least a gentle ease-out when the finger had stopped.
  const slope = Math.max(2, (v * ms) / d);
  const x1 = Math.min(1 / 3, 1 / slope);
  const y1 = slope * x1;
  return {
    ms,
    easing: `cubic-bezier(${x1.toFixed(3)}, ${y1.toFixed(3)}, 0.3, 1)`,
  };
}

export function prefersReducedMotion(): boolean {
  return matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/** Whether anything from `target` up to `root` (both included) can still scroll sideways the way a finger
 * moving `dx` would scroll it: then the swipe is that element's, not ours. */
export function canScrollX(target: EventTarget | null, root: Element, dx: number): boolean {
  for (let n = target instanceof Element ? target : null; n; n = n === root ? null : n.parentElement) {
    if (n.scrollWidth <= n.clientWidth) continue;
    const ox = getComputedStyle(n).overflowX;
    if (ox !== 'auto' && ox !== 'scroll') continue;
    // A finger moving left (dx < 0) scrolls the content right.
    if (dx < 0 ? n.scrollLeft + n.clientWidth < n.scrollWidth - 1 : n.scrollLeft > 0) return true;
  }
  return false;
}

export type SwipeHandlers = {
  /** How much the locked axis must dominate (lockAxis). */
  ratio?: number;
  /** At touchstart: whether this touch may become a swipe at all. */
  start?: (ev: TouchEvent) => boolean;
  /** At the first move past the slop: whether the gesture is ours. False leaves the touch to the browser. */
  claim: (axis: Axis | 'none', dx: number, dy: number, ev: TouchEvent) => boolean;
  /** Once per frame while it is ours: the finger's offset from where the gesture was claimed, so nothing
   * jumps by the slop. */
  move: (dx: number, dy: number) => void;
  /** Lifted, or cancelled by the browser or a second finger on the element: the same offsets and the release speed. */
  end: (dx: number, dy: number, v: { vx: number; vy: number }, cancelled: boolean) => void;
};

/** Takes `el` over from whatever is still moving it (an opening slide, a spring-back, a slide-in) at the
 * position it has reached, so a new drag starts there instead of jumping; returns that translation. */
export function takeOver(el: HTMLElement): { x: number; y: number } {
  const t = getComputedStyle(el).transform;
  const m = new DOMMatrixReadOnly(t === 'none' ? undefined : t);
  el.style.transition = 'none';
  el.style.transform = m.isIdentity ? '' : `translate3d(${m.m41}px, ${m.m42}px, 0)`;
  for (const a of el.getAnimations()) {
    a.onfinish = a.oncancel = null;
    a.cancel();
  }
  return { x: m.m41, y: m.m42 };
}

/** Tracks one-finger swipes on `el`; returns the cleanup. */
export function trackSwipe(el: HTMLElement, h: SwipeHandlers): () => void {
  let id: number | undefined; // the finger being followed
  let start: { x: number; y: number } | undefined;
  let origin: { x: number; y: number } | undefined; // where the gesture was claimed
  let last = { x: 0, y: 0 };
  let samples: Sample[] = [];
  let frame = 0;
  let unswallow: ReturnType<typeof setTimeout> | undefined;

  const reset = () => {
    cancelAnimationFrame(frame);
    frame = 0;
    id = start = origin = undefined;
    samples = [];
  };

  // WebKit still counts a move of a few px past the slop as a tap: the click after a swipe is not one.
  const swallow = (e: Event) => {
    e.preventDefault();
    e.stopPropagation();
  };
  const swallowNextClick = () => {
    clearTimeout(unswallow);
    el.addEventListener('click', swallow, { capture: true, once: true });
    unswallow = setTimeout(() => el.removeEventListener('click', swallow, { capture: true }), 400);
  };

  const finish = (ev: TouchEvent, cancelled: boolean) => {
    const o = origin;
    const v = releaseVelocity(samples, ev.timeStamp);
    reset();
    if (!o) return;
    swallowNextClick();
    h.end(last.x - o.x, last.y - o.y, v, cancelled);
  };

  const ownTouch = (list: TouchList) => Array.from(list).find((t) => t.identifier === id);

  const onStart = (ev: TouchEvent) => {
    // A second finger on the element (a pinch): whatever the first one was doing stops here.
    if (start) return finish(ev, true);
    if (h.start && !h.start(ev)) return;
    const t = ev.changedTouches[0];
    id = t.identifier;
    start = last = { x: t.clientX, y: t.clientY };
    samples = [{ t: ev.timeStamp, ...last }];
  };

  const onMove = (ev: TouchEvent) => {
    if (!start) return;
    // Only the finger that started it; others elsewhere on the screen do not move it.
    const t = ownTouch(ev.touches);
    if (!t) return finish(ev, true);
    last = { x: t.clientX, y: t.clientY };
    if (!origin) {
      const axis = lockAxis(last.x - start.x, last.y - start.y, h.ratio);
      if (!axis) return;
      // The browser already scrolling cannot be stopped any more: the touch is its.
      if (!ev.cancelable || !h.claim(axis, last.x - start.x, last.y - start.y, ev)) return reset();
      origin = last;
    }
    ev.preventDefault();
    samples = [...samples.filter((s) => ev.timeStamp - s.t < VELOCITY_WINDOW), { t: ev.timeStamp, ...last }];
    // One style write per frame however many touchmoves arrive.
    frame ||= requestAnimationFrame(() => {
      frame = 0;
      if (origin) h.move(last.x - origin.x, last.y - origin.y);
    });
  };

  // Ends when that finger lifts, wherever it is and whether or not others are still down.
  const onEnd = (ev: TouchEvent) => {
    const t = start && ownTouch(ev.changedTouches);
    if (!t) return;
    last = { x: t.clientX, y: t.clientY };
    finish(ev, ev.type === 'touchcancel');
  };

  el.addEventListener('touchstart', onStart, { passive: true });
  el.addEventListener('touchmove', onMove, { passive: false });
  el.addEventListener('touchend', onEnd);
  el.addEventListener('touchcancel', onEnd);
  return () => {
    cancelAnimationFrame(frame);
    clearTimeout(unswallow);
    el.removeEventListener('click', swallow, { capture: true });
    el.removeEventListener('touchstart', onStart);
    el.removeEventListener('touchmove', onMove);
    el.removeEventListener('touchend', onEnd);
    el.removeEventListener('touchcancel', onEnd);
  };
}
