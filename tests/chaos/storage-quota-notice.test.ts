// Chaos: the IS origin's localStorage is full. Dismissing the IS notice (notice-ui.tsx) must still hide it for the visit.
import { afterAll, describe, expect, it } from 'vitest';
import { fillStorage, launchChaos } from './harness-desktop';

const chaos = await launchChaos();
afterAll(() => (typeof chaos === 'string' ? undefined : chaos.close()));

describe.skipIf(typeof chaos === 'string')('localStorage full: dismissing a notice', () => {
  const c = () => chaos as Exclude<typeof chaos, string>;

  it('hides the notice for this visit and throws nothing', async () => {
    await c().open('rozvrh');
    await fillStorage(c().page);
    const root = c().page.locator('#isplus-root');
    await root.locator('.toast-close').click();
    await expect.poll(() => root.locator('.toast').count(), { timeout: 3000 }).toBe(0);
    expect(c().errors).toEqual([]);
  }, 30_000);
});
