// The page that asks for the WebISKAM permission (src/static/webiskam.html with src/webiskam-grant.ts), clicked in
// Chromium with a fake chrome.permissions and chrome.tabs. Offline: the page and its script are answered here.
import * as esbuild from 'esbuild';
import { chromium, type Browser, type Page } from 'playwright';
import { afterAll, afterEach, describe, expect, it } from 'vitest';
import manifest from '../../src/static/manifest.json';
import html from '../../src/static/webiskam.html?raw';

type Tab = { id?: number; openerTabId?: number };
type Fake = {
  /** What each permissions.request answers, in order; { error } rejects. */
  answers: (boolean | { error: string })[];
  /** This page's own tab, as chrome.tabs.getCurrent gives it. */
  tab?: Tab;
  /** The IS tab was closed meanwhile: chrome.tabs.update rejects. */
  openerGone?: boolean;
};

const browser: Browser | string = await chromium
  .launch({ channel: 'chromium', headless: true })
  .catch((e: Error) => `Chromium unavailable: ${e.message.split('\n')[0]}`);
const script = (
  await esbuild.build({ entryPoints: ['src/webiskam-grant.ts'], bundle: true, write: false, format: 'iife', target: 'chrome120' })
).outputFiles[0].text;
afterAll(() => (typeof browser === 'string' ? undefined : browser.close()));

const REQUEST = ['request', { origins: ['https://webiskam.mendelu.cz/*'] }, 'from a click'];
const DONE = 'Hotovo. Zůstatek najdeš v IS+ v Menze a v Profilu.';
const DENIED = 'Přístup nebyl povolen, zůstatek proto IS+ neukáže. Kdykoli to můžeš zkusit znovu.';

describe.skipIf(typeof browser === 'string')('WebISKAM permission page in Chromium', () => {
  let page: Page;
  let errors: string[];
  afterEach(() => page.close());

  async function open(fake: Fake) {
    page = await (browser as Browser).newPage();
    errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.route('**/*', (r) => {
      const { pathname } = new URL(r.request().url());
      if (pathname === '/webiskam.html') return r.fulfill({ contentType: 'text/html; charset=utf-8', body: html });
      if (pathname === '/webiskam.js') return r.fulfill({ contentType: 'text/javascript; charset=utf-8', body: script });
      return r.abort();
    });
    await page.addInitScript((f: Fake) => {
      const calls: unknown[] = [];
      (window as any).calls = calls;
      (window as any).chrome = {
        permissions: {
          request: async (p: unknown) => {
            calls.push(['request', p, navigator.userActivation.isActive ? 'from a click' : 'without a click']);
            const a = f.answers.shift();
            if (typeof a !== 'boolean') throw new Error(a?.error ?? 'unexpected request');
            return a;
          },
        },
        tabs: {
          getCurrent: async () => f.tab,
          update: async (...a: unknown[]) => {
            calls.push(['update', ...a]);
            if (f.openerGone) throw new Error('No tab with id: 7.');
          },
          remove: async (...a: unknown[]) => void calls.push(['remove', ...a]),
        },
      };
    }, fake);
    await page.goto('https://test.invalid/webiskam.html');
  }

  const click = () => page.getByRole('button', { name: 'Povolit WebISKAM' }).click();
  /** Waits for the text, then lets whatever would still follow it happen. */
  const status = async (text: string) => {
    await page.getByRole('status').filter({ hasText: text }).waitFor({ timeout: 4000 });
    await page.waitForTimeout(50);
    return page.getByRole('status').textContent();
  };
  const calls = () => page.evaluate(() => (window as any).calls);

  it('asks for nothing before the click', async () => {
    await open({ answers: [] });
    expect(await page.getByRole('status').textContent()).toBe('');
    expect(await calls()).toEqual([]);
  });

  it('asks for WebISKAM only, an origin the manifest declares, and once granted goes back to the IS tab and closes', async () => {
    await open({ answers: [true], tab: { id: 8, openerTabId: 7 } });
    await click();
    expect(await status(DONE)).toBe(DONE);
    expect(await calls()).toEqual([REQUEST, ['update', 7, { active: true }], ['remove', 8]]);
    expect(manifest.optional_host_permissions).toContain('https://webiskam.mendelu.cz/*');
  });

  it.each<[string, Tab | undefined]>([
    ['opened without an IS tab', { id: 8 }],
    ['with no tab of its own', undefined],
  ])('stays open once granted when %s', async (_, tab) => {
    await open({ answers: [true], tab });
    await click();
    expect(await status(DONE)).toBe(DONE);
    expect(await calls()).toEqual([REQUEST]);
  });

  it('stays open with its "Hotovo" when the IS tab is gone', async () => {
    await open({ answers: [true], tab: { id: 8, openerTabId: 7 }, openerGone: true });
    await click();
    expect(await status(DONE)).toBe(DONE);
    expect(await calls()).toEqual([REQUEST, ['update', 7, { active: true }]]);
    expect(errors).toEqual([]);
  });

  it('says so when the student refuses, touches no tab, and a second click asks again', async () => {
    await open({ answers: [false, true], tab: { id: 8, openerTabId: 7 } });
    await click();
    expect(await status(DENIED)).toBe(DENIED);
    expect(await calls()).toEqual([REQUEST]);
    await click();
    expect(await status(DONE)).toBe(DONE);
    expect(await calls()).toEqual([REQUEST, REQUEST, ['update', 7, { active: true }], ['remove', 8]]);
  });

  it('asks within the click itself: Firefox refuses a request made after an await', async () => {
    await open({ answers: [false] });
    const asked = await page.evaluate(() => {
      document.querySelector('button')!.click();
      return (window as any).calls.length;
    });
    expect(asked).toBe(1);
  });

  it("shows the browser's own reason when it rejects the request", async () => {
    await open({ answers: [{ error: 'zakázáno správcem' }], tab: { id: 8, openerTabId: 7 } });
    await click();
    expect(await status('nepovolil')).toBe('Prohlížeč přístup nepovolil: Error: zakázáno správcem');
    expect(await calls()).toEqual([REQUEST]);
    expect(errors).toEqual([]);
  });
});
