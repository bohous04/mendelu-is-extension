// IS home notices as one card at the top of the view (a floating card above the tab bar on a phone), one at a time.
import { useLayoutEffect, useRef, useState } from 'preact/hooks';
import type { Notice } from './home';
import { LEVEL_LABEL, NoticeText, useHiddenNotices } from './notice-ui';
import { hideNotice, visibleNotices } from './notices';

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
          {visible.length > 1 && (
            <button type="button" class="toast-next" onClick={() => setPage(following)} aria-label={`Další oznámení (${following + 1} z ${visible.length})`}>
              Další ›
            </button>
          )}
        </div>
        <span class="toast-text">
          <NoticeText n={n} />
        </span>
      </div>
      <button class="toast-close" type="button" onClick={hide} aria-label="Skrýt oznámení" title="Skrýt, dokud IS oznámení nezmění">
        <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
          <path d="M4 4l8 8M12 4l-8 8" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" />
        </svg>
      </button>
    </div>
  );
}
