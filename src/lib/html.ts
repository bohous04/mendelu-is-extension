// Small helpers shared by the IS page parsers in src/lib.

/** Collapses whitespace (incl. &nbsp;) and trims. */
export const norm = (s: string | null | undefined) => (s ?? '').replace(/\s+/g, ' ').trim();

/** Numeric IS parameter from an href ('predmet', 'id', 'termin', ...); IS separates params with ';' or '&'. */
export const param = (href: string | null | undefined, name: string) => new RegExp(`[?;&]${name}=(\\d+)`).exec(href ?? '')?.[1];

/** Resolves an IS-relative href (e.g. "../dok_server/slozka.pl?id=1") to a same-origin path. */
export function isPath(href: string | null | undefined, page: string): string | null {
  if (!href) return null;
  const u = new URL(href, `https://is.mendelu.cz${page}`);
  return u.origin === 'https://is.mendelu.cz' ? u.pathname + u.search : null;
}

export type IsTable = {
  headers: string[];
  /** Rows without header cells, except one-cell message rows ("Nenalezena žádná vyhovující data."). */
  rows: HTMLTableRowElement[];
  /** Index of the first column whose header starts with `prefix`, -1 when there is none. */
  col: (prefix: string) => number;
};

/** A table whose header is its own row of <th> cells; undefined for tables without one. */
export function readTable(table: HTMLTableElement): IsTable | undefined {
  const head = [...table.rows].find((r) => r.querySelector(':scope > th'));
  if (!head) return undefined;
  const headers = [...head.cells].map((c) => norm(c.textContent));
  const rows = [...table.rows].filter((r) => !r.querySelector(':scope > th') && r.cells.length > 1);
  return { headers, rows, col: (prefix) => headers.findIndex((h) => h.startsWith(prefix)) };
}

/** Text of a cell split at <br>, each part trimmed, empty parts dropped. */
export function cellLines(cell: Element): string[] {
  const lines: string[] = [''];
  const walk = (n: Node) => {
    if (n.nodeName === 'BR') lines.push('');
    else if (n.nodeType === 3) lines[lines.length - 1] += n.textContent ?? '';
    else n.childNodes.forEach(walk);
  };
  cell.childNodes.forEach(walk);
  return lines.map(norm).filter(Boolean);
}
