// usePhone in the iPhone app: at document start WebKit lays the page out 980 px wide, until it has parsed IS's viewport
// meta a few ms later (measured in the simulator), and by then the first render is done.
import { afterAll, describe, expect, it } from 'vitest';
import { openBundle } from './browser';

const b = await openBundle('test/lib/use-phone-harness.tsx');
afterAll(() => (typeof b === 'string' ? undefined : b.close()));

describe.skipIf(typeof b === 'string')('usePhone', () => {
  it('notices a phone whose width became known right after the first render', async () => {
    expect(await (b as Exclude<typeof b, string>).call('widthKnownLate')).toEqual({ first: 'computer', then: 'phone' });
  });
});
