// The IS search on classic IS pages: a search button in IS's header and Ctrl/Cmd+K. Kept small, because it
// runs on every IS page: the sheet itself (Preact, the dashboard's styles) loads only when the search
// first opens. On the dashboard home it does nothing; the dashboard has its own search.
import { closeSearch, SEARCH_HASH, watchSearch } from '../app/search-nav';
import { refreshPagesInBackground, BACKGROUND_REFRESH_MS } from '../app/search-refresh';
import { watchScheme } from '../lib/theme';
import type { SheetHost } from '../app/search-sheet';

// search-sheet.js is a web-accessible file of the extension (see build.mjs and manifest.json); the mobile
// apps have no extension files, so their single bundle carries the sheet inline.
const loadSheet = async (): Promise<SheetHost> =>
  (typeof ISPLUS_MOBILE !== 'undefined' && ISPLUS_MOBILE
    ? await import('../app/search-sheet')
    : ((await import(chrome.runtime.getURL('search-sheet.js'))) as typeof import('../app/search-sheet'))
  ).mountSheet();

/** The magnifier, built as nodes: no HTML string parsed on IS pages (AMO's linter flags innerHTML). */
function icon(): SVGSVGElement {
  const ns = 'http://www.w3.org/2000/svg';
  const el = (name: string, attrs: Record<string, string>) => {
    const node = document.createElementNS(ns, name);
    for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
    return node;
  };
  const svg = el('svg', { width: '18', height: '18', viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', 'stroke-width': '1.9', 'stroke-linecap': 'round', 'aria-hidden': 'true' }) as SVGSVGElement;
  svg.append(el('circle', { cx: '11', cy: '11', r: '6.5' }), el('path', { d: 'M16 16l4.5 4.5' }));
  return svg;
}
// The dashboard's .btn.btn-icon; the colours are copies of app.css .root tokens (text, border-strong, surface, surface-2, focus), kept in step by hand.
const BUTTON_CSS = `:host{--fg:#000;--bd:#8a8a8a;--bg:#fff;--hover:#f4f4f4;--focus:#3b6f0a}
:host([data-theme=dark]){--fg:#fff;--bd:#686868;--bg:#0e0e0e;--hover:#1a1a1a;--focus:#96d33f}
a{all:unset;box-sizing:border-box;display:inline-flex;align-items:center;justify-content:center;width:34px;height:34px;border-radius:9px;border:1px solid var(--bd);background:var(--bg);color:var(--fg);cursor:pointer}
a:hover{background:var(--hover)}a:focus-visible{outline:2px solid var(--focus);outline-offset:2px}`;

function addButton(right: Element) {
  const host = document.createElement('span');
  host.setAttribute('style', 'all:initial!important;display:inline-flex!important;align-items:center!important');
  const shadow = host.attachShadow({ mode: 'open' });
  const style = document.createElement('style');
  style.textContent = BUTTON_CSS;
  const link = document.createElement('a');
  link.href = SEARCH_HASH;
  link.setAttribute('aria-label', 'Hledat v IS');
  link.title = 'Hledat v IS (Ctrl+K)';
  link.append(icon());
  shadow.append(style, link);
  watchScheme((scheme) => host.setAttribute('data-theme', scheme));
  right.prepend(host);
  // IS's own search button in the breadcrumb row sat right under ours: two magnifiers. Hidden only here, where
  // ours replaces it (restyle.css never hides IS content); pages without our button keep IS's.
  const crumbSearch = document.querySelector<HTMLElement>('.searchinbreadcrumbs');
  // IS's stylesheet gives it a display that outranks the hidden attribute.
  crumbSearch?.style.setProperty('display', 'none', 'important');
}

function init() {
  // The dashboard home has its own search. It may still step aside once the page has loaded (app.tsx
  // onReady), and then IS's own home shows and gets this one.
  if (document.getElementById('isplus-root')) {
    if (document.readyState !== 'complete') addEventListener('load', () => document.getElementById('isplus-root') || init(), { once: true });
    return;
  }

  let sheet: Promise<SheetHost> | undefined;
  watchSearch((open) => {
    if (!open) return void sheet?.then((s) => s.hide());
    (sheet ??= loadSheet()).then(
      (s) => location.hash === SEARCH_HASH && s.show(),
      (e) => {
        console.error('IS+: hledání se nepodařilo načíst', e);
        sheet = undefined;
        closeSearch();
      },
    );
  });
  setTimeout(refreshPagesInBackground, BACKGROUND_REFRESH_MS);

  // IS's header (#header > .right holds the user menu); pages without it still have Ctrl/Cmd+K.
  const right = document.querySelector('#header > .right');
  if (right) addButton(right);
}

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init, { once: true });
else init();
