// Registration: which IS links are accepted at parse time, and how one confirmed change is sent and
// judged (in Chromium, against a fetch stub; nothing reaches IS).
import { afterAll, describe, expect, it } from 'vitest';
import { checkOneClick, oneClickLink } from '../../src/lib/terms';
import { openBundle } from './browser';
import terminy from '../exams/fixtures/terminy.html?raw';
import poPrihlaseni from '../exams/fixtures/terminy_po_prihlaseni.html?raw';
import prazdne from '../exams/fixtures/terminy_prazdne.html?raw';
import type { Reply } from './registration-harness';

const IS = 'https://is.mendelu.cz/auth/student/terminy_seznam.pl';

describe('oneClickLink', () => {
  it('accepts IS’s own one-click links of the row, relative or absolute', () => {
    expect(oneClickLink('terminy_seznam.pl?termin=1003;studium=111111;obdobi=222;prihlasit_ihned=1;lang=cz', '1003')).toEqual({
      action: 'register',
      url: `${IS}?termin=1003;studium=111111;obdobi=222;prihlasit_ihned=1;lang=cz`,
    });
    expect(oneClickLink(`${IS}?termin=7;odhlasit_ihned=1`, '7')).toEqual({ action: 'unregister', url: `${IS}?termin=7;odhlasit_ihned=1` });
    expect(oneClickLink('/auth/student/terminy_seznam.pl?termin=7&studium=1&obdobi=2&prihlasit_ihned=1&lang=en', '7')?.action).toBe('register');
  });

  it.each([
    ['another term id', 'terminy_seznam.pl?termin=1004;prihlasit_ihned=1'],
    ['no term id', 'terminy_seznam.pl?prihlasit_ihned=1'],
    ['both actions', 'terminy_seznam.pl?termin=1003;prihlasit_ihned=1;odhlasit_ihned=1'],
    ['no action', 'terminy_seznam.pl?termin=1003;studium=1'],
    ['action not 1', 'terminy_seznam.pl?termin=1003;prihlasit_ihned=0'],
    ['a watchdog too', 'terminy_seznam.pl?termin=1003;prihlasit_ihned=1;aktivace=1'],
    ['an unknown parameter', 'terminy_seznam.pl?termin=1003;prihlasit_ihned=1;x=1'],
    ['a repeated parameter', 'terminy_seznam.pl?termin=1003;termin=1003;prihlasit_ihned=1'],
    ['a repeated action', 'terminy_seznam.pl?termin=1003;prihlasit_ihned=1;prihlasit_ihned=1'],
    ['an encoded parameter name', 'terminy_seznam.pl?termin=1003;prihlasit%5Fihned=1'],
    ['a non-numeric study id', 'terminy_seznam.pl?termin=1003;studium=abc;prihlasit_ihned=1'],
    ['an unknown language', 'terminy_seznam.pl?termin=1003;prihlasit_ihned=1;lang=de'],
    ['the swap app', 'terminy_prihlaseni.pl?termin=1003;prihlasit_ihned=1'],
    ['another script path', '/auth/student/../ucitel/terminy_seznam.pl?termin=1003;prihlasit_ihned=1'],
    ['another origin', 'https://example.com/auth/student/terminy_seznam.pl?termin=1003;prihlasit_ihned=1'],
    ['plain http', 'http://is.mendelu.cz/auth/student/terminy_seznam.pl?termin=1003;prihlasit_ihned=1'],
    ['a fragment', 'terminy_seznam.pl?termin=1003;prihlasit_ihned=1#x'],
    ['credentials in the url', 'https://a:b@is.mendelu.cz/auth/student/terminy_seznam.pl?termin=1003;prihlasit_ihned=1'],
    ['a javascript url', 'javascript:alert(1)'],
  ])('rejects %s', (_, href) => {
    expect(oneClickLink(href, '1003')).toBeUndefined();
  });

  it('names why a link was rejected', () => {
    expect(checkOneClick('terminy_seznam.pl?termin=1004;prihlasit_ihned=1', '1003')).toEqual({ problem: expect.stringMatching(/termin/) });
    expect(checkOneClick('terminy_seznam.pl?termin=1003;prihlasit_ihned=1;aktivace=1', '1003')).toEqual({ problem: expect.stringMatching(/aktivace/) });
    expect(checkOneClick('terminy_prihlaseni.pl?termin=1003;prihlasit_ihned=1', '1003')).toEqual({ problem: expect.stringMatching(/terminy_prihlaseni/) });
    expect(checkOneClick('terminy_seznam.pl?termin=1003;prihlasit_ihned=1', '1003')).toMatchObject({ action: 'register' });
  });

  it('rejects a missing link and a non-numeric row id', () => {
    expect(oneClickLink(undefined, '1003')).toBeUndefined();
    expect(oneClickLink('terminy_seznam.pl?termin=abc;prihlasit_ihned=1', 'abc')).toBeUndefined();
  });
});

const w = await openBundle('test/lib/terms-warn-harness.ts');
afterAll(() => (typeof w === 'string' ? undefined : w.close()));

describe.skipIf(typeof w === 'string')('rejected one-click links in a parsed list', () => {
  const warnings = (html: string) => (w as Exclude<typeof w, string>).call<string[]>('warningsFor', html);
  const link1003 = 'termin=1003;studium=111111;obdobi=222;prihlasit_ihned=1';

  it('warn with the term id and the reason, and leave the row without a one-click action', async () => {
    expect(await warnings(terminy)).toEqual([]);
    const extra = await warnings(terminy.replace(link1003, `${link1003};aktivace=1`));
    expect(extra).toEqual([expect.stringMatching(/1003.*aktivace/)]);
    const wrongAction = await warnings(terminy.replace(link1003, link1003.replace('prihlasit', 'odhlasit')));
    expect(wrongAction).toEqual([expect.stringMatching(/1003.*unregister/)]);
  });
});

const b = await openBundle('test/lib/registration-harness.ts');
afterAll(() => (typeof b === 'string' ? undefined : b.close()));

describe.skipIf(typeof b === 'string')('changeRegistration in Chromium', () => {
  const call = (fn: string, ...args: unknown[]) => (b as Exclude<typeof b, string>).call<any>(fn, ...args);
  const ok: Reply = { body: '<html><body>ok</body></html>' };
  const mutations = (sent: string[]) => sent.filter((u) => /_ihned=1/.test(u));

  it('sends IS’s link once, then re-reads the list and stores it for the other tabs', async () => {
    const r = await call('run', terminy, '1003', 'register', ok, { body: poPrihlaseni });
    expect(r.outcome).toMatchObject({ kind: 'done', registered: ['1001', '1003', '1002'] });
    expect(r.sent).toEqual([`${IS}?lang=cz`, `${IS}?termin=1003;studium=111111;obdobi=222;prihlasit_ihned=1;lang=cz`, `${IS}?lang=cz`]);
    expect(r.stored).toEqual(['1001', '1003', '1002']);
    // Past the HTTP cache: a cached list would say nothing about what IS did.
    expect(r.caches).toEqual(['no-store', 'no-store', 'no-store']);
  });

  it('reports a failure when the re-read list does not show the term, whatever IS answered', async () => {
    const r = await call('run', terminy, '1003', 'register', ok, { body: terminy });
    expect(r.outcome).toMatchObject({ kind: 'failed', isMessage: undefined, registered: ['1001', '1002'], answered: true });
    expect(r.stored).toEqual(['1001', '1002']);
  });

  it('quotes IS’s own failure message', async () => {
    const answer = { body: '<div class="uis_msg info">Nápověda</div><div class="uis_msg ko">  Termín je již plný. </div>' };
    const r = await call('run', terminy, '1003', 'register', answer, { body: terminy });
    expect(r.outcome).toMatchObject({ kind: 'failed', isMessage: 'Termín je již plný.' });
  });

  it('judges unregistering by the list too', async () => {
    expect((await call('run', terminy, '1002', 'unregister', ok, { body: prazdne })).outcome).toMatchObject({ kind: 'done', registered: [] });
    expect((await call('run', terminy, '1002', 'unregister', ok, { body: terminy })).outcome).toMatchObject({ kind: 'failed' });
  });

  it('never retries: a lost answer is one request, and the list decides', async () => {
    const lost = await call('run', terminy, '1003', 'register', { throws: true }, { body: terminy });
    expect(mutations(lost.sent)).toHaveLength(1);
    // Without an answer the request most likely never left, which the dialog says instead of "IS refused".
    expect(lost.outcome).toMatchObject({ kind: 'failed', answered: false });
    const server = await call('run', terminy, '1003', 'register', { status: 500 }, { body: poPrihlaseni });
    expect(mutations(server.sent)).toHaveLength(1);
    expect(server.outcome).toMatchObject({ kind: 'done' });
  });

  it('maps a 403 or the login form answering the link to an expired session, without re-reading', async () => {
    const r = await call('run', terminy, '1003', 'register', { status: 403 }, { body: poPrihlaseni });
    expect(r.outcome).toEqual({ kind: 'expired' });
    expect(r.sent).toHaveLength(2);
    expect(mutations(r.sent)).toHaveLength(1);
    const login = await call('run', terminy, '1003', 'register', { body: '<form action="/system/login.pl"></form>' }, { body: poPrihlaseni });
    expect(login.outcome).toEqual({ kind: 'expired' });
  });

  it('cannot tell when the session ends after IS answered the link normally', async () => {
    // IS took the link like any other: it may have registered the student before the session ended.
    const later = await call('run', terminy, '1003', 'register', ok, { status: 403 });
    expect(later.outcome).toEqual({ kind: 'unverified', isMessage: undefined, signedOut: true });
    const login = await call('run', terminy, '1003', 'register', ok, { body: '<form action="/system/login.pl"></form>' });
    expect(login.outcome).toEqual({ kind: 'unverified', isMessage: undefined, signedOut: true });
  });

  it('says it cannot tell when the list cannot be read again', async () => {
    const r = await call('run', terminy, '1003', 'register', { body: '<div class="uis_msg ko">Chyba</div>' }, { status: 500 });
    expect(r.outcome).toEqual({ kind: 'unverified', isMessage: 'Chyba', signedOut: false });
    expect(r.stored).toBeUndefined();
  });

  it('sends nothing for a term without a link for that action, or with a changed link', async () => {
    for (const [id, action] of [['1003', 'unregister'], ['1004', 'register'], ['1005', 'register'], ['1001', 'unregister']]) {
      const r = await call('run', terminy, id, action, ok, { body: terminy });
      expect(r.outcome).toMatchObject({ thrown: expect.stringMatching(/platný odkaz/) });
      expect(r.sent).toEqual([]);
    }
    const t = await call('tampered', terminy, '1003', 'register');
    expect(t.outcome).toMatchObject({ thrown: expect.stringMatching(/platný odkaz/) });
    expect(t.sent).toEqual([]);
  });

  describe('checks the list fresh from IS before sending', () => {
    // The page as IS shows it now: the student registered for another "průběžný test 1" of subject C
    // in IS meanwhile (row 1001 turned into one), while the dialog still holds the list from before.
    const row1001 = '<td class="odsazena" align="left">XYZ-AAA</td><td class="odsazena" align="left"><a target="_blank" href="/auth/katalog/syllabus.pl?predmet=901;zpet=/auth/student/terminy_seznam.pl?;lang=cz">Testovací předmět A</a>';
    const heldNow = terminy
      .replace(row1001, row1001.replace('XYZ-AAA', 'XYZ-CCC').replace('předmět A', 'předmět C'))
      .replace('zápočet - průběžný', 'průběžný test 1');
    const linkOf1003 = 'termin=1003;studium=111111;obdobi=222;prihlasit_ihned=1';

    it('sends nothing on a stale list while a term of the same kind is held, and stores the fresh list', async () => {
      const r = await call('run', terminy, '1003', 'register', ok, { body: poPrihlaseni }, { body: heldNow });
      expect(r.outcome).toMatchObject({ changed: true, thrown: expect.stringMatching(/jiný termín/) });
      expect(r.sent).toEqual([`${IS}?lang=cz`]);
      expect(r.caches).toEqual(['no-store']);
      expect(r.stored).toEqual(['1001', '1002']);
    });

    it('counts a held term that is already over too: what IS does with the link then is unknown', async () => {
      const r = await call('run', terminy, '1003', 'register', ok, { body: poPrihlaseni }, { body: heldNow.replace('16.12.2030 15:00', '16.12.2020 15:00') });
      expect(r.outcome).toMatchObject({ changed: true, thrown: expect.stringMatching(/jiný termín/) });
      expect(mutations(r.sent)).toEqual([]);
    });

    it('sends nothing when the term moved, is gone or its link changed', async () => {
      const pages = [
        poPrihlaseni, // already registered (in IS, in another tab)
        prazdne, // gone
        terminy.replace(linkOf1003, linkOf1003.replace('obdobi=222', 'obdobi=223')), // another link
      ];
      for (const page of pages) {
        const r = await call('run', terminy, '1003', 'register', ok, { body: poPrihlaseni }, { body: page });
        expect(r.outcome).toMatchObject({ changed: true });
        expect(mutations(r.sent)).toEqual([]);
      }
      const left = await call('run', terminy, '1002', 'unregister', ok, { body: prazdne }, { body: prazdne });
      expect(left.outcome).toMatchObject({ changed: true, thrown: expect.stringMatching(/už/) });
      expect(mutations(left.sent)).toEqual([]);
    });

    it('sends nothing when the check cannot read the list', async () => {
      const expired = await call('run', terminy, '1003', 'register', ok, { body: poPrihlaseni }, { status: 403 });
      expect(expired.outcome).toEqual({ kind: 'expired' });
      expect(mutations(expired.sent)).toEqual([]);
      const down = await call('run', terminy, '1003', 'register', ok, { body: poPrihlaseni }, { throws: true });
      expect(down.outcome).toMatchObject({ changed: false, thrown: expect.stringMatching(/nic se neodeslalo/i) });
      expect(mutations(down.sent)).toEqual([]);
    });
  });

  it('refuses a second change while one is running', async () => {
    const r = await call('twice', terminy, '1003', poPrihlaseni);
    expect(r.second).toMatchObject({ busy: true });
    expect(r.first).toMatchObject({ kind: 'done' });
    expect(mutations(r.sent)).toHaveLength(1);
  });
});
