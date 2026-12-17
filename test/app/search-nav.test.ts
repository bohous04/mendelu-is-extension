// When the IS search is open (#hledat), how it opens and how it closes.
import { afterAll, describe, expect, it } from 'vitest';
import { openBundle } from '../lib/browser';

const b = await openBundle('test/app/search-nav-harness.ts', 'https://test.invalid/auth/student/list.pl?studium=1');
afterAll(() => (typeof b === 'string' ? undefined : b.close()));

describe.skipIf(typeof b === 'string')('search state in Chromium', () => {
  const call = <T,>(fn: string, ...args: unknown[]) => (b as Exclude<typeof b, string>).call<T>(fn, ...args);

  it('drops a #hledat the tab started on, so the search never opens with nothing under it to go back to', async () => {
    expect(await call('start', '#hledat')).toEqual({ open: false, hash: '', ours: false });
  });

  it('opens on Ctrl/Cmd+K and closes back over its own entry', async () => {
    await call('start', '');
    expect(await call('pressCtrlK')).toEqual({ open: true, hash: '#hledat', ours: true });
    expect(await call('close')).toMatchObject({ open: false, hash: '' });
  });

  it('opens from a #hledat link and closes back over the entry the link pushed', async () => {
    await call('start', '');
    expect(await call('clickLink')).toEqual({ open: true, hash: '#hledat', ours: true });
    expect(await call('close')).toMatchObject({ open: false, hash: '' });
  });

  it('leaves Ctrl/Cmd+K to text fields and to a page that already handled it', async () => {
    await call('start', '');
    expect(await call('pressCtrlKIn', 'input')).toMatchObject({ open: false });
    expect(await call('pressCtrlKIn', 'editable')).toMatchObject({ open: false });
    expect(await call('pressCtrlKIn', 'shadow-input')).toMatchObject({ open: false });
    expect(await call('pressHandledCtrlK')).toMatchObject({ open: false });
  });
});
