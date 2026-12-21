// "Přihlásit automaticky" at the dashboard level: runs the scheduler (src/lib/autoreg-scheduler.ts) whatever tab
// is open, keeps the screen awake while a term is armed, and shows the banner and the results at the top of the view.
import { useEffect, useState } from 'preact/hooks';
import { autoregKey, isActive, readAutoreg, sendAutoregOp, type ArmedTerm } from '../lib/autoreg';
import { startAutoreg } from '../lib/autoreg-scheduler';
import { isDemo } from '../lib/platform';
import { useStudentUid } from '../lib/student';

/** The stored armed terms and notices of `uid`, kept current across tabs; undefined until read. */
export function useAutoreg(uid: string | undefined): ArmedTerm[] | undefined {
  const [terms, setTerms] = useState<ArmedTerm[]>();
  useEffect(() => {
    if (!uid) return;
    let live = true;
    const key = autoregKey(uid);
    const load = () =>
      readAutoreg(uid).then(
        // The poll lease is rewritten every few seconds: re-render only when the terms changed.
        (d) => live && setTerms((prev) => (JSON.stringify(prev) === JSON.stringify(d.terms) ? prev : d.terms)),
        (e) => console.warn('IS+: automatické přihlášení nejde přečíst', e),
      );
    const onChanged = (changes: Record<string, chrome.storage.StorageChange>, area: string) => area === 'local' && key in changes && load();
    chrome.storage.onChanged.addListener(onChanged);
    load();
    return () => {
      live = false;
      chrome.storage.onChanged.removeListener(onChanged);
    };
  }, [uid]);
  return terms;
}

/** Keeps the screen on while `on` (Screen Wake Lock, where the browser has it); the browser drops it when the page hides. */
function useWakeLock(on: boolean) {
  useEffect(() => {
    const wl = (navigator as Navigator & { wakeLock?: { request(type: 'screen'): Promise<WakeLockSentinel> } }).wakeLock;
    if (!on || !wl) return;
    let sentinel: WakeLockSentinel | undefined;
    let live = true;
    const take = () => {
      if (document.visibilityState !== 'visible' || (sentinel && !sentinel.released)) return;
      wl.request('screen').then(
        (s) => {
          if (live) sentinel = s;
          else s.release().catch(() => undefined);
        },
        // Not allowed here (battery saver, a policy): the banner still asks the student to keep the device awake.
        (e) => console.warn('IS+: obrazovku nejde nechat rozsvícenou', e),
      );
    };
    take();
    document.addEventListener('visibilitychange', take);
    return () => {
      live = false;
      document.removeEventListener('visibilitychange', take);
      sentinel?.release().catch(() => undefined);
    };
  }, [on]);
}

export function AutoRegister() {
  // Polls IS and may register on its own: never under an id the header has not confirmed yet.
  const { uid } = useStudentUid({ waitForHeader: true });
  // The apps' demo mode never sends anything to IS: nothing can be armed there.
  return uid && !isDemo() ? <AutoRegisterFor uid={uid} /> : null;
}

function AutoRegisterFor({ uid }: { uid: string }) {
  const terms = useAutoreg(uid);
  useEffect(() => startAutoreg(uid), [uid]);
  const active = terms?.filter(isActive) ?? [];
  useWakeLock(active.length > 0);
  const notices = terms?.filter((t) => !isActive(t)) ?? [];
  if (!active.length && !notices.length) return null;
  return (
    <div class="autoreg-stack">
      {active.length > 0 && (
        <p class="autoreg autoreg-wait" role="status">
          <span class="autoreg-dot" aria-hidden="true" />
          <span>
            <strong>{active.some((t) => t.state === 'firing') ? 'Automaticky přihlašuji' : 'Automatické přihlášení čeká'}</strong>
            {' · '}nezavírej tuto stránku a nenech zařízení usnout
          </span>
        </p>
      )}
      {notices.map((t) => (
        <Outcome key={t.termId} uid={uid} t={t} />
      ))}
    </div>
  );
}

const TITLE: Record<Exclude<ArmedTerm['state'], 'armed' | 'firing'>, string> = {
  done: 'Automaticky přihlášeno',
  failed: 'Automatické přihlášení se nepovedlo',
  unknown: 'Nevím, jestli automatické přihlášení prošlo',
  missed: 'Automatické přihlášení neproběhlo',
};

function Outcome({ uid, t }: { uid: string; t: ArmedTerm }) {
  const state = t.state as keyof typeof TITLE;
  const ok = state === 'done';
  const dismiss = () => sendAutoregOp(uid, { op: 'dismiss', termId: t.termId }).catch((e) => console.warn('IS+: oznámení nejde zavřít', e));
  return (
    <div class={`autoreg autoreg-${state}`} role={ok ? 'status' : 'alert'}>
      <span class="autoreg-mark" aria-hidden="true">
        {ok ? '✓' : '!'}
      </span>
      <div class="autoreg-body">
        <strong>{TITLE[state]}</strong>
        <span>
          {t.what}, {t.when}
        </span>
        <span>
          {t.message}
          {state === 'unknown' && ' Zkontroluj termín v IS.'}
        </span>
        {t.isMessage && (
          <span>
            IS píše: <q>{t.isMessage}</q>
          </span>
        )}
        {!ok && (
          <a href={t.isHref} target="_blank" rel="noopener">
            Otevřít termín v IS
          </a>
        )}
      </div>
      <button type="button" class="autoreg-close" onClick={dismiss} aria-label="Zavřít oznámení" title="Zavřít">
        <svg viewBox="0 0 16 16" aria-hidden="true">
          <path d="m4 4 8 8M12 4l-8 8" />
        </svg>
      </button>
    </div>
  );
}
