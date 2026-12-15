// Replaces the IS home page (/auth/) with our dashboard. The original page stays one click away:
// /auth/?klasicky=1 shows the untouched IS home (only for that URL; the next visit to /auth/ shows
// the dashboard again).
//
// Runs at document_start and renders right away, before IS has sent its body: the dashboard
// mounts as a sibling of <body> and the IS markup stays hidden underneath (still in the DOM, so
// the dashboard can read the student's id from the IS header without an extra request).
// When IS answers with its login form, or the dashboard fails to render, it steps aside and IS
// shows through.
import { render } from 'preact';
import { App } from '../app/App';
import appCss from '../app/app.css';
import { Boundary } from '../app/Boundary';

const classic = new URLSearchParams(location.search).has('klasicky');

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

  let active = true;
  const stepAside = () => {
    active = false;
    host.remove();
    hide.remove();
    // restyle.ts flagged the page as dashboard-owned; IS is back, so the restyle background applies again.
    delete document.documentElement.dataset.ispDashboard;
  };
  const onError = (error: unknown) => {
    console.error('IS Mendelu+: přehled se nepodařilo vykreslit, zobrazuji původní IS.', error);
    stepAside();
  };
  const show = () => {
    try {
      render(
        <Boundary onError={onError}>
          <App />
        </Boundary>,
        container,
      );
    } catch (e) {
      onError(e);
    }
  };

  const onReady = () => {
    if (!active) return;
    // An expired session answers /auth/ with the IS login form: step aside so the student can sign in.
    if (isLoginPage()) {
      try {
        render(null, container);
      } finally {
        stepAside();
      }
      return;
    }
    document.title = 'IS Mendelu+';
  };
  // Registered before the first render, so even a render that throws cannot keep IS hidden.
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', onReady, { once: true });
  show();
  if (document.readyState !== 'loading') onReady();
}
