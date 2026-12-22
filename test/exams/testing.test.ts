// "Testy a zkoušení": every source merged into one list, split into Nadcházející / Proběhlé around now and sorted by
// date, with IS's Czech dates in their several spellings.
import { describe, expect, it } from 'vitest';
import type { Eosnovy, Outline, OutlineDetail } from '../../src/features/exams/eosnovy';
import { buildOverview, parseMoment, whenParts, type Item } from '../../src/features/exams/testing';
import type { Submission, TestResult } from '../../src/features/subjects/parse';
import type { Term, TermList } from '../../src/lib/terms';

const NOW = '2030-12-15T21:00';

const term = (over: Partial<Term>): Term => ({
  id: '1',
  subjectId: '500001',
  code: 'TST-ALG',
  subject: 'Algoritmy pro testy',
  start: '2030-12-20T09:00',
  room: 'Q01',
  roomId: '430',
  kind: 'zkouška',
  form: 'písemná',
  teacher: 'X. Vyučující',
  teacherId: undefined,
  taken: 1,
  capacity: 10,
  attempts: ['řádný'],
  regFrom: undefined,
  regTo: '2030-12-19T12:00',
  unregTo: undefined,
  hasApp: true,
  canActNow: true,
  suitable: true,
  hasReason: false,
  ...over,
});

const list = (over: Partial<TermList> = {}): TermList => ({ registered: [], available: [], blocked: [], studium: '100001', obdobi: '900', ...over });

const sub = (over: Partial<Submission>): Submission => ({ subjectId: '500002', name: 'Projekt', forWhom: '', deadline: '18.12.2030 23:59', state: 'open', files: 0, points: '', subject: '', topic: '', instructions: '', detailHref: null, ...over });

const SUBJECTS = [
  { id: '500001', name: 'Algoritmy pro testy', result: '', resultDate: '' },
  { id: '500002', name: 'Komunikace v testech', result: 'dobře (C)', resultDate: '10.12.2030' },
];

const keys = (items: Item[]) => items.map((i) => i.key);

describe('parseMoment', () => {
  it.each([
    ['18.12.2030 23:59', { at: '2030-12-18T23:59', dateOnly: false }],
    ['8. 1. 2031 9:05', { at: '2031-01-08T09:05', dateOnly: false }],
    ['20. 10. 2030 15:16', { at: '2030-10-20T15:16', dateOnly: false }],
    // A deadline without a time lasts the whole day.
    ['10.01.2031', { at: '2031-01-10T23:59', dateOnly: true }],
    ['1. 2. 2031', { at: '2031-02-01T23:59', dateOnly: true }],
  ])('%s', (text, want) => expect(parseMoment(text)).toEqual(want));

  it.each(['', '--', '31.02.2031 10:00', '31.02.2031', 'do konce semestru', '18.12.2030 25:00'])('reads no date from "%s"', (text) => {
    expect(parseMoment(text)).toBeUndefined();
  });
});

describe('buildOverview: exam terms', () => {
  it('puts registered terms by start around now: a term earlier today is past, one starting now is upcoming', () => {
    const terms = list({
      registered: [
        term({ id: 'r1', start: '2031-01-12T09:00' }),
        term({ id: 'r2', start: '2030-12-15T08:00' }),
        term({ id: 'r3', start: NOW, subjectId: '500002', subject: 'Komunikace v testech', kind: 'zápočet' }),
        term({ id: 'r4', start: '2030-12-31T23:30', kind: 'průběžný test 1', form: undefined }),
      ],
    });
    const o = buildOverview({ terms }, NOW);
    // Across the turn of the year: 31. 12. before 12. 1.
    expect(keys(o.upcoming)).toEqual(['term:r3', 'term:r4', 'term:r1']);
    expect(keys(o.past)).toEqual(['term:r2']);
    expect(o.upcoming.map((i) => [i.kind, i.label])).toEqual([
      ['credit', 'Zápočet, písemná'],
      ['test', 'Průběžný test 1'],
      ['exam', 'Zkouška, písemná'],
    ]);
  });

  it('says until when to leave a registered term, and warns within a day', () => {
    const terms = list({
      registered: [term({ id: 'r1', unregTo: '2030-12-18T12:00' }), term({ id: 'r2', subjectId: '500002', unregTo: '2030-12-16T08:00' }), term({ id: 'r3', subjectId: '500003', unregTo: '2030-12-14T08:00' })],
    });
    const o = buildOverview({ terms }, NOW);
    expect(o.upcoming.map((i) => i.status)).toEqual([
      { text: 'Zapsáno · odhlásit do st 18. 12. 12:00', tone: 'ok' },
      { text: 'Zapsáno · odhlásit do zítra 8:00, končí za 11 h', tone: 'warn' },
      { text: 'Zapsáno', tone: 'ok' },
    ]);
  });

  it('takes the duration only from details already stored, and the room as the place', () => {
    const terms = list({ registered: [term({ id: 'r1' }), term({ id: 'r2', subjectId: '500002' })] });
    const o = buildOverview({ terms, details: { r1: { durationMin: 90, teacher: undefined, note: undefined }, r2: null } }, NOW);
    expect(o.upcoming.map((i) => [i.durationMin, i.place, i.roomId])).toEqual([
      [90, 'Q01', '430'],
      [undefined, 'Q01', '430'],
    ]);
  });

  it('gives a past term the e-index result of the same day, and no other', () => {
    const terms = list({
      registered: [
        term({ id: 'r1', subjectId: '500002', subject: 'Komunikace v testech', start: '2030-12-10T09:00' }),
        term({ id: 'r2', subjectId: '500002', subject: 'Komunikace v testech', start: '2030-12-03T09:00' }),
      ],
    });
    const o = buildOverview({ terms, subjects: SUBJECTS }, NOW);
    expect(o.past.map((i) => [i.key, i.result])).toEqual([
      ['term:r1', 'dobře (C)'],
      ['term:r2', undefined],
    ]);
  });

  it('shows one row for a kind the student holds no term of, at its nearest free term, with the registration deadline', () => {
    const terms = list({
      available: [
        term({ id: 'a2', start: '2031-01-21T08:00', regTo: '2031-01-19T23:59' }),
        term({ id: 'a1', start: '2031-01-14T08:00', regTo: '2030-12-16T12:00' }),
        term({ id: 'a3', start: '2031-01-28T08:00', taken: 10 }), // full
        term({ id: 'z1', kind: 'zápočet', subjectId: '500002', subject: 'Komunikace v testech', start: '2030-12-17T10:00' }),
      ],
      registered: [term({ id: 'r1', kind: 'zápočet', subjectId: '500002', subject: 'Komunikace v testech', start: '2030-12-16T10:00' })],
    });
    const o = buildOverview({ terms }, NOW);
    expect(keys(o.upcoming)).toEqual(['term:r1', 'open:TST-ALG|zkouška']);
    expect(o.upcoming[1]).toMatchObject({
      when: { type: 'nearest', at: '2031-01-14T08:00', count: 2 },
      status: { text: 'Nemáš zapsáno · 2 volné termíny · přihlašování končí za 15 h', tone: 'warn' },
      href: '#zkousky',
    });
  });
});

describe('buildOverview: submissions, e-tests, e-osnovy', () => {
  it('sorts submissions by deadline, a date-only one at the end of its day, one without a date last', () => {
    const subs = [
      sub({ name: 'Bez data', deadline: '' }),
      sub({ name: 'Esej', deadline: '16.12.2030' }),
      sub({ name: 'Projekt', deadline: '16. 12. 2030 10:00' }),
      sub({ name: 'Hotovo', state: 'submitted', points: '8', deadline: '14.12.2030 23:59', files: 1 }),
      sub({ name: 'Propadlé', state: 'closed', deadline: '01.12.2030 23:59' }),
    ];
    const o = buildOverview({ terms: list(), submissions: subs, subjects: SUBJECTS }, NOW);
    expect(o.upcoming.map((i) => [i.title, i.when])).toEqual([
      ['Projekt', { type: 'deadline', at: '2030-12-16T10:00', dateOnly: false }],
      ['Esej', { type: 'deadline', at: '2030-12-16T23:59', dateOnly: true }],
      ['Bez data', undefined],
    ]);
    expect(o.upcoming[0]).toMatchObject({ kind: 'submission', label: 'Odevzdávárna', subject: 'Komunikace v testech', status: { text: 'Zatím nic neodevzdáno · končí za 13 h', tone: 'warn' } });
    expect(o.past.map((i) => [i.title, i.status, i.result])).toEqual([
      ['Hotovo', { text: 'Odevzdáno', tone: 'ok' }, '8 b.'],
      ['Propadlé', { text: 'Zavřeno bez odevzdání', tone: 'muted' }, undefined],
    ]);
  });

  it('lists Záznamník e-tests as past, newest first, with points and success rate', () => {
    const results: TestResult[] = [
      { name: 'Minitest 1', points: 3.5, max: 4, percent: 87.5, submitted: '20. 10. 2030 15:16' },
      { name: 'Minitest 2', points: 0, max: 4, percent: 0, submitted: '01. 12. 2030 15:13' },
      { name: 'Bez času', points: null, max: null, percent: null, submitted: '' },
    ];
    const o = buildOverview({ terms: list(), tests: [{ subjectId: '500001', href: '/auth/student/list.pl?predmet=500001;test=1;lang=cz', results }], subjects: SUBJECTS }, NOW);
    expect(o.upcoming).toEqual([]);
    expect(o.past.map((i) => [i.title, i.result, i.when])).toEqual([
      ['Minitest 2', '0 z 4 b. · 0 %', { type: 'done', at: '2030-12-01T15:13' }],
      ['Minitest 1', '3,5 z 4 b. · 87,5 %', { type: 'done', at: '2030-10-20T15:16' }],
      ['Bez času', undefined, undefined],
    ]);
    expect(o.past[0]).toMatchObject({ kind: 'etest', label: 'E-test', place: 'online', subject: 'Algoritmy pro testy', href: 'https://is.mendelu.cz/auth/student/list.pl?predmet=500001;test=1;lang=cz' });
  });

  const outline = (over: Partial<Outline>): Outline => ({
    id: '20001',
    subject: 'Algoritmy pro testy',
    subjectId: '500001',
    name: 'E-test',
    state: 'přístupná osnova',
    detail: {
      ok: {
        window: { from: '2030-09-01T00:00', to: '2031-02-05T23:59' },
        activities: [
          { name: 'Průběžný test 1', type: 'cvičný test', test: true, state: 'ended', stateLabel: 'ukončené', module: 'M1', accesses: 2, lastAccess: '2030-11-30T19:50' },
          { name: 'Opakovací test', type: 'cvičný test', test: true, state: 'active', stateLabel: 'aktivní', module: 'M2', accesses: 0, lastAccess: undefined },
          { name: 'Úvodní text', type: 'textový popis', test: false, state: 'active', stateLabel: 'aktivní', module: 'M2', accesses: 3, lastAccess: undefined },
          { name: 'Závěrečný test', type: 'cvičný test', test: true, state: 'notYet', stateLabel: 'neproběhlé', module: 'M3', accesses: 0, lastAccess: undefined },
        ],
      },
    },
    ...over,
  });

  it('shows the tests of each e-osnova (no other activity) with the outline’s window or the last access, linking to the list in IS', () => {
    const eosnovy: Eosnovy = { studium: '100001', obdobi: '900', outlines: [outline({})] };
    const o = buildOverview({ terms: list(), eosnovy }, NOW);
    // IS gives no test its own dates (they are behind the outline's entry), so both sort at the window's end.
    expect(o.upcoming.map((i) => [i.title, i.status.text, i.at])).toEqual([
      ['Opakovací test', 'Aktivní', '2031-02-05T23:59'],
      ['Závěrečný test', 'Ještě nezačal', '2031-02-05T23:59'],
    ]);
    // A finished test is dated by the last access, not by the outline's window.
    expect(o.past.map((i) => [i.title, i.status.text, i.at, i.when, i.note])).toEqual([
      ['Průběžný test 1', 'Ukončený', '2030-11-30T19:50', { type: 'done', at: '2030-11-30T19:50' }, 'e-osnova E-test · otevřeno 2×'],
    ]);
    expect(o.upcoming.map((i) => i.note)).toEqual(['e-osnova E-test · zatím neotevřeno', 'e-osnova E-test · zatím neotevřeno']);
    for (const i of [...o.upcoming, ...o.past]) {
      expect(i).toMatchObject({ kind: 'practice', label: 'Cvičný test', place: 'online' });
      expect(i.href).toBe('https://is.mendelu.cz/auth/elis/student/seznam_osnov.pl?studium=100001;obdobi=900;lang=cz');
    }
    for (const i of o.upcoming) {
      expect(i.when).toEqual({ type: 'window', from: '2030-09-01T00:00', to: '2031-02-05T23:59' });
    }
  });

  it('moves a test whose outline window has ended to past, and reports an outline that did not load', () => {
    const active = (outline({}).detail as { ok: OutlineDetail }).ok.activities[1];
    const ended = outline({ detail: { ok: { window: { from: '2030-09-01T00:00', to: '2030-12-01T23:59' }, activities: [active] } } });
    const broken = outline({ id: '20002', name: 'Cvičné testy', subject: 'Komunikace v testech', detail: { error: 'E-osnovy: tabulka aktivit nenalezena.' } });
    const o = buildOverview({ terms: list(), eosnovy: { studium: '1', obdobi: '2', outlines: [ended, broken] } }, NOW);
    expect(o.upcoming).toEqual([]);
    expect(o.past.map((i) => i.title)).toEqual(['Opakovací test']);
    expect(o.problems).toEqual(['E-osnova Cvičné testy (Komunikace v testech): E-osnovy: tabulka aktivit nenalezena.']);
  });

  it('gives a test IS ended, never opened, inside a running window no future date to sort by', () => {
    const never = { name: 'Zrušený test', type: 'cvičný test', test: true, state: 'ended' as const, stateLabel: 'ukončené', module: 'M', accesses: 0, lastAccess: undefined };
    const o = buildOverview({ terms: list(), eosnovy: { studium: '1', obdobi: '2', outlines: [outline({ detail: { ok: { window: { from: '2030-09-01T00:00', to: '2031-02-05T23:59' }, activities: [never] } } })] } }, NOW);
    expect(o.past.map((i) => [i.title, i.at])).toEqual([['Zrušený test', undefined]]);
  });
});

describe('whenParts', () => {
  const now = NOW;
  it.each([
    [{ type: 'start', at: '2030-12-17T09:00' }, { day: 'út 17. 12.', time: '9:00' }],
    [{ type: 'deadline', at: '2030-12-18T23:59', dateOnly: false }, { prefix: 'do', day: 'st 18. 12.', time: '23:59' }],
    [{ type: 'deadline', at: '2030-12-18T23:59', dateOnly: true }, { prefix: 'do', day: 'st 18. 12.' }],
    [{ type: 'nearest', at: '2031-01-14T08:00', count: 2 }, { prefix: 'od', day: 'út 14. 1.', time: '8:00' }],
    [{ type: 'window', from: '2030-09-01T00:00', to: '2031-02-05T23:59' }, { prefix: 'do', day: 'st 5. 2.', time: '23:59', sub: 'od 1. 9.' }],
    [{ type: 'done', at: '2030-10-20T15:16' }, { day: 'ne 20. 10.', time: '15:16' }],
  ] as const)('%o', (when, want) => expect(whenParts(when, now)).toEqual(want));

  it('names the year of a date in another year than now', () => {
    expect(whenParts({ type: 'done', at: '2029-06-03T10:00' }, now)).toEqual({ day: 'ne 3. 6. 2029', time: '10:00' });
  });
});
