// The page under an open panel stays put on a phone: a touch that starts on the backdrop, or reaches the end of the
// panel's own scrolling, would otherwise scroll the page (and in the apps start pull to refresh) behind the panel.
import { useEffect } from 'preact/hooks';
import { SHEET_MEDIA } from './sheet-drag';

/** Panels can stack (a file preview over a lesson): the page is freed when the last one closes. */
let open = 0;
let before = '';

/** Holds the page still while the calling panel is mounted. A desktop keeps its scrollbar, so nothing shifts there. */
export function useScrollLock() {
  useEffect(() => {
    if (!matchMedia(SHEET_MEDIA).matches) return;
    const { style } = document.documentElement;
    if (open++ === 0) {
      before = style.overflow;
      style.overflow = 'hidden';
    }
    return () => {
      if (--open === 0) style.overflow = before;
    };
  }, []);
}
