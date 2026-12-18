// The way into the demo mode: a secondary button under the IS login form, in the apps only (store reviewers have no
// MENDELU account). A tap hands the demo home page to the native side (demo.start), which shows it in a document of
// its own without any request to IS (mobile/BRIDGE.md, "Demo mode").
import { watchScheme } from '../../lib/theme';
import { UNOFFICIAL } from '../../lib/unofficial';
import type { Call } from '../bridge';

const CSS = `:host{all:initial;display:block;margin:20px auto 8px;max-width:420px;padding:0 16px;box-sizing:border-box;
font:15px/1.35 ui-sans-serif,system-ui,-apple-system,'Segoe UI',Roboto,sans-serif;color:inherit}
button{all:unset;box-sizing:border-box;display:block;width:100%;text-align:center;cursor:pointer;padding:12px 16px;border-radius:10px;
border:1.5px solid #3b6f0a;color:#3b6f0a;background:transparent;font-weight:600}
button:focus-visible{outline:2px solid #3b6f0a;outline-offset:2px}button[disabled]{opacity:.6;cursor:default}
p{margin:8px 0 0;text-align:center;font-size:13px;opacity:.75}
p.u{margin-top:14px;font-size:12px}
:host([data-theme=dark]) button{border-color:#96d33f;color:#96d33f}`;

/** Adds the button after the login form; nothing when the page has none. */
export function offerDemo(doc: Document, call: Call): void {
  const form = doc.querySelector('form[action="/system/login.pl"]');
  if (!form || doc.getElementById('isplus-demo-offer')) return;
  const host = doc.createElement('div');
  host.id = 'isplus-demo-offer';
  watchScheme((scheme) => {
    host.dataset.theme = scheme;
  });
  const shadow = host.attachShadow({ mode: 'open' });
  shadow.innerHTML = `<style>${CSS}</style><button type="button">Vyzkoušet ukázku (bez přihlášení)</button><p>Celá aplikace s vymyšlenými daty. Do IS se nic neposílá.</p><p class="u">${UNOFFICIAL}</p>`;
  const button = shadow.querySelector('button')!;
  button.addEventListener('click', async () => {
    button.disabled = true;
    button.textContent = 'Otevírám ukázku…';
    try {
      const { fixturesNow } = await import('./session');
      await call('demo.start', { html: fixturesNow().demoHome() });
    } catch (e) {
      button.disabled = false;
      button.textContent = 'Vyzkoušet ukázku (bez přihlášení)';
      call('toast', { text: `Ukázku se nepodařilo otevřít: ${(e as Error).message}` }).catch(() => {});
    }
  });
  form.after(host);
}
