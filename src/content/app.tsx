// Replaces the IS home page (/auth/) with our dashboard. The original page stays one click away:
// /auth/?klasicky=1 shows the untouched IS home for this tab session.
//
// Runs at document_start and renders right away, before IS has sent its body: the dashboard
// mounts as a sibling of <body> and the IS markup stays hidden underneath (still in the DOM, so
// the schedule can read the student's id from the IS header without an extra request).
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

const isLoginPage = () => !!document.querySelector('form[action="/system/login.pl"], input[name="credential_1"]');

if (!classic && isHome) {
  // Hide IS markup before first paint so the old home page never flashes.
  const hide = document.createElement('style');
  hide.textContent =
    'html{background:#f3f4ef}body{display:none!important}@media(prefers-color-scheme:dark){html{background:#0e110d}}';
  document.documentElement.append(hide);

  const host = document.createElement('div');
  host.id = 'isplus-root';
  // Inline, so page-wide IS (or restyle) rules on div/html cannot reach the host box.
  host.setAttribute('style', 'all:initial!important;display:block!important;min-height:100vh!important');
  document.documentElement.append(host);
  const shadow = host.attachShadow({ mode: 'open' });
  const style = document.createElement('style');
  style.textContent = appCss;
  const container = document.createElement('div');
  container.className = 'root';
  shadow.append(style, container);
  render(<App />, container);

  const onReady = () => {
    // An expired session answers /auth/ with the IS login form: step aside so the student can sign in.
    if (isLoginPage()) {
      render(null, container);
      host.remove();
      hide.remove();
      return;
    }
    document.title = 'IS Mendelu+';
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', onReady, { once: true });
  else onReady();
}
