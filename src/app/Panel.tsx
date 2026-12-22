// The dashboard's panels (Profil, eduroam, Upozornění): a side panel on a wide screen, a bottom sheet on a
// phone. Each opens on its own hash (#profil, ...) from a link, so Back and the Android back button close
// it, like the search's #hledat. A native modal <dialog>: the page under it is inert, Escape closes it.
import type { ComponentChildren } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { SessionExpiredError } from '../lib/is';
import { useScrollLock } from './scroll-lock';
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
    if (marked() === hash) {
      // The step back is asynchronous: unmarked, a second close before it has happened only drops the hash
      // (below) instead of stepping back over one entry too many, out of the dashboard.
      history.replaceState({ ...(history.state as object | null), [MARK]: undefined }, '');
      return history.back();
    }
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

/** `back`: a panel opened from another one, whose way out (Back in the history) leads to it: an arrow, not ✕. */
export function Panel({ title, back, onClose, children }: { title: string; back?: boolean; onClose: () => void; children: ComponentChildren }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useSheetDrag(dialog, onClose);
  useScrollLock();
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
        <header class={back ? 'sp-head sp-head-back' : 'sp-head'}>
          {back && (
            <button type="button" class="btn btn-icon btn-ghost" onClick={onClose} aria-label="Zpět" title="Zpět (Esc)">
              <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
                <path d="M10 3.5L5.5 8l4.5 4.5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" />
              </svg>
            </button>
          )}
          <h2 class="sp-title">{title}</h2>
          {!back && (
            <button type="button" class="btn btn-icon btn-ghost sp-close" onClick={onClose} aria-label="Zavřít" title="Zavřít (Esc)">
              <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
                <path d="M4 4l8 8M12 4l-8 8" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" />
              </svg>
            </button>
          )}
        </header>
        <div class="sp-body">{children}</div>
      </div>
    </dialog>
  );
}

/** A panel's one-line reason for a failed IS read. */
export function errorText(e: unknown): string {
  if (e instanceof SessionExpiredError) return 'Přihlášení do IS vypršelo.';
  // fetch's own failure (no network, blocked): its message is the browser's, in English.
  if (e instanceof TypeError) return 'Spojení s IS selhalo.';
  return (e as Error).message;
}

/** How long a row says "Zkopírováno". */
const COPIED_MS = 1500;

/** One value to copy with a tap: the label, the value, and "Zkopírováno" for a moment after the tap. `headline`: the panel's subject, big and without its label. */
export function CopyRow({ label, value, note, headline }: { label: string; value: string | undefined; note?: string; headline?: boolean }) {
  const [state, setState] = useState<'idle' | 'copied' | 'failed'>('idle');
  useEffect(() => {
    if (state === 'idle') return;
    const t = setTimeout(() => setState('idle'), COPIED_MS);
    return () => clearTimeout(t);
  }, [state]);
  const copy = (e: Event) => {
    if (!value) return;
    const button = e.currentTarget as HTMLButtonElement;
    writeClipboard(value, button).then((ok) => setState(ok ? 'copied' : 'failed'));
  };
  return (
    <li>
      <button type="button" class={headline ? 'cp cp-headline' : 'cp'} onClick={copy} disabled={!value} aria-label={value ? `${label}: ${value}. Zkopírovat` : `${label}: ${note ?? ''}`}>
        <span class="cp-label">{label}</span>
        <span class="cp-value">{value ?? <span class="cp-note">{note}</span>}</span>
        {value && (
          <span class="cp-act" role="status">
            {state === 'copied' ? 'Zkopírováno' : state === 'failed' ? 'Nejde zkopírovat' : <CopyIcon />}
          </span>
        )}
      </button>
    </li>
  );
}

/**
 * Copies `text`; false when the browser would not. Without the Clipboard API (missing, or refused in a WebView)
 * it copies a selected field the old way, next to `button` so it is inside the modal panel and not inert.
 */
async function writeClipboard(text: string, button: HTMLButtonElement): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const field = document.createElement('textarea');
    field.value = text;
    field.readOnly = true;
    field.style.cssText = 'position:fixed;top:0;opacity:0;pointer-events:none';
    button.after(field);
    field.select();
    try {
      return document.execCommand('copy');
    } catch {
      return false;
    } finally {
      field.remove();
      button.focus();
    }
  }
}

const CopyIcon = () => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <rect x="9" y="9" width="11" height="11" rx="2" />
    <path d="M5 15V6a2 2 0 0 1 2-2h9" />
  </svg>
);
