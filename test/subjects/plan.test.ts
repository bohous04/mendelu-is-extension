import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { parseError, parseFixture, startParsers, stopParsers } from './browser';
import eindexAll from './fixtures/eindex-all.html?raw';
import eindexPending from './fixtures/eindex-pending.html?raw';
import plan from './fixtures/plan.html?raw';
import type { PlanSection, StudyPlan } from '../../src/features/subjects/plan-parse';
import { enrolHref, groupProgress, offerOf, parseSubjectsRoute, planParam, position, semestersOf } from '../../src/features/subjects/plan';
import { parseDetailParam } from '../../src/features/subjects/tabs';

let sections: PlanSection[];
beforeAll(async () => {
  await startParsers();
  sections = await parseFixture('parseStudyPlan', plan);
}, 60_000);
afterAll(stopParsers);

/** The fixture with `period` as the e-index's current one. */
const at = (period: string): StudyPlan => ({ ids: { studium: '111', obdobi: '222' }, period, enrolledNow: [], enrolledCodes: [], sections: structuredClone(sections) });
const LS = 'LS 2029/2030 - FAK';
const codes = (list: { code: string }[]) => list.map((s) => s.code);
const nextOffer = (p: StudyPlan) => offerOf(p, semestersOf(p).find((s) => s.number === position(p).next)!);

describe('parseStudyPlan', () => {
  it('reads semesters with their period, and the groups outside them', () => {
    expect(sections.map((s) => (s.kind === 'semester' ? [s.number, s.period] : s.title))).toEqual([
      [1, 'ZS 2029/2030 - FAK'],
      [2, LS],
      [3, 'ZS 2030/2031 - FAK'],
      [4, ''],
      'Skupiny předmětů pro celý plán',
      'Skupiny předmětů společné pro všechny studijní plány',
    ]);
  });

  it('reads a group: obligation, minimum, what is missing; an empty group is left out', () => {
    expect(sections[2].groups.map(({ subjects, ...g }) => ({ ...g, n: subjects.length }))).toEqual([
      { plan: 'B-TEST prez - ZS 2029/2030', obligation: 'povinny', min: null, fulfilled: false, missing: { count: 3, unit: 'subjects' }, n: 4 },
      { plan: 'B-TEST prez - ZS 2029/2030', obligation: 'povinne-volitelny', min: { count: 3, unit: 'subjects' }, fulfilled: false, missing: { count: 2, unit: 'subjects' }, n: 4 },
    ]);
    expect(sections[3].groups[0].missing).toEqual({ count: 6, unit: 'credits' });
    expect(sections[5].groups[0]).toMatchObject({ obligation: 'volitelny', min: { count: 0, unit: 'credits' }, fulfilled: true, missing: null });
  });

  it('reads a subject with its state', () => {
    expect(sections[0].groups[0].subjects).toEqual([
      { id: '500011', code: 'TST-UVD', name: 'Úvod do testů', completionCode: 'zk', completion: 'zk', credits: 5, timesEnrolled: 1, state: 'passed', stateText: 'SPLNĚNO (12.01.2030)', stateDate: '12.01.2030', syllabus: true },
    ]);
  });

  it('takes the id from the star where IS links no syllabus, and 999 credits as none', () => {
    expect(sections[3].groups[0].subjects.map((s) => [s.id, s.syllabus, s.credits])).toEqual([
      ['500041', false, null],
      ['500042', false, 4],
    ]);
  });

  it('keeps a state it does not know in the words of IS', async () => {
    const [, , third] = await parseFixture('parseStudyPlan', plan.replace('NEZAPSÁNO', 'UZNÁNO'));
    expect(third.groups[0].subjects[0]).toMatchObject({ state: 'other', stateText: 'UZNÁNO' });
  });

  it.each([
    ['no plan table', '<p>Jiná stránka</p>'],
    ['another column', plan.replaceAll('>Stav<', '>Status<')],
    ['an unknown section', plan.replace('4. semestr (dosud neaktivní)', 'Státní zkoušky')],
    ['an unknown group', plan.replace('Skupina předmětů povinných', 'Skupina předmětů doporučených')],
    ['an unknown fulfilment', plan.replace('chybí 3 předměty', 'chybí hodně')],
    ['unreadable credits', plan.replace('<td class="odsazena">6</td>', '<td class="odsazena">šest</td>')],
    ['a subject without an id', plan.replaceAll('id="fav_500042"', '')],
  ])('refuses %s', async (_, html) => {
    expect(await parseError('parseStudyPlan', html)).toMatch(/^Studijní plán: /);
  });
});

describe('the e-index behind the plan', () => {
  it('gives the ids from the portal link, the period and what is enrolled', async () => {
    const link = '<a href="/auth/studijni/studijni_povinnosti.pl?studium=111;obdobi=222;lang=cz">Kontrola plánu</a></body>';
    expect(await parseFixture('readEindexForPlan', eindexPending.replace('</body>', link))).toEqual({ ids: { studium: '111', obdobi: '222' }, period: 'ZS 2030/2031 - FAK', enrolledNow: ['500001', '500002', '500003'], enrolledCodes: ['TST-ALG', 'TST-KOM', 'SPT'] });
    expect(await parseError('readEindexForPlan', eindexPending.replaceAll('studijni_povinnosti', 'jina'))).toMatch(/Studijní plán/);
  });

  it('reads the results of every period', async () => {
    const all = await parseFixture('parseAllPeriods', eindexAll);
    expect(all.map((p) => [p.period, p.rows.map((r) => [r.id, r.result])])).toEqual([
      ['ZS 2029/2030 - FAK', [['500011', 'výborně (A)']]],
      [LS, [['500001', '']]],
    ]);
    expect(await parseError('parseAllPeriods', eindexAll.replace('<b>LS 2029/2030 - FAK:</b>', ''))).toMatch(/bez období/);
    expect(await parseError('parseAllPeriods', '<p>nic</p>')).toMatch(/nenalezeny/);
  });
});

describe('which semester is next', () => {
  it('follows the current period; nothing after the last one or for a period outside the plan', () => {
    expect(position(at(LS))).toEqual({ current: 2, next: 3 });
    expect(position(at('ZS 2035/2036 - FAK'))).toEqual({ current: undefined, next: undefined });
    const last = at(LS);
    last.sections = last.sections.filter((s) => s.kind === 'whole' || s.number <= 2);
    expect(position(last)).toEqual({ current: 2, next: undefined });
  });
});

describe('what the plan offers next', () => {
  it('leaves out enrolled and fulfilled subjects, and later semesters', () => {
    const o = nextOffer(at(LS));
    expect(codes(o.required)).toEqual(['TST-DVA', 'TST-TRI']);
    expect(o.requiredCredits).toBe(10);
    expect(o.choose.map((c) => codes(c.subjects))).toEqual([['TST-VC', 'TST-VD']]);
    expect(codes(o.taken)).toEqual(['TST-CTY', 'TST-PET', 'TST-VA', 'TST-VB']);
  });

  it('counts a partly covered minimum', () => {
    expect(groupProgress(nextOffer(at(LS)).choose[0].group)).toEqual({ min: { count: 3, unit: 'subjects' }, passed: 1, enrolled: 1, left: 1 });
  });

  it('knows no progress when IS counts the missing part in another unit', () => {
    const g = at(LS).sections[2].groups[1];
    expect(groupProgress({ ...g, missing: { count: 4, unit: 'credits' } })).toBeUndefined();
    expect(groupProgress({ ...g, min: null })).toBeUndefined();
  });

  it('adds the unfulfilled whole-plan groups, not the fulfilled ones', () => {
    expect(nextOffer(at(LS)).whole.map((w) => codes(w.subjects))).toEqual([['TST-FIL']]);
  });

  it('sums no required credits when one subject states none', () => {
    const p = at(LS);
    p.sections[2].groups[0].subjects[0].credits = null;
    expect(nextOffer(p).requiredCredits).toBeNull();
  });

  it('offers nothing for a semester without subjects', () => {
    const p = at(LS);
    p.sections[2].groups = [];
    expect(nextOffer(p)).toMatchObject({ required: [], requiredCredits: 0, choose: [], taken: [] });
  });
});

describe('routes and the enrolment link', () => {
  it('round-trips the plan’s semesters and leaves subject ids to the detail', () => {
    for (const target of [undefined, 1, 6, 'cely'] as const) expect(parseSubjectsRoute(planParam(target))).toEqual({ view: 'plan', target });
    expect(parseSubjectsRoute('odevzdavarny')).toEqual({ view: 'submissions' });
    for (const p of [undefined, '610001', '610001-sylabus', 'plan-x', 'planovani']) expect(parseSubjectsRoute(p)).toBeUndefined();
    expect(parseDetailParam('610001').id).toBe('610001');
  });

  it('is one fixed address with the study only', () => {
    expect(enrolHref('111')).toBe('/auth/student/registrace.pl?studium=111;lang=cz');
  });
});
