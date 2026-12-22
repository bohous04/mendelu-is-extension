// When the IS search is open: the #hledat hash, so Back (and the Android back button) closes it. Shared by
// the dashboard (Search.tsx) and classic IS pages (content/search.ts), and free of UI code so the small
// search.js can use it before the sheet itself is loaded.

export const SEARCH_HASH = '#hledat';

/** Marks a #hledat history entry as one this page opened, so closing may step back over it. */
const MARK = 'isplusSearch';

const ours = () => (history.state as Record<string, unknown> | null)?.[MARK] === true;
const withoutHash = () => location.pathname + location.search;

export const isShortcut = (e: KeyboardEvent) => e.key.toLowerCase() === 'k' && (e.metaKey || e.ctrlKey) && !e.altKey && !e.shiftKey;

/** The shortcut as this computer's keyboard names it. */
export const SHORTCUT = /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘K' : 'Ctrl K';

/** The key went to a field the student types in (inside a shadow root too): Ctrl/Cmd+K is theirs there. */
function typing(e: KeyboardEvent): boolean {
  const t = e.composedPath()[0];
  if (!(t instanceof Element)) return false;
  return t.matches('input, textarea, select') || (t instanceof HTMLElement && t.isContentEditable);
}

/** The focused element, through open shadow roots. */
function deepActive(): HTMLElement | null {
  let a = document.activeElement;
  while (a?.shadowRoot?.activeElement) a = a.shadowRoot.activeElement;
  return a instanceof HTMLElement ? a : null;
}

/** Closes the search: steps back over the #hledat entry this page opened, else just drops the hash. */
export function closeSearch(): void {
  if (location.hash !== SEARCH_HASH) return;
  if (ours()) {
    // The step back is asynchronous: unmarked, a second close before it has happened only drops the hash
    // (below) instead of stepping back over one entry too many, out of the dashboard.
    history.replaceState({ ...(history.state as object | null), [MARK]: false }, '');
    return history.back();
  }
  history.replaceState(history.state, '', withoutHash());
  dispatchEvent(new HashChangeEvent('hashchange'));
}

/**
 * Calls onChange(open) whenever the search opens or closes, from a #hledat link, Ctrl/Cmd+K, Back or
 * closeSearch(); focus goes back where it was when it closes. Returns the cleanup.
 */
export function watchSearch(onChange: (open: boolean) => void): () => void {
  // A tab that starts on #hledat (a pasted or bookmarked URL) has no entry under it to step back to.
  if (location.hash === SEARCH_HASH) history.replaceState(history.state, '', withoutHash());
  let open = false;
  let returnFocus: HTMLElement | null = null;
  const sync = () => {
    const now = location.hash === SEARCH_HASH;
    // A #hledat link just pushed this entry: it is ours to step back over.
    if (now && !ours()) history.replaceState({ ...(history.state as object | null), [MARK]: true }, '');
    if (now === open) return;
    open = now;
    if (open) returnFocus = deepActive();
    onChange(open);
    if (!open && returnFocus?.isConnected) returnFocus.focus();
  };
  const onKey = (e: KeyboardEvent) => {
    if (!isShortcut(e) || e.defaultPrevented || typing(e) || location.hash === SEARCH_HASH) return;
    e.preventDefault();
    history.pushState({ [MARK]: true }, '', SEARCH_HASH);
    sync();
  };
  addEventListener('hashchange', sync);
  addEventListener('popstate', sync);
  addEventListener('keydown', onKey);
  return () => {
    removeEventListener('hashchange', sync);
    removeEventListener('popstate', sync);
    removeEventListener('keydown', onKey);
  };
}
