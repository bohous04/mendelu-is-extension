// "Testy a zkoušení" (#zkousky:testy): every test, exam and deadline the student has, from the sources other views load
// already plus the e-osnovy, as one list split into Nadcházející / Proběhlé around now and sorted by date. Pure: the view
// hands in what has loaded so far; a source still missing simply adds no rows (the view says which are missing).
import type { Eosnovy } from './eosnovy';
import { eosnovyUrl } from './eosnovy';
import { examGroups, isOpenNow, kindLabel, needsTerm } from './overview';
import type { TermDetail } from './parse';
import { dayLabel, hm, momentLabel, plural, soonLabel, toDate } from './time';
import { fmtNum } from '../subjects/data';
import type { EindexRow, Submission, TestResult } from '../subjects/parse';
import { termInfoUrl, type Term, type TermList } from '../../lib/terms';
import { parseIsDate, parseIsDateTime } from '../../lib/time';

const IS = 'https://is.mendelu.cz';
const SUBMISSIONS_PAGE = `${IS}/auth/student/odevzdavarny.pl?lang=cz`;

export type ItemKind = 'exam' | 'credit' | 'test' | 'other' | 'submission' | 'etest' | 'practice';
export type Tone = 'ok' | 'warn' | 'muted';

/** Prague wall times 'YYYY-MM-DDTHH:mm'. */
export type When =
  /** An exam term. */
  | { type: 'start'; at: string }
  /** The nearest free term of a kind the student holds none of, and how many are free. */
  | { type: 'nearest'; at: string; count: number }
  /** A submission box's deadline; a date-only one lasts the whole day (at is its 23:59). */
  | { type: 'deadline'; at: string; dateOnly: boolean }
  /** An e-osnova's availability: IS gives its tests no dates of their own. */
  | { type: 'window'; from: string; to: string }
  /** When a written e-test was handed in. */
  | { type: 'done'; at: string };

export type Item = {
  key: string;
  kind: ItemKind;
  /** 'Zkouška, písemná', 'Odevzdávárna', 'E-test', 'Cvičný test'. */
  label: string;
  subject: string;
  /** The item's own name where the kind does not say it: a submission box, a test. */
  title?: string;
  when?: When;
  /** The moment it sorts by; undefined sorts last. */
  at?: string;
  /** The room, or 'online'. */
  place?: string;
  roomId?: string;
  durationMin?: number;
  /** Registration or submission state, or the test's state in IS. */
  status: { text: string; tone: Tone };
  result?: string;
  /** A quiet line under the row: where an e-osnova test is, how often it was opened. */
  note?: string;
  /** The page in IS (absolute), or '#zkousky' for terms to pick in the Termíny view. */
  href: string;
  /** Under Proběhlé rather than Nadcházející. */
  past: boolean;
};

export type OverviewSources = {
  terms: TermList;
  /** Term details the Termíny view has stored (never fetched for this view): the duration. */
  details?: Record<string, TermDetail | null | undefined>;
  /** E-index rows: subject names and results. */
  subjects?: Pick<EindexRow, 'id' | 'name' | 'result' | 'resultDate'>[];
  submissions?: Submission[];
  /** Each subject's e-tests from the teacher's notebook (list.pl?test=1) and the page they came from. */
  tests?: { subjectId: string; href: string; results: TestResult[] }[];
  eosnovy?: Eosnovy;
};

export type Overview = { upcoming: Item[]; past: Item[]; problems: string[] };

/**
 * An IS date with or without a time ('18.12.2030 23:59', '8. 1. 2031 9:05', '10.01.2031') as a wall time; a date
 * without a time is a deadline lasting the whole day, so its 23:59. undefined when there is no real date in it.
 */
export function parseMoment(text: string): { at: string; dateOnly: boolean } | undefined {
  const full = parseIsDateTime(text);
  if (full) return { at: full, dateOnly: false };
  // A time that is there but not valid (25:00) makes no date-only deadline.
  if (/\d{4}[,\s]+\d{1,2}:\d{2}/.test(text)) return undefined;
  const day = parseIsDate(text);
  return day ? { at: `${day}T23:59`, dateOnly: true } : undefined;
}

const termKind = (kind: string): ItemKind => (/^zkouš/i.test(kind) ? 'exam' : /^zápoč/i.test(kind) ? 'credit' : /test/i.test(kind) ? 'test' : 'other');

function termItems(src: OverviewSources, now: Date, nowIso: string): Item[] {
  const { terms } = src;
  const registered = terms.registered.map((t): Item => {
    const upcoming = t.start >= nowIso;
    const row = src.subjects?.find((s) => s.id === t.subjectId);
    // The e-index result belongs to this term only when IS entered it on the term's day.
    const result = !upcoming && row?.result && parseIsDate(row.resultDate) === t.start.slice(0, 10) ? row.result : undefined;
    return {
      key: `term:${t.id}`,
      kind: termKind(t.kind),
      label: kindLabel(t),
      subject: t.subject,
      when: { type: 'start', at: t.start },
      at: t.start,
      place: t.room || undefined,
      roomId: t.roomId,
      durationMin: src.details?.[t.id]?.durationMin,
      status: upcoming ? leaveStatus(t, now) : { text: 'Proběhlo', tone: 'muted' },
      result,
      href: termInfoUrl(terms, t.id),
      past: !upcoming,
    };
  });
  const open = examGroups(terms, now)
    .filter((g) => needsTerm(g, now))
    .map((g): Item => {
      const free = g.entries.filter((e) => e.section === 'available' && isOpenNow(e.t, now) && toDate(e.t.start) > now).map((e) => e.t);
      const first = free[0];
      const ends = free.flatMap((t) => (t.regTo ? [t.regTo] : [])).sort()[0];
      const soon = ends && soonLabel(toDate(ends), now);
      const deadline = ends ? ` · přihlašování ${soon ? `končí ${soon}` : `do ${momentLabel(toDate(ends), now)}`}` : '';
      return {
        key: `open:${g.key}`,
        kind: termKind(g.kind),
        label: kindLabel(g),
        subject: g.subject,
        when: { type: 'nearest', at: first.start, count: free.length },
        at: first.start,
        place: first.room || undefined,
        roomId: first.roomId,
        status: { text: `Nemáš zapsáno · ${free.length} ${plural(free.length, 'volný termín', 'volné termíny', 'volných termínů')}${deadline}`, tone: 'warn' },
        href: '#zkousky',
        past: false,
      };
    });
  return [...registered, ...open];
}

function leaveStatus(t: Term, now: Date): Item['status'] {
  const unreg = t.unregTo ? toDate(t.unregTo) : undefined;
  if (!unreg || unreg <= now) return { text: 'Zapsáno', tone: 'ok' };
  const soon = soonLabel(unreg, now);
  return { text: `Zapsáno · odhlásit do ${momentLabel(unreg, now)}${soon ? `, končí ${soon}` : ''}`, tone: soon ? 'warn' : 'ok' };
}

const subjectName = (src: OverviewSources, id: string) => src.subjects?.find((s) => s.id === id)?.name ?? '';

function submissionItems(src: OverviewSources, now: Date, nowIso: string): Item[] {
  return (src.submissions ?? []).map((s, i): Item => {
    const m = parseMoment(s.deadline);
    const upcoming = m ? m.at >= nowIso : s.state === 'open';
    const soon = m && soonLabel(toDate(m.at), now);
    const files = s.files ?? 0;
    const status: Item['status'] =
      s.state === 'submitted'
        ? { text: 'Odevzdáno', tone: 'ok' }
        : s.state === 'closed'
          ? { text: 'Zavřeno bez odevzdání', tone: 'muted' }
          : !upcoming
            ? { text: 'Odevzdávání skončilo', tone: 'muted' }
            : files > 0
              ? { text: `Vloženo ${files} ${plural(files, 'soubor', 'soubory', 'souborů')}`, tone: 'ok' }
              : { text: soon ? `Zatím nic neodevzdáno · končí ${soon}` : 'Zatím nic neodevzdáno', tone: 'warn' };
    return {
      key: `sub:${s.subjectId}:${i}`,
      kind: 'submission',
      label: 'Odevzdávárna',
      subject: subjectName(src, s.subjectId),
      title: s.name,
      when: m && { type: 'deadline', at: m.at, dateOnly: m.dateOnly },
      at: m?.at,
      status,
      result: s.points ? `${s.points} b.` : undefined,
      // An unreadable deadline is still shown, as IS wrote it.
      note: !m && s.deadline && s.deadline !== '--' ? `do ${s.deadline}` : undefined,
      href: SUBMISSIONS_PAGE,
      past: !upcoming,
    };
  });
}

function etestItems(src: OverviewSources): Item[] {
  return (src.tests ?? []).flatMap(({ subjectId, href, results }) =>
    results.map((r, i): Item => {
      const at = parseIsDateTime(r.submitted);
      const score = r.points !== null && r.max !== null ? `${fmtNum(r.points)} z ${fmtNum(r.max)} b.` : undefined;
      return {
        key: `etest:${subjectId}:${i}`,
        kind: 'etest',
        label: 'E-test',
        subject: subjectName(src, subjectId),
        title: r.name,
        when: at ? { type: 'done', at } : undefined,
        at,
        place: 'online',
        status: { text: 'Napsáno', tone: 'muted' },
        result: score && (r.percent !== null ? `${score} · ${fmtNum(r.percent)} %` : score),
        href: new URL(href, IS).href,
        past: true,
      };
    }),
  );
}

const STATE_TEXT = { active: 'Aktivní', notYet: 'Ještě nezačal', ended: 'Ukončený', empty: 'Bez obsahu' } as const;

/** The tests of each e-osnova. IS gives a test no dates of its own: the outline's window stands in, said as such. */
function eosnovaItems(src: OverviewSources, now: Date, nowIso: string): { items: Item[]; problems: string[] } {
  const e = src.eosnovy;
  if (!e) return { items: [], problems: [] };
  const problems: string[] = [];
  const items = e.outlines.flatMap((o) => {
    if ('error' in o.detail) {
      problems.push(`E-osnova ${o.name} (${o.subject}): ${o.detail.error}`);
      return [];
    }
    const { window, activities } = o.detail.ok;
    return activities
      .filter((a) => a.test)
      .map((a, i): Item => {
        const past = a.state === 'ended' || a.state === 'empty' || (!!window && window.to < nowIso);
        const opened = a.accesses ? `otevřeno ${a.accesses}×` : 'zatím neotevřeno';
        // A finished test is dated by the student's last access to it; the window then goes unsaid.
        const done = past && a.lastAccess;
        const last = !done && a.lastAccess && `naposledy ${momentLabel(toDate(a.lastAccess), now)}`;
        const closed = /nepřístupn/i.test(o.state) ? 'osnova je teď nepřístupná' : undefined;
        return {
          key: `eos:${o.id}:${i}`,
          kind: 'practice',
          label: a.type.charAt(0).toUpperCase() + a.type.slice(1),
          subject: o.subject,
          title: a.name,
          when: done ? { type: 'done', at: done } : window ? { type: 'window', from: window.from, to: window.to } : undefined,
          // A test IS ended while its window still runs has no past moment but its last access.
          at: done || (window && (!past || window.to < nowIso) ? window.to : undefined),
          place: 'online',
          status: a.state === 'other' ? { text: a.stateLabel, tone: 'muted' } : { text: STATE_TEXT[a.state], tone: a.state === 'active' ? 'ok' : 'muted' },
          note: [`e-osnova ${o.name}`, opened, last, closed].filter(Boolean).join(' · '),
          href: eosnovyUrl(e),
          past,
        };
      });
  });
  return { items, problems };
}

/** Upcoming soonest first, past newest first; undated items last in both, ties by subject and name. */
export function buildOverview(src: OverviewSources, nowIso: string): Overview {
  const now = toDate(nowIso);
  const eos = eosnovaItems(src, now, nowIso);
  const all = [...termItems(src, now, nowIso), ...submissionItems(src, now, nowIso), ...etestItems(src), ...eos.items];
  const byName = (a: Item, b: Item) => a.subject.localeCompare(b.subject, 'cs') || (a.title ?? '').localeCompare(b.title ?? '', 'cs');
  const order = (dir: 1 | -1) => (a: Item, b: Item) =>
    a.at && b.at ? dir * a.at.localeCompare(b.at) || byName(a, b) : a.at ? -1 : b.at ? 1 : byName(a, b);
  return {
    upcoming: all.filter((i) => !i.past).sort(order(1)),
    past: all.filter((i) => i.past).sort(order(-1)),
    problems: eos.problems,
  };
}

/** The date column of a row: 'út 17. 12.' + '9:00', with 'do' / 'od' where the date is a deadline or a first term. */
export function whenParts(when: When, nowIso: string): { prefix?: 'do' | 'od'; day: string; time?: string; sub?: string } {
  const now = toDate(nowIso);
  const day = (iso: string) => {
    const d = toDate(iso);
    // A date more than half a year away (an old e-test) says its year.
    return Math.abs(d.getTime() - now.getTime()) > 183 * 86_400_000 ? `${dayLabel(d)} ${d.getFullYear()}` : dayLabel(d);
  };
  const time = (iso: string) => hm(toDate(iso));
  switch (when.type) {
    case 'start':
    case 'done':
      return { day: day(when.at), time: time(when.at) };
    case 'nearest':
      return { prefix: 'od', day: day(when.at), time: time(when.at) };
    case 'deadline':
      return when.dateOnly ? { prefix: 'do', day: day(when.at) } : { prefix: 'do', day: day(when.at), time: time(when.at) };
    case 'window': {
      const from = toDate(when.from);
      return { prefix: 'do', day: day(when.to), time: time(when.to), sub: `od ${from.getDate()}. ${from.getMonth() + 1}.` };
    }
  }
}
