// isplus.js: what the mobile app (mobile/ios, mobile/android) injects at document start into every
// top-level is.mendelu.cz page. It installs the extension API shim and then runs the manifest's
// content scripts for this URL, in manifest order, as the browser would for the extension.
import manifest from '../static/manifest.json';
import restyleCss from '../content/restyle.css';
import { findTransport, makeCall, transportPlatform } from './bridge';
import { scriptsFor } from './match';
import { installShim } from './shim';
import { followTheme } from './theme';
import { coverViewport } from './viewport';
import { isDemoAddress } from './demo/address';

const CSS: Record<string, string> = { 'restyle.css': restyleCss };
const JS: Record<string, () => Promise<unknown>> = {
  'restyle.js': () => import('../content/restyle'),
  'app.js': () => import('../content/app'),
  'search.js': () => import('../content/search'),
};

async function run() {
  const native = findTransport();
  if (!native) throw new Error('IS Mendelu+: chybí nativní most aplikace');
  // The demo document (mobile/BRIDGE.md, "Demo mode") only when the native side says it is showing one: the address
  // alone could be a real IS page.
  const inDemo = isDemoAddress(location) && (await makeCall(native)<boolean>('demo.active')) === true;
  const demo = inDemo ? (await import('./demo/session')).openDemo(native) : undefined;
  const call = makeCall(demo?.transport ?? native);
  installShim(call, window, transportPlatform(), !!demo);
  demo?.start(call);
  followTheme(call);
  coverViewport();
  for (const cs of scriptsFor(new URL(location.href), manifest.content_scripts)) {
    for (const file of cs.css ?? []) {
      if (!(file in CSS)) throw new Error(`isplus.js: ${file} z manifestu není v balíčku`);
      const style = document.createElement('style');
      style.dataset.isplus = file;
      style.textContent = CSS[file];
      // At document start <head> does not exist yet; the extension's CSS also comes before the page's own.
      document.documentElement.append(style);
    }
    for (const file of cs.js ?? []) {
      if (!(file in JS)) throw new Error(`isplus.js: ${file} z manifestu není v balíčku`);
      await JS[file]();
    }
  }
  // The login form: offer the demo (in the apps only, for anyone without a MENDELU account, e.g. a store reviewer).
  if (!demo) {
    const offer = () =>
      document.querySelector('form[action="/system/login.pl"]') &&
      import('./demo/offer').then((m) => m.offerDemo(document, call)).catch((e) => console.error('IS Mendelu+: ukázku nejde nabídnout', e));
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', offer, { once: true });
    else offer();
  }
}

if (window === window.top && location.origin === 'https://is.mendelu.cz') {
  run().catch((e) => console.error(e));
}
