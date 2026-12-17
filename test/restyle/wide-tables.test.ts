// Wide IS tables scroll on their own on a phone, so the text around them keeps the screen width.
import { afterAll, describe, expect, it } from 'vitest';
import { openBundle } from '../lib/browser';

const b = await openBundle('test/restyle/wide-tables-harness.ts');
afterAll(() => (typeof b === 'string' ? undefined : b.close()));

const wide = (id: string, extra = '') => `<table id="${id}" ${extra}><tr><td style="white-space:nowrap">${'širokýobsah '.repeat(12)}</td></tr></table>`;
const narrow = (id: string) => `<table id="${id}"><tr><td>a</td><td>b</td></tr></table>`;

describe.skipIf(typeof b === 'string')('wrapWideTables in Chromium', () => {
  const run = (html: string) => (b as Exclude<typeof b, string>).call<any>('run', html);

  it('wraps only the tables wider than their container, once', async () => {
    const r = await run(`<p>text</p>${wide('w')}${narrow('n')}<form>${wide('f')}</form>`);
    expect(r.tables).toEqual([
      { id: 'w', wrapped: true },
      { id: 'n', wrapped: false },
      { id: 'f', wrapped: true },
    ]);
    expect(r.wrapped).toBe(2);
    expect(r.again).toBe(0);
    expect(r.nested).toBe(0);
  });

  it('leaves a wide table inside a wrapped one alone', async () => {
    const r = await run(`<table id="outer"><tr><td>${wide('inner')}</td></tr></table>`);
    expect(r.tables).toEqual([
      { id: 'outer', wrapped: true },
      { id: 'inner', wrapped: false },
    ]);
  });

  it('leaves the tables restyle.css lays out by their parent alone', async () => {
    const r = await run(
      `<div class="portal_menu_wrapper">${wide('menu', 'class="portal_menu"')}</div><form name="post_slozka">${wide('folder')}</form><div class="zasadky-container"><div class="zasadka">${wide('notice')}</div></div>`,
    );
    expect(r.tables.every((t: { wrapped: boolean }) => !t.wrapped)).toBe(true);
  });
});
