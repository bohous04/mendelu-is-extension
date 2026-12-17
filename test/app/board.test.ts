// The new posts of the IS notice board (vývěska), against synthetic pages.
import { afterAll, describe, expect, it } from 'vitest';
import { openBundle } from '../lib/browser';
import newPosts from './fixtures/vyveska-nove.html?raw';
import noPosts from './fixtures/vyveska-prazdna.html?raw';
import type { Board } from '../../src/app/board';

const b = await openBundle('src/app/board.ts');
afterAll(() => (typeof b === 'string' ? undefined : b.close()));

describe.skipIf(typeof b === 'string')('parseNewPosts in Chromium', () => {
  const parse = (html: string) => (b as Exclude<typeof b, string>).parse<Board>('parseNewPosts', html);

  it('reads each new post with its importance, place on the board, author, date and IS link', async () => {
    const r = await parse(newPosts);
    expect(r).toEqual({
      total: 13,
      posts: [
        {
          id: '90003',
          title: 'Uzavření budovy Q o svátcích',
          importance: 'zasadni',
          path: ['Testovací fakulta', 'Studijní oddělení'],
          author: 'A. Testovací',
          date: '2030-12-16',
          href: 'https://is.mendelu.cz/auth/vyveska/slozka.pl?zobrazeni=1;id=44;zalozka=1;klic=90003;nove=1;lang=cz',
        },
        {
          id: '90002',
          title: 'Nabídka brigády v laboratoři',
          importance: 'normalni',
          path: ['Inzerce', 'Ostatní', 'Nabízím'],
          author: 'B. Druhý',
          date: '2030-12-15',
          href: 'https://is.mendelu.cz/auth/vyveska/slozka.pl?zobrazeni=1;id=83;zalozka=1;klic=90002;nove=1;lang=cz',
        },
        {
          id: '90001',
          title: 'Stipendia na studium v zahraničí',
          importance: 'dulezita',
          path: ['Zahraniční oddělení'],
          author: '',
          date: '2030-12-01',
          href: 'https://is.mendelu.cz/auth/vyveska/slozka.pl?zobrazeni=1;id=44;zalozka=1;klic=90001;nove=1;lang=cz',
        },
      ],
    });
  });

  it('reads a title wrapped in markup and refuses a post without one', async () => {
    const bold = newPosts.replace('Uzavření budovy Q o&nbsp;svátcích', '<b>Uzavření budovy Q o&nbsp;svátcích</b>');
    expect(bold).not.toBe(newPosts);
    expect(((await parse(bold)) as Board).posts[0].title).toBe('Uzavření budovy Q o svátcích');
    const none = newPosts.replace('Uzavření budovy Q o&nbsp;svátcích', '');
    expect(await parse(none)).toMatchObject({ error: expect.stringMatching(/bez názvu/) });
  });

  it('keeps an importance level it does not know by name', async () => {
    const odd = newPosts.replace('informace-zasadni', 'informace-mimoradna');
    expect(odd).not.toBe(newPosts);
    expect(((await parse(odd)) as Board).posts[0].importance).toBe('mimoradna');
  });

  it('refuses a post link that leaves the notice board', async () => {
    const away = newPosts.replace('slozka.pl?zobrazeni=1;id=44;zalozka=1;klic=90003', '//evil.example/x?klic=90003');
    expect(away).not.toBe(newPosts);
    expect(await parse(away)).toMatchObject({ error: expect.stringMatching(/mimo vývěsku/) });
  });

  it('reads an empty board as no posts', async () => {
    expect(await parse(noPosts)).toEqual({ total: 0, posts: [] });
  });

  it('refuses a page it does not recognise instead of showing an empty board', async () => {
    const r = await parse('<html><body><p>Přihlášení</p></body></html>');
    expect(r).toMatchObject({ error: expect.stringMatching(/Vývěska/) });
    const noTable = newPosts.replace(/<table[\s\S]*<\/table>/, '');
    expect(await parse(noTable)).toMatchObject({ error: expect.stringMatching(/Vývěska/) });
  });
});
