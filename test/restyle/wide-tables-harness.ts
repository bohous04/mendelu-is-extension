// Runs wrapWideTables on a page laid out by Chromium at a phone width.
import { wrapWideTables } from '../../src/content/wide-tables';

export function run(html: string) {
  document.body.innerHTML = `<div id="stranka" style="width:320px"><main>${html}</main></div>`;
  const wrapped = wrapWideTables(document);
  const tables = [...document.querySelectorAll('table[id]')].map((t) => ({
    id: t.id,
    wrapped: t.parentElement!.classList.contains('isp-scroll'),
  }));
  // A second run wraps nothing twice.
  return { wrapped, again: wrapWideTables(document), tables, nested: document.querySelectorAll('.isp-scroll .isp-scroll').length };
}
