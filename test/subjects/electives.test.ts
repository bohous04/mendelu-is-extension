import { afterAll, describe, expect, it } from 'vitest';
import { openBundle, type Bundle } from '../lib/browser';
import { extraSubjects, searchSubjects, semesterType, type Elective } from '../../src/features/subjects/electives';
import type { PlanSubject, StudyPlan } from '../../src/features/subjects/plan-parse';
import { facultyUrl, periodUrl } from '../../src/lib/passrate';

const b = await openBundle('test/subjects/electives-harness.ts');
const bundle = b as Bundle;
afterAll(() => (typeof b === 'string' ? undefined : b.close()));

const table = (heads: string[], rows: string[][]) =>
  `<table><thead><tr>${heads.map((h) => `<th>${h}</th>`).join('')}</tr></thead><tbody>${rows.map((r) => `<tr>${r.map((c) => `<td>${c}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
const periods = (code: string) =>
  table(
    ['Název období', 'Začátek období', 'Konec období', 'Zvolit'],
    [
      ['900', 'ZS 2030/2031', '01.09.2030', '10.02.2031'],
      ['890', 'LS 2029/2030', '11.02.2030', '31.08.2030'],
      ['880', 'ZS 2029/2030', '01.09.2029', '10.02.2030'],
      ['870', 'LS 2028/2029', '11.02.2029', '31.08.2029'],
    ].map(([id, label, from, to]) => [`${label} - ${code}`, from, to, `<a href="hodnoceni.pl?fakulta=9;obdobi=${id};lang=cz">x</a>`]),
  );
const row = (id: string, code: string, name: string, students: string) => [code, `<a href="../katalog/syllabus.pl?predmet=${id};zpet=https://is.mendelu.cz/auth/student/hodnoceni.pl?fakulta=9,obdobi=890;lang=cz">${name}</a>`, 'C. První', students, '<a>x</a>'];
const list = table(['Kód', 'Název předmětu', 'Garant', 'Studentů', 'Zvolit'], [row('700001', 'TST-VOL', 'Volba navíc', '16'), row('700002', 'TST-DVA', 'Druhé testy', '')]);

const subject = (id: string, code: string): PlanSubject => ({ id, code, name: code, completionCode: 'zk', completion: 'zk', credits: 5, timesEnrolled: 0, state: 'free', stateText: '', stateDate: '', syllabus: true });
const plan: StudyPlan = {
  ids: { studium: '1', obdobi: '2' },
  period: 'ZS 2030/2031 - FAK',
  enrolledNow: ['5'],
  enrolledCodes: ['SPT'],
  sections: [{ kind: 'semester', number: 1, period: 'ZS 2030/2031 - FAK', groups: [{ plan: '', obligation: 'povinny', min: null, fulfilled: false, missing: null, subjects: [subject('1', 'TST-UVD'), subject('2', 'TST-DVA')] }] }],
};
const run = (pages: Record<string, string>, faculties: Record<string, string>, p = plan, type: 'ZS' | 'LS' = 'LS') =>
  bundle.call<any>('electivesWith', pages, faculties, p, type, '2030-12-07');
const OK = { [facultyUrl('9')]: periods('FAK'), [periodUrl('9', '890')]: list, [periodUrl('9', '880')]: list };

describe.skipIf(typeof b === 'string')('loadElectives', () => {
  it('lists the last finished semester of the wanted type, with three reads and none per subject', async () => {
    expect(await run(OK, { 1: '9' })).toEqual({
      ok: { period: 'LS 2029/2030', faculty: 'FAK', subjects: [{ id: '700001', code: 'TST-VOL', name: 'Volba navíc', students: 16 }, { id: '700002', code: 'TST-DVA', name: 'Druhé testy', students: null }] },
      error: '',
      reads: ['1', facultyUrl('9'), periodUrl('9', '890')],
    });
    expect((await run(OK, { 1: '9' }, plan, 'ZS')).ok.period).toBe('ZS 2029/2030');
  });

  it('passes over a subject taught by another faculty', async () => {
    const r = await run({ ...OK, [facultyUrl('4')]: periods('JINA') }, { 1: '4', 2: '9' });
    expect(r.ok.faculty).toBe('FAK');
  });

  it('is an error when the faculty stays unknown, never another faculty’s list', async () => {
    const other = await run({ [facultyUrl('4')]: periods('JINA') }, { 1: '4', 2: '4' });
    expect([other.ok, other.error]).toEqual([undefined, 'Nepodařilo se zjistit tvoji fakultu']);
    expect((await run(OK, { 1: '9' }, { ...plan, period: '' })).error).toBe('Nepodařilo se zjistit tvoji fakultu');
    expect((await run(OK, {}, { ...plan, sections: [] })).error).toBe('Nepodařilo se zjistit tvoji fakultu');
  });

  it('refuses a list it cannot read', async () => {
    expect(await bundle.parse('parseFacultySubjects', '<p>nic</p>')).toMatchObject({ error: expect.stringMatching(/tabulka nenalezena/) });
    expect(await bundle.parse('parseFacultySubjects', list.replaceAll('syllabus.pl', 'jina.pl'))).toMatchObject({ error: expect.stringMatching(/bez odkazu/) });
  });
});

describe('the section’s list', () => {
  const l: Elective[] = [
    { id: '1', code: 'TST-DVA', name: 'V plánu', students: 1 },
    { id: '2', code: 'SPT', name: 'Zapsaný', students: 1 },
    { id: '3', code: 'TST-DVAA', name: 'Účetnictví', students: 1 },
    { id: '4', code: 'EBC-X', name: 'Jiný', students: 1 },
  ];
  it('leaves out plan and enrolled subjects by the exact code', () => expect(extraSubjects(l, plan).map((s) => s.id)).toEqual(['3', '4']));
  it('searches names without accents and codes from their start', () => {
    expect(searchSubjects(l, 'ucet').map((s) => s.id)).toEqual(['3']);
    expect(searchSubjects(l, ' ebc').map((s) => s.id)).toEqual(['4']);
    expect(searchSubjects(l, 'bc-x')).toEqual([]);
    expect(searchSubjects(l, '')).toBe(l);
  });
});

describe('semesterType', () => {
  it('is the next semester’s own, else the other than now', () => {
    expect(semesterType({ period: 'LS 2030/2031 - FAK' }, 'ZS 2030/2031 - FAK')).toBe('LS');
    expect(semesterType({ period: '' }, 'ZS 2030/2031 - FAK')).toBe('LS');
    expect(semesterType({ period: '' }, 'LS 2030/2031 - FAK')).toBe('ZS');
    expect(() => semesterType({ period: '' }, '')).toThrow(/zimní, nebo letní/);
  });
});
