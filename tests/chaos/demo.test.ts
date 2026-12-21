// The apps' demo mode under abuse: it never reaches IS or the real storage, whatever the student taps or presses.
import { afterAll, describe, expect, it } from 'vitest';
import type { Browser } from 'playwright';
import { DEMO_URL, HOME, launch, phone, waitShell } from './harness-phone';

const browser = await launch();
afterAll(() => (typeof browser === 'string' ? undefined : browser.close()));

async function inDemo(width = 360, height = 740) {
  const p = await phone(browser as Browser, { width, height, signedIn: false });
  await p.page.goto(HOME);
  await p.page.locator('#isplus-demo-offer button').click();
  await p.page.waitForURL(DEMO_URL + '*');
  await p.page.locator('#isplus-demo-banner').waitFor({ timeout: 15_000 });
  await waitShell(p.page);
  return p;
}

describe.skipIf(typeof browser === 'string')('demo mode', () => {
  it('Enter in the search stays put like a tap on the result, instead of navigating to IS', async () => {
    const p = await inDemo();
    try {
      await p.page.evaluate(() => (location.hash = '#hledat'));
      const input = p.page.locator('#isplus-root dialog input').first();
      await input.fill('odevz');
      await p.page.locator('#isplus-root dialog .ps-row').first().waitFor();
      const before = p.native.requests.length;
      await input.press('Enter');
      await p.page.waitForTimeout(500);
      expect(p.native.requests.slice(before).filter((r) => new URL(r.url).hostname === 'is.mendelu.cz')).toEqual([]);
      expect(p.page.url().startsWith(DEMO_URL)).toBe(true);
      expect(p.native.toasts).toContain('V ukázce se stránky IS neotevírají.');
    } finally {
      await p.close();
    }
  }, 60_000);
});
