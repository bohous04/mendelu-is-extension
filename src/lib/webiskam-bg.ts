// The background script's side of the WebISKAM balance (src/lib/webiskam.ts): content scripts cannot fetch another
// origin or touch chrome.permissions, so they ask here. Read-only by construction: the one request this file can
// send is a GET of KONTA_URL, a fixed address (no URL comes in with the message), never followed through a redirect,
// and only while the student has granted the optional host permission. Kept free of UI code (it is in background.js).

export const WEBISKAM_ORIGIN = 'https://webiskam.mendelu.cz/*';
export const KONTA_URL = 'https://webiskam.mendelu.cz/Konta';

/** Messages from content scripts. */
export type WebiskamMessage = { type: 'webiskam.granted' } | { type: 'webiskam.ask' } | { type: 'webiskam.konta' };

/** The answer to webiskam.konta. `redirected`: WebISKAM sent the request elsewhere (its login), which we do not follow. */
export type KontaReply =
  | { ok: true; redirected: true }
  | { ok: true; redirected: false; text: string }
  | { ok: false; error: string; permission?: true };

/** A WebISKAM that does not answer ends as an error, not as a balance waiting forever. */
const TIMEOUT_MS = 20_000;

const granted = () => chrome.permissions.contains({ origins: [WEBISKAM_ORIGIN] });

export async function fetchKontaPage(): Promise<KontaReply> {
  // Checked before every request: without the permission the fetch would still go out (with cookies) and only its
  // answer would be withheld.
  if (!(await granted())) return { ok: false, error: 'IS+ nemá povolený přístup k WebISKAM.', permission: true };
  let res: Response;
  try {
    // redirect: 'manual': a signed-out student is redirected to /Prihlaseni or Shibboleth.sso; following it would send
    // requests beyond /Konta (into the SAML login), so the redirect itself is the answer.
    res = await fetch(KONTA_URL, { method: 'GET', credentials: 'include', redirect: 'manual', cache: 'no-store', signal: AbortSignal.timeout(TIMEOUT_MS) });
  } catch (e) {
    return { ok: false, error: `WebISKAM neodpovídá (${String(e)})` };
  }
  if (res.type === 'opaqueredirect' || (res.status >= 300 && res.status < 400)) return { ok: true, redirected: true };
  if (!res.ok) return { ok: false, error: `WebISKAM: HTTP ${res.status}` };
  return { ok: true, redirected: false, text: await res.text() };
}

/** The page that asks for the permission, next to the tab it was asked from (permissions.request needs a click on an extension page). */
async function openGrantPage(tab: chrome.tabs.Tab | undefined): Promise<true> {
  await chrome.tabs.create({ url: chrome.runtime.getURL('webiskam.html'), openerTabId: tab?.id, index: tab ? tab.index + 1 : undefined });
  return true;
}

/** Answers a WebISKAM message; false for any other message, so the caller's other handlers get it. */
export function onWebiskamMessage(msg: { type?: string } | undefined, sender: chrome.runtime.MessageSender, reply: (v: unknown) => void): boolean {
  const job =
    msg?.type === 'webiskam.granted' ? granted() : msg?.type === 'webiskam.ask' ? openGrantPage(sender.tab) : msg?.type === 'webiskam.konta' ? fetchKontaPage() : undefined;
  if (!job) return false;
  job.then(reply, (e) => reply({ ok: false, error: String(e) }));
  return true; // async response
}
