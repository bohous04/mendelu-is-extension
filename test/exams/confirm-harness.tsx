// The confirm dialog in Chromium with a recording fetch stub (see confirm.test.ts): nothing reaches IS.
import { render } from 'preact';
import { ConfirmDialog, type ConfirmRequest } from '../../src/features/exams/Confirm';
import { parseTermList } from '../../src/lib/terms';

(globalThis as any).chrome = { storage: { local: { get: async () => ({}), set: async () => undefined } } };

let sent: string[] = [];
/** The pages IS answers list reads with, in turn (the check before sending, then the re-read); the last repeats. */
let lists: string[] = [];
globalThis.fetch = (async (input: RequestInfo | URL) => {
  const url = String(input);
  sent.push(url);
  const body = /_ihned=1/.test(url) ? '<html></html>' : lists.length > 1 ? lists.shift()! : lists[0];
  return new Response(body, { status: 200 });
}) as typeof fetch;

const settle = (ms = 50) => new Promise((r) => setTimeout(r, ms));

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
