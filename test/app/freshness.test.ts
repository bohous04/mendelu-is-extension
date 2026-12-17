// The phone header's age line: silent while the data is recent, said again once it is old, loading or failed.
import { describe, expect, it } from 'vitest';
import { isQuiet, QUIET_AGE_MS } from '../../src/app/Freshness';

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
