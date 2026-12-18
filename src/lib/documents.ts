// "Potvrzení o studiu" (confirmation of study) as a PDF, Czech or English, from IS's "Tisk dokumentů" page.
// Each print makes a document in IS (a sealed one is also filed in the student's Úložiště dokumentů), so it
// runs only from the student's click, once: the documents page is read first (a display page) and IS's own
// print link from it is the one followed (is.ts fetchStudyPdf checks it), never prefetched or retried.
import { fetchIsDocument, fetchStudyPdf, IsPageError } from './is';

export type DocLang = 'cz' | 'en';

export const CONFIRMATION_FILE: Record<DocLang, string> = { cz: 'Potvrzeni_o_studiu.pdf', en: 'Confirmation_of_study.pdf' };

export const documentsPage = (studium: string) => `/auth/student/tisk_dokumentu.pl?studium=${encodeURIComponent(studium)};lang=cz`;

/**
 * IS's print link of the confirmation in `lang` on the documents page: the electronically sealed one
 * (potvrzeni_tisk_el) or the plain one (potvrzeni_tisk). Undefined when IS does not offer it.
 */
export function confirmationLink(doc: Document, lang: DocLang, sealed: boolean, base = 'https://is.mendelu.cz/auth/student/'): URL | undefined {
  const trigger = sealed ? 'potvrzeni_tisk_el=1' : 'potvrzeni_tisk=1';
  for (const a of doc.querySelectorAll<HTMLAnchorElement>('a[href*="tisk_dokumentu.pl?"]')) {
    const url = new URL(a.getAttribute('href')!, base);
    const params = url.search.slice(1).split(/[;&]/);
    if (params.includes(trigger) && params.includes('jazyk=eng') === (lang === 'en')) return url;
  }
  return undefined;
}

/** The confirmation as a PDF (see the top of this file: only from a click). */
export async function fetchConfirmation(studium: string, lang: DocLang, sealed: boolean, signal?: AbortSignal): Promise<Blob> {
  const page = await fetchIsDocument(documentsPage(studium), signal, { cache: 'no-store' });
  const link = confirmationLink(page, lang, sealed);
  if (!link) throw new IsPageError(`IS teď ${sealed ? 'pečetěné ' : ''}potvrzení o studiu nenabízí`);
  return fetchStudyPdf(link, signal);
}
