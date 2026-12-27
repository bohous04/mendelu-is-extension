// The phone's tab bar under a gliding finger: the pill follows it over the tabs, the tab under it lights up, and
// letting go opens that one. Nothing opens on the way, so a glide across the bar loads one view, not five.
import type { RefObject } from 'preact';
import { useEffect, useRef } from 'preact/hooks';
import { trackSwipe } from './swipe';

/** The middle of the pill for a finger at `x`, in tabs from the first one's (0) to the last one's; `left` and `width`
 * are the row of `count` equal tabs. */
export function glidePosition(x: number, left: number, width: number, count: number): number {
  return Math.min(count - 1, Math.max(0, ((x - left) / width) * count - 0.5));
}

/** Whether a finger let go at `y` has left the bar (its box from `top` to `bottom`) by more than the bar's height: like on
 * a button, that takes the choice back. */
export const leftBar = (y: number, top: number, bottom: number) => y < top - (bottom - top) || y > bottom + (bottom - top);

/** `active` is the open tab's index; `open` is called with the index the finger let go on, when it is another one. */
export function useTabGlide(nav: RefObject<HTMLElement | null>, enabled: boolean, active: number, open: (index: number) => void) {
  const latest = useRef({ active, open });
  latest.current = { active, open };
  useEffect(() => {
    const el = nav.current;
    if (!el || !enabled) return;
    let from = 0; // where the finger was when the glide was claimed
    let startX = 0;
    let startY = 0;
    let tabs: HTMLElement[] = [];
    let row = { left: 0, width: 1 };
    const at = (x: number) => glidePosition(x, row.left, row.width, tabs.length);
    const show = (x: number) => {
      const p = at(x);
      el.style.setProperty('--tab', String(p));
      tabs.forEach((t, i) => t.toggleAttribute('data-under', i === Math.round(p)));
    };
    const rest = (index: number) => {
      // Set here too: the render writes --tab only when the open tab changed.
      el.style.setProperty('--tab', String(index));
      el.removeAttribute('data-gliding');
      tabs.forEach((t) => t.removeAttribute('data-under'));
    };
    const stop = trackSwipe(el, {
      start: (_ev, x, y) => {
        startX = x;
        startY = y;
        return true;
      },
      // Any direction: a thumb moves in an arc, and the bar has nothing to scroll (touch-action: none in app.css).
      claim: (_axis, dx, dy) => {
        startY += dy;
        tabs = [...el.querySelectorAll<HTMLElement>('[data-tab]')];
        const left = tabs[0].getBoundingClientRect().left;
        row = { left, width: tabs[tabs.length - 1].getBoundingClientRect().right - left };
        from = startX + dx;
        el.setAttribute('data-gliding', '');
        show(from);
        return true;
      },
      move: (dx) => show(from + dx),
      end: (dx, dy, _v, cancelled) => {
        const { active, open } = latest.current;
        const bar = el.getBoundingClientRect();
        const index = cancelled || leftBar(startY + dy, bar.top, bar.bottom) ? active : Math.round(at(from + dx));
        rest(index);
        if (index !== active) open(index);
      },
    });
    return () => {
      stop();
      // The window grew to the computer layout mid-glide.
      if (el.hasAttribute('data-gliding')) rest(latest.current.active);
    };
  }, [enabled]);
}
