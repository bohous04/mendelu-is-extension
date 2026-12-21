// The stored data shows at document start under the same IS login, and only then (src/lib/session.ts, uid.ts):
// one page load per case, in Chromium (early-cache-harness.tsx). The header arrives 300 ms after the start.
import { describe, expect, it } from 'vitest';
import { openBundle } from './browser';

const H = 'c8462315c9a7e5a4901034b3643d119cc92c239f5b6b2ed3fb9bb45878b3f86d';
// A skip reason when Chromium cannot start.
const probe = await openBundle('test/lib/early-cache-harness.tsx');
const unavailable = typeof probe === 'string';
if (typeof probe !== 'string') await probe.close();

async function load(reply: unknown, header: string | undefined) {
  const b = await openBundle('test/lib/early-cache-harness.tsx');
  if (typeof b === 'string') throw new Error(b);
  try {
    return await b.call<any>('run', { reply, header });
  } finally {
    await b.close();
  }
}

describe.skipIf(unavailable)('stored data before the IS header', () => {
  it('shows at once under the same login; IS is asked only once the header confirms it', async () => {
    const r = await load({ ok: true, hash: H }, '111111');
    console.log(`same login: stored data shown at ${r.cachedAt} ms, header at ${r.headerAt} ms`);
    expect(r.cachedAt).toBeLessThan(r.headerAt / 2);
    expect(r.fetches).toHaveLength(1);
    expect(r.fetches[0].at).toBeGreaterThanOrEqual(r.headerAt);
    expect(r.shown.at(-1)).toMatchObject({ uid: '111111', data: 'fresh-111111' });
  });

  it('waits for the header as before with another session cookie', async () => {
    const r = await load({ ok: true, hash: 'f'.repeat(64) }, '111111');
    console.log(`another login: stored data shown at ${r.cachedAt} ms, header at ${r.headerAt} ms`);
    expect(r.cachedAt).toBeGreaterThanOrEqual(r.headerAt);
    // The confirmed login replaces the kept hash.
    expect(r.session).toEqual({ uid: '111111', hash: 'f'.repeat(64) });
  });

  it('waits for the header when the cookie cannot be read, instead of taking it for the same login', async () => {
    const r = await load({ ok: false, error: 'synthetic failure' }, '111111');
    expect(r.cachedAt).toBeGreaterThanOrEqual(r.headerAt);
  });

  it('drops the early data and purges when the header shows another student', async () => {
    const r = await load({ ok: true, hash: H }, '222222');
    expect(r.cachedAt).toBeLessThan(r.headerAt);
    const after = r.shown.filter((s: { at: number }) => s.at >= r.headerAt);
    expect(after.some((s: { data?: string }) => s.data === 'cached-111111')).toBe(false);
    expect(r.shown.at(-1)).toMatchObject({ uid: '222222', data: 'fresh-222222' });
    // Nothing was asked of IS for the first student, and nothing of theirs is left.
    expect(r.fetches.map((f: { uid: string }) => f.uid)).toEqual(['222222']);
    expect(r.storeKeys).toEqual(['isplus:222222:x', 'isplus:session', 'isplus:uid', 'menza:skm:v1']);
  });

  it('hides the early data when the page turns out to have no student (login form)', async () => {
    const r = await load({ ok: true, hash: H }, undefined);
    expect(r.shown.at(-1)).toMatchObject({ error: 'V hlavičce IS chybí id přihlášeného studenta' });
    expect(r.fetches).toEqual([]);
  });
});
