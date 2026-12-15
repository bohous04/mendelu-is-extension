// Replaces the IS home page (/auth/) with our dashboard. The original page stays one click away:
// /auth/?klasicky=1 shows the untouched IS home for this tab session.
import { render } from 'preact';
import { App } from '../app/App';
import appCss from '../app/app.css';

const CLASSIC_KEY = 'isplus:classic';
const params = new URLSearchParams(location.search);
if (params.has('klasicky')) sessionStorage.setItem(CLASSIC_KEY, '1');
if (params.has('plus')) sessionStorage.removeItem(CLASSIC_KEY);
const classic = sessionStorage.getItem(CLASSIC_KEY) === '1';

// Only the bare home page is replaced; /auth/index.pl?... with other params are real IS pages.
const isHome = location.pathname === '/auth/' || (location.pathname === '/auth/index.pl' && !location.search);

if (!classic && isHome) {
  // Hide IS markup before first paint so the old home page never flashes.
  const hide = document.createElement('style');
  hide.textContent = 'html{background:#0f1115}body{display:none!important}';
  document.documentElement.append(hide);

  const mount = () => {
    const host = document.createElement('div');
    host.id = 'isplus-root';
    document.body.replaceChildren(host);
    document.title = 'IS Mendelu+';
    hide.remove();
    const shadow = host.attachShadow({ mode: 'open' });
    const style = document.createElement('style');
    style.textContent = appCss;
    const container = document.createElement('div');
    container.className = 'root';
    shadow.append(style, container);
    render(<App />, container);
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mount, { once: true });
  else mount();
}
