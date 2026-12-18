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
  /** Pointer events instead of touch events, for a host whose CSS gives every other direction to the browser
   * (`touch-action: pan-y pinch-zoom`): no listener can then hold up the page's scrolling. Touch events are
   * for hosts that decide per touch whether a move is theirs (a sheet over scrolled content). */
  pointer?: boolean;
  /** At the finger's first contact: whether this touch may become a swipe at all. */
  start?: (ev: Event, x: number, y: number) => boolean;
  /** At the first move past the slop: whether the gesture is ours. False leaves the touch to the browser. */
  claim: (axis: Axis | 'none', dx: number, dy: number, ev: Event) => boolean;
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
  // Chromium sends none, so the next touch ends the wait (unswallow): that tap's click is a real one.
  const swallow = (e: Event) => {
    e.preventDefault();
    e.stopPropagation();
  };
  const unswallowClick = () => {
    clearTimeout(unswallow);
    el.removeEventListener('click', swallow, { capture: true });
  };
  const swallowNextClick = () => {
    unswallowClick();
    el.addEventListener('click', swallow, { capture: true, once: true });
    unswallow = setTimeout(unswallowClick, 400);
  };

  const finish = (ev: Event, cancelled: boolean) => {
    const o = origin;
    const v = releaseVelocity(samples, ev.timeStamp);
    reset();
    if (!o) return;
    swallowNextClick();
    h.end(last.x - o.x, last.y - o.y, v, cancelled);
  };

  /** A finger touches the element; `alone` when it is the only one on the screen. */
  const down = (ev: Event, finger: number, x: number, y: number, alone: boolean) => {
    unswallowClick();
    // A second finger on the element (a pinch): whatever the first one was doing stops here.
    if (start) return finish(ev, true);
    // Two fingers from the start, or one more beside a finger resting elsewhere: a pinch or a zoom, not a swipe.
    if (!alone || (h.start && !h.start(ev, x, y))) return;
    id = finger;
    start = last = { x, y };
    samples = [{ t: ev.timeStamp, ...last }];
  };

  /** The followed finger moved; `cancelable` false when the browser has already taken the touch. */
  const moved = (ev: Event, x: number, y: number, cancelable: boolean): boolean => {
    if (!start) return false;
    last = { x, y };
    if (!origin) {
      const axis = lockAxis(x - start.x, y - start.y, h.ratio);
      if (!axis) return false;
      if (!cancelable || !h.claim(axis, x - start.x, y - start.y, ev)) {
        reset();
        return false;
      }
      origin = last;
    }
    samples = [...samples.filter((s) => ev.timeStamp - s.t < VELOCITY_WINDOW), { t: ev.timeStamp, ...last }];
    // One style write per frame however many moves arrive.
    frame ||= requestAnimationFrame(() => {
      frame = 0;
      if (origin) h.move(last.x - origin.x, last.y - origin.y);
    });
    return true;
  };

  const ownTouch = (list: TouchList) => Array.from(list).find((t) => t.identifier === id);
  const onTouchStart = (ev: TouchEvent) => {
    const t = ev.changedTouches[0];
    down(ev, t.identifier, t.clientX, t.clientY, ev.touches.length === 1);
  };
  const onTouchMove = (ev: TouchEvent) => {
    if (!start) return;
    // Only the finger that started it; others elsewhere on the screen do not move it.
    const t = ownTouch(ev.touches);
    if (!t) return finish(ev, true);
    // The browser already scrolling cannot be stopped any more: the touch is its.
    if (moved(ev, t.clientX, t.clientY, ev.cancelable)) ev.preventDefault();
  };
  // Ends when that finger lifts, wherever it is and whether or not others are still down.
  const onTouchEnd = (ev: TouchEvent) => {
    const t = start && ownTouch(ev.changedTouches);
    if (!t) return;
    last = { x: t.clientX, y: t.clientY };
    finish(ev, ev.type === 'touchcancel');
  };

  // With touch-action leaving only some directions to the browser, it sends pointercancel when it takes
  // the touch for one of those; the others stay ours without any listener holding the page up.
  const onPointerDown = (ev: PointerEvent) => {
    if (ev.pointerType === 'touch') down(ev, ev.pointerId, ev.clientX, ev.clientY, ev.isPrimary);
  };
  const onPointerMove = (ev: PointerEvent) => {
    if (ev.pointerId === id) moved(ev, ev.clientX, ev.clientY, true);
  };
  const onPointerEnd = (ev: PointerEvent) => {
    if (!start || ev.pointerId !== id) return;
    last = { x: ev.clientX, y: ev.clientY };
    finish(ev, ev.type === 'pointercancel');
  };

  const on: [string, EventListener, AddEventListenerOptions?][] = h.pointer
    ? [
        ['pointerdown', onPointerDown as EventListener],
        ['pointermove', onPointerMove as EventListener],
        ['pointerup', onPointerEnd as EventListener],
        ['pointercancel', onPointerEnd as EventListener],
      ]
    : [
        ['touchstart', onTouchStart as EventListener, { passive: true }],
        ['touchmove', onTouchMove as EventListener, { passive: false }],
        ['touchend', onTouchEnd as EventListener],
        ['touchcancel', onTouchEnd as EventListener],
      ];
  for (const [type, f, o] of on) el.addEventListener(type, f, o);
  return () => {
    cancelAnimationFrame(frame);
    unswallowClick();
    for (const [type, f] of on) el.removeEventListener(type, f);
  };
}
