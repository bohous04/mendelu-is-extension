// "Kdo jde se mnou" (src/app/PeopleList.tsx) in Chromium against a fake list of 85 people in 3 pages.
import { afterAll, describe, expect, it } from 'vitest';
import { openBundle } from '../lib/browser';

const b = await openBundle('test/app/people-list-harness.tsx');
afterAll(() => (typeof b === 'string' ? undefined : b.close()));

describe.skipIf(typeof b === 'string')('PeopleList in Chromium', () => {
  const call = (fn: string) => (b as Exclude<typeof b, string>).call<any>(fn);

  it('loads nothing until opened, then one page at a time, all on request, each page once, without duplicates', async () => {
    const r = await call('paging');
    expect(r.error).toBeUndefined();
    expect(r.before).toBe(0);
    expect(r.count).toBe('85');
    expect(r.calls).toEqual([0, 1, 2]);
    // "Osoba 8" and "Osoba 80"–"Osoba 84".
    expect(r.filtered).toBe(6);
    expect(r.more).toBe(false);
  });

  it('after a failed "Načíst všech", "Zkusit znovu" loads the rest of the list, not just one page', async () => {
    const r = await call('retryResumes');
    expect(r.error).toBeUndefined();
    expect(r.calls).toEqual([0, 1, 1, 2]);
  });

  it('a term list in the schedule detail starts closed again when the detail swaps to another term', async () => {
    const r = await call('termListResetsOnSwap');
    expect(r.error).toBeUndefined();
    expect(r.openA).toBe(true);
    expect(r.expandedB).toBe('false');
    expect(r.bodyB).toBe(false);
  });

  it('inline: loads its first page without being opened, with no fold and an initials avatar per person', async () => {
    const r = await call('inlineLoadsAtOnce');
    expect(r.error).toBeUndefined();
    expect(r.calls).toEqual([0]);
    expect(r.toggle).toBe(false);
    expect(r.region).toBe('Cvičení');
    expect(r.avatar).toBe('O0');
    expect(r.search).toBe(true);
  });

  it("shows IS's photo of each person, and the initials of one without a photo", async () => {
    const r = await call('photos');
    expect(r.error).toBeUndefined();
    expect(r.src).toBe('/auth/lide/foto.pl?id=900000;lang=cz');
    expect(r.lazy).toBe('lazy');
    expect(r.before).toBe('O0');
    expect(r.shown).toBe(true);
    expect(r.missing).toBe('O1');
  });

  it('shows a known count before loading, and closing the list stops loading the rest', async () => {
    const r = await call('closeStops');
    expect(r.error).toBeUndefined();
    expect(r.shownCount).toBe('84');
    expect(r.calls).toEqual([0, 1]);
  });
});
