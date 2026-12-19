// The page the "Zobrazit zůstatek ISIC" button opens (src/lib/webiskam-bg.ts): content scripts cannot ask for a
// permission, and permissions.request must run straight from a click on an extension page. Once granted it goes back
// to the IS tab it was opened from, where the balance then loads.
import { WEBISKAM_ORIGIN } from './lib/webiskam-bg';

const note = document.getElementById('status')!;

document.querySelector('button')!.addEventListener('click', () => {
  chrome.permissions.request({ origins: [WEBISKAM_ORIGIN] }).then(
    async (granted) => {
      if (!granted) {
        note.textContent = 'Přístup nebyl povolen, zůstatek proto IS+ neukáže. Kdykoli to můžeš zkusit znovu.';
        return;
      }
      note.textContent = 'Hotovo. Zůstatek najdeš v IS+ v Menze a v Profilu.';
      try {
        const tab = await chrome.tabs.getCurrent();
        if (tab?.openerTabId === undefined || tab.id === undefined) return;
        await chrome.tabs.update(tab.openerTabId, { active: true });
        await chrome.tabs.remove(tab.id);
      } catch {
        // The IS tab was closed meanwhile: this page stays open with its "Hotovo", which is all there is to say.
      }
    },
    (e: unknown) => {
      note.textContent = `Prohlížeč přístup nepovolil: ${String(e)}`;
    },
  );
});
