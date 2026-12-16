// Scenarios for fetchFolder, run in Chromium against a stubbed fetch serving synthetic slozka.pl pages.
import { fetchFolder } from '../../src/lib/folder';

type Row = { name: string; download?: number };

function page(pages: number, total: number | undefined, rows: Row[]): string {
  const links = Array.from({ length: pages }, (_, on) => `<li><a href="slozka.pl?id=1;typ=mod;on=${on};lang=cz">${on + 1}</a></li>`).join('');
  const body = rows
    .map(
      (r) =>
        `<tr><td>${r.name}</td><td></td><td>A. Autor</td><td>01.10.2030</td><td>01.10.2030</td><td>${
          r.download ? `<a href="/auth/dok_server/slozka.pl?download=${r.download};id=1;z=1;lang=cz"><span data-mime="pdf"></span></a>` : ''
        }</td></tr>`,
    )
    .join('');
  return `<html><body>${total === undefined ? '' : `<span>Následující tabulka zobrazuje dokumenty (1 - 10 z&nbsp;${total}).</span>`}
<ul class="paginator">${links}</ul>
<table><tr><th>Název</th><th>Komentář</th><th>Vložil</th><th>Datum dokumentu</th><th>Modifikace</th><th>Přílohy</th></tr>${body}</table></body></html>`;
}

/** Serves `pages(on)` for slozka.pl?…;on=<on> and records the requested page numbers. */
function serve(pages: (on: number) => string): number[] {
  const asked: number[] = [];
  globalThis.fetch = (async (url: string) => {
    const on = Number(/;on=(\d+)/.exec(url)?.[1]);
    asked.push(on);
    return new Response(pages(on), { status: 200, headers: { 'content-type': 'text/html' } });
  }) as typeof fetch;
  return asked;
}

const rows = (on: number) => Array.from({ length: 10 }, (_, i) => ({ name: `Soubor ${on * 10 + i}`, download: on * 10 + i + 1 }));

/** IS has 9 pages; only MAX_PAGES are fetched and the folder says it was cut. */
export async function capped() {
  const asked = serve((on) => page(9, undefined, rows(on)));
  const f = await fetchFolder('/auth/dok_server/slozka.pl?id=1', new AbortController().signal);
  return { asked: asked.sort((a, b) => a - b), files: f.files.length, capped: f.capped, total: f.total };
}

export async function notCapped() {
  serve((on) => page(2, 12, on === 0 ? rows(0) : rows(1).slice(0, 2)));
  const f = await fetchFolder('/auth/dok_server/slozka.pl?id=1', new AbortController().signal);
  return { files: f.files.length, capped: f.capped, total: f.total };
}

/** A file uploaded between page fetches shifts the pages: the same file shows up twice; records without a file stay. */
export async function dedupe() {
  serve((on) =>
    page(2, 4, on === 0 ? [{ name: 'A', download: 1 }, { name: 'Záznam' }, { name: 'B', download: 2 }] : [{ name: 'B', download: 2 }, { name: 'Záznam' }, { name: 'C', download: 3 }]),
  );
  const f = await fetchFolder('/auth/dok_server/slozka.pl?id=1', new AbortController().signal);
  return f.files.map((x) => x.name);
}
