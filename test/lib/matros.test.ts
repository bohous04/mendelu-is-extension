// The Matroš link goes only to sections the site has (PEF), never to a guessed page.
import { describe, expect, it } from 'vitest';
import { matrosUrl } from '../../src/lib/matros';

describe('matrosUrl', () => {
  it('links PEF subjects to the PEF materials section', () => {
    expect(matrosUrl('2')).toBe('https://mendelu.matros.cz/pef/?t=freema');
  });

  it('has no link for other faculties or an unknown one', () => {
    expect(matrosUrl('14')).toBeUndefined();
    expect(matrosUrl(undefined)).toBeUndefined();
  });
});
