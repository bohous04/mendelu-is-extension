// The files toolbar rendered in Chromium against a stubbed IS: retry, focus and single-file paths.
import { render } from 'preact';
import { useState } from 'preact/hooks';
import { unzipSync } from 'fflate';
import { FileRow, Toolbar } from '../../src/app/Files';
import type { FolderFile } from '../../src/lib/folder';

const file = (name: string, id: number): FolderFile => ({
  name,
  comment: '',
  author: 'A. Autor',
  date: '2030-10-01',
  modified: undefined,
  href: `/auth/dok_server/slozka.pl?download=${id};id=1;z=1;lang=cz`,
  view: null,
  type: 'pdf',
});
const files = [file('A', 1), file('B', 2), file('C', 3)];
// The browser's own fetch, for reading the saved ZIP back once IS is stubbed.
const realFetch = globalThis.fetch.bind(globalThis);

async function until<T>(what: string, check: () => T | null | undefined | false, ms = 3000): Promise<T> {
  const end = Date.now() + ms;
  for (;;) {
    const v = check();
    if (v) return v;
    if (Date.now() > end) throw new Error(`timeout: ${what}`);
    await new Promise((r) => setTimeout(r, 10));
  }
}

/** IS answers every file after `delay` ms, except `failOnce` the first time (HTTP 500). Records each fetch and each started download. */
function stubIs(failOnce: string | undefined, delay = 0) {
  const fetched: string[] = [];
  const saved: { name: string; href: string }[] = [];
  let failed = false;
  globalThis.fetch = (async (url: string) => {
    fetched.push(url);
    await new Promise((r) => setTimeout(r, delay));
    if (failOnce && url.includes(failOnce) && !failed) {
      failed = true;
      return new Response('', { status: 500 });
    }
    return new Response(`%PDF ${url}`, { status: 200, headers: { 'content-type': 'application/pdf' } });
  }) as typeof fetch;
  HTMLAnchorElement.prototype.click = function (this: HTMLAnchorElement) {
    saved.push({ name: this.download, href: this.href });
  };
  return { fetched, saved };
}

function mount(chosen: string[]) {
  const host = document.createElement('div');
  const outside = document.createElement('button');
  document.body.replaceChildren(host, outside);
  render(
    <Toolbar all={files.map((f) => f.href!)} chosen={chosen} select={() => undefined} code="TST" groups={[{ dir: null, files }]} gaps={[]} pending={false} picking={chosen.length > 0} setPicking={() => undefined} />,
    host,
  );
  return { host, outside };
}
const label = (el: Element | null) => (el as HTMLElement | null)?.textContent?.trim() ?? el?.getAttribute('aria-label') ?? null;

/** "Stáhnout vše" with B failing once, then "Zkusit znovu", then closing the result. */
export async function retryFlow() {
  const is = stubIs('download=2;');
  const { host } = mount([]);
  const primary = host.querySelector<HTMLButtonElement>('.btn-primary')!;
  primary.focus();
  primary.click();
  const ask = await until('ask', () => host.querySelector('.fl-job-ask'));
  const reason = { text: ask.querySelector('li')!.textContent, title: ask.querySelector('li')!.getAttribute('title') };
  // Focus moves after paint (a Preact effect), so wait for it rather than read it at once.
  const focusAtAsk = label(await until('focus in ask', () => ask.contains(document.activeElement) && document.activeElement));
  const toolbarLocked = host.querySelector<HTMLButtonElement>('.fl-bar-acts .btn-primary')!.disabled;
  (document.activeElement as HTMLButtonElement).click();
  const strip = await until('done after retry', () => host.querySelector('.fl-strip[data-tone=ok]'));
  const zip = is.saved.at(-1)!;
  const entries = Object.keys(unzipSync(new Uint8Array(await (await realFetch(zip.href)).arrayBuffer())));
  const focusAtEnd = (await until('focus on ×', () => strip.contains(document.activeElement) && document.activeElement)).getAttribute('aria-label');
  (document.activeElement as HTMLButtonElement).click();
  await until('closed', () => !host.querySelector('.fl-strip'));
  await until('focus back', () => host.contains(document.activeElement));
  return {
    reason,
    focusAtAsk,
    toolbarLocked,
    strip: strip.textContent,
    zipName: zip.name,
    entries: entries.sort(),
    fetchedB: is.fetched.filter((u) => u.includes('download=2;')).length,
    fetched: is.fetched.length,
    focusAtEnd,
    focusAfterClose: label(document.activeElement),
  };
}

/** The user moves on into the page while the ZIP downloads: the result does not pull focus back. */
export async function noFocusTheft() {
  stubIs(undefined, 100);
  const { host, outside } = mount([]);
  const primary = host.querySelector<HTMLButtonElement>('.btn-primary')!;
  primary.focus();
  primary.click();
  // Focus follows the replaced button to "Zrušit" first; then the user moves on.
  const focusWhileRunning = (await until('focus on Zrušit', () => document.activeElement?.closest('.fl-strip[data-tone=run]') && document.activeElement)).getAttribute('aria-label');
  outside.focus();
  await until('done', () => host.querySelector('.fl-strip[data-tone=ok]'));
  await new Promise((r) => setTimeout(r, 50));
  return { focusWhileRunning, stayedOutside: document.activeElement === outside };
}

/** One selected file: the browser downloads it straight from IS, and no "Staženo" is claimed. */
export async function singleFile() {
  const is = stubIs(undefined);
  const { host } = mount([files[1].href!]);
  const primary = host.querySelector<HTMLButtonElement>('.btn-primary')!;
  const text = primary.textContent;
  primary.click();
  await new Promise((r) => setTimeout(r, 50));
  return { text, saved: is.saved, strip: !!host.querySelector('.fl-strip'), fetched: is.fetched.length };
}

/** "Vybrat" and "Zrušit" hand focus to the control that replaces them instead of dropping it to <body>. */
export async function pickFocus() {
  const host = document.createElement('div');
  document.body.replaceChildren(host);
  function Bar() {
    const [picking, setPicking] = useState(false);
    return <Toolbar all={files.map((f) => f.href!)} chosen={[]} select={() => undefined} code="TST" groups={[{ dir: null, files }]} gaps={[]} pending={false} picking={picking} setPicking={setPicking} />;
  }
  render(<Bar />, host);
  // Preact runs effects after the next frame, or after 100 ms when the page gets no frames.
  const tick = () => new Promise((r) => setTimeout(r, 150));
  await tick();
  host.querySelector<HTMLButtonElement>('.fl-pickbtn')!.click();
  await tick();
  const entered = document.activeElement?.closest('.fl-all')?.textContent?.trim();
  host.querySelector<HTMLButtonElement>('.fl-dl-clear')!.click();
  await tick();
  return { entered, left: document.activeElement?.textContent?.trim() };
}

/** A tap on a file row, outside its link: the preview opens and nothing is fetched or saved; while picking it toggles the file. */
export async function rowTap() {
  const is = stubIs(undefined);
  const host = document.createElement('div');
  document.body.replaceChildren(host);
  const tick = () => new Promise((r) => setTimeout(r, 20));
  let previews = 0;
  const toggles: [string[], boolean][] = [];
  const row = (sel?: { chosen: string[]; toggle: (h: string[], on: boolean) => void }) => {
    render(
      <ul>
        <FileRow file={files[0]} folderHref="/auth/dok_server/slozka.pl?id=1;z=1;lang=cz" sel={sel} onPreview={() => previews++} />
      </ul>,
      host,
    );
    return host.querySelector<HTMLLIElement>('.fl-row')!;
  };
  row().click();
  await tick();
  const plain = { previews, saved: is.saved.length, fetched: is.fetched.length };
  previews = 0;
  row({ chosen: [], toggle: (h, on) => toggles.push([h, on]) }).click();
  await tick();
  return { plain, picking: { previews, toggles, saved: is.saved.length, fetched: is.fetched.length } };
}
