// The dashboard's panels (Profil, eduroam, Upozornění): a side panel on a wide screen, a bottom sheet on a
// phone. Each opens on its own hash (#profil, ...) from a link, so Back and the Android back button close
// it, like the search's #hledat. A native modal <dialog>: the page under it is inert, Escape closes it.
import type { ComponentChildren } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { useSheetDrag } from './sheet-drag';

/** history.state key: the panel hash whose entry this page pushed, so closing may step back over it. */
const MARK = 'isplusPanel';

const marked = () => (history.state as Record<string, unknown> | null)?.[MARK];

/** Whether the panel of `hash` is open, and how to close it (back over the entry its link pushed, else drop the hash). */
export function usePanelHash(hash: string): [boolean, () => void] {
  // Closed at first even on a pasted #profil URL: the dashboard puts its tab's hash there as it opens.
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const sync = () => {
      const now = location.hash === hash;
      // A link to the hash just pushed this entry: it is ours to step back over.
      if (now && marked() !== hash) history.replaceState({ ...(history.state as object | null), [MARK]: hash }, '');
      setOpen(now);
    };
    addEventListener('hashchange', sync);
    addEventListener('popstate', sync);
    return () => {
      removeEventListener('hashchange', sync);
      removeEventListener('popstate', sync);
    };
  }, [hash]);
  const close = () => {
    if (location.hash !== hash) return;
    if (marked() === hash) return history.back();
    history.replaceState(history.state, '', location.pathname + location.search);
    dispatchEvent(new HashChangeEvent('hashchange'));
  };
  return [open, close];
}

/** The focused element, through open shadow roots. */
function deepActive(): HTMLElement | null {
  let a = document.activeElement;
  while (a?.shadowRoot?.activeElement) a = a.shadowRoot.activeElement;
  return a instanceof HTMLElement ? a : null;
}

export function Panel({ title, onClose, children }: { title: string; onClose: () => void; children: ComponentChildren }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useSheetDrag(dialog, onClose);
  useEffect(() => {
    const before = deepActive();
    const d = dialog.current!;
    d.showModal();
    return () => {
      if (d.open) d.close();
      if (before?.isConnected) before.focus();
    };
  }, []);
  return (
    <dialog
      ref={dialog}
      class="sp"
      aria-label={title}
      // Escape: close through the history, like every other way out.
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      // The dialog element itself is hit only outside its content, on the backdrop.
      onClick={(e) => e.target === e.currentTarget && onClose()}
      // The browser closes it by itself on an Escape it does not let us cancel: the hash must go too.
      onClose={onClose}
    >
      <div class="sp-in">
        <div class="sheet-handle" aria-hidden="true" />
        <header class="sp-head">
          <h2 class="sp-title">{title}</h2>
          <button type="button" class="btn btn-icon btn-ghost sp-close" onClick={onClose} aria-label="Zavřít" title="Zavřít (Esc)">
            <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
              <path d="M4 4l8 8M12 4l-8 8" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" />
            </svg>
          </button>
        </header>
        <div class="sp-body">{children}</div>
      </div>
    </dialog>
  );
}
