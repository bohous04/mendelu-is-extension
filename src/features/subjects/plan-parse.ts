// Pure parsers of the study plan ("Kontrola plánu", studijni_povinnosti.pl) and of the e-index of all periods.
// The page's layout is described in .research/study-plan.md. A row the plan parser does not know is an error:
// leaving it out could hide a group or a subject the student has to take.
import { IsPageError } from '../../lib/is';
import { completionFromCode, eindexRows, findTables, idFrom, norm, parseEindex, type Completion, type EindexRow, type Obligation } from './parse';

const PLAN_SCRIPT = '/auth/studijni/studijni_povinnosti.pl';

export type PlanIds = { studium: string; obdobi: string };

/** The study and period ids, from the student portal's own link to the plan ("Kontrola plánu"). */
export function parsePlanIds(doc: Document): PlanIds {
  const href = doc.querySelector(`a[href^="${PLAN_SCRIPT}?"]`)?.getAttribute('href');
  const studium = idFrom(href, 'studium');
  const obdobi = idFrom(href, 'obdobi');
  if (!studium || !obdobi) throw new IsPageError('Studijní plán: stránka e-indexu na něj neodkazuje');
  return { studium, obdobi };
}

/** passed = SPLNĚNO, enrolled = ZAPSÁNO, free = NEZAPSÁNO; anything else keeps IS's words. */
export type PlanState = 'passed' | 'enrolled' | 'free' | 'other';

export type PlanSubject = {
  /** From the syllabus link, or the favourite star where IS gives no link (semesters without a period yet). */
  id: string;
  code: string;
  name: string;
  completionCode: string;
  completion: Completion;
  /** null when IS states none: its 999 on "Uznaný předmět ze zahraničního výjezdu" only holds the place. */
  credits: number | null;
  timesEnrolled: number;
  state: PlanState;
  stateText: string;
  /** The date IS puts after SPLNĚNO, '' without one. */
  stateDate: string;
  /** IS links the subject's syllabus. */
  syllabus: boolean;
};

export type Amount = { count: number; unit: 'subjects' | 'credits' };

export type PlanGroup = {
  /** The plan or specialisation block the group is in, as IS names it. */
  plan: string;
  obligation: Exclude<Obligation, 'unknown'>;
  min: Amount | null;
  /** null when IS says neither SPLNĚNA nor NESPLNĚNA. */
  fulfilled: boolean | null;
  missing: Amount | null;
  subjects: PlanSubject[];
};

export type PlanSection =
  | { kind: 'semester'; number: number; /** '' = "dosud neaktivní" */ period: string; groups: PlanGroup[] }
  | { kind: 'whole'; title: string; groups: PlanGroup[] };

const HEAD = ['Kód', 'Název předmětu', 'Ukončení', 'Kredity', 'Zapsáno', 'Stav'];
const OBLIGATIONS: Record<string, PlanGroup['obligation']> = { povinných: 'povinny', 'povinně volitelných': 'povinne-volitelny', volitelných: 'volitelny' };
const STATES: Record<string, PlanState> = { SPLNĚNO: 'passed', ZAPSÁNO: 'enrolled', NEZAPSÁNO: 'free' };
const PLACEHOLDER_CREDITS = 999;

const changed = (what: string) => new IsPageError(`Studijní plán: ${what}, IS asi změnil stránku`);

function parseSection(title: string): PlanSection {
  const m = /^(\d+)\. semestr (?:\(dosud neaktivní\)|((?:ZS|LS) \d{4}\/\d{4}.*))$/.exec(title);
  if (m) return { kind: 'semester', number: Number(m[1]), period: m[2] ?? '', groups: [] };
  if (title.startsWith('Skupiny předmětů')) return { kind: 'whole', title, groups: [] };
  throw changed(`neznámá část „${title}“`);
}

const amount = (count: string, unit: string): Amount => ({ count: Number(count), unit: unit.startsWith('kr') ? 'credits' : 'subjects' });

function parseGroup(text: string, plan: string): PlanGroup {
  const m = /^Skupina předmětů (povinných|povinně volitelných|volitelných)(?: \(min\. (\d+) (př|kr)\.\))?(?: - (?:(SPLNĚNA)|NESPLNĚNA(?: chybí (\d+) (př|kr)\S*)?))?$/.exec(text);
  if (!m) throw changed(`neznámá skupina „${text}“`);
  return {
    plan,
    obligation: OBLIGATIONS[m[1]],
    min: m[2] ? amount(m[2], m[3]) : null,
    fulfilled: m[4] ? true : text.includes('NESPLNĚNA') ? false : null,
    missing: m[5] ? amount(m[5], m[6]) : null,
    subjects: [],
  };
}

function parseSubject(cells: HTMLTableCellElement[]): PlanSubject {
  const [code, name, completion, credits, times, state] = cells.map((c) => norm(c.textContent));
  const link = cells[1].querySelector('a[href*="syllabus.pl"]');
  const star = cells[0].parentElement!.querySelector('[id^="fav_"]');
  const id = idFrom(link?.getAttribute('href'), 'predmet') ?? /^fav_(\d+)$/.exec(star?.id ?? '')?.[1];
  const enrolled = /^(\d+)x$/.exec(times);
  if (!id || !name || !enrolled || (credits && !/^\d+$/.test(credits))) throw changed(`předmět „${code || name}“ nejde přečíst`);
  const s = /^(SPLNĚNO|ZAPSÁNO|NEZAPSÁNO)(?: \(([\d. ]+)\))?$/.exec(state);
  return {
    id,
    code,
    name,
    completionCode: completion,
    completion: completionFromCode(completion),
    credits: credits && Number(credits) !== PLACEHOLDER_CREDITS ? Number(credits) : null,
    timesEnrolled: Number(enrolled[1]),
    state: s ? STATES[s[1]] : 'other',
    stateText: state,
    stateDate: s?.[2] ?? '',
    syllabus: !!link,
  };
}

/** Every semester of the plan and the groups that belong to none, in the page's order. */
export function parseStudyPlan(doc: Document): PlanSection[] {
  const table = [...doc.querySelectorAll('table')].find((t) => !t.querySelector('table') && [...t.rows].some((r) => HEAD.every((h, i) => norm(r.cells[i]?.textContent) === h)));
  if (!table) throw changed('tabulka plánu nenalezena');
  const sections: PlanSection[] = [];
  let plan = '';
  let group: PlanGroup | undefined;
  for (const row of table.rows) {
    const cells = [...row.cells];
    const text = norm(row.textContent);
    if (!text || HEAD.every((h, i) => norm(cells[i]?.textContent) === h)) continue;
    const section = sections[sections.length - 1] as PlanSection | undefined;
    if (cells.length === 1 && cells[0].querySelector('span[style*="font-size"]')) {
      sections.push(parseSection(text));
      plan = '';
      group = undefined;
    } else if (text.startsWith('Skupina neobsahuje')) {
      group = undefined;
    } else if (cells.length === 1 && section) {
      plan = text;
      group = undefined;
    } else if (cells.length === 2 && section) {
      group = parseGroup(text, plan);
      section.groups.push(group);
    } else if (cells.length === HEAD.length && group) {
      group.subjects.push(parseSubject(cells));
    } else throw changed(`neznámý řádek „${text.slice(0, 60)}“`);
  }
  if (!sections.some((s) => s.kind === 'semester')) throw changed('chybí semestry');
  // An empty specialisation block says nothing a student could act on.
  for (const s of sections) s.groups = s.groups.filter((g) => g.subjects.length);
  return sections;
}

export type PeriodResults = { period: string; rows: EindexRow[] };

/** The e-index of all periods (`vyber=podrobne_vsechna_obdobi`): a bold "ZS 2026/2027 - PEF:" above each period's table. */
export function parseAllPeriods(doc: Document): PeriodResults[] {
  const tables = new Map(findTables(doc, ['Kód', 'Předmět', 'Uk.', 'Výsledek']).map((t) => [t.table as Element, t]));
  if (!tables.size) throw new IsPageError('E-index všech období: tabulky nenalezeny, IS asi změnil stránku');
  const out: PeriodResults[] = [];
  let period = '';
  for (const el of doc.querySelectorAll('b, table')) {
    const heading = /^((?:ZS|LS) \d{4}\/\d{4}[^:]*):$/.exec(el.tagName === 'B' ? norm(el.textContent) : '');
    if (heading) period = heading[1];
    const found = tables.get(el);
    if (!found) continue;
    if (!period || out.some((p) => p.period === period)) throw new IsPageError('E-index všech období: tabulka bez období, IS asi změnil stránku');
    out.push({ period, rows: eindexRows(found) });
  }
  return out;
}

export type StudyPlan = {
  ids: PlanIds;
  sections: PlanSection[];
  /** The e-index's current period and the subjects enrolled in it: those have a detail in IS+. */
  period: string;
  enrolledNow: string[];
  enrolledCodes: string[];
};

/** The e-index page (current period) gives the ids, the period and what is enrolled; the plan page the rest. */
export function readEindexForPlan(doc: Document): Omit<StudyPlan, 'sections'> {
  const eindex = parseEindex(doc);
  return { ids: parsePlanIds(doc), period: eindex.period, enrolledNow: eindex.rows.map((r) => r.id), enrolledCodes: eindex.rows.map((r) => r.code) };
}
