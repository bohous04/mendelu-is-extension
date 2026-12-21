// Chaos: resize the window and leave Mapa within 200 ms. Leaflet's window-resize handler schedules a debounced
// 'moveend' that map.remove() does not cancel; it then fires on the removed map (leaflet-map.ts's onView reads getCenter).
import { afterAll, describe, expect, it } from 'vitest';
import { launchChaos } from './harness-desktop';

const chaos = await launchChaos();
afterAll(() => (typeof chaos === 'string' ? undefined : chaos.close()));

describe.skipIf(typeof chaos === 'string')('leaving Mapa right after a resize', () => {
  const c = () => chaos as Exclude<typeof chaos, string>;

  it('throws nothing when the debounced moveend fires after the map is gone', async () => {
    for (let i = 0; i < 4; i++) {
      await c().open('mapa');
      const page = c().page;
      await page.waitForSelector('#isplus-root >> .leaflet-container', { timeout: 10_000 });
      await page.setViewportSize({ width: i % 2 ? 1280 : 900, height: 800 });
      await page.evaluate(() => {
        location.hash = '#rozvrh';
      });
      await page.waitForTimeout(500);
    }
    expect(c().errors).toEqual([]);
    expect(c().leaks).toEqual([]);
  }, 60_000);
});
