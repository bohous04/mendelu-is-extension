import { expect, it } from 'vitest';
import { byImportance, type Post } from '../../src/app/board';

it('puts essential posts first, then important ones, and keeps the rest newest first', () => {
  const post = (id: string, importance: Post['importance']): Post => ({ id, title: id, importance, path: [], author: '', date: '', href: '' });
  const posts = [post('a', 'normalni'), post('b', 'dulezita'), post('c', null), post('d', 'zasadni'), post('e', 'dulezita')];
  expect(byImportance(posts).map((p) => p.id)).toEqual(['d', 'b', 'e', 'a', 'c']);
});
