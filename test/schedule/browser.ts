// Runs the schedule parsers in headless Chromium, so they are tested against the real DOMParser
// (Node has no DOM and the project has no jsdom). Skipped when Chromium cannot start.
import * as esbuild from 'esbuild';
import { chromium, type Browser, type Page } from 'playwright';

export type Parsers = {
  run: <T>(fn: string, html: string) => Promise<T>;
  close: () => Promise<void>;
};

export async function startParsers(): Promise<Parsers | string> {
  let browser: Browser;
  try {
    browser = await chromium.launch({ headless: true });
  } catch (e) {
    return `Chromium unavailable: ${(e as Error).message.split('\n')[0]}`;
  }
  const bundle = await esbuild.build({
    entryPoints: [decodeURIComponent(new URL('../../src/features/schedule/parse.ts', import.meta.url).pathname)],
    bundle: true,
    write: false,
    format: 'iife',
    globalName: 'P',
    target: 'chrome120',
  });
  const page: Page = await browser.newPage();
  await page.setContent('<!doctype html><title>t</title>');
  await page.addScriptTag({ content: bundle.outputFiles[0].text });
  return {
    run: (fn, html) =>
      page.evaluate(
        ([f, h]) => {
          const doc = new DOMParser().parseFromString(h, 'text/html');
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          return (globalThis as any).P[f](doc);
        },
        [fn, html] as const,
      ),
    close: () => browser.close(),
  };
}
