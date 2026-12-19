import { describe, expect, it } from 'vitest';
import { fixturesNow } from '../../src/mobile/demo/session';

const SKM = 'https://skm.mendelu.cz/stravovani/28603-jidelni-listek';

describe('demo menus', () => {
  it("cover the week's weekdays, and on a weekend the next week the menza tab shows", () => {
    // Tue 15. 12. 2026: this week, Monday 14. 12.
    expect(fixturesNow(new Date(2026, 11, 15, 10)).menzaPage(SKM)).toContain('Pondělí 14. 12. 2026');
    // Sat 19. 12. 2026: the menza tab opens Monday 21. 12.
    expect(fixturesNow(new Date(2026, 11, 19, 10)).menzaPage(SKM)).toContain('Pondělí 21. 12. 2026');
  });
});
