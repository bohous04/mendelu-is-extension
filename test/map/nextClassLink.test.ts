// The "Příští hodina" shortcut, laid out in headless Chromium with the real stylesheets: a long subject is
// the only thing shortened, the room and the time are never cut. SHOT_DIR=<dir> also saves screenshots.
import * as esbuild from 'esbuild';
import { chromium, type Browser, type Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const ENTRY = `
import { render, h } from 'preact';
import { NextClassLink } from './src/features/map/index';
import appCss from './src/app/app.css';
import mapCss from './src/features/map/map.css';
window.show = (subject, room, width) => {
  document.body.innerHTML = '';
  const style = document.createElement('style');
  style.textContent = appCss + mapCss;
  document.head.append(style);
  const host = document.createElement('div');
  host.className = 'root';
  host.style.width = width + 'px';
  host.style.padding = '16px';
  document.body.append(host);
  const event = { kind: 'lecture', id: '1', date: '2026-12-16', start: 660, end: 770, subjectId: '1', code: 'X', name: subject, room, roomId: '431', teachers: [] };
  render(h('section', { class: 'mp' }, h('div', { class: 'mp-top' }, h(NextClassLink, { event, running: false, today: '2026-12-16', active: false, onOpen: () => {} }))), host);
};
`;

// The repo has no Node typings for tests.
const SHOT_DIR = (globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env.SHOT_DIR;

let browser: Browser;
let page: Page;

beforeAll(async () => {
  const out = await esbuild.build({
    stdin: { contents: ENTRY, resolveDir: new URL('../..', import.meta.url).pathname, loader: 'tsx' },
    bundle: true,
    write: false,
    format: 'iife',
    target: 'chrome120',
    jsx: 'automatic',
    jsxImportSource: 'preact',
    loader: { '.css': 'text', '.svg': 'text' },
    define: { 'process.env.NODE_ENV': '"production"' },
  });
  browser = await chromium.launch({ channel: 'chromium', headless: true });
  page = await browser.newPage({ viewport: { width: 420, height: 300 } });
  await page.setContent('<!doctype html><html><body></body></html>');
  await page.addScriptTag({ content: out.outputFiles[0].text });
}, 60_000);

afterAll(async () => {
  await browser?.close();
});

type Box = { left: number; right: number; top: number };
async function layout(subject: string, room: string, width: number, shot: string) {
  await page.evaluate(([s, r, w]) => (window as any).show(s, r, w), [subject, room, width] as const);
  if (SHOT_DIR) await page.screenshot({ path: `${SHOT_DIR}/${shot}.png` });
  return page.evaluate(() => {
    const box = (sel: string): Box => {
      const r = document.querySelector(sel)!.getBoundingClientRect();
      return { left: r.left, right: r.right, top: r.top };
    };
    const subj = document.querySelector('.mp-next-subj') as HTMLElement;
    return {
      link: box('.mp-next'),
      column: box('.mp-top'),
      label: box('.mp-next-label'),
      rest: box('.mp-next-rest'),
      chev: box('.mp-next-chev'),
      subjCut: subj.scrollWidth > subj.clientWidth,
      height: (document.querySelector('.mp-next') as HTMLElement).getBoundingClientRect().height,
    };
  });
}

const LONG = 'Metody a nástroje pro modelování podnikových procesů a informačních systémů';

describe('next-class shortcut layout', () => {
  for (const width of [358, 340]) {
    it(`keeps the room and time whole at ${width} px, shortening only a long subject`, async () => {
      const l = await layout(LONG, 'Studovna PEF (ČP)', width, `next-long-${width}`);
      expect(l.subjCut).toBe(true);
      expect(l.rest.right).toBeLessThanOrEqual(l.chev.left);
      expect(l.link.right).toBeLessThanOrEqual(l.column.right + 0.5);
    });
  }

  it('shows a short subject whole, the label above the event, at least as high as the search input', async () => {
    const l = await layout('Algoritmizace', 'Q02', 358, 'next-short-358');
    expect(l.subjCut).toBe(false);
    expect(l.rest.top).toBeGreaterThan(l.label.top);
    expect(l.height).toBeGreaterThanOrEqual(40);
  });
});
