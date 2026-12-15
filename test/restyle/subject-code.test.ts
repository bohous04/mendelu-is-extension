import { describe, expect, it } from 'vitest';
import { isSubjectCode, markSubjectCodeCells } from '../../src/content/restyle';

function cell(text: string, childElementCount = 0) {
  const classes: string[] = [];
  return { childElementCount, textContent: text, classList: { add: (c: string) => classes.push(c) }, classes };
}

describe('isSubjectCode', () => {
  it('accepts IS subject codes', () => {
    for (const code of ['EBC-ALG', 'EXC-KUIS', 'EBC-UICT', ' EBC-TZI\n', 'XA-B2', 'EBC-AP']) expect(isSubjectCode(code)).toBe(true);
  });

  it('rejects names, dates and plain words', () => {
    for (const text of ['Algoritmizace', 'BAS', 'KRED', '16.12.2026', 'zkouška - průběžný', 'ebc-alg', 'Q04 (ČP)', '']) {
      expect(isSubjectCode(text)).toBe(false);
    }
  });
});

describe('markSubjectCodeCells', () => {
  it('marks only text-only cells that hold a subject code', () => {
    const code = cell('EBC-ALG');
    const name = cell('Algoritmizace');
    const linked = cell('EBC-ALG', 1);
    expect(markSubjectCodeCells([code, name, linked])).toBe(1);
    expect(code.classes).toEqual(['isp-code']);
    expect(name.classes).toEqual([]);
    expect(linked.classes).toEqual([]);
  });
});
