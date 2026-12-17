// IS home notices as one floating card over the dashboard, one notice at a time.
import { useLayoutEffect, useRef, useState } from 'preact/hooks';
import type { Notice } from './home';
import { hideNotice, visibleNotices } from './notices';

const LEVEL_LABEL: Record<Notice['level'], string> = { crit: 'Důležité', warning: 'Upozornění' };

const HIDDEN_KEY = 'isplus:notices:hidden';

function readHidden(): string[] {
  try {
    const v = JSON.parse(localStorage.getItem(HIDDEN_KEY) ?? '[]');
    return Array.isArray(v) ? v.filter((x) => typeof x === 'string') : [];
  } catch {
    return []; // unreadable preference: show every notice, which is the safe side
  }
}

/** IS notices as one floating card over the view, one notice at a time; a hidden notice stays hidden until IS changes it. */
export function Notices({ notices }: { notices: Notice[] }) {
  const [hidden, setHidden] = useState(readHidden);
  const ref = useRef<HTMLDivElement>(null);
  const visible = visibleNotices(notices, hidden);
  const n = visible[0];
  // The card's height as --toast-h on the shell, so the page keeps room to scroll clear of it and the map ends above it.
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
    localStorage.setItem(HIDDEN_KEY, JSON.stringify(next));
    if (visible.length === 1) {
      // The card goes away with the focused button in it: hand focus to the page instead of <body>.
      const main = ref.current?.closest<HTMLElement>('main');
      main?.setAttribute('tabindex', '-1');
      main?.focus({ preventScroll: true });
    }
    setHidden(next);
  };
  return (
    <div ref={ref} class={`toast notice-${n.level}`} role="status" aria-label="Oznámení z IS">
      <div class="toast-body">
        <strong class="toast-level">
          {LEVEL_LABEL[n.level]}
          {visible.length > 1 && <span class="toast-count"> · 1 z {visible.length}</span>}
        </strong>
        <span class="toast-text">
          {n.parts.map((p, j) => (p.href ? <a key={j} href={p.href}>{p.text}</a> : p.text))}
          {n.opensInIs && (
            <>
              {' '}
              <a href="/auth/?klasicky=1">Otevřít v IS</a>
            </>
          )}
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
