// The IS search (src/app/Search.tsx) on classic IS pages: a search button in IS's header, Ctrl/Cmd+K, and
// the sheet itself. On the dashboard home it does nothing; the dashboard renders its own.
import { render } from 'preact';
import appCss from '../app/app.css';
import { Search, SEARCH_HASH, SearchIcon } from '../app/Search';
import { watchScheme } from '../lib/theme';

/** A shadow root with the dashboard's tokens and styles, so IS's CSS cannot reach in or ours out. */
function shadowRoot(host: HTMLElement, rootStyle: string): HTMLElement {
  const shadow = host.attachShadow({ mode: 'open' });
  const style = document.createElement('style');
  style.textContent = appCss;
  const root = document.createElement('div');
  root.className = 'root';
  // .root is the dashboard's full page; here it only carries the tokens.
  root.setAttribute('style', `min-height:0;background:transparent;${rootStyle}`);
  shadow.append(style, root);
  // The Vzhled setting, as on the dashboard (app.css switches its tokens on data-theme).
  watchScheme((scheme) => (root.dataset.theme = scheme));
  return root;
}

function init() {
  // The dashboard home has its own search; when it stepped aside, IS's own home shows and gets this one.
  if (document.getElementById('isplus-root')) return;

  const sheetHost = document.createElement('div');
  sheetHost.id = 'isplus-search';
  sheetHost.setAttribute('style', 'all:initial!important;display:block!important');
  document.documentElement.append(sheetHost);
  render(<Search />, shadowRoot(sheetHost, ''));

  // IS's header (#header > .right holds the user menu); pages without it still have Ctrl/Cmd+K.
  const right = document.querySelector('#header > .right');
  if (right) {
    const buttonHost = document.createElement('span');
    buttonHost.setAttribute('style', 'all:initial!important;display:inline-flex!important;align-items:center!important;margin-right:8px!important');
    right.prepend(buttonHost);
    render(
      <a class="btn btn-icon" href={SEARCH_HASH} aria-label="Hledat v IS" title="Hledat v IS (Ctrl+K)">
        <SearchIcon />
      </a>,
      shadowRoot(buttonHost, 'display:inline-flex'),
    );
  }
}

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init, { once: true });
else init();
