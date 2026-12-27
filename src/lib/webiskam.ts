// The ISIC / canteen account balance from WebISKAM (webiskam.mendelu.cz, the dorms and canteens system; Shibboleth
// login with the university account). Read-only, approved by the owner on 2026-12-19 (AGENTS.md, Rules): the only
// request ever sent there is a GET of /Konta, made by the background script (src/lib/webiskam-bg.ts) with the
// optional host permission the student grants from the "Zobrazit zůstatek ISIC" button. Top-up and login are plain
// links the student opens in a new tab; we never fill, post or automate a form there.
import { personalKey, type Query } from './cache';
import type { KontaReply, WebiskamMessage } from './webiskam-bg';

export const TOPUP_URL = 'https://webiskam.mendelu.cz/Platby/NabitiKonta/0';
export const LOGIN_URL = 'https://webiskam.mendelu.cz/Prihlaseni/AuthShibb';
export const MAIN_ACCOUNT = 'Hlavní konto';

/** One row of the Konta page; the amount in haléře, so nothing is lost to floating point. */
export type Account = { name: string; halere: number; topUp: boolean };
export type Konta = { state: 'ok'; accounts: Account[] } | { state: 'signedOut' };

/** The Konta page did not look as expected: shown as an error, never as a balance of 0. */
export class KontaParseError extends Error {}

/** The student has not granted the optional host permission (or withdrew it). */
export class WebiskamPermissionError extends Error {}

const space = /[\s  ]+/g;

const CZECH = /^([-−])?(\d{1,3}(?: \d{3})+|\d+)(?:,(\d{1,2}))?$/;
const ENGLISH = /^([-−])?(\d{1,3}(?:,\d{3})+|\d+)(?:\.(\d{1,2}))?$/;

/**
 * "1 234,50 Kč" (thousands by a space or NBSP, decimals by a comma) → 123450 haléřů; anything else throws. `english`:
 * a page in English may also write "1,234.50 Kč" or "CZK 1,234.50"; only there, as "12,505" means nothing in Czech.
 */
export function parseAmount(text: string, english = false): number {
  const t = text.replace(space, ' ').trim();
  const number = /^(.+) (?:Kč|CZK)$/.exec(t)?.[1] ?? (english ? /^(?:Kč|CZK) ?(.+)$/.exec(t)?.[1] : undefined) ?? '';
  const m = (english ? ENGLISH.exec(number) : null) ?? CZECH.exec(number);
  if (!m) throw new KontaParseError(`neznámá částka „${text.trim()}“`);
  const halere = Number(m[2].replace(/[ ,]/g, '')) * 100 + Number((m[3] ?? '0').padEnd(2, '0'));
  return m[1] ? -halere : halere;
}

/**
 * The accounts on WebISKAM's /Konta. Each is a `div.row.vyskaRiadkuKonto`: its first column the name, `.text-right`
 * the amount, maybe a top-up link. No such row means WebISKAM did not show the student's page (its login), unless
 * the page has WebISKAM's logout form: then the student is signed in and the page changed, a parse error like rows
 * that do not read or a missing "Hlavní konto". That one is known by its top-up link (TOPUP_URL), because its name is
 * in the language of the student's device.
 */
export function parseKonta(doc: Document): Konta {
  const rows = [...doc.querySelectorAll('div.row.vyskaRiadkuKonto')];
  if (!rows.length) {
    if (doc.querySelector('form[action="/Prihlaseni/LogOut"]')) throw new KontaParseError('na stránce Konta nejsou žádná konta');
    return { state: 'signedOut' };
  }
  const english = doc.documentElement.lang.startsWith('en');
  const accounts = rows.map((row): Account => {
    const shown = (row.firstElementChild?.textContent ?? '').replace(space, ' ').trim();
    const name = shown && row.querySelector(`a[href="${new URL(TOPUP_URL).pathname}"]`) ? MAIN_ACCOUNT : shown;
    const amount = row.querySelector('.text-right')?.textContent;
    if (!name || amount == null) throw new KontaParseError('řádek konta bez názvu nebo částky');
    return { name, halere: parseAmount(amount, english), topUp: row.querySelector('a[href^="/Platby/NabitiKonta/"]') !== null };
  });
  if (!accounts.some((a) => a.name === MAIN_ACCOUNT)) throw new KontaParseError(`na stránce chybí „${MAIN_ACCOUNT}“`);
  return { state: 'ok', accounts };
}

/** What the background's answer means; the page itself is parsed here, where there is a DOMParser. */
export function kontaFromReply(reply: KontaReply | undefined, parse: (html: string) => Document): Konta {
  if (!reply) throw new Error('rozšíření neodpovědělo');
  if (!reply.ok) throw reply.permission ? new WebiskamPermissionError(reply.error) : new Error(reply.error);
  if (reply.redirected) return { state: 'signedOut' };
  return parseKonta(parse(reply.text));
}

const send = <T>(msg: WebiskamMessage): Promise<T> => chrome.runtime.sendMessage(msg);

export async function webiskamGranted(): Promise<boolean> {
  const v = await send<boolean | { error?: string }>({ type: 'webiskam.granted' });
  if (typeof v !== 'boolean') throw new Error(`povolení k WebISKAM nejde ověřit (${v?.error ?? 'bez odpovědi'})`);
  return v;
}

/** Opens the extension's page that asks for the permission (content scripts cannot ask themselves). */
export async function askForWebiskam(): Promise<void> {
  const v = await send<true | { error?: string }>({ type: 'webiskam.ask' });
  if (v !== true) throw new Error(`stránku s povolením nejde otevřít (${v?.error ?? 'bez odpovědi'})`);
}

/** When this page last asked for /Konta, whichever view asked and whatever came of it. */
let lastAsked: number | undefined;

export async function fetchKonta(): Promise<Konta> {
  lastAsked = Date.now();
  return kontaFromReply(await send<KontaReply>({ type: 'webiskam.konta' }), (html) => new DOMParser().parseFromString(html, 'text/html'));
}

/** Refreshed when the balance is shown, at most once a minute. */
export const KONTA_FRESH_MS = 60_000;

/**
 * Whether the balance may be read again as it comes back into view: a minute after the stored balance (`fetchedAt`)
 * and after this page's last request, failed or still running. A yes claims the slot, so the Menza strip and Profil
 * open together send one request. Nothing stored and nothing asked yet: the first load is still on its way.
 */
export function claimKontaRefresh(fetchedAt: number | undefined, now: number): boolean {
  const last = Math.max(fetchedAt ?? -Infinity, lastAsked ?? -Infinity);
  if (last === -Infinity || now - last < KONTA_FRESH_MS) return false;
  lastAsked = now;
  return true;
}

export const kontaQuery = (uid: string): Query<Konta> => ({ key: personalKey(uid, 'webiskam:konta'), fetch: fetchKonta, fresh: KONTA_FRESH_MS });

/** "312,50 Kč", "1 200 Kč" */
export const formatKc = (halere: number) =>
  `${(halere / 100).toLocaleString('cs-CZ', { minimumFractionDigits: halere % 100 ? 2 : 0, maximumFractionDigits: 2 })}\u00a0Kč`;
