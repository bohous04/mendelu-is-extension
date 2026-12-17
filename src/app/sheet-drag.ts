// Swipe down to close a bottom sheet on a phone: the sheet follows the finger and closes when let go far
// enough down or with a downward flick, otherwise it springs back. Only touch on a phone-sized sheet; the
// mouse and the desktop side panel are left alone.
//
// Touch events and not pointer events: whether a downward move drags the sheet or scrolls its content is
// only known at the first move (content scrolled to its top: drag), and only a cancelable touchmove can
// still keep the browser from scrolling then. Pointer events would need touch-action fixed before the
// touch starts, which takes the content's own scrolling away.
import type { RefObject } from 'preact';
import { useEffect, useRef } from 'preact/hooks';

/** Where the panels are bottom sheets (the schedule panel's phone rule). Touch events alone mean a finger. */
export const SHEET_MEDIA = '(max-width: 760px)';

/** Finger travel before a move counts as a gesture, so a tap that wobbles is still a tap. */
const SLOP = 8;
/** px/ms: a flick this fast closes the sheet whatever the distance. */
const FLICK = 0.5;
/** Duration of the close and spring-back animations (ms). */
const SETTLE_MS = 200;

/** Whether a drag released `dy` px down at `velocity` px/ms (down positive) closes a sheet `height` px tall:
 * past a quarter of the sheet (at most 160 px, so a tall sheet does not need a long drag), or a downward
 * flick that has moved at least the slop. */
export function closesOnRelease(dy: number, velocity: number, height: number): boolean {
  if (dy <= 0) return false;
  if (velocity >= FLICK && dy > SLOP) return true;
  return dy >= Math.min(height / 4, 160);
}

/** Whether anything between `target` and the sheet (both included) is scrolled down, so the move scrolls back. */
function scrolledInside(target: EventTarget | null, sheet: HTMLElement): boolean {
  for (let n = target instanceof Element ? target : null; n; n = n === sheet ? null : n.parentElement) {
    if (n.scrollTop > 0) return true;
  }
  return false;
}

/** Makes `sheet` close by a downward swipe; `onDismiss` must do what the sheet's close button does.
 * `backdrop` fades with the drag. */
export function useSheetDrag(sheet: RefObject<HTMLElement | null>, onDismiss: () => void, backdrop?: RefObject<HTMLElement | null>) {
  // The latest callback without re-subscribing: hosts pass a new arrow every render, and a re-render mid
  // gesture must not drop the drag or the pending close.
  const dismiss = useRef(onDismiss);
  dismiss.current = onDismiss;
  useEffect(() => {
    const el = sheet.current;
    if (!el) return;
    const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
    let start: { x: number; y: number; scrolled: boolean } | undefined;
    let dragging = false;
    let closing = false;
    let samples: { t: number; y: number }[] = [];
    let timer: ReturnType<typeof setTimeout> | undefined;

    const paint = (dy: number, animate: boolean) => {
      const ease = animate && !reduced() ? `transform ${SETTLE_MS}ms ease-out` : 'none';
      el.style.transition = ease;
      el.style.transform = dy ? `translateY(${dy}px)` : '';
      const b = backdrop?.current;
      if (b) {
        b.style.transition = ease.replace('transform', 'opacity');
        b.style.opacity = dy ? String(Math.max(0, 1 - dy / el.offsetHeight)) : '';
      }
    };

    const onStart = (ev: TouchEvent) => {
      if (closing || ev.touches.length !== 1 || !matchMedia(SHEET_MEDIA).matches) {
        start = undefined;
        return;
      }
      const t = ev.touches[0];
      start = { x: t.clientX, y: t.clientY, scrolled: scrolledInside(ev.target, el) };
      dragging = false;
      samples = [{ t: ev.timeStamp, y: t.clientY }];
    };

    const onMove = (ev: TouchEvent) => {
      if (!start) return;
      const t = ev.touches[0];
      const dx = t.clientX - start.x;
      const dy = t.clientY - start.y;
      if (!dragging) {
        if (Math.abs(dx) < SLOP && Math.abs(dy) < SLOP) return;
        // Sideways, upwards, scrolled content, or the browser already scrolling: not ours for this touch.
        if (dy <= 0 || Math.abs(dx) > dy || start.scrolled || !ev.cancelable) {
          start = undefined;
          return;
        }
        dragging = true;
      }
      ev.preventDefault();
      samples = [...samples.filter((s) => ev.timeStamp - s.t < 100), { t: ev.timeStamp, y: t.clientY }];
      paint(Math.max(0, dy), false);
    };

    const onEnd = (ev: TouchEvent) => {
      if (!start || !dragging) {
        start = undefined;
        return;
      }
      const dy = ev.changedTouches[0].clientY - start.y;
      // Speed over the last 100 ms of movement before the release; a finger that stopped first has none.
      const recent = samples.filter((s) => ev.timeStamp - s.t < 100);
      const a = recent[0];
      const b = recent[recent.length - 1];
      const velocity = a && b.t > a.t ? (b.y - a.y) / (b.t - a.t) : 0;
      start = undefined;
      dragging = false;
      if (ev.type === 'touchend' && closesOnRelease(dy, velocity, el.offsetHeight)) {
        closing = true;
        if (reduced()) return dismiss.current();
        paint(el.offsetHeight, true);
        timer = setTimeout(() => dismiss.current(), SETTLE_MS);
      } else paint(0, true);
    };

    el.addEventListener('touchstart', onStart, { passive: true });
    el.addEventListener('touchmove', onMove, { passive: false });
    el.addEventListener('touchend', onEnd);
    el.addEventListener('touchcancel', onEnd);
    return () => {
      clearTimeout(timer);
      el.removeEventListener('touchstart', onStart);
      el.removeEventListener('touchmove', onMove);
      el.removeEventListener('touchend', onEnd);
      el.removeEventListener('touchcancel', onEnd);
    };
  }, [sheet, backdrop]);
}
