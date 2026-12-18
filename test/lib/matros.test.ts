// The Matroš link: a subject's own page when its IS code and name both match one Matroš entry, or the name alone
// does where Matroš does not use the code's abbreviation,
// else PEF's materials section for PEF subjects, and nothing for other faculties.
import { describe, expect, it } from 'vitest';
import { matchMatros, matrosLink, type MatrosEntry } from '../../src/lib/matros';
import table from '../../src/lib/matros-subjects.json';

const T: MatrosEntry[] = [
  [4, 'ALG', 'Algoritmizace'],
  [707, 'ALGS', 'Algoritmizace - skriptování'],
  [529, 'EBC-UICT', 'Úvod do ICT'],
  [594, '(EBA-AJ2', 'Angličtina 2'],
  [605, 'AJ2', 'Angličtina 2'],
  [621, 'AJ3', 'Anglictina 3'],
  [125, 'MAR', 'Marketing I'],
  [44, 'EKM', 'Ekonometrie'],
  [213, 'PNF', 'Podnikové finance'],
  [509, 'ZOB 1', 'Řízení dodavatelsko-odběratelských vztahů'],
];

describe('matchMatros', () => {
  it('matches the abbreviation to the part of the IS code after the prefix, confirmed by the name', () => {
    expect(matchMatros('EBC-ALG', 'Algoritmizace', T)).toBe(4);
  });

  it('accepts an abbreviation that is the whole IS code, or one written with a space', () => {
    expect(matchMatros('EBC-UICT', 'Úvod do ICT', T)).toBe(529);
    expect(matchMatros('EBC-ZOB1', 'Řízení dodavatelsko-odběratelských vztahů', T)).toBe(509);
  });

  it('compares names without case, accents or roman numerals', () => {
    expect(matchMatros('EBA-AJ3', 'Angličtina 3', T)).toBe(621);
    expect(matchMatros('EBC-MAR', 'Marketing 1', T)).toBe(125);
  });

  it('has no link when the abbreviation fits but the name says it is another subject', () => {
    expect(matchMatros('ENC-MAR', 'Marketing 2', T)).toBeUndefined();
    expect(matchMatros('EBC-EKM', 'Ekonometrie 1', T)).toBeUndefined();
  });

  it('matches by the name alone when Matroš does not use the abbreviation and one entry has that name', () => {
    expect(matchMatros('EBC-PF', 'Podnikové finance', T)).toBe(213);
  });

  it('has no name-only link when two entries share the name, or the abbreviation belongs to another subject', () => {
    expect(matchMatros('EBC-MKG', 'Marketing 1', [...T, [126, 'MKT', 'Marketing I']])).toBeUndefined();
    expect(matchMatros('EBC-EKM', 'Ekonometrie 1', [...T, [45, 'EKM1', 'Ekonometrie 1']])).toBeUndefined();
  });

  it('leaves entries abbreviated with another IS code out of the name match', () => {
    expect(matchMatros('ENC-UICT', 'Úvod do ICT', T)).toBeUndefined();
    // "(EBA-AJ2" is left out, so the one other "Angličtina 2" is the match.
    expect(matchMatros('EBC-ANG2', 'Angličtina 2', T)).toBe(605);
  });

  it('prefers the entry whose abbreviation is exactly the code when several share the name', () => {
    expect(matchMatros('EBA-AJ2', 'Angličtina 2', T)).toBe(605);
  });

  it('never matches another subject that only starts the same', () => {
    expect(matchMatros('EBC-ALGS', 'Algoritmizace', T)).toBeUndefined();
  });
});

describe('matrosLink', () => {
  it('links a matched PEF subject to its own page, from the shipped table', () => {
    expect(table.length).toBeGreaterThan(300);
    // The saved page had some names in the wrong code page ("Manaľerské"); they are stored repaired.
    expect(table.filter(([, , n]) => /[ľąĽĄ»©]/.test(n as string))).toEqual([]);
    expect(matrosLink('2', 'EBC-ALG', 'Algoritmizace')).toMatchObject({ href: 'https://mendelu.matros.cz/pef/?t=freema&tp=4', exact: true });
  });

  it('links an unmatched PEF subject to the PEF materials section', () => {
    expect(matrosLink('2', 'EXC-KUIS', 'Kroužek umělé inteligence v souvislostech')).toMatchObject({ href: 'https://mendelu.matros.cz/pef/?t=freema', exact: false });
  });

  it('has no link for other faculties, even when the code would match', () => {
    expect(matrosLink('14', 'EBC-ALG', 'Algoritmizace')).toBeUndefined();
    expect(matrosLink(undefined, 'EBC-ALG', 'Algoritmizace')).toBeUndefined();
  });
});
