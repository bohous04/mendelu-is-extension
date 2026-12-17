import { describe, expect, it } from 'vitest';
import { cameFrom, FROM_STATE, hashOf, navigationStep, parseHash, pushesHistory, withoutFrom } from '../../src/app/route';

const IDS = ['rozvrh', 'predmety'] as const;

describe('parseHash', () => {
  it('reads the tab and the encoded param', () => {
    expect(parseHash('#predmety:12345', IDS)).toEqual({ tab: 'predmety', param: '12345' });
    expect(parseHash('#rozvrh', IDS)).toEqual({ tab: 'rozvrh', param: undefined });
    expect(parseHash('#predmety:a%3Ab', IDS)).toEqual({ tab: 'predmety', param: 'a:b' });
  });

  it('ignores an unknown tab', () => {
    expect(parseHash('#nic', IDS)).toBeUndefined();
    expect(parseHash('', IDS)).toBeUndefined();
  });

  it('does not throw on a hash that is not valid percent-encoding', () => {
    expect(parseHash('#%', IDS)).toBeUndefined();
    expect(parseHash('#rozvrh:%', IDS)).toBeUndefined();
    expect(parseHash('#x%E0', IDS)).toBeUndefined();
  });
});

describe('pushesHistory', () => {
  const r = (tab: 'rozvrh' | 'predmety', param?: string) => ({ tab, param });

  it('gives a link into another view its own entry, so Back returns', () => {
    expect(pushesHistory(r('rozvrh'), r('predmety', '12345'))).toBe(true);
  });

  it('replaces the entry for a plain tab switch and for moves within a view', () => {
    expect(pushesHistory(r('rozvrh'), r('predmety'))).toBe(false);
    expect(pushesHistory(r('predmety', '1'), r('predmety', '2'))).toBe(false);
  });

  it('pushes within a view when asked, never for the same place', () => {
    expect(pushesHistory(r('predmety', '1'), r('predmety', '2'), { push: true })).toBe(true);
    expect(pushesHistory(r('predmety', '1'), r('predmety', '1'), { push: true })).toBe(false);
  });

  it('writes the hash the way parseHash reads it', () => {
    expect(hashOf(r('predmety', 'a:b'))).toBe('#predmety:a%3Ab');
    expect(parseHash(hashOf(r('predmety', 'b-D_old')), IDS)).toEqual(r('predmety', 'b-D_old'));
  });
});

describe('where an entry was opened from', () => {
  it('reads the hash navigate stored in history.state, and nothing else', () => {
    expect(cameFrom('#menza', { [FROM_STATE]: '#menza' })).toBe(true);
    expect(cameFrom('#menza', { [FROM_STATE]: '#menza:jak' })).toBe(false);
    expect(cameFrom('#menza', null)).toBe(false);
    expect(cameFrom('#menza', 'x')).toBe(false);
  });
});

describe('what navigate does with the history', () => {
  const r = (tab: 'rozvrh' | 'predmety', param?: string) => ({ tab, param });
  const from = (hash: string) => ({ [FROM_STATE]: hash });

  it('steps back to the view the entry was opened from instead of stacking a second entry of it', () => {
    expect(navigationStep(r('predmety', '1'), r('predmety'), undefined, from('#predmety'))).toBe('back');
    expect(navigationStep(r('predmety', '1'), r('rozvrh'), undefined, from('#rozvrh'))).toBe('back');
  });

  it('pushes or replaces as pushesHistory says otherwise', () => {
    expect(navigationStep(r('predmety', '1'), r('predmety'), undefined, null)).toBe('replace');
    expect(navigationStep(r('rozvrh'), r('predmety', '1'), undefined, null)).toBe('push');
    expect(navigationStep(r('predmety'), r('predmety', '1'), { push: true }, from('#predmety:1'))).toBe('push');
    // Already there: nothing to step back to.
    expect(navigationStep(r('predmety'), r('predmety'), undefined, from('#predmety'))).toBe('replace');
  });

  it('drops only FROM_STATE from an entry that became another view', () => {
    expect(withoutFrom({ [FROM_STATE]: '#menza', other: 1 })).toEqual({ other: 1 });
    expect(withoutFrom(null)).toBeNull();
    const plain = { other: 1 };
    expect(withoutFrom(plain)).toBe(plain);
  });
});
