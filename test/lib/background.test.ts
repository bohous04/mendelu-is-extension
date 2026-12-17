// Background IS requests (the prefetch) never compete with the visible tab's: they wait while any
// foreground request runs, and at most two run at once.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { fetchIsText, markBackground, promoteToForeground, runningIsRequests } from '../../src/lib/is';

const tick = () => new Promise((r) => setTimeout(r, 0));

// Answers every request a test left unanswered, so the module's running counts start at zero for the
// next test even when one fails halfway.
const leftover = new Set<() => void>();

/** fetch stubbed with responses that wait until answered, recording the order of requests. */
function stubFetch() {
  const order: string[] = [];
  const pending: Record<string, () => void> = {};
  vi.stubGlobal('fetch', (url: string) => {
    const name = new URL(url).searchParams.get('n')!;
    order.push(name);
    return new Promise((resolve) => {
      const answer = () => {
        leftover.delete(answer);
        resolve(new Response('ok', { status: 200 }));
      };
      pending[name] = answer;
      leftover.add(answer);
    });
  });
  return { order, answer: (n: string) => pending[n]() };
}

const path = (n: string) => `/auth/student/studium.pl?n=${n}`;
const bg = () => {
  const c = new AbortController();
  markBackground(c.signal);
  return c;
};

afterEach(async () => {
  for (let i = 0; i < 20 && (leftover.size || runningIsRequests().foreground || runningIsRequests().background); i++) {
    [...leftover].forEach((answer) => answer());
    await tick();
  }
  vi.unstubAllGlobals();
  expect(runningIsRequests()).toEqual({ foreground: 0, background: 0 });
});

describe('background IS requests', () => {
  it('wait while a foreground request runs, then go at most two at a time', async () => {
    const { order, answer } = stubFetch();
    const fg = fetchIsText(path('fg'));
    const b = bg();
    const bgs = ['b1', 'b2', 'b3'].map((n) => fetchIsText(path(n), b.signal));
    await tick();
    expect(order).toEqual(['fg']);
    answer('fg');
    await fg;
    await tick();
    expect(order).toEqual(['fg', 'b1', 'b2']);
    expect(runningIsRequests()).toEqual({ foreground: 0, background: 2 });
    answer('b1');
    await tick();
    await tick();
    expect(order).toEqual(['fg', 'b1', 'b2', 'b3']);
    answer('b2');
    answer('b3');
    await Promise.all(bgs);
    expect(runningIsRequests()).toEqual({ foreground: 0, background: 0 });
  });

  it('a foreground request never waits for background ones', async () => {
    const { order, answer } = stubFetch();
    const b = bg();
    const bgs = ['b1', 'b2'].map((n) => fetchIsText(path(n), b.signal));
    await tick();
    const fg = fetchIsText(path('fg'));
    await tick();
    expect(order).toEqual(['b1', 'b2', 'fg']);
    ['b1', 'b2', 'fg'].forEach(answer);
    await Promise.all([...bgs, fg]);
  });

  it('a load the visible tab joins stops yielding', async () => {
    const { order, answer } = stubFetch();
    const fg = fetchIsText(path('fg'));
    const b = bg();
    const waiting = fetchIsText(path('b1'), b.signal);
    await tick();
    expect(order).toEqual(['fg']);
    promoteToForeground(b.signal);
    await tick();
    expect(order).toEqual(['fg', 'b1']);
    answer('fg');
    answer('b1');
    await Promise.all([fg, waiting]);
  });

  it('a waiting background request that is aborted never reaches IS', async () => {
    const { order, answer } = stubFetch();
    const fg = fetchIsText(path('fg'));
    const b = bg();
    const waiting = fetchIsText(path('b1'), b.signal);
    await tick();
    b.abort();
    await expect(waiting).rejects.toThrow();
    answer('fg');
    await fg;
    await tick();
    expect(order).toEqual(['fg']);
  });
});
