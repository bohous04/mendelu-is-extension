import { describe, expect, it } from 'vitest';
import { dashboardTakesOver } from '../../src/content/restyle';

describe('dashboardTakesOver', () => {
  it('is true on the bare IS home', () => {
    expect(dashboardTakesOver('/auth/', '')).toBe(true);
    expect(dashboardTakesOver('/auth/index.pl', '')).toBe(true);
    expect(dashboardTakesOver('/auth/', '?lang=cz')).toBe(true);
  });

  it('is false only while ?klasicky is in the URL', () => {
    expect(dashboardTakesOver('/auth/', '?klasicky=1')).toBe(false);
    expect(dashboardTakesOver('/auth/', '?lang=cz&klasicky=1')).toBe(false);
  });

  it('is false on every other IS page', () => {
    expect(dashboardTakesOver('/auth/index.pl', '?_m=3')).toBe(false);
    expect(dashboardTakesOver('/auth/student/moje_studium.pl', '')).toBe(false);
    expect(dashboardTakesOver('/auth/dok_server/', '')).toBe(false);
  });
});
