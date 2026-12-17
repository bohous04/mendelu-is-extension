// The #hledat search state (src/app/search-nav.ts) in a real page: history, hash and key events.
import { closeSearch, SEARCH_HASH, watchSearch } from '../../src/app/search-nav';

let open = false;
let stop: (() => void) | undefined;
const tick = () => new Promise((r) => setTimeout(r, 30));
const snapshot = () => ({ open, hash: location.hash, ours: (history.state as { isplusSearch?: boolean } | null)?.isplusSearch === true });

/** Mounts the watcher on a page whose URL has `hash`. */
export async function start(hash: string) {
  stop?.();
  open = false;
  history.replaceState(null, '', location.pathname + location.search + hash);
  stop = watchSearch((o) => (open = o));
  await tick();
  return snapshot();
}

const ctrlK = () => new KeyboardEvent('keydown', { key: 'k', ctrlKey: true, bubbles: true, composed: true, cancelable: true });

export async function pressCtrlK() {
  dispatchEvent(ctrlK());
  await tick();
  return snapshot();
}

/** Ctrl+K while typing in a page's text field (inside a shadow root, as IS widgets or ours may be). */
export async function pressCtrlKIn(kind: 'input' | 'editable' | 'shadow-input') {
  const host = document.createElement('div');
  document.body.append(host);
  let target: HTMLElement;
  if (kind === 'shadow-input') {
    target = document.createElement('input');
    host.attachShadow({ mode: 'open' }).append(target);
  } else {
    target = document.createElement(kind === 'input' ? 'input' : 'div');
    if (kind === 'editable') target.contentEditable = 'true';
    host.append(target);
  }
  target.dispatchEvent(ctrlK());
  host.remove();
  await tick();
  return snapshot();
}

/** Ctrl+K that the page itself already handled (its own shortcut, on the document). */
export async function pressHandledCtrlK() {
  const take = (e: Event) => e.preventDefault();
  document.addEventListener('keydown', take);
  document.body.dispatchEvent(ctrlK());
  document.removeEventListener('keydown', take);
  await tick();
  return snapshot();
}

/** Opens like the header button does: a link to #hledat. */
export async function clickLink() {
  const a = document.createElement('a');
  a.href = SEARCH_HASH;
  document.body.append(a);
  a.click();
  a.remove();
  await tick();
  return snapshot();
}

export async function close() {
  closeSearch();
  await tick();
  return snapshot();
}
