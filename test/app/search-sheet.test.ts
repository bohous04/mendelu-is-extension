// The search sheet on classic IS pages (src/app/search-sheet.tsx): its own shadow root, open and close, the Vzhled setting.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { openBundle } from '../lib/browser';

const b = await openBundle('test/app/search-sheet-harness.ts', 'https://test.invalid/auth/student/list.pl?studium=1');
afterAll(() => (typeof b === 'string' ? undefined : b.close()));

describe.skipIf(typeof b === 'string')('search sheet on a classic IS page in Chromium', () => {
  const page = b as Exclude<typeof b, string>;
  const call = (fn: string, ...args: unknown[]) => page.call<any>(fn, ...args);
  let mounted: any;
  beforeAll(async () => {
    mounted = await call('mount');
  });

  it('mounts one empty host next to the body, which shows nothing until the search opens', () => {
    expect(mounted).toMatchObject({ hosts: 1, parent: 'HTML', dialog: false });
    // .root is a full page on the dashboard; here it must not cover IS.
    expect(mounted).toMatchObject({ rootMinHeight: '0px', rootBackground: 'rgba(0, 0, 0, 0)' });
  });

  it("keeps the dashboard's styles off the IS page", () => {
    expect(mounted.isButtonAfter).toEqual(mounted.isButtonBefore);
  });

  it("opens as a modal with the focus in the field and the student's stored IS pages, untouched by IS's CSS", async () => {
    const r = await call('open');
    expect(r.error).toBeUndefined();
    expect(r).toMatchObject({ hosts: 1, dialogs: 1, modal: true, focused: true, query: '' });
    expect(r.rows).toContain('https://is.mendelu.cz/auth/katalog/rozvrhy_view.pl');
    expect(r.display).not.toBe('none');
    expect(r.closeFontSize).not.toBe('77px');
    expect(await call('type', 'ro')).toEqual(['Rozvrhy']);
  });

  it('Zavřít closes it through the history, and it opens again with an empty field', async () => {
    expect(await call('open')).toMatchObject({ modal: true });
    await call('type', 'ro');
    expect(await call('clickClose')).toBeUndefined();
    expect(await call('closed')).toEqual({ hash: '', hosts: 1, left: 0, fetched: [] });
    expect(await call('open')).toMatchObject({ hosts: 1, dialogs: 1, modal: true, focused: true, query: '' });
  });

  it('Escape closes it the same way', async () => {
    expect(await call('open')).toMatchObject({ modal: true });
    await page.press('Escape');
    expect(await call('closed')).toMatchObject({ hash: '', hosts: 1, left: 0 });
  });

  it('follows the Vzhled setting while mounted', async () => {
    const dark = await call('scheme', 'dark');
    // The test browser's system scheme is light.
    const system = await call('scheme', 'system');
    await call('scheme', 'dark');
    const light = await call('scheme', 'light');
    expect([dark.theme, system.theme, light.theme]).toEqual(['dark', 'light', 'light']);
    expect(dark.text).not.toBe('');
    expect(dark.text).not.toBe(light.text);
    expect(system.text).toBe(light.text);
  });
});
