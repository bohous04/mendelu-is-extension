// The Menza balance strip as in the iPhone app: signed out, the student signs in in the app's own window, and /Konta
// is read again. The bridge and the storage are fakes; the page in between is ours.
import { render } from 'preact';
import { Isic } from '../../src/app/Isic';

const tick = () => new Promise((r) => setTimeout(r, 20));

/** What the strip says before the login and after it, when WebISKAM then answers with `after`. */
export async function login(after: unknown) {
  const store: Record<string, unknown> = { 'isplus:uid': '123456' };
  const replies = [{ ok: true, redirected: true }, after];
  (globalThis as any).chrome = {
    storage: {
      local: {
        get: async (k: string | string[]) => Object.fromEntries([k].flat().filter((x) => x in store).map((x) => [x, store[x]])),
        set: async (o: Record<string, unknown>) => void Object.assign(store, o),
        remove: async (k: string | string[]) => [k].flat().forEach((x) => delete store[x]),
      },
      onChanged: { addListener() {}, removeListener() {} },
    },
    runtime: { sendMessage: async (m: { type: string }) => (m.type === 'webiskam.granted' ? true : m.type === 'webiskam.konta' ? replies.shift() : { ok: false, error: 'not here' }) },
  };
  (globalThis as any).__isplusMobile = { platform: 'ios', demo: false, webiskamLogin: async () => 'done' };
  // The student id, as IS's page header shows it.
  document.body.innerHTML = '<div class="user-info"><a href="/auth/lide/clovek.pl?id=123456"></a></div><div id="host"></div>';
  const host = document.getElementById('host')!;
  render(<Isic variant="strip" />, host);
  const button = () => [...host.querySelectorAll('button')].find((b) => b.textContent === 'Přihlásit do WebISKAM');
  for (let i = 0; i < 100 && !button(); i++) await tick();
  const before = host.textContent;
  if (!button()) return { before };
  button()!.click();
  for (let i = 0; i < 10; i++) await tick();
  return { before, after: host.textContent, canRetry: !!button() };
}
