// The new posts of the IS notice board (vývěska) as IS lists them on /auth/vyveska/nove_prispevky.pl:
// the newest page of posts the student has not seen. Reading this page changes nothing in IS; a post
// stops being new only when the student opens it in IS.

export const NEW_POSTS_PAGE = '/auth/vyveska/nove_prispevky.pl?zalozka=2;lang=cz';
const PAGE_URL = `https://is.mendelu.cz${NEW_POSTS_PAGE}`;

/** zasadni > dulezita > normalni, as IS's icons say (another level IS adds is kept by name); null: the row has no icon. */
export type Importance = 'zasadni' | 'dulezita' | 'normalni' | (string & {});

export type Post = { id: string; title: string; importance: Importance | null; path: string[]; author: string; date: string; href: string };
/** total: every new post; posts: the first page of them (IS shows ten), newest first. */
export type Board = { total: number; posts: Post[] };

const norm = (s: string | null | undefined) => (s ?? '').replace(/\s+/g, ' ').trim();

const unknown = (why: string) => new Error(`Vývěska: ${why}`);

export function parseNewPosts(doc: Document): Board {
  const tab = [...doc.querySelectorAll('a[href*="nove_prispevky.pl"]')].map((a) => norm(a.textContent).match(/^Nové příspěvky \((\d+)\)$/)).find(Boolean);
  if (!tab) throw unknown('stránka nových příspěvků nerozpoznána');
  const total = Number(tab[1]);
  const table = [...doc.querySelectorAll('table')].find((t) => {
    const heads = [...(t.tHead?.rows[0]?.cells ?? [])].map((c) => norm(c.textContent));
    return heads.includes('Příspěvky') && heads.includes('Vloženo');
  });
  if (!table) {
    if (total === 0) return { total, posts: [] };
    throw unknown(`IS hlásí ${total} nových příspěvků, ale jejich tabulka chybí`);
  }
  const heads = [...table.tHead!.rows[0].cells].map((c) => norm(c.textContent));
  const col = (name: string) => heads.indexOf(name);
  const posts = [...table.tBodies].flatMap((body) =>
    [...body.rows].map((tr): Post => {
      const cell = (name: string) => tr.cells[col(name)];
      const text = cell('Příspěvky');
      const link = cell('Zobrazit')?.querySelector('a[href]');
      const id = link?.getAttribute('href')?.match(/[?;]klic=(\d+)/)?.[1];
      if (!text || !link || !id) throw unknown('řádek příspěvku nerozpoznán');
      const date = norm(cell('Vloženo')?.textContent).match(/^(\d{2})\.(\d{2})\.(\d{4})$/);
      if (!date) throw unknown(`datum „${norm(cell('Vloženo')?.textContent)}“ nerozpoznáno`);
      const icon = cell('Důležitost')?.querySelector('[data-sysid^="informace-"]');
      const url = new URL(link.getAttribute('href')!, PAGE_URL);
      return {
        id,
        // The title is the cell's text before its <br>; the links after it are the board folders.
        title: norm([...text.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent).join(' ')),
        importance: icon ? icon.getAttribute('data-sysid')!.slice('informace-'.length) : null,
        path: [...text.querySelectorAll('a')].map((a) => norm(a.textContent)).filter(Boolean),
        author: norm(cell('Vložil')?.textContent),
        date: `${date[3]}-${date[2]}-${date[1]}`,
        href: url.pathname + url.search,
      };
    }),
  );
  return { total, posts };
}
