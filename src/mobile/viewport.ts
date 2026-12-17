// The app's web view reaches under the home indicator (mobile/ios pins only its top to the safe area),
// so IS's viewport meta needs viewport-fit=cover: env(safe-area-inset-bottom) then reports the indicator
// and the dashboard's bottom bar (app.css) pads itself above it, as a native tab bar does.

/** IS's viewport content with viewport-fit=cover, any other viewport-fit replaced. */
export function withCover(content: string): string {
  const parts = content
    .split(',')
    .map((p) => p.trim())
    .filter((p) => p && !/^viewport-fit\s*=/i.test(p));
  return [...parts, 'viewport-fit=cover'].join(', ');
}

/** Amends the page's viewport meta as soon as the parser adds it (we run at document start, before <head>). */
export function coverViewport(doc: Document = document): void {
  const apply = () => {
    const meta = doc.querySelector<HTMLMetaElement>('meta[name="viewport"]');
    if (meta) meta.content = withCover(meta.content);
    return meta !== null;
  };
  if (apply()) return;
  const observer = new MutationObserver(() => {
    if (apply()) observer.disconnect();
  });
  observer.observe(doc.documentElement, { childList: true, subtree: true });
  // A page without a viewport meta keeps WebKit's default; we do not invent one.
  doc.addEventListener('DOMContentLoaded', () => observer.disconnect(), { once: true });
}
