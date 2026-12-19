// Firefox only: asks for the host permissions the add-on lacks (see background.ts). permissions.request must run
// straight from the click, so the origins are read before it.
const origins = chrome.runtime.getManifest().host_permissions ?? [];
const note = document.getElementById('status')!;

document.querySelector('button')!.addEventListener('click', () => {
  chrome.permissions.request({ origins }).then(
    (granted) => {
      note.textContent = granted ? 'Hotovo. Otevři IS, třeba is.mendelu.cz/auth/.' : 'Přístup nebyl povolen, IS+ proto v IS nic nezmění.';
    },
    (e: unknown) => {
      note.textContent = `Firefox přístup nepovolil: ${String(e)}`;
    },
  );
});
