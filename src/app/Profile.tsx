// Profil (#profil): the student's own data to copy with a tap. What IS shows in its page header is there at
// once; login, programme and card number come from two IS pages read while the panel is open and kept only in
// its state.
import { useEffect, useState } from 'preact/hooks';
import { fetchPerson, fetchStudyFacts, headerProfile, universityEmail, type Person, type StudyFacts } from '../lib/profile';
import { useStudentUid } from '../lib/student';
import { CopyRow, errorText, Panel, usePanelHash } from './Panel';

export const PROFILE_HASH = '#profil';

export function ProfilePanel() {
  const [open, close] = usePanelHash(PROFILE_HASH);
  return open ? (
    <Panel title="Profil" onClose={close}>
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
      <p class="pf-hint">Klepnutím údaj zkopíruješ.</p>
      <ul class="pf-list">
        <CopyRow label="Jméno" value={header.name || undefined} note="IS ho v hlavičce neukazuje" />
        <CopyRow label="E-mail" value={login && universityEmail(login)} note={pending(person)} />
        <CopyRow label="ID studenta" value={uid} note={uidError ? 'Nejde načíst' : 'Načítám…'} />
        <CopyRow label="Login" value={login} note={pending(person)} />
        <CopyRow label="Studium" value={header.study || undefined} note="IS ho v hlavičce neukazuje" />
        <CopyRow label="Program" value={person.data?.programme || undefined} note={person.data ? 'IS ho neukazuje' : pending(person)} />
        <CopyRow label="Číslo karty" value={study.data?.card ?? undefined} note={study.data ? 'IS žádnou kartu neeviduje' : pending(study)} />
      </ul>
      {(person.error || study.error) && <p class="pf-err">Část údajů nejde načíst: {person.error ?? study.error}</p>}
    </>
  );
}
