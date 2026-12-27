// The search sheet of classic IS pages (src/app/search-sheet.tsx) on a page of its own, opened and closed the way
// content/search.ts does it. Offline: the storage is a Map and every fetch is recorded and refused.
import { mountSheet } from '../../src/app/search-sheet';
import { SEARCH_HASH, watchSearch } from '../../src/app/search-nav';
import { pagesKey, type PageIndex } from '../../src/lib/ispages';
import { UID_KEY } from '../../src/lib/personal';
import { setThemePref, type ThemePref } from '../../src/lib/theme';

const UID = '900001';
const fetched: string[] = [];

async function until<T>(what: string, check: () => T | null | undefined | false, ms = 4000): Promise<T> {
  const end = Date.now() + ms;
  for (;;) {
    const v = check();
    if (v) return v;
    if (Date.now() > end) throw new Error(`timeout: ${what}`);
    await new Promise((r) => setTimeout(r, 10));
  }
}

const hosts = () => document.querySelectorAll<HTMLElement>('#isplus-search');
const shadow = () => hosts()[0].shadowRoot!;
const root = () => shadow().querySelector<HTMLElement>('.root')!;
const dialog = () => shadow().querySelector('dialog');
const input = () => shadow().querySelector<HTMLInputElement>('input[type=search]')!;

/** A classic IS page: the student in its header, a button of its own, and CSS that would wreck the sheet if it got in. */
export async function mount() {
  const index: PageIndex = {
    pages: [
      { title: 'Portál studenta', path: ['Moje studium'], url: 'https://is.mendelu.cz/auth/student/moje_studium.pl' },
      { title: 'Rozvrhy', path: ['Moje studium'], url: 'https://is.mendelu.cz/auth/katalog/rozvrhy_view.pl' },
    ],
    fetchedAt: Date.now(),
  };
  const store = new Map<string, unknown>([[UID_KEY, UID], [pagesKey(UID), index]]);
  (globalThis as any).chrome = {
    runtime: { sendMessage: async () => ({ ok: true, hash: null }) },
    storage: {
      local: {
        get: async (keys: string | string[] | null) =>
          Object.fromEntries((keys === null ? [...store.keys()] : [keys].flat()).filter((k) => store.has(k)).map((k) => [k, store.get(k)])),
        set: async (items: Record<string, unknown>) => Object.entries(items).forEach(([k, v]) => store.set(k, v)),
        remove: async (keys: string | string[]) => [keys].flat().forEach((k) => store.delete(k)),
      },
      onChanged: { addListener: () => undefined, removeListener: () => undefined },
    },
  };
  window.fetch = async (url) => {
    fetched.push(String(url));
    throw new TypeError('offline');
  };
  document.head.innerHTML = '<style>dialog,.root{display:none!important} button{font-size:77px!important}</style>';
  document.body.innerHTML = `<div class="user-info"><a href="/auth/lide/clovek.pl?id=${UID}">Test</a></div><button class="btn">IS</button>`;
  const isButton = () => {
    const s = getComputedStyle(document.querySelector('body > .btn')!);
    return [s.borderRadius, s.backgroundColor, s.padding, s.fontSize];
  };
  const before = isButton();
  const sheet = mountSheet();
  watchSearch((open) => (open ? sheet.show() : sheet.hide()));
  return {
    hosts: hosts().length,
    parent: hosts()[0].parentElement!.tagName,
    dialog: !!dialog(),
    isButtonBefore: before,
    isButtonAfter: isButton(),
    rootMinHeight: getComputedStyle(root()).minHeight,
    rootBackground: getComputedStyle(root()).backgroundColor,
  };
}

/** Opens like the header button does: a link to #hledat. */
export async function open() {
  location.hash = SEARCH_HASH;
  const d = await until('the sheet opens', dialog);
  await until('the pages of the IS menu', () => shadow().querySelector('.ps-row'));
  return {
    hosts: hosts().length,
    dialogs: shadow().querySelectorAll('dialog').length,
    modal: d.matches(':modal'),
    display: getComputedStyle(d).display,
    closeFontSize: getComputedStyle(shadow().querySelector('.ps-close')!).fontSize,
    focused: shadow().activeElement === input(),
    query: input().value,
    rows: [...shadow().querySelectorAll('.ps-row')].map((a) => a.getAttribute('href')),
  };
}

export async function type(query: string) {
  input().value = query;
  input().dispatchEvent(new Event('input', { bubbles: true }));
  await until('the results', () => shadow().querySelector('.ps-section')?.textContent === 'Stránky IS');
  return [...shadow().querySelectorAll('.ps-row .ps-name')].map((n) => n.firstChild!.textContent);
}

export const clickClose = () => shadow().querySelector<HTMLButtonElement>('.ps-close')!.click();

export async function closed() {
  await until('the sheet closes', () => !dialog());
  return { hash: location.hash, hosts: hosts().length, left: root().childElementCount, fetched };
}

/** The sheet's scheme and the text colour it gives, after the Vzhled setting changes to `pref`. */
export function scheme(pref: ThemePref) {
  setThemePref(pref);
  return { theme: root().dataset.theme, text: getComputedStyle(root()).getPropertyValue('--text').trim() };
}
