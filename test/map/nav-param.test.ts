import { describe, expect, it } from 'vitest';
import { isNavParam, navParam, parseNavParam } from '../../src/features/map/nav/param';

describe('navigation hash param', () => {
  it('round-trips a target alone, a room start and a building entrance start', () => {
    for (const p of [{ to: '431' }, { to: '431', from: { room: '12' } }, { to: '431', from: { building: 'D_old' } }]) expect(parseNavParam(navParam(p.to, p.from))).toEqual(p);
    expect(navParam('431', { building: 'Q' })).toBe('trasa-431-vQ');
  });
  it('rejects other map params', () => {
    for (const p of ['431', 'b-Q', 'trasa-', 'trasa-x', 'trasa-1-', undefined]) expect(parseNavParam(p)).toBeUndefined();
    expect(isNavParam('trasa-1')).toBe(true);
    expect(isNavParam('b-Q')).toBe(false);
  });
});
