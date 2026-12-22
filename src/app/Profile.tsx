// Profil (#profil): the student's own data to copy with a tap, the name as its headline, the viewer's Nastavení
// (Vzhled, the timetable's layout), "Potvrzení o studiu" as a PDF, the way to the eduroam setup (#eduroam), and
// last the unaffiliated note.
// What IS shows in its page header is there at once; login, programme and card number come from two IS pages
// read while the panel is open and kept only in its state.
import { useEffect, useState } from 'preact/hooks';
import { CONFIRMATION_FILE, fetchConfirmation, type DocLang } from '../lib/documents';
import { IsPageError, SessionExpiredError } from '../lib/is';
import { isDemo } from '../lib/platform';
import { fetchPerson, fetchStudyFacts, headerProfile, universityEmail, type Person, type StudyFacts } from '../lib/profile';
import { useStudentUid } from '../lib/student';
import { UNOFFICIAL } from '../lib/unofficial';
import { EDUROAM_HASH, Eduroam } from './Eduroam';
import { Isic, isicAvailable } from './Isic';
import { save } from './Files';
import { CLASSIC_HOME_URL } from '../lib/classic';
import { CopyRow, errorText, Panel, usePanelHash } from './Panel';
import { ScheduleLayoutSwitch } from './ScheduleLayoutSwitch';
import { ThemeSwitch } from './ThemeSwitch';

export const PROFILE_HASH = '#profil';

export function ProfilePanel() {
  const [open, close] = usePanelHash(PROFILE_HASH);
  const [wifi, closeWifi] = usePanelHash(EDUROAM_HASH);
  // Keys: two panels, not one reused, so the eduroam one starts with its own focus. Its only way in is Profil's
  // row, so its way out (Back) leads there.
  if (wifi)
    return (
      <Panel key="eduroam" title="Wi-Fi eduroam" back onClose={closeWifi}>
        {isDemo() ? <p class="pf-note">V ukázce se eduroam nenastavuje: profil se dělá z tvého certifikátu v IS.</p> : <Eduroam />}
      </Panel>
    );
  return open ? (
    <Panel key="profil" title="Profil" onClose={close}>
      <ProfileBody />
    </Panel>
  ) : null;
}

type Loaded<T> = { data?: T; error?: string };

/** One IS read while the panel is open; never stored. */
function useLoad<T>(load: ((signal: AbortSignal) => Promise<T>) | undefined): Loaded<T> {
  const [state, setState] = useState<Loaded<T>>({});
  useEffect(() => {
    if (!load) return;
    const ctl = new AbortController();
    load(ctl.signal).then(
      (data) => ctl.signal.aborted || setState({ data }),
      (e) => ctl.signal.aborted || setState({ error: errorText(e) }),
    );
    return () => ctl.abort();
  }, [!!load]);
  return state;
}

function ProfileBody() {
  const { uid, error: uidError } = useStudentUid();
  const header = headerProfile();
  const person = useLoad<Person>(uid ? (signal) => fetchPerson(uid, signal) : undefined);
  const study = useLoad<StudyFacts>(fetchStudyFacts);
  const pending = (l: Loaded<unknown>) => (l.error || (l === person && uidError) ? 'Nejde načíst' : 'Načítám…');
  const login = person.data?.login;
  return (
    <>
      <ul class="pf-list">
        <CopyRow headline label="Jméno" value={header.name || undefined} note="IS ho v hlavičce neukazuje" />
        <CopyRow label="Studium" value={header.study || undefined} note="IS ho v hlavičce neukazuje" />
        <CopyRow label="Program" value={person.data?.programme || undefined} note={person.data ? 'IS ho neukazuje' : pending(person)} />
        <CopyRow label="E-mail" value={login && universityEmail(login)} note={pending(person)} />
        <CopyRow label="ID studenta" value={uid} note={uidError ? 'Nejde načíst' : 'Načítám…'} />
        <CopyRow label="Login" value={login} note={pending(person)} />
        <CopyRow label="Číslo karty" value={study.data?.card ?? undefined} note={study.data ? 'IS žádnou kartu neeviduje' : pending(study)} />
      </ul>
      <p class="pf-hint">Klepnutím údaj zkopíruješ.</p>
      {(person.error || study.error) && <p class="pf-err">Část údajů nejde načíst: {person.error ?? study.error}</p>}

      <h3 class="pf-section">Nastavení</h3>
      <div class="pf-settings">
        <ThemeSwitch />
        <ScheduleLayoutSwitch />
      </div>

      {isicAvailable() && (
        <>
          <h3 class="pf-section">ISIC a konta</h3>
          <Isic variant="list" />
        </>
      )}

      <h3 class="pf-section">Potvrzení o studiu</h3>
      <Confirmation studium={study.data?.studium} studyError={study.error} />

      <h3 class="pf-section">Wi-Fi</h3>
      <a class="pf-row" href={EDUROAM_HASH}>
        <span>
          <span class="pf-row-name">Nastavit eduroam</span>
          <span class="pf-row-info">Mac, Windows, iPhone, Android, Linux</span>
        </span>
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <path d="M9 6l6 6-6 6" />
        </svg>
      </a>

      <h3 class="pf-section">Klasický IS</h3>
      <a class="pf-row" href={CLASSIC_HOME_URL}>
        <span>
          <span class="pf-row-name">Otevřít klasický IS</span>
          <span class="pf-row-info">Původní úvodní stránka IS</span>
        </span>
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <path d="M9 6l6 6-6 6" />
        </svg>
      </a>

      <p class="pf-unofficial">{UNOFFICIAL}</p>
    </>
  );
}

type DocState = { step: 'idle' } | { step: 'run' } | { step: 'done' } | { step: 'failed'; message: string; plainToo: boolean; maybeMade: boolean };

const LANGS: { lang: DocLang; label: string }[] = [
  { lang: 'cz', label: 'Česky' },
  { lang: 'en', label: 'Anglicky' },
];

/** The two confirmations. Each click asks IS for one document, once; a failed sealed one offers the plain one, never by itself. */
function Confirmation({ studium, studyError }: { studium: string | undefined; studyError: string | undefined }) {
  const [docs, setDocs] = useState<Record<DocLang, DocState>>({ cz: { step: 'idle' }, en: { step: 'idle' } });
  const set = (lang: DocLang, s: DocState) => setDocs((d) => ({ ...d, [lang]: s }));
  const busy = Object.values(docs).some((d) => d.step === 'run');
  // The apps' demo mode: each click would make a document in IS, so the buttons stay off.
  const demo = isDemo();
  const get = async (lang: DocLang, sealed: boolean) => {
    if (!studium || busy || demo) return;
    set(lang, { step: 'run' });
    try {
      const pdf = await fetchConfirmation(studium, lang, sealed);
      const url = URL.createObjectURL(pdf);
      save(url, CONFIRMATION_FILE[lang]);
      // The download has its own copy long before this; the URL only holds memory.
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
      set(lang, { step: 'done' });
    } catch (e) {
      const answered = e instanceof IsPageError || e instanceof SessionExpiredError;
      // IS answered, but not with the sealed PDF (its seal service may be down): the plain one is the student's choice.
      // No answer (network, HTTP error): IS may have made the sealed one all the same, filed in Úložiště dokumentů.
      set(lang, { step: 'failed', message: errorText(e), plainToo: sealed && e instanceof IsPageError, maybeMade: sealed && !answered });
    }
  };
  return (
    <>
      <p class="pf-note">PDF s elektronickou pečetí univerzity. IS ho vytvoří, až klepneš, a uloží ho i do tvého Úložiště dokumentů.</p>
      <div class="pf-docs">
        {LANGS.map(({ lang, label }) => {
          const d = docs[lang];
          return (
            <button key={lang} type="button" class="btn" disabled={!studium || busy || demo} onClick={() => get(lang, true)}>
              {d.step === 'run' ? 'Stahuji…' : label}
            </button>
          );
        })}
      </div>
      {demo && <p class="pf-note">V ukázce se potvrzení nevytváří.</p>}
      {!studium && <p class="pf-note">{studyError ? `Číslo studia nejde načíst: ${studyError}` : 'Načítám číslo studia…'}</p>}
      {LANGS.map(({ lang, label }) => {
        const d = docs[lang];
        if (d.step === 'done')
          return (
            <p key={lang} class="pf-note" role="status">
              {label}: staženo. Další klepnutí vytvoří v IS nové potvrzení.
            </p>
          );
        if (d.step !== 'failed') return null;
        return (
          <p key={lang} class="pf-err">
            {label}: {d.message}
            {d.maybeMade && ' Potvrzení už možná vzniklo, podívej se do Úložiště dokumentů, než klepneš znovu.'}{' '}
            {d.plainToo && (
              <button type="button" class="pf-link" disabled={busy} onClick={() => get(lang, false)}>
                Stáhnout bez pečeti
              </button>
            )}
          </p>
        );
      })}
    </>
  );
}
