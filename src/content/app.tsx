// Replaces the IS home page (/auth/) with our dashboard. The original page stays one click away:
// /auth/?klasicky=1 shows the untouched IS home (only for that URL; the next visit to /auth/ shows
// the dashboard again).
//
// Runs at document_start and renders right away, before IS has sent its body: the dashboard
// mounts as a sibling of <body> and the IS markup stays hidden underneath (still in the DOM, so
// the dashboard can read the student's id and the home notices from it without an extra request).
// Whenever /auth/ turns out not to be the normal home, or the dashboard fails to render, it steps
// aside: IS shows through, or, where IS's own scripts were silenced (lib/home-scripts.ts), the same URL
// loads once more with them.
import { render } from 'preact';
import { App } from '../app/App';
import appCss from '../app/app.css';
import { Boundary } from '../app/Boundary';
import { isNormalHome, parseHomeNotices, type Notice } from '../app/home';
import { isClassicHome } from '../lib/classic';
import { silenceHomeScripts, unsilencedReload } from '../lib/home-scripts';
import { isDemo, isIosApp } from '../lib/platform';
import { watchScheme } from '../lib/theme';

const classic = isClassicHome(location.search);

// Only the bare home page is replaced; /auth/index.pl?... with other params are real IS pages.
const isHome = location.pathname === '/auth/' || (location.pathname === '/auth/index.pl' && !location.search);

if (!classic && isHome) {
  // Hide IS markup before first paint so the old home page never flashes.
  const hide = document.createElement('style');
  hide.textContent =
    'html{background:#fff}body{display:none!important}html[data-isp-theme=dark]{background:#000}';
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
  // The shadow root cannot see <html>'s attribute, so the dashboard carries the scheme itself.
  watchScheme((scheme) => {
    container.dataset.theme = scheme;
  });

  // The demo document has no IS scripts, and its sessionStorage lives in memory, so unsilencedReload would loop there.
  const silenced = !isDemo() && silenceHomeScripts(document, { ios: isIosApp() });
  let active = true;
  const stepAside = () => {
    active = false;
    if (silenced) {
      // IS's own scripts never ran on this page: load it again as IS sends it, scripts and all.
      let reloading = false;
      try {
        unsilencedReload();
        reloading = true;
      } catch (e) {
        // Only if sessionStorage broke between document start and now: show the page without its scripts
        // rather than keep it hidden; the student can still reload it.
        console.error('IS+: nepodařilo se znovu načíst IS se skripty, zobrazuji stránku bez nich.', e);
      }
      if (reloading) {
        // Until the reload commits, say so instead of leaving the screen blank. This may be the render
        // that just failed (onError), so a failure here only costs the message.
        try {
          render(<p class="reloading">Načítám IS…</p>, container);
        } catch (e) {
          console.error('IS+: hlášku o načítání IS se nepodařilo zobrazit.', e);
        }
        return;
      }
    }
    host.remove();
    hide.remove();
    // restyle.ts flagged the page as dashboard-owned; IS is back, so the restyle background applies again.
    delete document.documentElement.dataset.ispDashboard;
  };
  const onError = (error: unknown) => {
    console.error('IS+: přehled se nepodařilo vykreslit, zobrazuji původní IS.', error);
    stepAside();
  };
  const show = (notices?: Notice[]) => {
    try {
      render(
        <Boundary onError={onError}>
          <App notices={notices} />
        </Boundary>,
        container,
      );
    } catch (e) {
      onError(e);
    }
  };

  const onReady = () => {
    if (!active) return;
    if (!isNormalHome(document)) {
      try {
        render(null, container);
      } finally {
        stepAside();
      }
      return;
    }
    document.title = 'IS+';
    if (!(typeof ISPLUS_MOBILE !== 'undefined' && ISPLUS_MOBILE)) setFavicon();
    show(parseHomeNotices(document, location.href));
  };
  // Registered before the first render, so even a render that throws cannot keep IS hidden.
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', onReady, { once: true });
  show();
  if (document.readyState !== 'loading') onReady();
}

/** Our mark in the tab instead of the IS logo. */
function setFavicon() {
  for (const old of document.querySelectorAll('link[rel~="icon"]')) old.remove();
  const link = document.createElement('link');
  link.rel = 'icon';
  link.type = 'image/svg+xml';
  link.href = chrome.runtime.getURL('favicon.svg');
  document.head.append(link);
}
