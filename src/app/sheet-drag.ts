// Swipe down to close a bottom sheet on a phone: the sheet follows the finger and closes when let go far
// enough down or with a downward flick, otherwise it springs back. Only touch on a phone-sized sheet; the
// mouse and the desktop side panel are left alone. The gesture itself is swipe.ts.
import type { RefObject } from 'preact';
import { useEffect, useRef } from 'preact/hooks';
import { commits, prefersReducedMotion, settleCurve, takeOver, trackSwipe, type Settle } from './swipe';

/** Where the panels are bottom sheets (the schedule panel's phone rule). Touch events alone mean a finger. */
export const SHEET_MEDIA = '(max-width: 760px)';

/** Whether a drag released `dy` px down at `velocity` px/ms (down positive) closes a sheet `height` px tall:
 * past a quarter of the sheet (at most 160 px, so a tall sheet does not need a long drag), or a downward
 * flick that has moved at least the slop. */
export function closesOnRelease(dy: number, velocity: number, height: number): boolean {
  return commits(dy, velocity, height, 160);
}

/** Whether anything between `target` and the sheet (both included) is scrolled down, so the move scrolls back. */
function scrolledInside(target: EventTarget | null, sheet: HTMLElement): boolean {
  for (let n = target instanceof Element ? target : null; n; n = n === sheet ? null : n.parentElement) {
    if (n.scrollTop > 0) return true;
  }
  return false;
}

/** Makes `sheet` close by a downward swipe; `onDismiss` must do what the sheet's close button does.
 * `backdrop` fades with the drag. A sheet with a native ::backdrop gets the same fade from the
 * `--sheet-fade` and `--sheet-fade-t` properties set on it (see .ps::backdrop in app.css).
 * A touch on the grab handle (`.sheet-handle`) always drags, even when the content under it is scrolled. */
export function useSheetDrag(sheet: RefObject<HTMLElement | null>, onDismiss: () => void, backdrop?: RefObject<HTMLElement | null>) {
  // The latest callback without re-subscribing: hosts pass a new arrow every render, and a re-render mid
  // gesture must not drop the drag or the pending close.
  const dismiss = useRef(onDismiss);
  dismiss.current = onDismiss;
  useEffect(() => {
    const el = sheet.current;
    if (!el) return;
    let height = 0;
    let base = 0; // where the sheet was when the drag took it (mid opening slide or spring-back)
    let scrolled = false;
    let onHandle = false;
    let closing = false;
    let timer: ReturnType<typeof setTimeout> | undefined;

    /** Moves the sheet `y` px down; with `settle` it animates there (compositor-only: transform, opacity). */
    const paint = (y: number, settle?: Settle) => {
      const how = settle ? `${settle.ms}ms ${settle.easing}` : '';
      el.style.transition = settle ? `transform ${how}` : 'none';
      el.style.transform = y ? `translate3d(0, ${y}px, 0)` : '';
      const fade = y ? String(Math.max(0, 1 - y / height)) : '';
      const b = backdrop?.current;
      if (b) {
        b.style.transition = settle ? `opacity ${how}` : 'none';
        b.style.opacity = fade;
      } else {
        el.style.setProperty('--sheet-fade', fade);
        el.style.setProperty('--sheet-fade-t', settle ? `opacity ${how}` : 'none');
      }
    };
    /** Back to the stylesheet's own state once an animation has ended. */
    const idle = () => {
      for (const p of ['transition', 'will-change', '--sheet-fade', '--sheet-fade-t']) el.style.removeProperty(p);
      backdrop?.current?.style.removeProperty('transition');
    };

    const stop = trackSwipe(el, {
      start: (ev) => {
        if (closing || !matchMedia(SHEET_MEDIA).matches) return false;
        onHandle = ev.target instanceof Element && !!ev.target.closest('.sheet-handle');
        scrolled = scrolledInside(ev.target, el);
        return true;
      },
      // Sideways, upwards or scrolled content: the browser's scroll, not ours.
      claim: (axis, _dx, dy) => {
        if (axis !== 'y' || dy <= 0 || (scrolled && !onHandle)) return false;
        clearTimeout(timer);
        height = el.offsetHeight;
        // An opening slide or a spring-back still running: the drag carries on from where it has got to.
        base = Math.max(0, takeOver(el).y);
        for (const a of backdrop?.current?.getAnimations() ?? []) a.finish();
        el.style.willChange = 'transform';
        return true;
      },
      move: (_dx, dy) => paint(Math.max(0, base + dy)),
      end: (_dx, moved, { vy }, cancelled) => {
        const dy = Math.max(0, base + moved);
        const reduced = prefersReducedMotion();
        if (!cancelled && closesOnRelease(dy, vy, height)) {
          closing = true;
          if (reduced) return dismiss.current();
          const s = settleCurve(height - dy, vy);
          paint(height, s);
          // Unmounted only once it is out of sight, so neither the sheet nor the backdrop pops.
          timer = setTimeout(() => dismiss.current(), s.ms);
          return;
        }
        const s = reduced ? undefined : settleCurve(dy, -vy);
        paint(0, s);
        timer = setTimeout(idle, s?.ms ?? 0);
      },
    });
    return () => {
      clearTimeout(timer);
      stop();
    };
  }, [sheet, backdrop]);
}
