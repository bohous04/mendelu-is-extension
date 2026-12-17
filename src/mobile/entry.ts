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

const CSS: Record<string, string> = { 'restyle.css': restyleCss };
const JS: Record<string, () => Promise<unknown>> = {
  'restyle.js': () => import('../content/restyle'),
  'app.js': () => import('../content/app'),
  'search.js': () => import('../content/search'),
};

async function run() {
  const transport = findTransport();
  if (!transport) throw new Error('IS Mendelu+: chybí nativní most aplikace');
  const call = makeCall(transport);
  installShim(call, window, transportPlatform());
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
}

if (window === window.top && location.origin === 'https://is.mendelu.cz') {
  run().catch((e) => console.error(e));
}
