// Home page parsing and the root error boundary, run in Chromium (see shell.test.ts).
import { render } from 'preact';
import { Boundary } from '../../src/app/Boundary';
import { isNormalHome, parseHomeNotices } from '../../src/app/home';

export { isNormalHome };
export const notices = (doc: Document) => parseHomeNotices(doc, 'https://is.mendelu.cz/auth/');

function Broken(): null {
  throw new URIError('URI malformed');
}

/** A child that throws on its first render: the boundary reports it and renders nothing. */
export async function boundaryCatches() {
  const root = document.createElement('div');
  const errors: string[] = [];
  render(
    <Boundary onError={(e) => errors.push(String(e))}>
      <p>před</p>
      <Broken />
    </Boundary>,
    root,
  );
  await new Promise((r) => setTimeout(r, 20));
  return { errors, html: root.innerHTML };
}

/** The floating IS notice card: one at a time with a count, dismissals remembered, room kept for it, focus handed back. */
export async function noticesCard() {
  const { Notices } = await import('../../src/app/NoticeCard');
  // The test page is about:blank, which has no localStorage: an in-memory one stands in.
  const mem = new Map<string, string>();
  Object.defineProperty(window, 'localStorage', {
    configurable: true,
    value: { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v) },
  });
  const shell = document.createElement('div');
  shell.className = 'shell';
  const main = document.createElement('main');
  shell.append(main);
  document.body.append(shell);
  const frame = () => new Promise((r) => requestAnimationFrame(() => setTimeout(r, 20)));
  const ns = [
    { level: 'crit' as const, parts: [{ text: 'První', href: 'https://is.mendelu.cz/a' }], opensInIs: false },
    { level: 'warning' as const, parts: [{ text: 'Druhé' }], opensInIs: true },
  ];
  render(<Notices notices={ns} />, main);
  await frame();
  const seen = () => ({
    text: main.querySelector('.toast')?.textContent ?? null,
    toastH: shell.style.getPropertyValue('--toast-h'),
    focus: document.activeElement === main ? 'main' : document.activeElement?.tagName ?? null,
  });
  const first = seen();
  // Links stay on about:blank: the card's clicks are recorded instead of followed.
  const opened: string[] = [];
  main.addEventListener('click', (e) => {
    const a = (e.target as Element).closest('a');
    if (a) {
      e.preventDefault();
      opened.push(a.href);
    }
  }, true);
  // A tap on the card (not on its link) opens the notice's link.
  (main.querySelector('.toast-level') as HTMLElement).click();
  const next = () => (main.querySelector('.toast-next') as HTMLButtonElement).click();
  next();
  await frame();
  const paged = seen().text;
  // Paging wraps round to the first again.
  next();
  await frame();
  const wrapped = seen().text;
  (main.querySelector('.toast-close') as HTMLButtonElement).click();
  await frame();
  const second = { ...seen(), stored: JSON.parse(mem.get('isplus:notices:hidden') ?? 'null') };
  const btn = main.querySelector('.toast-close') as HTMLButtonElement;
  btn.focus();
  btn.click();
  await frame();
  const last = { ...seen(), stored: JSON.parse(mem.get('isplus:notices:hidden') ?? 'null') };
  // A fresh mount reads the remembered dismissals: nothing to show.
  render(null, main);
  render(<Notices notices={ns} />, main);
  await frame();
  const remount = seen().text;
  shell.remove();
  return { first, opened, paged, wrapped, second, last, remount };
}

/** The search links in a page header whose actions and freshness both hold a refresh control. */
export async function headerSearchLinks() {
  const { PageHeader } = await import('../../src/app/PageHeader');
  const { Freshness } = await import('../../src/app/Freshness');
  const root = document.createElement('div');
  const fresh = <Freshness loading={false} fetchedAt={Date.now()} onRefresh={() => {}} />;
  render(<PageHeader title="T" actions={fresh} freshness={fresh} />, root);
  return root.querySelectorAll('a[href="#hledat"]').length;
}
