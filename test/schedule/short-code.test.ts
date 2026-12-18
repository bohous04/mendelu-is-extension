// What a lesson too narrow for its name shows in the phone's week view.
import { describe, expect, it } from 'vitest';
import { shortCode } from '../../src/features/schedule/labels';
import type { CalEvent } from '../../src/features/schedule/model';

const ev = (code: string, name: string) => ({ code, name }) as CalEvent;

describe('shortCode', () => {
  it('is the part of the IS code after its prefix', () => {
    expect(shortCode(ev('EBC-ARP', 'Architektura počítačů'))).toBe('ARP');
    expect(shortCode(ev(' EBC-ZOO ', 'Základy objektového návrhu'))).toBe('ZOO');
  });

  it('is the whole code without a prefix, and the first word of the name without a code', () => {
    expect(shortCode(ev('TSTX', 'Testovací předmět'))).toBe('TSTX');
    expect(shortCode(ev('', 'Basketbal muži'))).toBe('Basketbal');
  });
});
