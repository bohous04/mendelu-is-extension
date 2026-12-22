// PeopleList rendered in Chromium with a fake loader: nothing loads until opened, pages come one at a
// time, a whole list loads page after page, and closing it stops the loading.
import { render } from 'preact';
import { PeopleList } from '../../src/app/PeopleList';
import type { PeoplePage } from '../../src/lib/people';

async function until<T>(what: string, check: () => T | null | undefined | false, ms = 4000): Promise<T> {
  const end = Date.now() + ms;
  for (;;) {
    const v = check();
    if (v) return v;
    if (Date.now() > end) throw new Error(`timeout: ${what}`);
    await new Promise((r) => setTimeout(r, 10));
  }
}

/** 3 pages: 40 + 40 + 5 people; page 1 repeats one person of page 0 (IS's pages can shift). */
function fakeList() {
  const calls: number[] = [];
  const person = (n: number) => ({ id: String(900000 + n), name: `Osoba ${n}`, info: 'TST' });
  const load = async (page: number, signal: AbortSignal): Promise<PeoplePage> => {
    calls.push(page);
    await new Promise((r) => setTimeout(r, 20));
    if (signal.aborted) throw new DOMException('aborted', 'AbortError');
    const from = page * 40;
    const people = Array.from({ length: page === 2 ? 5 : 40 }, (_, i) => person(from + i));
    if (page === 1) people[0] = person(0);
    return { people, pages: 3, total: 85 };
  };
  return { calls, load };
}

const click = (host: HTMLElement, text: string) => [...host.querySelectorAll('button')].find((b) => b.textContent?.includes(text))!.click();
/** The first person's avatar before their photo loads, after it, and the second one's after a failed photo (none in IS). */
export async function photos() {
  const host = document.createElement('div');
  document.body.replaceChildren(host);
  // No IS here: the address is only recorded, so the test decides which photo loads.
  Object.defineProperty(HTMLImageElement.prototype, 'src', { configurable: true, set(this: HTMLImageElement, v: string) { this.dataset.src = v; } });
  const { load } = fakeList();
  render(<PeopleList title="Celý předmět" load={load} />, host);
  click(host, 'Celý předmět');
  await until('first page', () => names(host) === 40);
  const ava = (i: number) => host.querySelectorAll('.pl-ava')[i];
  const src = ava(0).querySelector('img')!.dataset.src;
  const lazy = ava(0).querySelector('img')!.loading;
  const before = ava(0).textContent;
  ava(0).querySelector('img')!.dispatchEvent(new Event('load'));
  ava(1).querySelector('img')!.dispatchEvent(new Event('error'));
  await until('settled', () => !ava(1).querySelector('img') && !ava(0).textContent);
  delete (HTMLImageElement.prototype as { src?: string }).src;
  return { src, lazy, before, shown: !!ava(0).querySelector('img'), missing: ava(1).textContent };
}

const names = (host: HTMLElement) => host.querySelectorAll('.pl-list li').length;

export async function paging() {
  const host = document.createElement('div');
  document.body.replaceChildren(host);
  const { calls, load } = fakeList();
  render(<PeopleList title="Celý předmět" load={load} />, host);
  await new Promise((r) => setTimeout(r, 50));
  const before = calls.length;
  click(host, 'Celý předmět');
  await until('first page', () => names(host) === 40);
  const count = host.querySelector('.pl-count')?.textContent;
  click(host, 'Načíst dalších');
  await until('second page', () => names(host) === 79);
  click(host, 'Načíst všech');
  await until('all', () => names(host) === 84);
  const input = host.querySelector<HTMLInputElement>('.pl-search')!;
  input.value = 'Osoba 8';
  input.dispatchEvent(new Event('input', { bubbles: true }));
  await until('filtered', () => names(host) < 84);
  return { before, calls, count, filtered: names(host), more: !!host.querySelector('.pl-actions') };
}

export async function closeStops() {
  const host = document.createElement('div');
  document.body.replaceChildren(host);
  const { calls, load } = fakeList();
  render(<PeopleList title="Celý předmět" count={84} load={load} />, host);
  const shownCount = host.querySelector('.pl-count')?.textContent;
  click(host, 'Celý předmět');
  await until('first page', () => names(host) === 40);
  click(host, 'Načíst všech');
  await until('second page asked', () => calls.length === 2);
  click(host, 'Celý předmět');
  await new Promise((r) => setTimeout(r, 800));
  return { shownCount, calls };
}

/** "Načíst všech" fails on page 1 once; "Zkusit znovu" then carries on to the end, not one page. */
export async function retryResumes() {
  const host = document.createElement('div');
  document.body.replaceChildren(host);
  const { calls, load } = fakeList();
  let failed = false;
  const flaky = (page: number, signal: AbortSignal) => {
    if (page === 1 && !failed) {
      failed = true;
      calls.push(page);
      return Promise.reject(new Error('síť'));
    }
    return load(page, signal);
  };
  render(<PeopleList title="Celý předmět" load={flaky} />, host);
  click(host, 'Celý předmět');
  await until('first page', () => names(host) === 40);
  click(host, 'Načíst všech');
  await until('error', () => host.querySelector('.pl-error'));
  click(host, 'Zkusit znovu');
  await until('all', () => names(host) === 84);
  return { calls };
}

/**
 * The schedule detail swaps its event in place ("Co tě v předmětu čeká"): the term's list must start closed
 * for the new term instead of keeping the previous term's open list (src/features/schedule/Detail.tsx).
 */
export async function termListResetsOnSwap() {
  const { TermClassmates } = await import('../../src/features/schedule/Detail');
  const host = document.createElement('div');
  document.body.replaceChildren(host);
  // No IS here: every page load fails, which still leaves the opened list open with its error.
  const realFetch = window.fetch;
  window.fetch = () => Promise.reject(new TypeError('offline'));
  try {
    const a = 'https://is.mendelu.cz/auth/student/terminy_info.pl?termin=1;spoluzaci=1';
    const b = 'https://is.mendelu.cz/auth/student/terminy_info.pl?termin=2;spoluzaci=1';
    render(<TermClassmates href={a} others={3} />, host);
    click(host, 'Kdo jde na tento termín');
    await until('A opened', () => host.querySelector('.pl-toggle')?.getAttribute('aria-expanded') === 'true');
    const openA = !!host.querySelector('.pl-body');
    render(<TermClassmates href={b} others={5} />, host);
    await new Promise((r) => setTimeout(r, 50));
    return { openA, expandedB: host.querySelector('.pl-toggle')?.getAttribute('aria-expanded'), bodyB: !!host.querySelector('.pl-body') };
  } finally {
    window.fetch = realFetch;
  }
}

/** The Spolužáci tab's list: no fold, the first page loads at once, each person with their initials. */
export async function inlineLoadsAtOnce() {
  const host = document.createElement('div');
  document.body.replaceChildren(host);
  const { calls, load } = fakeList();
  render(<PeopleList title="Cvičení" inline load={load} />, host);
  await until('first page', () => names(host) === 40);
  return {
    calls,
    toggle: !!host.querySelector('.pl-toggle'),
    region: host.querySelector('.pl')?.getAttribute('aria-label'),
    avatar: host.querySelector('.pl-list li .pl-ava')?.textContent,
    search: !!host.querySelector('.pl-search'),
  };
}
