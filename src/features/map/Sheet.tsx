// The card's frame over the map, and the hooks that measure the map area for map.css.
import type { ComponentChildren } from 'preact';
import { useLayoutEffect, useRef } from 'preact/hooks';
import { useSheetDrag } from '../../app/sheet-drag';

/**
 * Sets --mp-top on the map area to its distance from the page top and --mp-cover to how much of the map's bottom a phone's
 * floating tab bar and the notice card above it cover,
 * so the map ends at the window's bottom (scrolling the page over a map would zoom the map instead). Content above the map can
 * change height after the first render, which changes the main column's size.
 */
export function useFitToWindow() {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const fit = () => {
      el.style.setProperty('--mp-top', `${Math.round(el.getBoundingClientRect().top + scrollY)}px`);
      // On a phone the map runs on under the glass tab bar: --mp-cover lifts its controls and the sheet clear of the bar
      // and of the notice card (map.css).
      const root = el.getRootNode() as ParentNode;
      const bar = root.querySelector('.nav')?.getBoundingClientRect().top ?? innerHeight;
      const toast = root.querySelector('.toast')?.getBoundingClientRect().top ?? innerHeight;
      // A computer's side nav and its notice card start in the upper half and cover nothing of the map.
      const covers = [bar, toast].filter((top) => top > innerHeight / 2 && top < innerHeight);
      const bottom = el.getBoundingClientRect().bottom;
      el.style.setProperty('--mp-cover', `${covers.length ? Math.max(0, Math.round(bottom - Math.min(...covers) + 8)) : 0}px`);
    };
    fit();
    const ro = new ResizeObserver(fit);
    const main = el.closest('main');
    // The notice card floats on a phone, so its coming and going changes no size: watched as a child of the column.
    const watchCard = () => {
      const card = main?.querySelector(':scope > .toast');
      if (card) ro.observe(card);
      fit();
    };
    const cards = new MutationObserver(watchCard);
    if (main) {
      ro.observe(main);
      cards.observe(main, { childList: true });
      watchCard();
    }
    addEventListener('resize', fit);
    return () => {
      ro.disconnect();
      cards.disconnect();
      removeEventListener('resize', fit);
    };
  }, []);
  return ref;
}

/** The card beside the map on a desktop; on a phone a sheet over the map's bottom that a swipe down folds away. */
export function Sheet({ onFold, onResize, children }: { onFold: () => void; onResize: () => void; children: ComponentChildren }) {
  const ref = useRef<HTMLElement>(null);
  // Mounted with each unfolding: the hook leaves a dismissed sheet where the swipe took it.
  useSheetDrag(ref, onFold);
  const resized = useRef(onResize);
  resized.current = onResize;
  // Its height as --mp-sheet on the map area: a phone's map controls (floors, zoom, credits) stay above it (map.css).
  useLayoutEffect(() => {
    const el = ref.current;
    const body = el?.closest<HTMLElement>('.mp-body');
    if (!el || !body) return;
    const ro = new ResizeObserver(() => {
      body.style.setProperty('--mp-sheet', `${el.offsetHeight}px`);
      resized.current();
    });
    ro.observe(el);
    return () => {
      ro.disconnect();
      body.style.removeProperty('--mp-sheet');
    };
  }, []);
  return (
    <aside class="mp-panel" ref={ref}>
      <div class="sheet-handle" aria-hidden="true" />
      {children}
    </aside>
  );
}

/**
 * Sets --mp-over on the map area to the bottom edge of the search field over it, so a phone's floor switcher starts
 * under the search (map.css). The next class above the search comes a frame or two late; the results below it do not count.
 */
export function useSearchEdge(body: { current: HTMLElement | null }, top: { current: HTMLElement | null }) {
  useLayoutEffect(() => {
    const b = body.current;
    const t = top.current;
    const field = t?.querySelector('.mp-field');
    if (!b || !t || !field) return;
    const ro = new ResizeObserver(() => b.style.setProperty('--mp-over', `${Math.round(field.getBoundingClientRect().bottom - b.getBoundingClientRect().top)}px`));
    ro.observe(t);
    return () => ro.disconnect();
  }, []);
}
