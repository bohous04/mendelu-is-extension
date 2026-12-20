// The confirm dialog in Chromium with a recording fetch stub (see confirm.test.ts): nothing reaches IS.
import { render } from 'preact';
import { ConfirmDialog, type ConfirmRequest } from '../../src/features/exams/Confirm';
import { parseTermList } from '../../src/lib/terms';

const settle = (ms = 50) => new Promise((r) => setTimeout(r, ms));

(globalThis as any).chrome = { storage: { local: { get: async () => ({}), set: async () => undefined } } };

let sent: string[] = [];
/** The body of every POST. */
let posted: string[] = [];
/** What a GET of IS's swap form page answers. */
let formPage = '';
/** The pages IS answers list reads with, in turn (the check before sending, then the re-read); the last repeats. */
let lists: string[] = [];
/** How long IS takes to answer the link. */
let mutationWait = 0;
/** No answer comes to a POST (network error). */
let postLost = false;
globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = String(input);
  sent.push(url);
  const post = init?.method === 'POST';
  if (post) posted.push(String(init.body));
  if (post && postLost) throw new TypeError('Failed to fetch');
  if (/_ihned=1/.test(url) && mutationWait) await settle(mutationWait);
  const body = post || /_ihned=1/.test(url) ? '<html></html>' : /terminy_prihlaseni\.pl/.test(url) ? formPage : lists.length > 1 ? lists.shift()! : lists[0];
  return new Response(body, { status: 200 });
}) as typeof fetch;


/**
 * Opens the dialog for term `id` of `listHtml`, then presses `press` ('none', 'cancel', 'escape' or
 * 'confirm'). IS shows `nowHtml` when checked before sending and then a page that is no term list.
 */
export async function scenario(listHtml: string, id: string, press: 'none' | 'cancel' | 'escape' | 'confirm', nowHtml = listHtml) {
  sent = [];
  lists = [nowHtml, '<html></html>'];
  const list = parseTermList(new DOMParser().parseFromString(listHtml, 'text/html'));
  const term = [...list.registered, ...list.available].find((t) => t.id === id)!;
  const req: ConfirmRequest = { term, action: 'register', what: 'Předmět · Zkouška', when: 'čt 17. 12. 13:00', attempt: 'řádný', unregUntil: undefined, isHref: 'https://is.mendelu.cz/' };
  const host = document.createElement('div');
  document.body.append(host);
  const opener = document.createElement('button');
  document.body.append(opener);
  opener.focus();
  let closed = 0;
  render(<ConfirmDialog uid="123" req={req} onClose={() => closed++} refocus={() => undefined} />, host);
  await settle();
  const dlg = host.querySelector('dialog')!;
  const open = dlg.open;
  const focusedInside = dlg.contains(document.activeElement);
  const buttons = [...dlg.querySelectorAll('button')];
  if (press === 'cancel') buttons.find((b) => b.textContent === 'Zrušit')!.click();
  if (press === 'escape') dlg.dispatchEvent(new Event('cancel', { cancelable: true }));
  if (press === 'confirm') buttons.find((b) => b.classList.contains('btn-primary'))!.click();
  await settle(150);
  const result = { open, focusedInside, closed, sent: [...sent], text: dlg.textContent };
  render(null, host); // Preact runs the effect cleanup (focus return) after this tick.
  await settle();
  const refocused = document.activeElement === opener;
  host.remove();
  opener.remove();
  return { ...result, refocused };
}

let busyHost: HTMLElement | undefined;
let busyClosed = 0;

/** Confirms term `id` while IS takes long to answer the link; the test then presses keys and reads busyState. */
export async function confirmSlow(listHtml: string, id: string) {
  sent = [];
  lists = [listHtml, listHtml];
  mutationWait = 1500;
  busyClosed = 0;
  const list = parseTermList(new DOMParser().parseFromString(listHtml, 'text/html'));
  const term = list.available.find((t) => t.id === id)!;
  const req: ConfirmRequest = { term, action: 'register', what: 'Předmět · Zkouška', when: 'čt 17. 12. 13:00', attempt: undefined, unregUntil: undefined, isHref: 'https://is.mendelu.cz/' };
  busyHost = document.createElement('div');
  document.body.append(busyHost);
  render(<ConfirmDialog uid="123" req={req} onClose={() => busyClosed++} refocus={() => undefined} />, busyHost);
  await settle();
  busyHost.querySelector<HTMLButtonElement>('dialog .btn-primary')!.click();
  await settle(150);
  return { open: busyHost.querySelector('dialog')!.open, text: busyHost.textContent };
}

export async function busyState() {
  await settle(); // the close event comes in a task of its own
  const dlg = busyHost!.querySelector('dialog')!;
  return { open: dlg.open, closed: busyClosed, text: dlg.textContent };
}

export async function closeSlow() {
  await settle(1600);
  render(null, busyHost!);
  await settle();
  busyHost!.remove();
  mutationWait = 0;
}

/** "Přihlásit automaticky" for term `id`: the dialog says when and on what condition, and confirming only arms. */
export async function armScenario(listHtml: string, id: string, fails = false) {
  sent = [];
  lists = [listHtml];
  const list = parseTermList(new DOMParser().parseFromString(listHtml, 'text/html'));
  const term = [...list.available, ...list.blocked].find((t) => t.id === id)!;
  const req: ConfirmRequest = { term, action: 'arm', what: 'Předmět · Zkouška', when: 'čt 17. 12. 13:00', attempt: undefined, unregUntil: undefined, isHref: 'https://is.mendelu.cz/', opens: 'zítra 8:00' };
  const host = document.createElement('div');
  document.body.append(host);
  let closed = 0;
  let armed = 0;
  const arm = async () => {
    armed++;
    if (fails) throw new Error('Na tento předmět a druh už automatické přihlášení čeká.');
  };
  render(<ConfirmDialog uid="123" req={req} arm={arm} onClose={() => closed++} refocus={() => undefined} />, host);
  await settle();
  const dlg = host.querySelector('dialog')!;
  const asked = dlg.textContent;
  dlg.querySelector<HTMLButtonElement>('.btn-primary')!.click();
  await settle(100);
  const result = { asked, after: dlg.textContent, armed, closed, sent: [...sent] };
  render(null, host);
  await settle();
  host.remove();
  return result;
}

/**
 * "Přehlásit" from the held term `heldId` to term `id`: what the dialog asks, then `press`. IS shows
 * `formHtml` on its swap page and `afterHtml` when the list is read again; `lost`: the POST gets no answer.
 */
export async function swapScenario(listHtml: string, id: string, heldId: string, formHtml: string, press: 'cancel' | 'confirm', afterHtml: string, lost = false) {
  sent = [];
  posted = [];
  postLost = lost;
  lists = [listHtml, afterHtml];
  formPage = formHtml;
  const list = parseTermList(new DOMParser().parseFromString(listHtml, 'text/html'));
  const term = list.available.find((t) => t.id === id)!;
  const held = list.registered.find((t) => t.id === heldId)!;
  const req: ConfirmRequest = {
    term,
    action: 'swap',
    what: 'Předmět · Zkouška',
    when: 'út 17. 12. 9:00',
    attempt: undefined,
    unregUntil: 'po 16. 12. 23:00',
    isHref: 'https://is.mendelu.cz/',
    from: { term: held, when: 'ne 5. 1. 9:30' },
  };
  const host = document.createElement('div');
  document.body.append(host);
  let closed = 0;
  render(<ConfirmDialog uid="123" req={req} onClose={() => closed++} refocus={() => undefined} />, host);
  await settle();
  const dlg = host.querySelector('dialog')!;
  const asked = dlg.textContent;
  const buttons = [...dlg.querySelectorAll('button')];
  buttons.find((b) => (press === 'cancel' ? b.textContent === 'Zrušit' : b.classList.contains('btn-primary')))!.click();
  await settle(150);
  const result = { asked, after: dlg.textContent, closed, sent: [...sent], posted: [...posted] };
  render(null, host);
  await settle();
  host.remove();
  return result;
}
