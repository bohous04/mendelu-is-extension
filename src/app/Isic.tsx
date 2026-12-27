// The ISIC / canteen balance from WebISKAM (src/lib/webiskam.ts): a strip in Menza, where it is spent, and the list of
// accounts in Profil. Nothing is fetched until the student allows it from the button here (the extension: the optional
// host permission; the apps: a stored consent); then the balance is read when it is shown, at most once a minute.
// Top-up is a link to a new tab (the apps: the system browser); WebISKAM login too, except in the apps, which sign in
// in their own login window (mobile/BRIDGE.md, "WebISKAM").
import type { ComponentChildren } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { useQuery } from '../lib/cache';
import { isDemo, nativeWebiskamLogin } from '../lib/platform';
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

/** Not in the apps' demo: its data is invented, and a balance would need the reviewer's WebISKAM login. */
export const isicAvailable = () => !isDemo();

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
  return isicAvailable() ? <WithAccess variant={variant} /> : null;
}

function WithAccess({ variant }: { variant: Variant }) {
  const [access, setAccess] = useState<Access>('checking');
  const { uid, error: uidError } = useStudentUid();
  const check = () => webiskamGranted().then((g) => setAccess(g ? 'granted' : 'missing'), (e) => setAccess({ error: errorText(e) }));
  useEffect(() => void check(), []);
  useOnVisible(check);

  if (typeof access === 'object') return <Frame variant={variant} body={<p class="isic-err">{access.error}</p>} />;
  // In the apps the answer is there as soon as the click is (no permission page, so no return to this tab to check on).
  if (access === 'missing') return <Frame variant={variant} body={<Ask variant={variant} onAsked={check} />} />;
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

  const nativeLogin = nativeWebiskamLogin();
  const [loginError, setLoginError] = useState<string>();
  /** The app's login window said the login ended, so a balance still signed out means it did not take. */
  const loginEnded = useRef(false);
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
            {/* The stored "signed out" stays when reading the balance again fails: then the failure is what to say. */}
            {konta.error && !konta.loading ? (
              <p class="isic-err">Zůstatek nejde načíst: {errorText(konta.error)}</p>
            ) : (
              <span class="isic-note">
                {loginEnded.current && !konta.loading
                  ? 'Přihlášení do WebISKAM se nepodařilo dokončit. Zkus to znovu.'
                  : 'Zůstatek uvidíš po přihlášení do WebISKAM.'}
              </span>
            )}
            {nativeLogin ? (
              <button
                type="button"
                class="btn btn-sm"
                onClick={() =>
                  nativeLogin().then(
                    (result) => {
                      setLoginError(undefined);
                      // Also after "Zavřít": the student may have signed in on a page the window did not recognise.
                      if (result === 'done') loginEnded.current = true;
                      konta.refresh();
                    },
                    (e) => setLoginError(errorText(e)),
                  )
                }
              >
                Přihlásit do WebISKAM
              </button>
            ) : (
              <a class="btn btn-sm" href={LOGIN_URL} target="_blank" rel="noopener noreferrer" onClick={() => (loggingIn.current = true)}>
                Přihlásit do WebISKAM
              </a>
            )}
            {loginError && <p class="isic-err">{loginError}</p>}
          </>
        }
      />
    );
  loginEnded.current = false; // signed in: a later sign-out is WebISKAM's session ending, not a failed login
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

/**
 * The one way to the permission: a click here opens the extension's page that asks for it (src/static/webiskam.html);
 * in the apps the click itself is the consent.
 */
function Ask({ variant, onAsked }: { variant: Variant; onAsked: () => void }) {
  const [error, setError] = useState<string>();
  return (
    <>
      {variant === 'list' && <p class="isic-note">Zůstatek kont načteme z WebISKAM. Jen ho přečteme, nic tam neměníme.</p>}
      <button type="button" class="btn btn-sm" onClick={() =>
          askForWebiskam().then(
            () => {
              setError(undefined);
              onAsked();
            },
            (e) => setError(errorText(e)),
          )
        }>
        Zobrazit zůstatek ISIC
      </button>
      {error && <p class="isic-err">{error}</p>}
    </>
  );
}
