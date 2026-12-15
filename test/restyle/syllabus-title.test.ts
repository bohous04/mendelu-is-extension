import { describe, expect, it } from 'vitest';
import { isIconSprite, syllabusTitle } from '../../src/content/restyle';

describe('syllabusTitle', () => {
  it('reads the Czech syllabus labels', () => {
    expect(
      syllabusTitle([
        ['Kód předmětu: ', 'XYZ-ABC'],
        ['Název předmětu česky: ', 'Ukázkový předmět'],
        ['Název předmětu anglicky: ', 'Sample course'],
        ['Semestr: ', 'ZS 2030/2031'],
      ]),
    ).toEqual({ name: 'Ukázkový předmět', code: 'XYZ-ABC', term: 'ZS 2030/2031' });
  });

  it('uses the English title on the English syllabus', () => {
    expect(
      syllabusTitle([
        ['Course code: ', 'XYZ-ABC'],
        ['Course title in Czech: ', 'Ukázkový předmět'],
        ['Course title in English: ', 'Sample course'],
        ['Semester: ', 'WS 2030/2031'],
      ]),
    ).toEqual({ name: 'Sample course', code: 'XYZ-ABC', term: 'WS 2030/2031' });
  });

  it('works without a semester row', () => {
    expect(syllabusTitle([['Kód předmětu:', 'XYZ-ABC'], ['Název předmětu česky:', 'Předmět']])).toEqual({
      name: 'Předmět',
      code: 'XYZ-ABC',
      term: null,
    });
  });

  it('gives up unless both name and code are there', () => {
    expect(syllabusTitle([['Kód předmětu:', 'XYZ-ABC']])).toBeNull();
    expect(syllabusTitle([['Název předmětu česky:', 'Předmět'], ['Kód předmětu:', ' ']])).toBeNull();
    expect(syllabusTitle([])).toBeNull();
  });
});

describe('isIconSprite', () => {
  it('matches the IS icon sprite with or without its version query', () => {
    expect(isIconSprite('https://is.mendelu.cz/icons.svg?1793367998')).toBe(true);
    expect(isIconSprite('https://is.mendelu.cz/icons.svg')).toBe(true);
  });

  it('ignores other resources', () => {
    expect(isIconSprite('https://is.mendelu.cz/js/icons.js?1')).toBe(false);
    expect(isIconSprite('https://is.mendelu.cz/img/icons.svg')).toBe(false);
  });
});
