// The search sheet for classic IS pages, loaded by content/search.ts the first time the search opens
// (web-accessible search-sheet.js; inlined into the mobile apps' isplus.js). The dashboard renders
// SearchSheet itself and never loads this.
import { render } from 'preact';
import { readPalette, watchScheme } from '../lib/theme';
import appCss from './app.css';
import palettesCss from './palettes.css';
import { closeSearch } from './search-nav';
import { SearchSheet } from './Search';

export type SheetHost = { show: () => void; hide: () => void };

export function mountSheet(): SheetHost {
  const host = document.createElement('div');
  host.id = 'isplus-search';
  host.setAttribute('style', 'all:initial!important;display:block!important');
  document.documentElement.append(host);
  const shadow = host.attachShadow({ mode: 'open' });
  // One parsed copy of the dashboard's tokens and styles, so IS's CSS cannot reach in or ours out.
  const sheet = new CSSStyleSheet();
  sheet.replaceSync(appCss + palettesCss);
  shadow.adoptedStyleSheets = [sheet];
  const root = document.createElement('div');
  root.className = 'root';
  const palette = readPalette();
  if (palette) root.dataset.palette = palette;
  // .root is the dashboard's full page; here it only carries the tokens.
  root.setAttribute('style', 'min-height:0;background:transparent');
  shadow.append(root);
  // The Vzhled setting, as on the dashboard (app.css switches its tokens on data-theme).
  watchScheme((scheme) => (root.dataset.theme = scheme));
  return {
    show: () => render(<SearchSheet close={closeSearch} />, root),
    hide: () => render(null, root),
  };
}
