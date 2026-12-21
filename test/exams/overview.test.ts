import { describe, expect, it } from 'vitest';
import { attemptIcon, attemptLabel, canArm, chipRows, examGroups, firstMatch, groupClosesSoon, heldLine, holdsTerm, kindLabel, needsTerm, termTitle, termState, shortCode, subjectClosesSoon, subjectEnding, subjectsWithTerms, summarize, swapSource, termStrip } from '../../src/features/exams/overview';
import type { Term, TermList } from '../../src/lib/terms';

const now = new Date(2030, 11, 15, 21, 0); // 15. 12. 2030 21:00 local

const term = (over: Partial<Term>): Term => ({
  id: '1',
  subjectId: undefined,
  code: 'EBC-AAA',
  subject: 'Předmět A',
  start: '2030-12-20T09:00',
  room: 'Q01',
  roomId: undefined,
  kind: 'zkouška',
  form: undefined,
  teacher: 'X. Učitel',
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
  oneClick: undefined,
  ...over,
});

describe('summarize', () => {
  const list: TermList = {
    registered: [term({ id: 'r1', start: '2030-12-14T09:00' }), term({ id: 'r2', start: '2030-12-17T09:00' })],
    available: [
      term({ id: 'a1' }),
      term({ id: 'a2', regTo: '2030-12-16T08:00' }), // closes in 11 h
      term({ id: 'a3', taken: 10 }), // full
      term({ id: 'a4', suitable: false }),
      term({ id: 'a5', regFrom: '2030-12-17T08:00' }), // not open yet
      term({ id: 'a6', regTo: '2030-12-15T12:00' }), // closed
    ],
    blocked: [term({ id: 'b1' }), term({ id: 'b2' })],
    studium: undefined,
    obdobi: undefined,
  };

  it('counts what the student can act on now', () => {
    const s = summarize(list, now);
    expect(s).toMatchObject({ registered: 2, openNow: 2, closingSoon: 1, notOpen: 4, blocked: 2 });
    expect(s.next?.id).toBe('r2');
  });

  it('has no next term when all are past', () => {
    expect(summarize({ ...list, registered: [list.registered[0]] }, now).next).toBeUndefined();
  });
});

describe('subjectsWithTerms', () => {
  const list: TermList = {
    registered: [term({ id: 'r1', code: 'EBC-BBB', subject: 'Biologie', start: '2030-12-18T09:00', subjectId: '20' })],
    available: [
      term({ id: 'a1', code: 'EBC-BBB', subject: 'Biologie', start: '2030-12-17T09:00', subjectId: '20' }),
      term({ id: 'a2', code: 'EBC-AAA', subject: 'Čeština', start: '2030-12-16T09:00', subjectId: '10' }),
      term({ id: 'a3', code: '', subject: 'Bez kódu', start: '2030-12-16T10:00' }),
    ],
    blocked: [term({ id: 'b1', code: 'EBC-BBB', subject: 'Biologie', start: '2030-12-16T08:00', subjectId: '20' })],
    studium: undefined,
    obdobi: undefined,
  };

  it('puts every term of a subject in one list by date, whatever section it comes from', () => {
    const s = subjectsWithTerms(list);
    expect(s.map((x) => x.key)).toEqual(['Bez kódu', 'EBC-BBB', 'EBC-AAA']);
    expect(s[1].entries.map((e) => [e.t.id, e.section])).toEqual([
      ['b1', 'blocked'],
      ['a1', 'available'],
      ['r1', 'registered'],
    ]);
    expect(s[1].subjectId).toBe('20');
  });

  it('orders subjects by Czech alphabet and keys a subject without code by its name', () => {
    // 'Bez kódu' < 'Biologie' < 'Čeština' (Č sorts after C, not after Z).
    expect(subjectsWithTerms(list).map((x) => x.subject)).toEqual(['Bez kódu', 'Biologie', 'Čeština']);
    expect(subjectsWithTerms(list)[0].key).toBe('Bez kódu');
  });

  it('flags a subject only when one of its open terms closes within 24 hours', () => {
    const soon = { ...list, available: [term({ id: 'x', regTo: '2030-12-16T08:00' })], registered: [], blocked: [term({ id: 'y', regTo: '2030-12-16T08:00' })] };
    expect(subjectClosesSoon(subjectsWithTerms(soon)[0], now)).toBe(true);
    const blockedOnly = { ...soon, available: [] };
    expect(subjectClosesSoon(subjectsWithTerms(blockedOnly)[0], now)).toBe(false);
  });
});

describe('firstMatch', () => {
  it('finds the earliest matching term across subjects, with its subject', () => {
    const subjects = subjectsWithTerms({
      registered: [],
      available: [term({ id: 'a1', code: 'EBC-AAA', start: '2030-12-20T09:00' }), term({ id: 'b1', code: 'EBC-BBB', subject: 'B', start: '2030-12-18T09:00' })],
      blocked: [term({ id: 'x1', code: 'EBC-AAA', start: '2030-12-10T09:00' })],
      studium: undefined,
      obdobi: undefined,
    });
    const hit = firstMatch(subjects, (e) => e.section === 'available');
    expect([hit?.s.key, hit?.e.t.id]).toEqual(['EBC-BBB', 'b1']);
    expect(firstMatch(subjects, (e) => e.section === 'registered')).toBeUndefined();
  });
});

describe('subjectEnding', () => {
  const rows = [
    { id: '10', completion: 'zk' as const, completionCode: 'zk' },
    { id: '11', completion: 'kz' as const, completionCode: 'kz' },
    { id: '12', completion: 'other' as const, completionCode: 'ZkOst' },
    { id: '13', completion: 'other' as const, completionCode: '' },
  ];
  it('labels the e-index completion of the matching subject id', () => {
    expect(subjectEnding('10', rows)).toBe('Zkouška');
    expect(subjectEnding('11', rows)).toBe('Klasifikovaný zápočet');
    expect(subjectEnding('12', rows)).toBe('ZkOst');
  });
  it('shows nothing rather than a guess', () => {
    expect(subjectEnding('13', rows)).toBeUndefined();
    expect(subjectEnding('99', rows)).toBeUndefined();
    expect(subjectEnding(undefined, rows)).toBeUndefined();
    expect(subjectEnding('10', undefined)).toBeUndefined();
  });
});

describe('labels', () => {
  it('shortCode drops the faculty prefix only', () => {
    expect(shortCode('EBC-ALG')).toBe('ALG');
    expect(shortCode('ALG')).toBe('ALG');
    expect(shortCode('')).toBe('');
  });
  it('attemptIcon covers řádný, 1. and 2. opravný; other attempts stay text', () => {
    expect(['řádný', '1. opravný', '2. opravný'].map(attemptIcon)).toEqual(['radny', 'opravny1', 'opravny2']);
    expect(attemptIcon('3. opravný')).toBeUndefined();
    expect(attemptIcon('povinný')).toBeUndefined();
  });
});

describe('examGroups', () => {
  const list: TermList = {
    registered: [term({ id: 'r1', subject: 'Teorie', code: 'EBC-TZI', kind: 'zkouška', start: '2030-12-21T15:00' })],
    available: [
      term({ id: 'a1', subject: 'Algoritmizace', code: 'EBC-ALG', kind: 'průběžný test 1', start: '2030-12-18T13:00', form: 'e-test' }),
      term({ id: 'a2', subject: 'Algoritmizace', code: 'EBC-ALG', kind: 'průběžný test 1', start: '2030-12-17T13:00', form: 'e-test' }),
      term({ id: 'a3', subject: 'Teorie', code: 'EBC-TZI', kind: 'zápočet - průběžný', start: '2030-12-17T17:40' }),
      term({ id: 'a4', subject: 'Teorie', code: 'EBC-TZI', kind: 'zkouška', start: '2031-01-05T09:00', form: 'písemná' }),
    ],
    blocked: [term({ id: 'b1', subject: 'Teorie', code: 'EBC-TZI', kind: 'zkouška', start: '2031-01-20T09:00', form: 'ústní' })],
    studium: undefined,
    obdobi: undefined,
  };

  it('makes one row per subject and kind, ordered by subject then kind, terms by start', () => {
    const g = examGroups(list, now);
    expect(g.map((x) => [x.subject, x.kind, x.entries.map((e) => e.t.id)])).toEqual([
      ['Algoritmizace', 'průběžný test 1', ['a2', 'a1']],
      ['Teorie', 'zápočet - průběžný', ['a3']],
      ['Teorie', 'zkouška', ['r1', 'a4', 'b1']],
    ]);
    expect(g[2].entries.map((e) => e.section)).toEqual(['registered', 'available', 'blocked']);
  });

  it('keeps the form only when every term of the row shares it', () => {
    expect(examGroups(list, now).map((x) => x.form)).toEqual(['e-test', undefined, undefined]);
  });

  it('flags a row only while the student holds none of its terms', () => {
    const soon = { ...list, available: list.available.map((t) => ({ ...t, regTo: '2030-12-16T08:00' })) };
    expect(examGroups(soon, now).map((g) => groupClosesSoon(g, now))).toEqual([true, true, false]);
  });
});

describe('termState', () => {
  const at = (section: 'registered' | 'available' | 'blocked', over: Partial<Term>, holds = false) => termState({ section, t: term(over) }, now, holds);
  it('marks an open term of a kind the student already holds as held, never volno', () => {
    expect(at('available', {}, true)).toBe('held');
    expect(at('available', { taken: 10 }, true)).toBe('full');
    expect(at('blocked', {}, true)).toBe('closed');
    expect(at('registered', {}, true)).toBe('registered');
  });
  it('reads zapsáno, volno, plno and nelze', () => {
    expect(at('registered', { taken: 10 })).toBe('registered');
    expect(at('available', {})).toBe('open');
    expect(at('available', { taken: 10 })).toBe('full');
    expect(at('blocked', { taken: 10 })).toBe('full');
    expect(at('available', { regFrom: '2030-12-17T08:00' })).toBe('closed');
    expect(at('available', { suitable: false })).toBe('closed');
    expect(at('blocked', {})).toBe('closed');
  });
});

describe('row order and chips', () => {
  const t = (id: string, over: Partial<Term>) => term({ id, code: 'EBC-A', subject: 'A', ...over });
  const list: TermList = {
    registered: [t('r1', { subject: 'Biologie', code: 'EBC-B', start: '2030-12-22T18:00' })],
    available: [
      t('b2', { subject: 'Biologie', code: 'EBC-B', start: '2030-12-17T13:00' }),
      t('z1', { subject: 'Zoologie', code: 'EBC-Z', start: '2030-12-18T09:00' }),
      t('a1', { start: '2030-12-20T09:00', taken: 10 }), // full: Algebra has nothing free
      t('c1', { subject: 'Chemie', code: 'EBC-C', start: '2031-01-07T09:00', attempts: ['řádný'] }),
      t('c2', { subject: 'Chemie', code: 'EBC-C', start: '2031-01-14T09:00', attempts: ['řádný', '1. opravný'] }),
      t('c3', { subject: 'Chemie', code: 'EBC-C', start: '2031-01-21T09:00', attempts: ['řádný', '1. opravný'], taken: 10 }),
      t('c4', { subject: 'Chemie', code: 'EBC-C', start: '2031-01-28T09:00', attempts: ['1. opravný', '2. opravný'], regFrom: '2031-01-20T08:00' }),
    ],
    blocked: [t('c5', { subject: 'Chemie', code: 'EBC-C', start: '2030-12-10T09:00', attempts: ['řádný'] })],
    studium: undefined,
    obdobi: undefined,
  };

  it('puts kinds without a registration that still have free terms first, each part by subject', () => {
    const g = examGroups(list, now);
    expect(g.map((x) => [x.subject, needsTerm(x, now)])).toEqual([
      ['Chemie', true],
      ['Zoologie', true],
      ['A', false],
      ['Biologie', false],
    ]);
  });

  it('groups visible chips by attempt and counts past, full and closed terms as more', () => {
    const chem = examGroups(list, now)[0];
    const rows = chipRows(chem, now);
    expect(rows.groups.map((x) => [x.label, x.chips.map((e) => e.t.id)])).toEqual([
      ['řádný', ['c1']],
      ['řádný + 1. opr.', ['c2']],
    ]);
    expect(rows.more).toBe(3); // c3 full, c4 not open yet, c5 past and blocked
  });

  it('needs no attempt label when the row has one attempt group', () => {
    const bio = examGroups(list, now).find((g) => g.subject === 'Biologie')!;
    const rows = chipRows(bio, now);
    expect(rows.groups.map((x) => [x.label, x.chips.map((e) => [e.t.id, termState(e, now, true)])])).toEqual([[undefined, [['b2', 'held'], ['r1', 'registered']]]]);
    expect(rows.more).toBe(0);
  });

  it('counts any registration of the kind as held, also one that is over, and says which', () => {
    // A řádný term already written (maybe not graded yet) and a free opravný term: what IS's one-click
    // link does then is unknown (it might swap away the written one), so the kind stays held.
    const past: TermList = {
      registered: [t('p1', { start: '2030-12-10T09:00' })],
      available: [t('p2', { start: '2030-12-20T09:00', attempts: ['1. opravný'] })],
      blocked: [],
      studium: undefined,
      obdobi: undefined,
    };
    const [g] = examGroups(past, now);
    expect(holdsTerm(g)).toBe(true);
    expect(needsTerm(g, now)).toBe(false);
    expect(chipRows(g, now).groups.map((x) => x.chips.map((e) => [e.t.id, termState(e, now, holdsTerm(g))]))).toEqual([[['p2', 'held']]]);
    expect(heldLine(g, now)).toEqual({ text: 'Zapsaný termín 10. 12. už proběhl', link: 'na další se přihlásíš v IS' });
    const two = { ...past, registered: [t('p0', { start: '2030-12-03T09:00' }), ...past.registered] };
    expect(heldLine(examGroups(two, now)[0], now).text).toBe('Zapsané termíny 3. 12., 10. 12. už proběhly');
    const upcoming = { ...past, registered: [...past.registered, t('p3', { start: '2030-12-16T09:00' })] };
    // With 10. 12. written, the free opravný p2 may be next: no retake hint.
    expect(heldLine(examGroups(upcoming, now)[0], now)).toEqual({ text: 'Máš 16. 12. 9:00 · jinam se přesuneš tlačítkem Přehlásit' });
    // Only the upcoming p3: its result is not in yet, so the opravný p2 cannot be registered for.
    const first = { ...past, registered: [t('p3', { start: '2030-12-16T09:00' })] };
    expect(heldLine(examGroups(first, now)[0], now)).toEqual({ text: 'Máš 16. 12. 9:00 · jinam se přesuneš tlačítkem Přehlásit', retake: 'Opravný si zapíšeš až po výsledku řádného.' });
    const radny = { ...first, available: [t('p2', { start: '2030-12-20T09:00', attempts: ['řádný'] })] };
    expect(heldLine(examGroups(radny, now)[0], now)).toEqual({ text: 'Máš 16. 12. 9:00 · jinam se přesuneš tlačítkem Přehlásit' });
  });

  it('offers the swap from IS+ only for the one held term that is still ahead and can be left', () => {
    const free = [t('p2', { start: '2030-12-20T09:00' })];
    const source = (registered: Term[]) => swapSource(examGroups({ registered, available: free, blocked: [], studium: undefined, obdobi: undefined }, now)[0], now)?.id;
    expect(source([t('p3', { start: '2030-12-16T09:00' })])).toBe('p3');
    expect(source([t('p3', { start: '2030-12-16T09:00', unregTo: '2030-12-15T23:00' })])).toBe('p3');
    // Unregistration closed or not offered by IS, already written, two held terms, none: that swap stays in IS.
    expect(source([t('p3', { start: '2030-12-16T09:00', unregTo: '2030-12-15T20:00' })])).toBeUndefined();
    expect(source([t('p3', { start: '2030-12-16T09:00', hasApp: false })])).toBeUndefined();
    expect(source([t('p1', { start: '2030-12-10T09:00' })])).toBeUndefined();
    expect(source([t('p1', { start: '2030-12-10T09:00' }), t('p3', { start: '2030-12-16T09:00' })])).toBeUndefined();
    expect(source([])).toBeUndefined();
  });

  it('shortens attempt labels', () => {
    expect(attemptLabel(['řádný', '1. opravný', '2. opravný'])).toBe('řádný + 1. opr. + 2. opr.');
    expect(attemptLabel(['3. opravný'])).toBe('3. opr.');
    expect(attemptLabel([])).toBe('bez určení');
  });
});

describe('term titles', () => {
  it('joins subject, kind and form, leaving out what IS does not state', () => {
    expect(termTitle(term({ kind: 'zápočet - průběžný' }))).toBe('Předmět A · Zápočet – průběžný');
    expect(termTitle(term({ kind: '' }))).toBe('Předmět A');
    expect(kindLabel({ kind: 'zkouška', form: 'písemná' })).toBe('Zkouška, písemná');
    expect(kindLabel({ kind: '', form: 'písemná' })).toBe('Písemná');
    expect(kindLabel({ kind: '', form: undefined })).toBe('');
  });
});

describe('canArm (Přihlásit automaticky)', () => {
  const notYet = { regFrom: '2030-12-17T08:00', regTo: '2030-12-19T12:00', hasReason: true };
  const groupOf = (list: TermList) => examGroups(list, now)[0];
  const entry = (list: TermList, id: string) => groupOf(list).entries.find((e) => e.t.id === id)!;
  const arm = (list: TermList, id: string, reason?: string[] | null) => canArm(entry(list, id), groupOf(list), now, reason);
  const blocked = (over: Partial<Term> = {}): TermList => ({ registered: [], available: [], blocked: [term({ id: 'b', ...notYet, ...over })], studium: undefined, obdobi: undefined });

  it('offers a term whose registration has not opened yet', () => {
    expect(arm(blocked(), 'b')).toBe(true);
    expect(arm(blocked(), 'b', ['Na tento termín se ještě nelze přihlašovat.'])).toBe(true);
  });

  it('not for an open, closed, past or full term', () => {
    expect(arm(blocked({ regFrom: '2030-12-15T08:00' }), 'b')).toBe(false);
    expect(arm(blocked({ regFrom: undefined, regTo: '2030-12-14T08:00' }), 'b')).toBe(false);
    expect(arm(blocked({ start: '2030-12-14T08:00', regFrom: '2030-12-16T08:00' }), 'b')).toBe(false);
    expect(arm(blocked({ taken: 10 }), 'b')).toBe(false);
  });

  it('not while the student holds a term of the kind', () => {
    const list = blocked();
    list.registered.push(term({ id: 'r', start: '2030-12-10T09:00' }));
    expect(arm(list, 'b')).toBe(false);
  });

  it('not when IS gives another reason too', () => {
    expect(arm(blocked(), 'b', ['Na tento termín se ještě nelze přihlašovat. Nemáte udělen zápočet.'])).toBe(false);
  });
});

describe('termStrip', () => {
  const list: TermList = {
    registered: [term({ id: 'r-past', start: '2030-12-10T09:00' }), term({ id: 'r-next', start: '2030-12-18T09:00' })],
    available: [term({ id: 'a-later', start: '2030-12-22T09:00' }), term({ id: 'a-past', start: '2030-12-12T09:00' }), term({ id: 'a-full', start: '2030-12-19T09:00', taken: 10 })],
    blocked: [term({ id: 'b-today', start: '2030-12-15T22:00' })],
    studium: undefined,
    obdobi: undefined,
  };

  it('lists the terms still ahead by date first, whatever their state, and the ones that are over after them, latest first', () => {
    const [g] = examGroups(list, now);
    const strip = termStrip(g, now);
    expect(strip.ahead.map((e) => e.t.id)).toEqual(['b-today', 'r-next', 'a-full', 'a-later']);
    expect(strip.over.map((e) => e.t.id)).toEqual(['a-past', 'r-past']);
  });

  it('keeps every term of the row, once', () => {
    const [g] = examGroups(list, now);
    const strip = termStrip(g, now);
    expect([...strip.ahead, ...strip.over].length).toBe(g.entries.length);
  });
});
