// Phone layout under the shell's safe area (mobile/BRIDGE.md): the web view runs under the home indicator, so the tab
// bar grows by the inset and the last thing on a page must still scroll clear of it.
import { afterAll, describe, expect, it } from 'vitest';
import type { Browser } from 'playwright';
import { launch, phone, waitShell } from './harness-phone';

const browser = await launch();
afterAll(() => (typeof browser === 'string' ? undefined : browser.close()));

describe.skipIf(typeof browser === 'string')('safe area at the bottom', () => {
  for (const tab of ['rozvrh', 'zkousky', 'predmety', 'menza']) {
    it(`the end of ${tab} scrolls clear of the tab bar on a phone with a home indicator`, async () => {
      const p = await phone(browser as Browser, { width: 390, height: 844 });
      try {
        await p.page.goto(`https://is.mendelu.cz/auth/#${tab}`);
        await waitShell(p.page);
        await p.cdp.send('Emulation.setSafeAreaInsetsOverride', { insets: { top: 0, bottom: 34, left: 0, right: 0 } } as never);
        await p.page.waitForTimeout(1500);
        const gap = await p.page.evaluate(() => {
          scrollTo(0, 1e6);
          const root = document.getElementById('isplus-root')!.shadowRoot!;
          const bar = root.querySelector('.nav')!.getBoundingClientRect().top;
          const content = [...root.querySelector('.main')!.querySelectorAll('*')].filter((e) => e.getBoundingClientRect().height > 0 && getComputedStyle(e).position !== 'fixed');
          return bar - Math.max(...content.map((e) => e.getBoundingClientRect().bottom));
        });
        expect(gap).toBeGreaterThanOrEqual(0);
      } finally {
        await p.close();
      }
    }, 60_000);
  }
});
