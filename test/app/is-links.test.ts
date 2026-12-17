// The "V IS" footer links of every view: real IS pages that only display, never a mutating or form URL.
import { describe, expect, it } from 'vitest';
import { FEATURES } from '../../src/features/registry';
import { assertOpenableIsPage } from '../../src/lib/is';

describe('V IS links', () => {
  const links = FEATURES.flatMap((f) => (typeof f.isLinks === 'function' ? f.isLinks('123456') : (f.isLinks ?? [])).map((l) => ({ tab: f.id, ...l })));

  it('cover the views backed by IS pages', () => {
    expect(new Set(links.map((l) => l.tab))).toEqual(new Set(['rozvrh', 'zkousky', 'predmety']));
  });

  it.each(links)('$tab: $label opens a display-only IS page', ({ href }) => {
    expect(() => assertOpenableIsPage(new URL(href, 'https://is.mendelu.cz/'))).not.toThrow();
  });
});
