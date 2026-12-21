import { describe, expect, it } from 'vitest';
import { hashOf, parseHash } from '../../src/app/route';
import { detailParam, parseDetailParam, tabAfterKey } from '../../src/features/subjects/tabs';

describe('subject detail tabs in the route', () => {
  it('a plain id is Přehled, and Přehled keeps the plain id', () => {
    expect(parseDetailParam('610001')).toEqual({ id: '610001', tab: 'prehled' });
    expect(detailParam('610001', 'prehled')).toBe('610001');
  });

  it('round-trips every tab through the hash', () => {
    for (const tab of ['sylabus', 'soubory', 'spoluzaci', 'uspesnost'] as const) {
      const hash = hashOf({ tab: 'predmety', param: detailParam('610001', tab) });
      expect(hash).toBe(`#predmety:610001-${tab}`);
      expect(parseDetailParam(parseHash(hash, ['predmety'])!.param!)).toEqual({ id: '610001', tab });
    }
  });

  it('an unknown tab name opens Přehled of the same subject', () => {
    expect(parseDetailParam('610001-zaznamnik')).toEqual({ id: '610001', tab: 'prehled' });
    expect(parseDetailParam('610001-')).toEqual({ id: '610001', tab: 'prehled' });
  });
});

describe('tabAfterKey', () => {
  it('arrows wrap, Home and End jump, other keys do nothing', () => {
    expect(tabAfterKey('prehled', 'ArrowRight')).toBe('sylabus');
    expect(tabAfterKey('prehled', 'ArrowLeft')).toBe('uspesnost');
    expect(tabAfterKey('uspesnost', 'ArrowRight')).toBe('prehled');
    expect(tabAfterKey('spoluzaci', 'Home')).toBe('prehled');
    expect(tabAfterKey('sylabus', 'End')).toBe('uspesnost');
    expect(tabAfterKey('sylabus', 'Enter')).toBeUndefined();
  });
});
