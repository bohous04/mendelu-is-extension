// The student's own data for the Profil panel, for copying: from the IS page header (no request) and, while
// the panel is open, two IS pages read with no-store and held in component state only (never stored):
// their own person page (login, programme) and "Informace o mém studiu" (card number, study id).
import { fetchIsDocument, IsPageError } from './is';

const norm = (s: string | null | undefined) => (s ?? '').replace(/\s+/g, ' ').trim();

/** Name and study label of the signed-in student, as the IS page header shows them (on the dashboard: the hidden IS markup). */
export function headerProfile(doc: ParentNode = document): { name: string; study: string } {
  return {
    name: norm(doc.querySelector('.user-info a[href*="clovek.pl?id="]')?.textContent),
    study: norm(doc.querySelector('.user-info .ident')?.textContent),
  };
}

export type Person = { login: string; programme: string };

/**
 * The student's own clovek.pl: "Univerzitní e-mail: <login> [at] <server>" (IS hides the address behind [at];
 * the login is the part before it) and the programme line in bold ("B0613AN  Otevřená informatika B-OI").
 * The page also lists a private e-mail, which is deliberately not read.
 */
export function parsePerson(doc: Document): Person {
  const cells = [...doc.querySelectorAll('#stranka td')];
  const mail = cells.find((td) => norm(td.textContent).startsWith('Univerzitní e-mail:'));
  const login = norm(mail?.querySelector('a')?.textContent).match(/^([a-z0-9._-]+) \[at\] /i)?.[1];
  if (!login) throw new IsPageError('Na stránce osoby chybí univerzitní e-mail');
  const programme = norm(cells.map((td) => td.querySelector(':scope > b')).find((b) => b)?.textContent);
  return { login, programme };
}

export type StudyFacts = { studium: string; card: string | null };

/** studium.pl: the study id (its own form's hidden input) and "Číslo karty:" (null when IS lists no card). */
export function parseStudyFacts(doc: Document): StudyFacts {
  const studium = doc.querySelector<HTMLInputElement>('#titulek input[name="studium"]')?.value;
  if (!studium || !/^\d+$/.test(studium)) throw new IsPageError('Na stránce studia chybí jeho číslo');
  const row = [...doc.querySelectorAll('tr')].find((tr) => tr.cells.length === 2 && norm(tr.cells[0].textContent) === 'Číslo karty:');
  return { studium, card: norm(row?.cells[1].textContent) || null };
}

/** The university e-mail of a login: IS writes it as `login [at] <mail server>`; students' public address is login@mendelu.cz. */
export const universityEmail = (login: string) => `${login}@mendelu.cz`;

export const fetchPerson = (uid: string, signal: AbortSignal) =>
  fetchIsDocument(`/auth/lide/clovek.pl?id=${encodeURIComponent(uid)};lang=cz`, signal, { cache: 'no-store' }).then(parsePerson);

export const fetchStudyFacts = (signal: AbortSignal) => fetchIsDocument('/auth/student/studium.pl?lang=cz', signal, { cache: 'no-store' }).then(parseStudyFacts);
