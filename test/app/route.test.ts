import { describe, expect, it } from 'vitest';
import { parseHash } from '../../src/app/route';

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
