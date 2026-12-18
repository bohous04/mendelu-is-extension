// IS home notices as one card at the top of the view (a floating card above the tab bar on a phone), one at a time.
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import type { Notice } from './home';
import { LEVEL_LABEL, NoticeText, useHiddenNotices } from './notice-ui';
import { hideNotice, visibleNotices } from './notices';
import { SHEET_MEDIA } from './sheet-drag';
import { commits, prefersReducedMotion, settleCurve, takeOver, trackSwipe } from './swipe';

/** IS notices one at a time, "Další ›" pages through them; a hidden notice stays hidden until IS changes it
 * (and is listed under the timetable as "Skrytá upozornění"). */
export function Notices({ notices }: { notices: Notice[] }) {
  const [hidden, setHidden] = useHiddenNotices();
  const [page, setPage] = useState(0);
  const ref = useRef<HTMLDivElement>(null);
  const visible = visibleNotices(notices, hidden);
  // Hiding the last one of several leaves the page past the end: show the one before it.
  const i = Math.min(page, visible.length - 1);
  const n = visible[i];
  // On a phone the card floats over the page: its height as --toast-h on the shell keeps room to scroll clear of it.
  useLayoutEffect(() => {
    const el = ref.current;
    const shell = el?.closest<HTMLElement>('.shell');
    if (!el || !shell) return;
    const ro = new ResizeObserver(() => shell.style.setProperty('--toast-h', `${Math.ceil(el.getBoundingClientRect().height)}px`));
    ro.observe(el);
    return () => {
      ro.disconnect();
      shell.style.removeProperty('--toast-h');
    };
  }, [!!n]);
  const hideRef = useRef<() => void>(undefined);
  useEffect(() => {
    const el = ref.current;
    if (n && el) return swipeAway(el, () => hideRef.current?.());
  }, [!!n]);
  if (!n) return null;
  const hide = () => {
    const next = hideNotice(hidden, n, notices);
    if (visible.length === 1) {
      // The card goes away with the focused button in it: hand focus to the page instead of <body>.
      const main = ref.current?.closest<HTMLElement>('main');
      main?.setAttribute('tabindex', '-1');
      main?.focus({ preventScroll: true });
    }
    setHidden(next);
  };
  hideRef.current = hide;
  const following = (i + 1) % visible.length;
  // A tap anywhere on the card opens the notice (its first link), as a notification does; its own links and
  // buttons keep their jobs, and the keyboard reaches the same link directly.
  const open = (e: MouseEvent) => {
    // Selecting the notice's text with the mouse ends in a click too: that is not a tap on the card.
    if ((e.target as Element).closest('a, button') || getSelection()?.toString()) return;
    const link = ref.current?.querySelector<HTMLAnchorElement>('.toast-text a');
    if (!link) return;
    // Ctrl/Cmd/Shift+click asks for a new tab or window, which a plain .click() of the link would lose.
    if (e.ctrlKey || e.metaKey || e.shiftKey) window.open(link.href, '_blank', 'noopener');
    else link.click();
  };
  const linked = n.opensInIs || n.parts.some((p) => p.href);
  return (
    <div ref={ref} class={`toast notice-${n.level}`} role="status" aria-label="Oznámení z IS" data-linked={linked || undefined} onClick={open}>
      <div class="toast-body">
        <div class="toast-head">
          <strong class="toast-level">
            {LEVEL_LABEL[n.level]}
            {visible.length > 1 && (
              <span class="toast-count">
                {' '}
                · {i + 1} z {visible.length}
              </span>
            )}
          </strong>
        </div>
        <span class="toast-text">
          <NoticeText n={n} />
        </span>
      </div>
      {visible.length > 1 && (
        <button type="button" class="toast-next" onClick={() => setPage(following)} aria-label={`Další oznámení (${following + 1} z ${visible.length})`}>
          Další ›
        </button>
      )}
      <button class="toast-close" type="button" onClick={hide} aria-label="Skrýt oznámení" title="Skrýt, dokud IS oznámení nezmění">
        <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
          <path d="M4 4l8 8M12 4l-8 8" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" />
        </svg>
      </button>
    </div>
  );
}

/** A sideways swipe on the card hides the notice, as its close button does: the card follows the finger,
 * slides off when let go far enough or flicked, otherwise springs back. The next notice, if any, fades in. */
function swipeAway(el: HTMLElement, hide: () => void): () => void {
  let width = 0;
  let base = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const paint = (x: number, how?: string) => {
    el.style.transition = how ? `transform ${how}, opacity ${how}` : 'none';
    el.style.transform = x ? `translate3d(${x}px, 0, 0)` : '';
    el.style.opacity = x ? String(Math.max(0, 1 - Math.abs(x) / width)) : '';
  };
  const idle = () => {
    for (const p of ['transition', 'transform', 'opacity', 'will-change']) el.style.removeProperty(p);
  };
  const stop = trackSwipe(el, {
    // Only where the card floats over the page; in the page's flow (wider screens) it would push the page sideways.
    start: () => matchMedia(SHEET_MEDIA).matches,
    claim: (axis) => {
      if (axis !== 'x') return false;
      clearTimeout(timer);
      width = el.offsetWidth;
      base = takeOver(el).x;
      el.style.willChange = 'transform, opacity';
      return true;
    },
    move: (dx) => paint(base + dx),
    end: (moved, _dy, { vx }, cancelled) => {
      const dx = base + moved;
      const dir = Math.sign(dx);
      const reduced = prefersReducedMotion();
      if (!cancelled && commits(Math.abs(dx), vx * dir, width, 120)) {
        const done = () => {
          hide();
          idle();
          // Another notice takes the card's place (the render runs before the next frame): it comes in as the first did.
          if (!reduced && el.isConnected) el.animate([{ opacity: 0, transform: 'translateY(8px)' }, {}], { duration: 220, easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)' });
        };
        if (reduced) return done();
        const s = settleCurve(width - Math.abs(dx), vx * dir);
        paint(dir * width, `${s.ms}ms ${s.easing}`);
        timer = setTimeout(done, s.ms);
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
}
