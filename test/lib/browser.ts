// Bundles one module and runs its exports inside headless Chromium, so DOM parsers and hooks see
// the same DOMParser and DOM as the extension (the project has no DOM library for Node).
// Returns a skip reason instead when Chromium cannot start.
import * as esbuild from 'esbuild';
import { chromium, type Browser } from 'playwright';

export type Bundle = {
  /** Calls export `fn` with `args`; a thrown error comes back as { error, name }. */
  call: <T>(fn: string, ...args: unknown[]) => Promise<T | { error: string; name: string }>;
  /** Calls parser export `fn` on `html` parsed as a Document. */
  parse: <T>(fn: string, html: string) => Promise<T | { error: string; name: string }>;
  /** A real key press (Playwright keyboard), e.g. for what the browser itself does on Escape. */
  press: (key: string) => Promise<void>;
  close: () => Promise<void>;
};

/**
 * `url`: serve the empty page from this address instead of about:blank (history needs a real origin).
 * `timezoneId`: the browser's zone, for code that must not depend on it.
 */
export async function openBundle(entry: string, url?: string, timezoneId?: string): Promise<Bundle | string> {
  let browser: Browser;
  try {
    browser = await chromium.launch({ channel: 'chromium', headless: true });
  } catch (e) {
    return `Chromium unavailable: ${(e as Error).message.split('\n')[0]}`;
  }
  const out = await esbuild.build({
    entryPoints: [entry],
    bundle: true,
    write: false,
    format: 'iife',
    globalName: 'T',
    target: 'chrome120',
    jsx: 'automatic',
    jsxImportSource: 'preact',
    // As scripts/build.mjs does: a stylesheet imported from TS is its text.
    loader: { '.css': 'text' },
  });
  const page = await browser.newPage({ timezoneId });
  const blank = '<!doctype html><title>t</title>';
  if (url) {
    // Answered here, nothing is fetched.
    await page.route(url, (r) => r.fulfill({ contentType: 'text/html', body: blank }));
    await page.goto(url);
  } else await page.setContent(blank);
  await page.addScriptTag({ content: out.outputFiles[0].text });
  const evaluate = (fn: string, args: unknown[], asDoc: boolean) =>
    page.evaluate(
      async ([f, a, d]) => {
        const T = (globalThis as any).T;
        try {
          const input = d ? [new DOMParser().parseFromString(a[0] as string, 'text/html')] : a;
          return await T[f](...input);
        } catch (e) {
          return { error: String((e as Error).message), name: (e as Error).constructor.name };
        }
      },
      [fn, args, asDoc] as const,
    );
  return {
    call: (fn, ...args) => evaluate(fn, args, false) as never,
    parse: (fn, html) => evaluate(fn, [html], true) as never,
    press: (key) => page.keyboard.press(key),
    close: () => browser.close(),
  };
}
