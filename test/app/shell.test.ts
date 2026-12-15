// The dashboard's root error boundary.
import { afterAll, describe, expect, it } from 'vitest';
import { openBundle } from '../lib/browser';

const b = await openBundle('test/app/harness.tsx');
afterAll(() => (typeof b === 'string' ? undefined : b.close()));

describe.skipIf(typeof b === 'string')('root error boundary in Chromium', () => {
  it('reports a render failure and renders nothing', async () => {
    expect(await (b as Exclude<typeof b, string>).call('boundaryCatches')).toEqual({ errors: ['URIError: URI malformed'], html: '' });
  });
});
