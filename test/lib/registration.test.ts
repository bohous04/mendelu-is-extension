// Registration: which IS links are accepted at parse time, and how one confirmed change is sent and
// judged (in Chromium, against a fetch stub; nothing reaches IS).
import { afterAll, describe, expect, it } from 'vitest';
import { checkOneClick, oneClickLink } from '../../src/lib/terms';
import { openBundle } from './browser';
import terminy from '../exams/fixtures/terminy.html?raw';
import poPrihlaseni from '../exams/fixtures/terminy_po_prihlaseni.html?raw';
import prazdne from '../exams/fixtures/terminy_prazdne.html?raw';
import prehlaseni from '../exams/fixtures/terminy_prehlaseni.html?raw';
import { heldOver, holding, keptBoth, lostBoth, swapped } from '../exams/swap-pages';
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

  it('gives up on a link IS never answers: no second request, the list decides, and the next change is not held up', async () => {
    const hung = await call('run', terminy, '1003', 'register', { wait: 60_000 }, { body: terminy });
    expect(mutations(hung.sent)).toHaveLength(1);
    expect(hung.outcome).toMatchObject({ kind: 'failed', answered: false });
    // inFlight was let go: another change goes through instead of "Právě probíhá jiné přihlášení".
    expect((await call('run', terminy, '1003', 'register', ok, { body: poPrihlaseni })).outcome).toMatchObject({ kind: 'done' });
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

describe.skipIf(typeof b === 'string')('swapRegistration in Chromium', () => {
  const call = (fn: string, ...args: unknown[]) => (b as Exclude<typeof b, string>).call<any>(fn, ...args);
  const APP = 'https://is.mendelu.cz/auth/student/terminy_prihlaseni.pl';
  const FORM_PAGE = `${APP}?termin=1003;studium=111111;obdobi=222;lang=cz`;
  const ok: Reply = { body: '<html><body><div class="uis_msg ok">Operace byla úspěšně provedena.</div></body></html>' };
  const form: Reply = { body: prehlaseni };
  const swap = (over: { form?: Reply; post?: Reply; after?: Reply; now?: Reply; before?: string } = {}) =>
    call('runSwap', over.before ?? holding, '1003', '1002', over.form ?? form, over.post ?? ok, over.after ?? { body: swapped }, over.now);

  it('reads the list and IS’s form fresh, sends the form once as IS gave it, then lets the re-read list decide', async () => {
    const r = await swap();
    expect(r.outcome).toMatchObject({ kind: 'done', registered: ['1001', '1003'] });
    expect(r.sent).toEqual([`${IS}?lang=cz`, FORM_PAGE, APP, `${IS}?lang=cz`]);
    expect(r.caches).toEqual(['no-store', 'no-store', 'no-store', 'no-store']);
    expect(r.posts).toEqual([
      {
        url: APP,
        body: 'lang=cz&termin=1003&studium=111111&obdobi=222&odhlas_termin=1002&odhlasit_prihlasit=P%C5%99ihl%C3%A1sit+na+term%C3%ADn',
        type: 'application/x-www-form-urlencoded',
      },
    ]);
    expect(r.stored).toEqual(['1001', '1003']);
  });

  it('reports a failure, with IS’s message, when the list still shows the held term and not the new one', async () => {
    const r = await swap({ post: { body: '<div class="uis_msg ko">Termín je již plný.</div>' }, after: { body: holding } });
    expect(r.outcome).toMatchObject({ kind: 'failed', isMessage: 'Termín je již plný.', registered: ['1001', '1002'], answered: true });
    expect(r.posts).toHaveLength(1);
  });

  it('is not done unless the new term is registered and the held one is gone', async () => {
    // Neither: the list the dialog gets shows that the held term is gone too.
    expect((await swap({ after: { body: lostBoth } })).outcome).toMatchObject({ kind: 'failed', registered: ['1001'] });
    // Both: IS registered the new term and kept the old one.
    expect((await swap({ after: { body: keptBoth } })).outcome).toMatchObject({ kind: 'failed', registered: ['1001', '1003', '1002'] });
  });

  it('never retries: a lost answer is one POST, and the list decides', async () => {
    const lost = await swap({ post: { throws: true }, after: { body: holding } });
    expect(lost.posts).toHaveLength(1);
    expect(lost.outcome).toMatchObject({ kind: 'failed', answered: false });
    const server = await swap({ post: { status: 500 } });
    expect(server.posts).toHaveLength(1);
    expect(server.outcome).toMatchObject({ kind: 'done' });
  });

  it('gives up on a form page or a POST IS never answers, before or after sending, and the next swap is not held up', async () => {
    const early = await swap({ form: { wait: 60_000 } });
    expect(early.outcome).toMatchObject({ thrown: expect.stringMatching(/nepodařilo načíst/) });
    expect(early.posts).toEqual([]);
    const late = await swap({ post: { wait: 60_000 }, after: { body: holding } });
    expect(late.posts).toHaveLength(1);
    expect(late.outcome).toMatchObject({ kind: 'failed', answered: false });
    expect((await swap()).outcome).toMatchObject({ kind: 'done' });
  });

  it('maps a 403 or the login form to an expired session, on the form page before anything is sent or on the POST', async () => {
    for (const reply of [{ status: 403 }, { body: '<form action="/system/login.pl"></form>' }]) {
      const early = await swap({ form: reply });
      expect(early.outcome).toEqual({ kind: 'expired' });
      expect(early.posts).toEqual([]);
      const late = await swap({ post: reply });
      expect(late.outcome).toEqual({ kind: 'expired' });
      expect(late.posts).toHaveLength(1);
      expect(late.sent).toHaveLength(3);
    }
  });

  it('says it cannot tell when the list cannot be read again', async () => {
    expect((await swap({ after: { status: 500 } })).outcome).toEqual({ kind: 'unverified', isMessage: 'Operace byla úspěšně provedena.', signedOut: false });
    expect((await swap({ after: { status: 403 } })).outcome).toMatchObject({ kind: 'unverified', signedOut: true });
  });

  it.each([
    ['another term to leave', prehlaseni.replace('value="1002" name="odhlas_termin"', 'value="1001" name="odhlas_termin"'), /jiných termínů/],
    ['another term to join', prehlaseni.replace('value="1003" name="termin"', 'value="1004" name="termin"'), /jiných termínů/],
    ['another study', prehlaseni.replace('value="111111" name="studium"', 'value="111112" name="studium"'), /jiného studia/],
    ['a non-numeric period', prehlaseni.replace('value="222" name="obdobi"', 'value="" name="obdobi"'), /jiného studia/],
    ['an extra field', prehlaseni.replace('<input value="1002"', '<input value="1" name="aktivace" type="hidden"/><input value="1002"'), /jinak, než ho IS\+ zná/],
    ['a repeated field', prehlaseni.replace('<input value="1002"', '<input value="1003" name="termin" type="hidden"/><input value="1002"'), /jinak, než ho IS\+ zná/],
    ['a visible field', prehlaseni.replace('name="odhlas_termin" type="hidden"', 'name="odhlas_termin" type="text"'), /jinak, než ho IS\+ zná/],
    ['another button', prehlaseni.replace('value="Přihlásit na termín"', 'value="Odhlásit z termínu"'), /jinak, než ho IS\+ zná/],
    ['a missing button', prehlaseni.replace(/<input value="Přihlásit na termín"[^>]*>/, ''), /jinak, než ho IS\+ zná/],
    ['a disabled button', prehlaseni.replace('name="odhlasit_prihlasit" type="submit"', 'name="odhlasit_prihlasit" type="submit" disabled'), /jinak, než ho IS\+ zná/],
    ['a disabled field', prehlaseni.replace('name="odhlas_termin" type="hidden"', 'name="odhlas_termin" type="hidden" disabled'), /jinak, než ho IS\+ zná/],
    ['its fields in a disabled fieldset', prehlaseni.replace('<input value="1002"', '<fieldset disabled><input value="1002"').replace('</form>', '</fieldset></form>'), /jinak, než ho IS\+ zná/],
    ['a field outside that belongs to it', prehlaseni.replace('name="f1">', 'name="f1" id="f1">').replace('</form>', '</form><input value="1" name="aktivace" type="hidden" form="f1"/>'), /jinak, než ho IS\+ zná/],
    ['a field inside that belongs to another form', prehlaseni.replace('name="odhlas_termin" type="hidden"', 'name="odhlas_termin" type="hidden" form="other"'), /jinak, než ho IS\+ zná/],
    ['a button that sends it elsewhere', prehlaseni.replace('name="odhlasit_prihlasit" type="submit"', 'name="odhlasit_prihlasit" type="submit" formaction="/auth/student/terminy_seznam.pl"'), /jinak, než ho IS\+ zná/],
    ['another encoding', prehlaseni.replace('enctype="application/x-www-form-urlencoded"', 'enctype="multipart/form-data"'), /vede jinam/],
    ['another charset', prehlaseni.replace('method="post"', 'method="post" accept-charset="iso-8859-2"'), /vede jinam/],
    ['another language', prehlaseni.replace('value="cz" name="lang"', 'value="en" name="lang"'), /jinak, než ho IS\+ zná/],
    ['another script', prehlaseni.replace('action="/auth/student/terminy_prihlaseni.pl"', 'action="/auth/student/terminy_seznam.pl"'), /vede jinam/],
    ['another origin', prehlaseni.replace('action="/auth/student/terminy_prihlaseni.pl"', 'action="https://example.com/auth/student/terminy_prihlaseni.pl"'), /vede jinam/],
    ['a query in the action', prehlaseni.replace('action="/auth/student/terminy_prihlaseni.pl"', 'action="/auth/student/terminy_prihlaseni.pl?prihlasit_ihned=1"'), /vede jinam/],
    ['a GET form', prehlaseni.replace('method="post"', 'method="get"'), /vede jinam/],
    ['no swap form (a plain registration page)', prehlaseni.replace(/<input value="1002" name="odhlas_termin"[^>]*>/, ''), /přehlášení nenabízí/],
    ['two swap forms', prehlaseni.replace(/(<form.*<\/form>)/s, '$1$1'), /přehlášení nenabízí/],
  ])('sends nothing when IS’s form has %s', async (_, page, why) => {
    const r = await swap({ form: { body: page } });
    expect(r.outcome).toMatchObject({ thrown: expect.stringMatching(why), changed: false });
    expect(r.posts).toEqual([]);
    expect(r.sent).toEqual([`${IS}?lang=cz`, FORM_PAGE]);
  });

  it('sends nothing when the list gives no study to hold the form’s against', async () => {
    const r = await swap({ before: holding.replaceAll('studium=111111;', '') });
    expect(r.outcome).toMatchObject({ thrown: expect.stringMatching(/jiného studia/) });
    expect(r.posts).toEqual([]);
    expect(r.sent).toEqual([`${IS}?lang=cz`, `${APP}?termin=1003;obdobi=222;lang=cz`]);
  });

  it('sends nothing when the form page cannot be read', async () => {
    for (const reply of [{ status: 500 }, { throws: true }]) {
      const r = await swap({ form: reply });
      expect(r.outcome).toMatchObject({ thrown: expect.stringMatching(/Stránku přehlášení v IS se nepodařilo načíst/) });
      expect(r.posts).toEqual([]);
    }
  });

  describe('checks the list fresh from IS before even reading the form', () => {
    it.each([
      ['the held term is no longer registered', lostBoth, /Původní termín už zapsaný nemáš/],
      ['the swap already happened', swapped, /už jsi přihlášený/],
      ['the new term is gone', prazdne, /už v seznamu termínů v IS není/],
      ['the held term already took place', heldOver, /už proběhl/],
      ['the held term can no longer be left', holding.replace('03.01.2031 23:59', '03.01.2020 23:59'), /odhlásit nejde/],
      ['IS no longer links its registration page for the held term', holding.replace('<a href="terminy_prihlaseni.pl?termin=1002;', '<a href="terminy_info.pl?termin=1002;'), /odhlásit nejde/],
      ['IS moved the new term', holding.replace('17.12.2030 09:00', '18.12.2030 09:00'), /přesunul na 18\. 12\. 09:00/],
      ['another term of the kind is held instead', holding.replace('termin=1002;', 'termin=1009;').replace('termin=1002;', 'termin=1009;').replace('termin=1002;', 'termin=1009;'), /se v IS změnily/],
      ['IS no longer links its registration page for the term', holding.replace('<a href="terminy_prihlaseni.pl?termin=1003;', '<a href="terminy_info.pl?termin=1003;'), /přehlášení nenabízí/],
    ])('sends nothing when %s, and stores the fresh list', async (_, page, why) => {
      const r = await swap({ now: { body: page } });
      expect(r.outcome).toMatchObject({ changed: true, thrown: expect.stringMatching(why) });
      expect(r.sent).toEqual([`${IS}?lang=cz`]);
      expect(r.posts).toEqual([]);
      expect(r.stored).toBeDefined();
    });

    it('sends nothing when the check cannot read the list', async () => {
      const expired = await swap({ now: { status: 403 } });
      expect(expired.outcome).toEqual({ kind: 'expired' });
      expect(expired.sent).toHaveLength(1);
      const down = await swap({ now: { throws: true } });
      expect(down.outcome).toMatchObject({ changed: false, thrown: expect.stringMatching(/nic se neodeslalo/i) });
      expect(down.sent).toHaveLength(1);
    });
  });

  it('refuses a second swap while one is running', async () => {
    const r = await call('swapTwice', holding, '1003', '1002', prehlaseni, swapped);
    expect(r.second).toMatchObject({ busy: true });
    expect(r.first).toMatchObject({ kind: 'done' });
    expect(r.posts).toHaveLength(1);
  });
});

// IS states Prague wall times; the browser may run anywhere (src/lib/time.ts).
const ny = await openBundle('test/lib/registration-harness.ts', undefined, 'America/New_York');
afterAll(() => (typeof ny === 'string' ? undefined : ny.close()));

describe.skipIf(typeof ny === 'string')('swapRegistration in a browser six hours behind Prague', () => {
  /** Prague wall time `min` minutes from now, as IS writes it: '5.1.2031 9:30'. */
  const pragueIn = (min: number) => {
    const parts = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Prague', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(Date.now() + min * 60_000));
    const p = Object.fromEntries(parts.map((x) => [x.type, x.value]));
    return `${p.day}.${p.month}.${p.year} ${p.hour}:${p.minute}`;
  };
  const swapWithHeldAt = (min: number) => {
    const page = holding.replace('5.1.2031 9:30', pragueIn(min));
    return (ny as Exclude<typeof ny, string>).call<any>('runSwap', page, '1003', '1002', { body: prehlaseni }, { body: '' }, { body: swapped });
  };

  it('never swaps away a held term that started in Prague, though the browser’s own clock is hours before it', async () => {
    const r = await swapWithHeldAt(-30);
    expect(r.outcome).toMatchObject({ changed: true, thrown: expect.stringMatching(/už proběhl/) });
    expect(r.posts).toEqual([]);
  });

  it('swaps a held term that is still ahead in Prague', async () => {
    const r = await swapWithHeldAt(90);
    expect(r.outcome).toMatchObject({ kind: 'done' });
    expect(r.posts).toHaveLength(1);
  });
});
