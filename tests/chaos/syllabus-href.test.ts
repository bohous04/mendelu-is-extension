// Chaos: #predmety:<garbage> shows "Předmět nenalezen" with a link to the syllabus built from that garbage.
import { describe, expect, it } from 'vitest';
import { syllabusHref } from '../../src/features/subjects/data';

describe('syllabusHref', () => {
  it('keeps a hand-typed subject id one parameter value', () => {
    const href = new URL(syllabusHref('1;logout=1&x=#y'), 'https://is.mendelu.cz');
    expect(href.pathname).toBe('/auth/katalog/syllabus.pl');
    expect(href.search).toBe('?predmet=1%3Blogout%3D1%26x%3D%23y;lang=cz');
    expect(href.hash).toBe('');
  });

  it('leaves a numeric id as it was', () => {
    expect(syllabusHref('610001')).toBe('/auth/katalog/syllabus.pl?predmet=610001;lang=cz');
  });
});
