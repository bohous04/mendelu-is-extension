// A sideways swipe on the timetable goes to the previous or next day (the phone's one-day view) or week, as
// the day strip and the header's arrows do. Only a clearly sideways move counts, so scrolling the page down a
// slightly slanted path never flips it, and never one an element under the finger can still scroll sideways.
import type { RefObject } from 'preact';
import { useEffect, useLayoutEffect, useRef } from 'preact/hooks';
import { canScrollX, commits, prefersReducedMotion, settleCurve, takeOver, trackSwipe } from '../../app/swipe';

/** How much the sideways move must dominate the vertical one (2: within about 27° of horizontal). */
const RATIO = 2;
/** A flick must still travel this far (px), so a quick sideways twitch of a scrolling thumb is not a swipe. */
const FLICK_MIN = 32;
/** Never more than this far (px) for a slow drag, however wide the timetable. */
const CAP = 96;
/** How far the new day or week slides in from (px). */
const ENTER = 48;
/** A swipe starting this close to the screen's side (px) is the system's (iOS back/forward), not ours. */
const EDGE = 24;

/** `go(1)` must do what picking the next day or week does, `go(-1)` the previous one; `shown` names what is
 * on screen, so a change of it after a swipe slides the new one in. */
export function useTimetableSwipe(box: RefObject<HTMLElement | null>, go: (step: 1 | -1) => void, shown: string) {
  const goRef = useRef(go);
  goRef.current = go;
  // Set by a committed swipe until the new day or week is on screen: the side it slides in from.
  const entering = useRef<1 | -1 | undefined>(undefined);

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    let width = 0;
    let base = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const paint = (x: number, how?: string) => {
      el.style.transition = how ? `transform ${how}, opacity ${how}` : 'none';
      el.style.transform = x ? `translate3d(${x}px, 0, 0)` : '';
      el.style.opacity = x ? String(1 - Math.min(0.5, Math.abs(x) / width)) : '';
    };
    const idle = () => {
      for (const p of ['transition', 'transform', 'opacity', 'will-change']) el.style.removeProperty(p);
      delete el.dataset.swiping;
    };
    const stop = trackSwipe(el, {
      ratio: RATIO,
      // Pointer events: .sch-body leaves vertical scrolling and zoom to the browser (touch-action in
      // schedule.css), so no listener holds up the start of a scroll on the home screen.
      pointer: true,
      start: (_ev, x) => x >= EDGE && x <= innerWidth - EDGE,
      claim: (axis, dx, _dy, ev) => {
        if (axis !== 'x' || canScrollX(ev.target, el, dx)) return false;
        clearTimeout(timer);
        width = el.offsetWidth;
        // A spring-back or the last slide-in still running: the drag carries on from where it has got to.
        base = takeOver(el).x;
        el.style.willChange = 'transform, opacity';
        // Lets the page clip the timetable while it is off to the side (schedule.css), so it never scrolls sideways.
        el.dataset.swiping = '';
        return true;
      },
      move: (dx) => paint(base + dx),
      end: (moved, _dy, { vx }, cancelled) => {
        const dx = base + moved;
        const dir = Math.sign(dx);
        const reduced = prefersReducedMotion();
        if (!cancelled && commits(Math.abs(dx), vx * dir, width, CAP, FLICK_MIN)) {
          // Finger moving left: the next one, coming in from the right.
          const step = dir < 0 ? 1 : -1;
          entering.current = reduced ? undefined : step;
          if (reduced) idle();
          goRef.current(step);
          return;
        }
        if (reduced) return idle();
        const s = settleCurve(Math.abs(dx), -vx * dir);
        paint(0, `${s.ms}ms ${s.easing}`);
        timer = setTimeout(idle, s.ms);
      },
    });
    return () => {
      clearTimeout(timer);
      stop();
    };
  }, [box]);

  // The new day or week is in the DOM now, before it is painted: it slides in from the side the swipe pointed to.
  useLayoutEffect(() => {
    const el = box.current;
    const step = entering.current;
    entering.current = undefined;
    if (!el || !step) return;
    for (const p of ['transition', 'transform', 'opacity', 'will-change']) el.style.removeProperty(p);
    const s = settleCurve(ENTER, 0);
    const a = el.animate([{ transform: `translate3d(${step * ENTER}px, 0, 0)`, opacity: 0 }, {}], { duration: s.ms, easing: s.easing });
    a.onfinish = a.oncancel = () => delete el.dataset.swiping;
  }, [shown]);
}
