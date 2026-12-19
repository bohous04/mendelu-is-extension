// "Přihlásit automaticky": the stored list's rules (applyOp) and the Prague moment of an IS time.
import { describe, expect, it } from 'vitest';
import { applyOp, LEASE_MS, type AutoregData, type AutoregOp } from '../../src/lib/autoreg';
import { pragueEpoch } from '../../src/lib/time';
import { countdownLabel } from '../../src/features/exams/time';

const T0 = Date.UTC(2030, 11, 1, 6, 0);
const term = (termId: string, group = 'XYZ-CCC|zkouška') => ({ termId, group, what: 'Předmět · Zkouška', when: 'po 2. 12. 9:00', regFrom: '2030-12-01T08:00', isHref: 'https://is.mendelu.cz/' });

/** Applies the ops in turn (each at T0 + its index unless given), returning the last result. */
function run(ops: (AutoregOp | [AutoregOp, number])[], start?: AutoregData) {
  let data = start;
  let last: ReturnType<typeof applyOp> | undefined;
  ops.forEach((o, i) => {
    const [op, at] = Array.isArray(o) ? o : [o, T0 + i];
    last = applyOp(data, op, at);
    if (last.ok) data = last.data;
  });
  return { last: last!, data: data! };
}

describe('applyOp', () => {
  it('arms a term once, and only one per subject and kind', () => {
    const r = run([{ op: 'arm', term: term('1') }, { op: 'arm', term: term('1') }, { op: 'arm', term: term('2') }]);
    expect(r.data.terms.map((t) => [t.termId, t.state])).toEqual([['1', 'armed']]);
    expect(r.last).toMatchObject({ ok: false, error: expect.stringMatching(/už automatické přihlášení čeká/) });
    expect(run([{ op: 'arm', term: term('1') }, { op: 'arm', term: term('2', 'XYZ-CCC|zápočet') }]).data.terms).toHaveLength(2);
  });

  it('refuses an opening time that is not a wall time', () => {
    expect(applyOp(undefined, { op: 'arm', term: { ...term('1'), regFrom: 'zítra' } }, T0)).toMatchObject({ ok: false });
  });

  it('disarms an armed term, but not one that is being registered', () => {
    expect(run([{ op: 'arm', term: term('1') }, { op: 'disarm', termId: '1' }]).data.terms).toEqual([]);
    const firing = run([{ op: 'arm', term: term('1') }, { op: 'lease', owner: 'a' }, { op: 'claim', owner: 'a', termId: '1' }, { op: 'disarm', termId: '1' }]);
    expect(firing.last).toMatchObject({ ok: false });
    expect(firing.data.terms[0].state).toBe('firing');
  });

  it('gives the poll lease to one page until it lapses', () => {
    const r = run([{ op: 'lease', owner: 'a' }, { op: 'lease', owner: 'b' }]);
    expect(r.last.ok).toBe(false);
    expect(r.data.lease?.owner).toBe('a');
    expect(run([[{ op: 'lease', owner: 'a' }, T0], [{ op: 'lease', owner: 'a' }, T0 + LEASE_MS - 1]]).last.ok).toBe(true);
    expect(run([[{ op: 'lease', owner: 'a' }, T0], [{ op: 'lease', owner: 'b' }, T0 + LEASE_MS]]).data.lease?.owner).toBe('b');
  });

  it('lets only the lease holder claim, and only an armed term, once', () => {
    const base: AutoregOp[] = [{ op: 'arm', term: term('1') }, { op: 'lease', owner: 'a' }];
    expect(run([...base, { op: 'claim', owner: 'b', termId: '1' }]).last.ok).toBe(false);
    const once = run([...base, { op: 'claim', owner: 'a', termId: '1' }]);
    expect(once.last.ok).toBe(true);
    expect(once.data.terms[0]).toMatchObject({ state: 'firing' });
    expect(applyOp(once.data, { op: 'claim', owner: 'a', termId: '1' }, T0 + 10).ok).toBe(false);
    // A lapsed lease claims nothing.
    expect(run([...base, [{ op: 'claim', owner: 'a', termId: '1' }, T0 + LEASE_MS + 5]]).last.ok).toBe(false);
  });

  it('moves a term only from the states the op expects (compare-and-set)', () => {
    const firing = run([{ op: 'arm', term: term('1') }, { op: 'lease', owner: 'a' }, { op: 'claim', owner: 'a', termId: '1' }]).data;
    // A page that thought it was still armed (gave up on a stale view) cannot overwrite a claim.
    expect(applyOp(firing, { op: 'set', termId: '1', from: ['armed'], to: 'failed', message: 'x' }, T0 + 5).ok).toBe(false);
    const done = applyOp(firing, { op: 'set', termId: '1', from: ['firing', 'unknown'], to: 'done', message: 'ok' }, T0 + 5);
    expect(done).toMatchObject({ ok: true, data: { terms: [{ state: 'done', message: 'ok', at: T0 + 5 }] } });
    // Stale only when the claim is older than asked.
    expect(applyOp(firing, { op: 'set', termId: '1', from: ['firing'], to: 'unknown', firedBefore: T0 }, T0 + 5).ok).toBe(false);
    expect(applyOp(firing, { op: 'set', termId: '1', from: ['firing'], to: 'unknown', firedBefore: T0 + 5 }, T0 + 5).ok).toBe(true);
  });

  it('lets only the page that claimed a term hand it back or record its result', () => {
    const firing = run([{ op: 'arm', term: term('1') }, { op: 'lease', owner: 'a' }, { op: 'claim', owner: 'a', termId: '1' }]).data;
    expect(firing.terms[0].owner).toBe('a');
    expect(applyOp(firing, { op: 'set', termId: '1', from: ['firing'], to: 'armed', owner: 'b' }, T0 + 5).ok).toBe(false);
    expect(applyOp(firing, { op: 'set', termId: '1', from: ['firing'], to: 'armed', owner: 'a' }, T0 + 5).ok).toBe(true);
  });

  it('removes a closed notice, never an active term, and drops week-old notices', () => {
    const done = run([{ op: 'arm', term: term('1') }, { op: 'set', termId: '1', from: ['armed'], to: 'missed', message: 'x' }]).data;
    expect(applyOp(done, { op: 'dismiss', termId: '1' }, T0).data.terms).toEqual([]);
    const armed = run([{ op: 'arm', term: term('1') }]).data;
    expect(applyOp(armed, { op: 'dismiss', termId: '1' }, T0).data.terms).toHaveLength(1);
    expect(applyOp(done, { op: 'lease', owner: 'a' }, T0 + 8 * 86_400_000).data.terms).toEqual([]);
  });
});

describe('pragueEpoch', () => {
  it('is the real moment of a Prague wall time in winter and in summer', () => {
    expect(new Date(pragueEpoch('2030-12-01T08:00')).toISOString()).toBe('2030-12-01T07:00:00.000Z');
    expect(new Date(pragueEpoch('2030-07-01T08:00')).toISOString()).toBe('2030-07-01T06:00:00.000Z');
    expect(new Date(pragueEpoch('2030-01-01T00:30')).toISOString()).toBe('2029-12-31T23:30:00.000Z');
  });
});

describe('countdownLabel', () => {
  it.each([
    [9 * 60_000 + 21_000, 'za 9 min 21 s'],
    [4_200, 'za 5 s'],
    [65 * 60_000, 'za 1 h 5 min'],
    [2 * 86_400_000 + 3 * 3_600_000, 'za 2 dny 3 h'],
    [-5, 'za 0 s'],
  ])('%d ms → %s', (ms, want) => expect(countdownLabel(ms)).toBe(want));
});
