// Runs the exam parsers inside headless Chromium, so tests use the same DOMParser as the extension
// (the project has no DOM library for Node). Returns undefined when Chromium cannot start, and the
// caller skips the DOM tests with that reason.
import { build } from 'esbuild';
import { chromium, type Browser, type Page } from 'playwright';

export type ParserName = 'parseExamList' | 'parseTermDetail' | 'parseBlockReason';
export type ParseResult = { ok: unknown } | { error: string; pageError: boolean };

export type ParserHarness = {
  parse: (fn: ParserName, html: string) => Promise<ParseResult>;
  close: () => Promise<void>;
};

export async function openParserHarness(): Promise<ParserHarness | undefined> {
  let browser: Browser;
  try {
    browser = await chromium.launch({ channel: 'chromium', headless: true });
  } catch (e) {
    console.warn(`exam parser tests skipped: Chromium did not start (${String(e).slice(0, 120)})`);
    return undefined;
  }
  const bundle = await build({
    entryPoints: [new URL('../../src/features/exams/parse.ts', import.meta.url).pathname],
    bundle: true,
    format: 'iife',
    globalName: 'ExamParse',
    write: false,
    target: 'chrome120',
  });
  const page: Page = await browser.newPage();
  await page.addScriptTag({ content: bundle.outputFiles[0].text });
  return {
    parse: (fn, html) =>
      page.evaluate(
        ([fn, html]) => {
          const P = (window as any).ExamParse;
          const doc = new DOMParser().parseFromString(html, 'text/html');
          try {
            return { ok: P[fn](doc) };
          } catch (e) {
            return { error: String((e as Error).message), pageError: e instanceof P.ExamsPageError };
          }
        },
        [fn, html] as const,
      ),
    close: () => browser.close(),
  };
}
