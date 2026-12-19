// The ISIC / canteen balance from WebISKAM (src/lib/webiskam.ts): a strip in Menza, where it is spent, and the list of
// accounts in Profil. Nothing is fetched until the student grants the optional permission from the button here; then
// the balance is read when it is shown, at most once a minute. Top-up and WebISKAM login are links to a new tab.
import type { ComponentChildren } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { useQuery } from '../lib/cache';
import { useStudentUid } from '../lib/student';
import {
  askForWebiskam,
  formatKc,
  KONTA_FRESH_MS,
  claimKontaRefresh,
  kontaQuery,
  LOGIN_URL,
  MAIN_ACCOUNT,
  TOPUP_URL,
  webiskamGranted,
  WebiskamPermissionError,
  type Account,
} from '../lib/webiskam';
import { errorText } from './Panel';

/**
 * The apps' WebView cannot read WebISKAM: it would need a native fetch with a WebISKAM login kept in the app
 * (mobile/BRIDGE.md, "WebISKAM"). The demo is the app too, so it does not show the balance either.
 */
export const ISIC_AVAILABLE = !(typeof ISPLUS_MOBILE !== 'undefined' && ISPLUS_MOBILE);

type Variant = 'strip' | 'list';
type Access = 'checking' | 'granted' | 'missing' | { error: string };

/** Calls `fn` each time this IS tab becomes visible again (back from the permission page, WebISKAM or a payment). */
function useOnVisible(fn: () => void) {
  const latest = useRef(fn);
  latest.current = fn;
  useEffect(() => {
    const on = () => document.visibilityState === 'visible' && latest.current();
    document.addEventListener('visibilitychange', on);
    return () => document.removeEventListener('visibilitychange', on);
  }, []);
}

export function Isic({ variant }: { variant: Variant }) {
  return ISIC_AVAILABLE ? <WithAccess variant={variant} /> : null;
}

function WithAccess({ variant }: { variant: Variant }) {
  const [access, setAccess] = useState<Access>('checking');
  const { uid, error: uidError } = useStudentUid();
  const check = () => webiskamGranted().then((g) => setAccess(g ? 'granted' : 'missing'), (e) => setAccess({ error: errorText(e) }));
  useEffect(() => void check(), []);
  useOnVisible(check);

  if (typeof access === 'object') return <Frame variant={variant} body={<p class="isic-err">{access.error}</p>} />;
  if (access === 'missing') return <Frame variant={variant} body={<Ask variant={variant} />} />;
  if (uidError) return <Frame variant={variant} body={<p class="isic-err">{errorText(uidError)}</p>} />;
  if (access === 'checking' || !uid) return <Frame variant={variant} body={<Pending />} />;
  return <Balance uid={uid} variant={variant} onPermissionGone={() => setAccess('missing')} />;
}

function Balance({ uid, variant, onPermissionGone }: { uid: string; variant: Variant; onPermissionGone: () => void }) {
  const konta = useQuery(kontaQuery(uid));
  // A click on "Přihlásit do WebISKAM": the student expects the balance on coming back, not in up to a minute.
  const loggingIn = useRef(false);
  useOnVisible(() => {
    if (loggingIn.current || claimKontaRefresh(konta.fetchedAt, Date.now())) konta.refresh();
    loggingIn.current = false;
  });
  const permissionGone = konta.error instanceof WebiskamPermissionError;
  useEffect(() => {
    if (permissionGone) onPermissionGone();
  }, [permissionGone]);

  const data = konta.data;
  if (!data) {
    if (konta.loading || permissionGone) return <Frame variant={variant} body={<Pending />} />;
    return <Frame variant={variant} body={<Failed message={errorText(konta.error)} retry={konta.refresh} />} />;
  }
  if (data.state === 'signedOut')
    return (
      <Frame
        variant={variant}
        body={
          <>
            <span class="isic-note">Zůstatek uvidíš po přihlášení do WebISKAM.</span>
            <a class="btn btn-sm" href={LOGIN_URL} target="_blank" rel="noopener noreferrer" onClick={() => (loggingIn.current = true)}>
              Přihlásit do WebISKAM
            </a>
          </>
        }
      />
    );
  const main = data.accounts.find((a) => a.name === MAIN_ACCOUNT)!;
  const others = data.accounts.filter((a) => a !== main && a.halere !== 0);
  // A stored balance shown while it is being read again, or after that failed, says how old it is.
  const old = konta.fetchedAt !== undefined && Date.now() - konta.fetchedAt >= KONTA_FRESH_MS && (konta.loading || konta.error);
  const stale = old ? (
    <p class="isic-note">
      Stav z {new Date(konta.fetchedAt!).toLocaleString('cs-CZ', { day: 'numeric', month: 'numeric', hour: 'numeric', minute: '2-digit' })}
      {konta.error ? `, teď nejde obnovit: ${errorText(konta.error)}` : ', načítám nový…'}
    </p>
  ) : null;
  const topUp = main.topUp && (
    <a class="btn btn-sm btn-primary isic-topup" href={TOPUP_URL} target="_blank" rel="noopener noreferrer" title="Dobít Hlavní konto ve WebISKAM">
      Dobít
    </a>
  );
  if (variant === 'strip')
    return (
      <Frame
        variant={variant}
        body={
          <>
            <Amount account={main} />
            {topUp}
            {stale}
          </>
        }
      />
    );
  return (
    <div class="isic" data-variant="list">
      <ul class="isic-accounts">
        {[main, ...others].map((a) => (
          <li key={a.name}>
            <span>{a.name}</span>
            <Amount account={a} />
          </li>
        ))}
      </ul>
      {stale}
      {topUp}
    </div>
  );
}

function Amount({ account }: { account: Account }) {
  return <span class="isic-amount">{formatKc(account.halere)}</span>;
}

/** The label and whatever the state has to say; in Profil the section's heading already names it. */
function Frame({ variant, body }: { variant: Variant; body: ComponentChildren }) {
  return (
    <div class="isic" data-variant={variant} aria-live="polite">
      {variant === 'strip' && (
        <span class="isic-label">
          <strong>ISIC</strong> · {MAIN_ACCOUNT}
        </span>
      )}
      {body}
    </div>
  );
}

function Pending() {
  return (
    <span class="isic-note" aria-busy="true">
      Načítám zůstatek…
    </span>
  );
}

function Failed({ message, retry }: { message: string; retry: () => void }) {
  return (
    <>
      <p class="isic-err">Zůstatek nejde načíst: {message}</p>
      <button type="button" class="btn btn-sm" onClick={retry}>
        Zkusit znovu
      </button>
    </>
  );
}

/** The one way to the permission: a click here opens the extension's page that asks for it (src/static/webiskam.html). */
function Ask({ variant }: { variant: Variant }) {
  const [error, setError] = useState<string>();
  return (
    <>
      {variant === 'list' && <p class="isic-note">Zůstatek kont načteme z WebISKAM. Jen ho přečteme, nic tam neměníme.</p>}
      <button type="button" class="btn btn-sm" onClick={() => askForWebiskam().then(() => setError(undefined), (e) => setError(errorText(e)))}>
        Zobrazit zůstatek ISIC
      </button>
      {error && <p class="isic-err">{error}</p>}
    </>
  );
}
