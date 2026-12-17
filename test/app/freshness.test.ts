// The phone header's age line: silent while the data is recent, said again once it is old, loading or failed.
import { describe, expect, it } from 'vitest';
import { isQuiet, QUIET_AGE_MS, sourcesState } from '../../src/app/Freshness';

const now = Date.UTC(2026, 11, 17, 12);

describe('isQuiet', () => {
  it('is quiet for data under an hour old', () => {
    expect(isQuiet({ loading: false, fetchedAt: now }, now)).toBe(true);
    expect(isQuiet({ loading: false, fetchedAt: now - QUIET_AGE_MS + 1 }, now)).toBe(true);
  });

  it('speaks once the data is an hour old', () => {
    expect(isQuiet({ loading: false, fetchedAt: now - QUIET_AGE_MS }, now)).toBe(false);
  });

  it('speaks while loading, after an error, and when nothing has loaded', () => {
    expect(isQuiet({ loading: true, fetchedAt: now }, now)).toBe(false);
    expect(isQuiet({ loading: false, fetchedAt: now, error: new Error('x') }, now)).toBe(false);
    expect(isQuiet({ loading: false }, now)).toBe(false);
  });
});

describe('sourcesState', () => {
  const done = { loading: false, fetchedAt: now, error: undefined };
  const loading = { loading: true, fetchedAt: now, error: undefined };

  it('stops saying "Načítám…" once the primary sources are in, but keeps the refresh button busy', () => {
    const s = sourcesState([done, loading], [done]);
    expect(s.loading).toBe(false);
    expect(s.busy).toBe(true);
  });

  it('frees the refresh button once every source is in', () => {
    expect(sourcesState([done, done], [done])).toMatchObject({ loading: false, busy: false });
  });

  it("still reports an extra source's error", () => {
    const error = new Error('x');
    expect(sourcesState([done, { loading: false, fetchedAt: now, error }], [done]).error).toBe(error);
  });

  it('without primary, loading and busy are the same', () => {
    expect(sourcesState([done, loading])).toMatchObject({ loading: true, busy: true });
  });
});
