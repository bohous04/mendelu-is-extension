import { describe, expect, it } from 'vitest';
import { dashboardTakesOver } from '../../src/content/restyle';

describe('dashboardTakesOver', () => {
  it('is true on the bare IS home', () => {
    expect(dashboardTakesOver('/auth/', '', false)).toBe(true);
    expect(dashboardTakesOver('/auth/index.pl', '', false)).toBe(true);
    expect(dashboardTakesOver('/auth/', '?lang=cz', false)).toBe(true);
  });

  it('is false in classic mode, from the URL or from the tab session', () => {
    expect(dashboardTakesOver('/auth/', '?klasicky=1', false)).toBe(false);
    expect(dashboardTakesOver('/auth/', '', true)).toBe(false);
  });

  it('?plus switches back to the dashboard even if the tab was classic', () => {
    expect(dashboardTakesOver('/auth/', '?plus', true)).toBe(true);
  });

  it('is false on every other IS page', () => {
    expect(dashboardTakesOver('/auth/index.pl', '?_m=3', false)).toBe(false);
    expect(dashboardTakesOver('/auth/student/moje_studium.pl', '', false)).toBe(false);
    expect(dashboardTakesOver('/auth/dok_server/', '', false)).toBe(false);
  });
});
