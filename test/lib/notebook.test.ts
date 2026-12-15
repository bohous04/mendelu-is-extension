// The one parser of list.pl (teacher's notebook), against a synthetic IS page.
import { afterAll, describe, expect, it } from 'vitest';
import type { NotebookSubject } from '../../src/lib/notebook';
import { openBundle } from './browser';
import notebook from './fixtures/list.html?raw';

const b = await openBundle('src/lib/notebook.ts');
afterAll(() => (typeof b === 'string' ? undefined : b.close()));

describe.skipIf(typeof b === 'string')('parseNotebook in Chromium', () => {
  const parse = (html: string) => (b as Exclude<typeof b, string>).parse<NotebookSubject[]>('parseNotebook', html);
  const subjects = async (html: string) => {
    const r = await parse(html);
    if ('error' in r) throw new Error(r.error);
    return r;
  };

  it('groups timetable events and attendance per subject, with the folder and sheet links', async () => {
    const n = await subjects(notebook);
    expect(n.map((s) => s.code)).toEqual(['TST-ALG', 'TST-KOM', 'SPT']);
    const [alg, kom, spt] = n;
    expect(alg).toMatchObject({
      id: '500001',
      name: 'Algoritmy pro testy',
      folderHref: '/auth/dok_server/slozka.pl?ds=1;id=700001;lang=cz',
      assessmentHref: '/auth/student/list.pl?studium=100001;obdobi=900;predmet=500001;prubezne=1;lang=cz',
      testsHref: '/auth/student/list.pl?studium=100001;obdobi=900;predmet=500001;test=1;lang=cz',
      autoHref: null,
    });
    expect(alg.events.map((e) => [e.kind, e.label])).toEqual([
      ['Přednáška', 'Př St 11.00-12.50 Q99 Každý týden'],
      ['Cvičení', 'Cv Čt 13.00-14.50 Q98 Každý týden'],
    ]);
    expect(alg.events[1].occurrences).toEqual([
      { date: '2030-10-03', status: 'present' },
      { date: '2030-10-10', status: 'absent' },
      { date: '2030-10-17', status: 'excused' },
      { date: '2030-10-24', status: 'none' },
    ]);
    // Cells without an occurrence id (odd/even weeks) are not occurrences.
    expect(kom.events[0].occurrences.map((o) => o.status)).toEqual(['present', 'late']);
    expect(kom.assessmentHref).toBeNull();
    // A subject without timetable events (e.g. a credit-only sport) and without a folder.
    expect(spt).toMatchObject({ events: [], folderHref: null });
  });

  it('never keeps the mutating e-mail toggle link', async () => {
    expect(JSON.stringify(await subjects(notebook))).not.toMatch(/email_on/);
  });

  it('fails on an attendance cell without a readable date instead of drawing it as a past lesson', async () => {
    const broken = notebook.replace(/title="3\. 10\. 2030/, 'title="někdy');
    expect(broken).not.toBe(notebook);
    expect(await parse(broken)).toMatchObject({ name: 'IsPageError', error: expect.stringMatching(/někdy/) });
  });

  it('refuses a page without the notebook table', async () => {
    expect(await parse('<p>nic</p>')).toMatchObject({ name: 'IsPageError' });
  });
});
