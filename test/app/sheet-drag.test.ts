// Touch gestures: the sheet's release rule in Node, and real touch drags in Chromium on the Rozvrh detail
// (phone), a scrolled sheet, the IS notice card and a week-swiped timetable. Skipped when Chromium cannot start.
import * as esbuild from 'esbuild';
import { chromium, type Browser, type CDPSession, type Page } from 'playwright';
import { afterAll, describe, expect, it } from 'vitest';
import { closesOnRelease } from '../../src/app/sheet-drag';

describe('closesOnRelease', () => {
  it('closes past a quarter of the sheet, capped at 160 px', () => {
    expect(closesOnRelease(99, 0, 400)).toBe(false);
    expect(closesOnRelease(100, 0, 400)).toBe(true);
    expect(closesOnRelease(159, 0, 1000)).toBe(false);
    expect(closesOnRelease(160, 0, 1000)).toBe(true);
  });

  it('closes on a downward flick past the slop, never upwards', () => {
    expect(closesOnRelease(20, 0.6, 800)).toBe(true);
    expect(closesOnRelease(6, 2, 800)).toBe(false);
    expect(closesOnRelease(-200, 3, 800)).toBe(false);
    expect(closesOnRelease(0, 0, 800)).toBe(false);
  });
});

async function launch(): Promise<Browser | string> {
  try {
    return await chromium.launch({ channel: 'chromium', headless: true });
  } catch (e) {
    return `Chromium unavailable: ${(e as Error).message.split('\n')[0]}`;
  }
}
const browser = await launch();
afterAll(() => (typeof browser === 'string' ? undefined : browser.close()));

const bundle = async () =>
  (
    await esbuild.build({
      entryPoints: ['test/app/sheet-harness.tsx'],
      bundle: true,
      write: false,
      format: 'iife',
      globalName: 'T',
      target: 'chrome120',
      jsx: 'automatic',
      jsxImportSource: 'preact',
      loader: { '.css': 'text' },
    })
  ).outputFiles[0].text;

async function open(phone: boolean): Promise<{ page: Page; cdp: CDPSession }> {
  const ctx = await (browser as Browser).newContext(
    phone ? { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true } : { viewport: { width: 1280, height: 800 } },
  );
  const page = await ctx.newPage();
  await page.setContent('<!doctype html><meta name="viewport" content="width=device-width"><title>t</title>');
  await page.addScriptTag({ content: await bundle() });
  return { page, cdp: await ctx.newCDPSession(page) };
}

const call = <T>(page: Page, fn: string, ...args: unknown[]) => page.evaluate(([f, a]) => (globalThis as any).T[f](...a), [fn, args] as const) as Promise<T>;

/** One finger from (x, y) down by `dy` px in `steps` moves `gap` ms apart, then lifted. */
async function swipe(cdp: CDPSession, x: number, y: number, dy: number, steps: number, gap: number) {
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
  for (let i = 1; i <= steps; i++) {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y: y + (dy * i) / steps }] });
    if (gap) await new Promise((r) => setTimeout(r, gap));
  }
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await new Promise((r) => setTimeout(r, 400));
}

/** One finger from `from` to `to` in `steps` moves `gap` ms apart, then lifted; `after` ms to settle. */
async function drag(cdp: CDPSession, from: [number, number], to: [number, number], steps: number, gap: number, after = 400) {
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: from[0], y: from[1] }] });
  for (let i = 1; i <= steps; i++) {
    const p = { x: from[0] + ((to[0] - from[0]) * i) / steps, y: from[1] + ((to[1] - from[1]) * i) / steps };
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [p] });
    if (gap) await new Promise((r) => setTimeout(r, gap));
  }
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await new Promise((r) => setTimeout(r, after));
}

type Status = { closed: number; open: boolean; transform: string | null; scrollTop: number | null; focus: string | null };

describe.skipIf(typeof browser === 'string')('swipe to close in Chromium', () => {
  it('the page under an open sheet does not scroll, and scrolls again once it is closed', async () => {
    const { page, cdp } = await open(true);
    await page.addStyleTag({ content: 'body { min-height: 3000px }' });
    await call(page, 'mountDetail');
    const scrolled = () => page.evaluate(() => scrollY);
    // On the backdrop above the sheet, upwards: the page's own scrolling.
    await swipe(cdp, 195, 60, -50, 6, 16);
    expect(await scrolled()).toBe(0);
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => !document.documentElement.style.overflow);
    await swipe(cdp, 195, 600, -300, 8, 16);
    expect(await scrolled()).toBeGreaterThan(100);
    await page.context().close();
  });

  it('closes the Rozvrh detail on a long slow drag, like its close button: unmounted, focus back on the opener', async () => {
    const { page, cdp } = await open(true);
    const m = await call<{ media: boolean; top: number; height: number; handleShown: boolean }>(page, 'mountDetail');
    expect(m.media).toBe(true);
    expect(m.handleShown).toBe(true);
    await swipe(cdp, 195, m.top + 12, 200, 10, 40);
    expect(await call<Status>(page, 'status')).toMatchObject({ closed: 1, open: false, focus: 'opener' });
  });

  it('springs back on a short slow drag and closes on a short fast flick', async () => {
    const { page, cdp } = await open(true);
    const m = await call<{ top: number; height: number }>(page, 'mountDetail');
    await swipe(cdp, 195, m.top + 12, 40, 8, 40);
    expect(await call<Status>(page, 'status')).toMatchObject({ closed: 0, open: true, transform: '' });
    // Short of the distance rule, so only the speed can close it.
    expect(70).toBeLessThan(Math.min(m.height / 4, 160));
    await swipe(cdp, 195, m.top + 12, 70, 2, 0);
    expect(await call<Status>(page, 'status')).toMatchObject({ closed: 1, open: false });
  });

  it('scrolls content that is scrolled down instead of dragging the sheet', async () => {
    const { page, cdp } = await open(true);
    const m = await call<{ top: number }>(page, 'mountScroller', 300);
    await swipe(cdp, 195, m.top + 100, 200, 10, 30);
    const s = await call<Status>(page, 'status');
    expect(s.closed).toBe(0);
    expect(s.transform).toBe('');
    expect(s.scrollTop).toBeLessThan(300);
  });

  it('drags from the grab handle even when the content is scrolled', async () => {
    const { page, cdp } = await open(true);
    const m = await call<{ handleY: number }>(page, 'mountScroller', 4);
    await swipe(cdp, 195, m.handleY, 200, 10, 30);
    expect(await call<Status>(page, 'status')).toMatchObject({ closed: 1 });
  });

  it('follows the finger from where the drag began: no jump by the slop', async () => {
    const { page, cdp } = await open(true);
    const m = await call<{ top: number }>(page, 'mountDetail');
    const y = m.top + 12;
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 195, y }] });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: 195, y: y + 20 }] });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: 195, y: y + 50 }] });
    await new Promise((r) => setTimeout(r, 50));
    expect(await call<string>(page, 'transform')).toBe('translate3d(0px, 30px, 0px)');
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  });

  it('hides a notice swiped sideways, as its close button does, without opening it', async () => {
    const { page, cdp } = await open(true);
    const n = await call<{ text: string; x: number; y: number }>(page, 'mountNotices');
    expect(n.text).toBe('První');
    // Positive control: a plain tap on the card opens its notice.
    await drag(cdp, [200, n.y], [200, n.y], 0, 0);
    expect((await call<any>(page, 'noticeState')).opened).toEqual(['https://is.mendelu.cz/a']);
    await page.evaluate(() => ((globalThis as any).noticeState().opened.length = 0));
    // A short slow drag springs back.
    await drag(cdp, [200, n.y], [170, n.y], 6, 40);
    expect(await call<any>(page, 'noticeState')).toMatchObject({ text: 'První', transform: '', hidden: 0 });
    // A vertical move is the page's: the card stays put.
    await drag(cdp, [200, n.y], [200, n.y - 150], 6, 20);
    expect(await call<any>(page, 'noticeState')).toMatchObject({ text: 'První', hidden: 0 });
    await drag(cdp, [200, n.y], [20, n.y], 8, 30);
    expect(await call<any>(page, 'noticeState')).toMatchObject({ text: expect.stringMatching(/^Druhé/), transform: '', hidden: 1, opened: [] });
    await drag(cdp, [100, n.y], [380, n.y], 3, 0);
    expect(await call<any>(page, 'noticeState')).toMatchObject({ text: null, hidden: 2, opened: [] });
  });

  it('changes the week on a clear sideways swipe, not on a slanted one or one a wide strip scrolls', async () => {
    const { page, cdp } = await open(true);
    const m = await call<{ wideY: number; plainY: number }>(page, 'mountTimetable');
    await drag(cdp, [300, m.plainY], [100, m.plainY], 8, 30);
    expect(await call<any>(page, 'weekStatus')).toMatchObject({ steps: [1], text: 'Týden 1' });
    await drag(cdp, [100, m.plainY], [300, m.plainY], 8, 30);
    expect(await call<any>(page, 'weekStatus')).toMatchObject({ steps: [1, -1], text: 'Týden 0' });
    // 45°: the page's scroll.
    await drag(cdp, [300, m.plainY], [150, m.plainY - 150], 8, 30);
    // On the strip that can still scroll right: the strip scrolls, the week stays.
    await drag(cdp, [250, m.wideY], [50, m.wideY], 8, 30);
    const s = await call<any>(page, 'weekStatus');
    expect(s.steps).toEqual([1, -1]);
    expect(s.wideScroll).toBeGreaterThan(0);
    // A short slow drag is not a week either.
    await drag(cdp, [300, m.plainY], [250, m.plainY], 6, 40);
    expect((await call<any>(page, 'weekStatus')).steps).toEqual([1, -1]);
  });

  it('clips the page while the timetable is off to the side, and leaves nothing behind after quick swipes', async () => {
    const { page, cdp } = await open(true);
    const m = await call<{ plainY: number }>(page, 'mountTimetable');
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 300, y: m.plainY }] });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: 250, y: m.plainY }] });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: 200, y: m.plainY }] });
    await new Promise((r) => setTimeout(r, 50));
    expect(await call<any>(page, 'weekStatus')).toMatchObject({ swiping: true, clip: 'clip' });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: 100, y: m.plainY }] });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    // A second swipe while the first week is still sliding in.
    await new Promise((r) => setTimeout(r, 60));
    await drag(cdp, [300, m.plainY], [100, m.plainY], 4, 16);
    const s = await call<any>(page, 'weekStatus');
    expect(s.steps).toEqual([1, 1]);
    expect(s).toMatchObject({ text: 'Týden 2', swiping: false, clip: 'visible' });
    expect(s.style).not.toMatch(/transform|opacity|transition/);
  });

  it('ends a swipe when its finger lifts while a second finger, put down later elsewhere, stays', async () => {
    const { page, cdp } = await open(true);
    const m = await call<{ plainY: number }>(page, 'mountTimetable');
    const swiping = (x: number) => ({ x, y: m.plainY, id: 1 });
    const rest = { x: 200, y: 830, id: 2 };
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [swiping(300)] });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [swiping(270)] });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [swiping(270), rest] });
    for (const x of [220, 170, 120]) {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [swiping(x), rest] });
      await new Promise((r) => setTimeout(r, 20));
    }
    // CDP's touchEnd names the points that lift: the swiping one, the other stays down.
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [swiping(120)] });
    await new Promise((r) => setTimeout(r, 400));
    expect(await call<any>(page, 'weekStatus')).toMatchObject({ steps: [1], swiping: false });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [rest] });
    // The next swipe starts afresh.
    await drag(cdp, [100, m.plainY], [300, m.plainY], 6, 20);
    expect((await call<any>(page, 'weekStatus')).steps).toEqual([1, -1]);
  });

  it('is no week change when two fingers come down together, or when the swipe starts at the screen edge', async () => {
    const { page, cdp } = await open(true);
    const m = await call<{ plainY: number }>(page, 'mountTimetable');
    const two = (dx: number) => [
      { x: 300 + dx, y: m.plainY, id: 1 },
      { x: 300 + dx, y: m.plainY + 60, id: 2 },
    ];
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: two(0) });
    for (const dx of [-40, -100, -160, -200]) {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: two(dx) });
      await new Promise((r) => setTimeout(r, 20));
    }
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await new Promise((r) => setTimeout(r, 400));
    // From the left edge rightwards: iOS's back gesture; from the right edge leftwards: its forward one.
    await drag(cdp, [10, m.plainY], [250, m.plainY], 6, 20);
    await drag(cdp, [382, m.plainY], [150, m.plainY], 6, 20);
    expect((await call<any>(page, 'weekStatus')).steps).toEqual([]);
  });

  it('lets the tap after a sprung-back swipe through (Chromium sends no click after a swipe)', async () => {
    const { page, cdp } = await open(true);
    const m = await call<{ lessonY: number }>(page, 'mountTimetable');
    await drag(cdp, [300, m.lessonY], [230, m.lessonY], 7, 40, 150);
    expect((await call<any>(page, 'weekStatus')).steps).toEqual([]);
    await drag(cdp, [200, m.lessonY], [200, m.lessonY], 0, 0);
    expect((await call<any>(page, 'weekStatus')).taps).toBe(1);
    // The same on a touch-event host, the notice card.
    const n = await call<{ y: number }>(page, 'mountNotices');
    await drag(cdp, [250, n.y], [180, n.y], 7, 40, 150);
    await drag(cdp, [200, n.y], [200, n.y], 0, 0);
    expect(await call<any>(page, 'noticeState')).toMatchObject({ hidden: 0, opened: ['https://is.mendelu.cz/a'] });
  });

  it('leaves the desktop side panel alone: no handle', async () => {
    const { page } = await open(false);
    const m = await call<{ media: boolean; handleShown: boolean }>(page, 'mountDetail');
    expect(m).toMatchObject({ media: false, handleShown: false });
  });
});
