// The dashboard on a phone, in the apps' bundle on a fake native shell (harness.ts): history and gestures under abuse.
import { afterAll, describe, expect, it } from 'vitest';
import type { Browser } from 'playwright';
import { launch, phone, waitShell } from './harness-phone';

const browser = await launch();
afterAll(() => (typeof browser === 'string' ? undefined : browser.close()));

describe.skipIf(typeof browser === 'string')('navigation on a phone', () => {
  it('two taps on the tab a view was opened from step back once, not out of the dashboard', async () => {
    const p = await phone(browser as Browser, { width: 360, height: 740 });
    try {
      await p.page.goto('https://is.mendelu.cz/auth/#predmety');
      await waitShell(p.page);
      await p.page.goto('https://is.mendelu.cz/auth/#rozvrh');
      // A room link from Rozvrh: its entry remembers #rozvrh, so the Rozvrh tab steps back over it.
      await p.page.evaluate(() => {
        history.pushState({ isplusFrom: '#rozvrh' }, '', '#mapa:446');
        dispatchEvent(new PopStateEvent('popstate', { state: history.state }));
      });
      await p.page.locator('#isplus-root .shell').getByText('Q11').first().waitFor({ timeout: 10_000 });
      await p.page.evaluate(() => {
        const tab = [...document.getElementById('isplus-root')!.shadowRoot!.querySelectorAll<HTMLElement>('button.nav-item')].find((b) => /Rozvrh/.test(b.textContent!))!;
        tab.click();
        tab.click();
      });
      await p.page.waitForTimeout(800);
      expect(new URL(p.page.url()).hash).toBe('#rozvrh');
      expect(p.native.leaked).toEqual([]);
    } finally {
      await p.close();
    }
  }, 60_000);
});
