// viewport-fit=cover for the app's edge-to-edge web view (src/mobile/viewport.ts).
import { describe, expect, it } from 'vitest';
import { withCover } from '../../src/mobile/viewport';

describe('withCover', () => {
  it("adds viewport-fit=cover to IS's viewport", () => {
    expect(withCover('width=device-width, initial-scale=1')).toBe('width=device-width, initial-scale=1, viewport-fit=cover');
  });

  it('replaces another viewport-fit and keeps the rest', () => {
    expect(withCover('width=device-width,viewport-fit=contain, initial-scale=1')).toBe('width=device-width, initial-scale=1, viewport-fit=cover');
  });

  it('is idempotent and copes with an empty content', () => {
    expect(withCover(withCover('width=device-width'))).toBe('width=device-width, viewport-fit=cover');
    expect(withCover('')).toBe('viewport-fit=cover');
  });
});
