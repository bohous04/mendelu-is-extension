// HTML parsers, run against synthetic IS fixtures in a real browser DOM (see browser.ts).
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startParsers, type Parsers } from './browser';
import type { TeachingWeek } from '../../src/features/schedule/model';
import tydny from './fixtures/tydny.html?raw';

let p: Parsers | undefined;
let skip: string | undefined;
beforeAll(async () => {
  const started = await startParsers();
  if (typeof started === 'string') skip = started;
  else p = started;
}, 60_000);
afterAll(() => p?.close());

const run = async <T>(fn: string, html: string, ctx: { skip: (note?: string) => void }) => {
  if (!p) ctx.skip(skip);
  return p!.run<T>(fn, html);
};

describe('parseTeachingWeeks', () => {
  it('reads week numbers and ranges, including the bold current week', async (ctx) => {
    expect(await run<TeachingWeek[]>('parseTeachingWeeks', tydny, ctx)).toEqual([
      { week: 1, from: '2026-09-21', to: '2026-09-27' },
      { week: 2, from: '2026-09-28', to: '2026-10-04' },
      { week: 13, from: '2026-12-14', to: '2026-12-20' },
    ]);
  });

  it('throws when the table has weeks it cannot read, instead of returning none', async (ctx) => {
    await expect(run('parseTeachingWeeks', tydny.replace(/(\d+)\.(\d+)\.(\d{4})/g, '$3-$2-$1'), ctx)).rejects.toThrow(/týdny/);
    // A column more in every row.
    await expect(run('parseTeachingWeeks', tydny.replace(/<\/td><\/tr>/g, '</td><td>x</td></tr>'), ctx)).rejects.toThrow(/týdny/);
  });

  it('throws when IS shows no weeks table', async (ctx) => {
    await expect(run('parseTeachingWeeks', '<p>Nebylo nalezeno žádné období, ve kterém běží výuková část.</p>', ctx)).rejects.toThrow(/týdny/);
  });
});
