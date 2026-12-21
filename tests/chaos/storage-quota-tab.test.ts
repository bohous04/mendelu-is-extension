// Chaos: the IS origin's localStorage is full. Remembering the last tab (App.tsx) must then cost only that, never the
// dashboard, as theme.ts and allergens.ts already treat their own preferences.
import { afterAll, describe, expect, it } from 'vitest';
import { fillStorage, launchChaos } from './harness-desktop';

const chaos = await launchChaos();
afterAll(() => (typeof chaos === 'string' ? undefined : chaos.close()));

describe.skipIf(typeof chaos === 'string')('localStorage full: the saved tab', () => {
  const c = () => chaos as Exclude<typeof chaos, string>;

  it('switching tabs keeps the dashboard instead of stepping aside to IS', async () => {
    // Mapa to Předměty makes the saved tab name four characters longer, which no longer fits.
    await c().open('mapa');
    await fillStorage(c().page);
    const root = c().page.locator('#isplus-root');
    for (const tab of ['Předměty', 'Zkoušky', 'Menza', 'Rozvrh']) {
      await root.locator('button.nav-item', { hasText: tab }).click({ timeout: 3000 });
      await expect.poll(() => root.locator(`button.nav-item[aria-current="page"]:has-text("${tab}")`).count(), { timeout: 3000 }).toBe(1);
    }
    expect(c().errors).toEqual([]);
    expect(c().leaks).toEqual([]);
  }, 30_000);
});
