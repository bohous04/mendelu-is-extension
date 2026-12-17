// restyle.ts in Chromium: the Vzhled setting is on <html> as soon as the module has run (document_start).
/** Imports restyle.ts with `stored` as the saved setting; returns <html>'s data-isp-theme right after. */
export async function themeOnImport(stored: string | null) {
  // The test page is about:blank, which has no localStorage: an in-memory one stands in.
  Object.defineProperty(window, 'localStorage', {
    configurable: true,
    value: { getItem: (k: string) => (k === 'isplus:theme' ? stored : null), setItem() {}, removeItem() {} },
  });
  await import('../../src/content/restyle');
  return document.documentElement.dataset.ispTheme;
}
