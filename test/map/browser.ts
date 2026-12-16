// Runs the room-catalogue parsers inside headless Chromium, so they see the real DOMParser the content
// script uses (the repo has no jsdom). parse.ts is bundled to an IIFE exposing `MapParse`.
import * as esbuild from 'esbuild';
import { chromium, type Browser, type Page } from 'playwright';
import type * as Parsers from '../../src/features/map/parse';

let browser: Browser | undefined;
let page: Page | undefined;

export async function startParsers(): Promise<void> {
  const out = await esbuild.build({
    entryPoints: [new URL('../../src/features/map/parse.ts', import.meta.url).pathname],
    bundle: true,
    write: false,
    format: 'iife',
    globalName: 'MapParse',
    target: 'chrome120',
  });
  browser = await chromium.launch({ channel: 'chromium', headless: true });
  page = await browser.newPage();
  await page.addScriptTag({ content: out.outputFiles[0].text });
}

export async function stopParsers(): Promise<void> {
  await browser?.close();
}

type ParserName = { [K in keyof typeof Parsers]: (typeof Parsers)[K] extends (doc: Document) => unknown ? K : never }[keyof typeof Parsers];

/** Parses `html` with parser `name` in the browser; returns its (JSON) result, or the thrown error's name and message. */
export async function parse<N extends ParserName>(name: N, html: string): Promise<ReturnType<(typeof Parsers)[N]>> {
  return page!.evaluate(
    ([n, h]) => (globalThis as any).MapParse[n](new DOMParser().parseFromString(h, 'text/html')),
    [name, html] as const,
  );
}

export async function parseError(name: ParserName, html: string): Promise<string> {
  return page!.evaluate(
    ([n, h]) => {
      try {
        (globalThis as any).MapParse[n](new DOMParser().parseFromString(h, 'text/html'));
        return '';
      } catch (e) {
        return `${(e as Error).constructor.name}: ${(e as Error).message}`;
      }
    },
    [name, html] as const,
  );
}
