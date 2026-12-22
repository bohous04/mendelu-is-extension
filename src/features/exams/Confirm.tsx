// The confirm step before IS+ registers or unregisters a term, and the result it then reads back from
// IS. Nothing is sent until the student presses the confirm button; while IS answers the dialog stays
// open (Esc does nothing), so the result always lands where the student is looking.
// 'swap' ("Přehlásit") moves the student from the held term `from` to the term with IS's own swap form.
// 'arm' ("Přihlásit automaticky") sends nothing to IS here: confirming arms the term, and the dashboard
// registers it through the same path when IS opens registration (src/lib/autoreg-scheduler.ts).
import { useScrollLock } from '../../app/scroll-lock';
import { useEffect, useRef, useState } from 'preact/hooks';
import { changeRegistration, swapRegistration, TermListChangedError, type RegistrationAction, type RegistrationOutcome } from '../../lib/registration';
import { isDemo } from '../../lib/platform';
import type { Term } from '../../lib/terms';

export type ConfirmRequest = {
  term: Term;
  action: RegistrationAction | 'arm' | 'swap';
  /** 'Algoritmizace · Průběžný test 1' */
  what: string;
  /** 'čt 17. 12. 13:00, Q07 (ČP)' */
  when: string;
  /** 'řádný, 1. opravný' as IS names the attempts the term is for. */
  attempt: string | undefined;
  /** 'po 21. 12. 23:00', the unregistration deadline IS gives. */
  unregUntil: string | undefined;
  /** The term in IS (for a swap, IS's term list with both terms), for a failure or an unknown result. */
  isHref: string;
  /** 'arm': when IS opens registration, 'zítra 8:00'. */
  opens?: string;
  /** 'swap': the held term the student leaves, and its 'čt 7. 1. 12:00, Q04 (ČP)'. */
  from?: { term: Term; when: string };
};

/** error: nothing was sent; `changed` when IS's list no longer matched the dialog (the view behind shows it fresh). */
type Phase = { s: 'ask' } | { s: 'busy' } | { s: 'result'; outcome: RegistrationOutcome } | { s: 'error'; message: string; changed: boolean };

const TEXT = {
  register: {
    title: 'Přihlásit se na termín?',
    go: 'Přihlásit se',
    busy: 'Přihlašuji…',
    note: 'Přihlásíme tě v IS a hned ověříme, že to prošlo.',
    done: 'Přihlášeno',
    doneText: 'IS tě má na termínu',
    failed: 'Přihlášení se nepovedlo',
    failedText: 'V seznamu termínů v IS na něm pořád nejsi.',
  },
  unregister: {
    title: 'Odhlásit se z termínu?',
    go: 'Odhlásit se',
    busy: 'Odhlašuji…',
    note: 'Odhlásíme tě v IS a hned ověříme, že to prošlo.',
    done: 'Odhlášeno',
    doneText: 'IS tě z termínu odhlásil',
    failed: 'Odhlášení se nepovedlo',
    failedText: 'V seznamu termínů v IS jsi na něm pořád přihlášený.',
  },
  swap: {
    title: 'Přehlásit se na tento termín?',
    go: 'Přehlásit se',
    busy: 'Přehlašuji…',
    note: 'Přehlásíme tě v IS jedním krokem a hned ověříme, že to prošlo.',
    done: 'Přehlášeno',
    doneText: 'IS tě má na novém termínu a z původního tě odhlásil',
    failed: 'Přehlášení se nepovedlo',
    failedText: 'V seznamu termínů v IS máš pořád původní termín.',
  },
};

/**
 * A swap that did not end as it should, by which of the two terms the re-read list shows. `changed`: the
 * list is not as it was before, so "the request most likely never left" must not be said.
 */
function swapFailure(req: ConfirmRequest, o: Extract<RegistrationOutcome, { kind: 'failed' }>): { title: string; text: string; changed: boolean } {
  const has = (id: string) => o.list.registered.some((t) => t.id === id);
  if (has(req.term.id)) return { title: 'Přehlášeno, ale původní termín zůstal', text: 'IS tě má na novém termínu a původní ti v seznamu zůstal. Zkontroluj oba v IS.', changed: true };
  if (has(req.from!.term.id)) return { title: TEXT.swap.failed, text: TEXT.swap.failedText, changed: false };
  return { title: 'Nemáš zapsaný ani jeden z termínů', text: 'V seznamu termínů v IS teď není nový ani původní termín. Zkontroluj to hned v IS.', changed: true };
}

export function ConfirmDialog(props: { uid: string; req: ConfirmRequest; onClose: () => void; refocus: () => void; arm?: () => Promise<void> }) {
  const { req } = props;
  const arming = req.action === 'arm';
  const t = TEXT[req.action === 'arm' ? 'register' : req.action];
  const ref = useRef<HTMLDialogElement>(null);
  const resultRef = useRef<HTMLButtonElement>(null);
  const [phase, setPhase] = useState<Phase>({ s: 'ask' });
  const busy = phase.s === 'busy';
  // The apps' demo mode never sends anything to IS: the dialog shows what would happen, its button stays off.
  const demo = isDemo();
  const unmounting = useRef(false);
  useScrollLock();

  useEffect(() => {
    const d = ref.current!;
    const before = (d.getRootNode() as Document | ShadowRoot).activeElement as HTMLElement | null;
    // Focuses the first button, Zrušit: a stray Enter cancels instead of registering.
    d.showModal();
    return () => {
      unmounting.current = true;
      d.close();
      if (before?.isConnected) before.focus();
      else props.refocus();
    };
  }, []);

  useEffect(() => {
    if (phase.s === 'result' || phase.s === 'error') resultRef.current?.focus();
  }, [phase.s]);

  const confirm = async () => {
    if (phase.s !== 'ask' || demo) return;
    setPhase({ s: 'busy' });
    try {
      if (req.action === 'arm') {
        await props.arm!();
        return props.onClose();
      }
      const outcome = req.action === 'swap' ? swapRegistration(props.uid, req.term, req.from!.term) : changeRegistration(props.uid, req.term, req.action);
      setPhase({ s: 'result', outcome: await outcome });
    } catch (e) {
      setPhase({ s: 'error', message: (e as Error).message, changed: e instanceof TermListChangedError });
    }
  };

  // Esc closes, except while IS is answering.
  const onCancel = (e: Event) => {
    e.preventDefault();
    if (!busy) props.onClose();
  };

  // Chromium closes a modal without a cancelable cancel event on a second Esc (its close watcher), so
  // the dialog is opened again while IS answers; any other close is the student closing it.
  const onDialogClose = () => {
    if (unmounting.current) return;
    if (busy) ref.current!.showModal();
    else props.onClose();
  };

  return (
    <dialog ref={ref} class="ex-dlg" aria-labelledby="ex-dlg-h" onCancel={onCancel} onClose={onDialogClose}>
      {phase.s === 'ask' || phase.s === 'busy' ? (
        <>
          <h2 id="ex-dlg-h">{arming ? 'Přihlásit automaticky?' : t.title}</h2>
          <p class="ex-dlg-what">{req.what}</p>
          {req.action === 'swap' ? (
            <>
              <p class="ex-dlg-when">Nový termín: {req.when}</p>
              <p class="ex-dlg-when">Původní termín: {req.from!.when}</p>
            </>
          ) : (
            <p class="ex-dlg-when">{req.when}</p>
          )}
          {req.attempt && <p class="ex-dlg-when">Pokus: {req.attempt}</p>}
          {arming && (
            <>
              <p>Přihlašování se otevírá {req.opens}. V tu chvíli tě na termín přihlásíme a ověříme to v IS.</p>
              <p class="ex-dlg-warn">Jen když tahle stránka zůstane otevřená a zařízení neusne.</p>
            </>
          )}
          {req.action === 'register' && req.unregUntil && <p class="ex-dlg-when">Odhlásit se půjde do {req.unregUntil}.</p>}
          {req.action === 'swap' && req.unregUntil && <p class="ex-dlg-when">Z nového termínu se půjde odhlásit do {req.unregUntil}.</p>}
          {req.action === 'unregister' && <p class="ex-dlg-warn">Tvoje místo se uvolní a může ho hned obsadit někdo jiný.</p>}
          {req.action === 'swap' && <p class="ex-dlg-warn">Místo na původním termínu se uvolní a může ho hned obsadit někdo jiný.</p>}
          <p class="ex-dlg-note" role="status">
            {arming ? (busy ? 'Ukládám…' : demo ? 'V ukázce se na termíny nepřihlašuje.' : undefined) : busy ? 'Čekám na IS a pak ověřím seznam termínů…' : demo ? 'V ukázce se na termíny nepřihlašuje.' : t.note}
          </p>
          <div class="ex-dlg-acts">
            <button class="btn" onClick={props.onClose} disabled={busy}>
              Zrušit
            </button>
            <button class={`btn btn-primary${req.action === 'unregister' ? ' ex-btn-danger' : ''}`} onClick={confirm} disabled={busy || demo} aria-busy={busy}>
              {arming ? 'Přihlásit automaticky' : busy ? t.busy : t.go}
            </button>
          </div>
        </>
      ) : (
        <Result req={req} phase={phase} t={t} buttonRef={resultRef} onClose={props.onClose} />
      )}
    </dialog>
  );
}

function Result(props: {
  req: ConfirmRequest;
  phase: Extract<Phase, { s: 'result' | 'error' }>;
  t: (typeof TEXT)['register'];
  buttonRef: preact.RefObject<HTMLButtonElement | null>;
  onClose: () => void;
}) {
  const { req, t, phase } = props;
  const o = phase.s === 'result' ? phase.outcome : undefined;
  const ok = o?.kind === 'done';
  const changed = phase.s === 'error' && phase.changed;
  const swapFailed = o?.kind === 'failed' && req.action === 'swap' ? swapFailure(req, o) : undefined;
  const title = ok
    ? t.done
    : o?.kind === 'failed'
      ? (swapFailed?.title ?? t.failed)
      : o?.kind === 'expired'
        ? 'Přihlášení do IS vypršelo'
        : o?.kind === 'unverified'
          ? 'Nevím, jestli to prošlo'
          : changed
            ? 'Seznam termínů se mezitím změnil'
            : req.action === 'arm'
              ? 'Automatické přihlášení se nezapnulo'
              : 'Nic se neodeslalo';
  const message = o && 'isMessage' in o ? o.isMessage : undefined;
  const failedText = swapFailed?.text ?? t.failedText;
  return (
    <div role="status" class={`ex-dlg-result ${ok ? 'is-ok' : 'is-bad'}`}>
      <h2 id="ex-dlg-h">
        <span class="ex-dlg-mark" aria-hidden="true">
          {ok ? '✓' : '!'}
        </span>
        {title}
      </h2>
      <p class="ex-dlg-what">{req.what}</p>
      <p class="ex-dlg-when">{req.when}</p>
      <p>
        {ok
          ? `${t.doneText}, ověřeno v seznamu termínů.`
          : o?.kind === 'failed'
            ? o.answered || swapFailed?.changed
              ? failedText
              : `Požadavek se nejspíš neodeslal, IS na něj neodpověděl. ${failedText}`
            : o?.kind === 'expired'
              ? 'IS nic nezměnil. Přihlas se do IS znovu, obnov stránku a zkus to ještě jednou.'
              : o?.kind === 'unverified'
                ? o.signedOut
                  ? 'Nepodařilo se ověřit, přihlas se znovu do IS a zkontroluj seznam termínů.'
                  : 'Seznam termínů se nepodařilo znovu načíst. Než to zkusíš znovu, podívej se na termín v IS.'
                : changed
                  ? `${phase.message} Nic se neodeslalo, seznam za tímto oknem je teď podle IS.`
                  : phase.s === 'error' && phase.message}
      </p>
      {message && (
        <p class="ex-dlg-is">
          IS píše: <q>{message}</q>
        </p>
      )}
      <div class="ex-dlg-acts">
        {!ok && (
          <a class="ex-link" href={req.isHref} target="_blank" rel="noopener">
            {req.action === 'swap' ? 'Otevřít termíny v IS' : 'Otevřít termín v IS'}
          </a>
        )}
        <button ref={props.buttonRef} class="btn" onClick={props.onClose}>
          {ok ? 'Hotovo' : 'Zavřít'}
        </button>
      </div>
    </div>
  );
}
