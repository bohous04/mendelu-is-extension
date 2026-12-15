import { describe, expect, it } from 'vitest';
import { giveRezervaceInputItsId } from '../../src/content/restyle';

// Minimal stand-in for the two Document lookups the fix uses.
function fakeDoc(input: { id: string } | null, existingById = false) {
  return {
    getElementById: (id: string) => (existingById || (input && input.id === id) ? {} : null),
    querySelector: (sel: string) => (sel.includes('[name="rezervace"]') && input && !input.id ? input : null),
  };
}

describe('giveRezervaceInputItsId', () => {
  it('gives the hidden rezervace input the id the IS script looks up', () => {
    const input = { id: '' };
    expect(giveRezervaceInputItsId(fakeDoc(input))).toBe(true);
    expect(input.id).toBe('rezervace');
  });

  it('waits while the input is not parsed yet', () => {
    expect(giveRezervaceInputItsId(fakeDoc(null))).toBe(false);
  });

  it('leaves the page alone when IS already has an element with that id', () => {
    const input = { id: '' };
    expect(giveRezervaceInputItsId(fakeDoc(input, true))).toBe(true);
    expect(input.id).toBe('');
  });
});
