// The student's e-osnovy (eLearningové osnovy, elis/student/seznam_osnov.pl), for "Testy a zkoušení": which subjects
// have one, the outline's availability window (its Podrobnosti) and its activities with type, state and the student's
// last access (its Statistiky). Display pages only (.research/eosnovy.md); the outline itself ("Vstup", osnova= and the
// provest=1 it redirects to) is never fetched or linked: src/lib/is.ts refuses both.
//
// Type and state are icons. Each page explains its icons in a legend, so an icon means what the legend next to it
// says: the same data-sysid, else the same glyphs (a row's type icon is the legend's "-small" variant, same glyph).
// An icon the legend does not explain fails the page: a test must never silently read as some other activity.
import { personalKey, type Query } from '../../lib/cache';
import { norm, param, readTable, type IsTable } from '../../lib/html';
import { fetchIsDocument, IsPageError, SessionExpiredError } from '../../lib/is';
import { parseIsDateTime } from '../../lib/time';

const SCRIPT = '/auth/elis/student/seznam_osnov.pl';

export type PeriodIds = { studium: string; obdobi: string };

/** The list of the student's e-osnovy in IS: what the view links to (never an outline itself). */
export const eosnovyUrl = (ids: PeriodIds) => `https://is.mendelu.cz${SCRIPT}?studium=${ids.studium};obdobi=${ids.obdobi};lang=cz`;

type LegendEntry = { sysid: string; glyphs: string; label: string };

/** 'uc-glyph1021+uc-glyph978': the glyphs an icon draws, in a stable order. */
const glyphsOf = (icon: Element) =>
  [...icon.querySelectorAll('use')]
    .map((u) => (u.getAttribute('xlink:href') ?? u.getAttribute('href') ?? '').split('#')[1] ?? '')
    .filter(Boolean)
    .sort()
    .join('+');

/** The page's legend: each icon with the words in the cell after it. */
export function readLegend(doc: Document): LegendEntry[] {
  const content = doc.querySelector('.uisLegend .uisLegendContent');
  if (!content) throw new IsPageError('E-osnovy: stránka nemá legendu ikon.');
  return [...content.querySelectorAll('td')].flatMap((td) => {
    const icon = td.querySelector(':scope > .uf-icon[data-sysid]');
    const label = norm(td.nextElementSibling?.textContent);
    return icon && label ? [{ sysid: icon.getAttribute('data-sysid') ?? '', glyphs: glyphsOf(icon), label }] : [];
  });
}

/** What the legend says an icon means; an icon it does not explain (or explains twice over) is an error. */
export function iconMeaning(icon: Element | null | undefined, legend: LegendEntry[], what: string): string {
  if (!icon) throw new IsPageError(`E-osnovy: ${what} bez ikony.`);
  const sysid = icon.getAttribute('data-sysid') ?? '';
  const exact = legend.find((e) => e.sysid && e.sysid === sysid);
  if (exact) return exact.label;
  const glyphs = glyphsOf(icon);
  const same = glyphs ? legend.filter((e) => e.glyphs === glyphs) : [];
  if (same.length === 1) return same[0].label;
  throw new IsPageError(`E-osnovy: ${what} „${norm(icon.getAttribute('aria-label')) || sysid}“ není v legendě.`);
}

/** The study and period ids of the list, from the page's own link to it (the portal menu's "E-osnovy předmětů"). */
export function parsePeriodIds(doc: Document): PeriodIds {
  const href = doc.querySelector(`a[href^="${SCRIPT}?studium="]`)?.getAttribute('href');
  const studium = param(href, 'studium');
  const obdobi = param(href, 'obdobi');
  if (!studium || !obdobi) throw new IsPageError('E-osnovy: stránka neuvádí studium a období.');
  return { studium, obdobi };
}

export type OutlineRow = {
  /** The outline's id, as its Podrobnosti and Statistiky links carry it. */
  id: string;
  subject: string;
  subjectId: string | undefined;
  /** 'E-test', 'Cvičné testy', ... as the teacher named it. */
  name: string;
  /** The legend's words for the row's state: 'přístupná osnova', 'nepřístupná osnova'. */
  state: string;
};

const findTable = (doc: Document, headers: string[]): IsTable | undefined =>
  [...doc.querySelectorAll('table')].map((t) => readTable(t as HTMLTableElement)).find((t) => !!t && headers.every((h) => t.col(h) >= 0));

/** The list's rows. IS's one-cell "Nenalezena žádná vyhovující data." row is no outline. */
export function parseOutlineList(doc: Document): OutlineRow[] {
  const table = findTable(doc, ['Název předmětu', 'Název osnovy', 'Stav', 'Statistiky']);
  if (!table) throw new IsPageError('E-osnovy: tabulka osnov nenalezena.');
  if (!table.rows.length) return [];
  const legend = readLegend(doc);
  return table.rows.map((row) => {
    if (row.cells.length !== table.headers.length) throw new IsPageError('E-osnovy: řádek tabulky neodpovídá záhlaví.');
    const cell = (name: string) => row.cells[table.col(name)];
    const subjectLink = cell('Název předmětu').querySelector('a[href*="syllabus.pl"]');
    const id = param(cell('Statistiky').querySelector('a[href]')?.getAttribute('href'), 'statistiky');
    const details = param(cell('Podrobnosti')?.querySelector('a[href]')?.getAttribute('href'), 'zobrazit');
    if (!id || (details && details !== id)) throw new IsPageError('E-osnovy: řádek bez odkazu na statistiky osnovy.');
    return {
      id,
      subject: norm((subjectLink ?? cell('Název předmětu')).textContent),
      subjectId: param(subjectLink?.getAttribute('href'), 'predmet'),
      name: norm(cell('Název osnovy').textContent),
      state: iconMeaning(cell('Stav').querySelector('.uf-icon'), legend, 'stav osnovy'),
    };
  });
}

/** Prague wall times 'YYYY-MM-DDTHH:mm'. */
export type Availability = { from: string; to: string };

/**
 * The outline's "Dostupnost" ('1. 9. 2030 00:00 – 5. 2. 2031 23:59'), from its Podrobnosti; null when the page
 * states none. A window that does not read as two moments is an error, never a guess.
 */
export function parseOutlineWindow(doc: Document): Availability | null {
  const values = new Map<string, string>();
  for (const b of doc.querySelectorAll('td > b')) {
    const value = b.parentElement?.nextElementSibling;
    if (value) values.set(norm(b.textContent).replace(/:$/, ''), norm(value.textContent));
  }
  if (!values.has('Název')) throw new IsPageError('E-osnovy: stránka s podrobnostmi osnovy nerozpoznána.');
  const text = values.get('Dostupnost');
  if (text === undefined) return null;
  const parts = text.split(/\s+[–-]\s+/);
  const [from, to] = parts.map((p) => parseIsDateTime(p));
  if (parts.length !== 2 || !from || !to) throw new IsPageError(`E-osnovy: nečitelná dostupnost osnovy „${text}“.`);
  return { from, to };
}

/** The legend's states ('aktivní', 'neproběhlé', 'ukončené', 'bez obsahu'); any other stays 'other' with IS's words. */
export type ActivityState = 'active' | 'notYet' | 'ended' | 'empty' | 'other';

const STATES: Record<string, ActivityState> = { aktivní: 'active', neproběhlé: 'notYet', ukončené: 'ended', 'bez obsahu': 'empty' };

export type Activity = {
  name: string;
  /** The legend's words for its type: 'cvičný test', 'studijní text - e-opora', ... */
  type: string;
  /** The type is a test ('cvičný test'). */
  test: boolean;
  state: ActivityState;
  /** The legend's words for the state. */
  stateLabel: string;
  module: string;
  accesses: number | undefined;
  /** Prague wall time of the student's last access; undefined when IS shows none. */
  lastAccess: string | undefined;
};

/** The activities of an outline's Statistiky (its aggregated listing, as IS opens it). */
export function parseOutlineStats(doc: Document): Activity[] {
  const table = findTable(doc, ['Aktivita', 'Typ', 'Stav', 'Počet', 'Poslední přístup']);
  if (!table) throw new IsPageError('E-osnovy: tabulka aktivit nenalezena.');
  const rows = table.rows.filter((r) => !/^Celkem\b/.test(norm(r.cells[0]?.textContent)));
  if (!rows.length) return [];
  const legend = readLegend(doc);
  return rows.map((row) => {
    if (row.cells.length !== table.headers.length) throw new IsPageError('E-osnovy: řádek aktivity neodpovídá záhlaví.');
    const cell = (name: string) => row.cells[table.col(name)];
    const name = norm(cell('Aktivita').textContent);
    const type = iconMeaning(cell('Typ').querySelector('.uf-icon'), legend, `typ aktivity ${name}`);
    const stateLabel = iconMeaning(cell('Stav').querySelector('.uf-icon'), legend, `stav aktivity ${name}`);
    const count = norm(cell('Počet').textContent);
    if (count && !/^\d+$/.test(count)) throw new IsPageError(`E-osnovy: nečitelný počet přístupů „${count}“.`);
    const last = norm(cell('Poslední přístup').textContent);
    const lastAccess = last && last !== '--' ? parseIsDateTime(last) : undefined;
    if (last && last !== '--' && !lastAccess) throw new IsPageError(`E-osnovy: nečitelný poslední přístup „${last}“.`);
    return {
      name,
      type,
      test: /\btest\b/i.test(type),
      state: STATES[stateLabel.toLowerCase()] ?? 'other',
      stateLabel,
      module: norm(cell('Modul')?.textContent),
      accesses: count ? Number(count) : undefined,
      lastAccess,
    };
  });
}

export type OutlineDetail = { window: Availability | null; activities: Activity[] };
/** One outline; its Podrobnosti or Statistiky failing is kept with it, so the other outlines still show. */
export type Outline = OutlineRow & { detail: { ok: OutlineDetail } | { error: string } };
export type Eosnovy = PeriodIds & { outlines: Outline[] };

const page = (ids: PeriodIds, extra = '') => `${SCRIPT}?studium=${ids.studium};obdobi=${ids.obdobi};${extra}lang=cz`;

/**
 * Two requests for the list (without study and period IS lists no outline, so its own link from the first answer gives
 * them), then two per outline. An expired session or an abort fails the whole load.
 */
async function fetchEosnovy(signal: AbortSignal): Promise<Eosnovy> {
  const ids = parsePeriodIds(await fetchIsDocument(`${SCRIPT}?lang=cz`, signal));
  const rows = parseOutlineList(await fetchIsDocument(page(ids), signal));
  const outlines: Outline[] = [];
  for (const row of rows) {
    try {
      const [window, activities] = await Promise.all([
        fetchIsDocument(page(ids, `zobrazit=${row.id};`), signal).then(parseOutlineWindow),
        fetchIsDocument(page(ids, `statistiky=${row.id};`), signal).then(parseOutlineStats),
      ]);
      outlines.push({ ...row, detail: { ok: { window, activities } } });
    } catch (e) {
      if (signal.aborted || e instanceof SessionExpiredError) throw e;
      outlines.push({ ...row, detail: { error: (e as Error).message } });
    }
  }
  return { ...ids, outlines };
}

/** An hour: outlines and their windows change rarely; a state or a last access moves when the student works in IS. */
export const eosnovyQuery = (uid: string): Query<Eosnovy> => ({ key: personalKey(uid, 'exams:eosnovy:v1'), fetch: fetchEosnovy, fresh: 60 * 60_000 });
