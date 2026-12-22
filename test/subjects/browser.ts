// Runs the subjects parsers inside headless Chromium, so they see the real DOMParser the content
// script uses (the repo has no jsdom). parse.ts and plan-parse.ts are bundled to an IIFE exposing `P`.
import * as esbuild from 'esbuild';
import { chromium, type Browser, type Page } from 'playwright';
import type * as Parse from '../../src/features/subjects/parse';
import type * as PlanParse from '../../src/features/subjects/plan-parse';

type Parsers = typeof Parse & typeof PlanParse;

let browser: Browser | undefined;
let page: Page | undefined;

export async function startParsers(): Promise<void> {
  const out = await esbuild.build({
    // Relative to the repo root, where vitest runs.
    stdin: { contents: "export * from './parse'; export * from './plan-parse';", resolveDir: 'src/features/subjects' },
    bundle: true,
    write: false,
    format: 'iife',
    globalName: 'P',
    target: 'chrome120',
  });
  browser = await chromium.launch({ channel: 'chromium', headless: true });
  page = await browser.newPage();
  await page.addScriptTag({ content: out.outputFiles[0].text });
}

export async function stopParsers(): Promise<void> {
  await browser?.close();
}

type ParserName = { [K in keyof Parsers]: Parsers[K] extends (doc: Document) => unknown ? K : never }[keyof Parsers];

/** Parses `html` with parser `name` in the browser and returns its (JSON) result. */
export async function parseFixture<N extends ParserName>(name: N, html: string): Promise<ReturnType<Parsers[N]>> {
  return page!.evaluate(
    ([n, h]) => {
      const doc = new DOMParser().parseFromString(h, 'text/html');
      return (globalThis as any).P[n](doc);
    },
    [name, html] as const,
  );
}

/** Like parseFixture but returns the thrown message instead of a value. */
export async function parseError(name: ParserName, html: string): Promise<string> {
  return page!.evaluate(
    ([n, h]) => {
      try {
        (globalThis as any).P[n](new DOMParser().parseFromString(h, 'text/html'));
        return '';
      } catch (e) {
        return String((e as Error).message);
      }
    },
    [name, html] as const,
  );
}
