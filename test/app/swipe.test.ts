// The decisions behind every swipe (swipe.ts): when a move becomes a gesture and along which axis, how fast
// the finger was going when it let go, whether that commits, and the curve that finishes the movement.
import { describe, expect, it } from 'vitest';
import { commits, lockAxis, releaseVelocity, settleCurve } from '../../src/app/swipe';

describe('lockAxis', () => {
  it('waits while the finger is within the slop, so a wobbly tap stays a tap', () => {
    expect(lockAxis(0, 0)).toBeUndefined();
    expect(lockAxis(7, -7)).toBeUndefined();
    expect(lockAxis(8, 0)).toBe('x');
    expect(lockAxis(0, -8)).toBe('y');
  });

  it('locks to the dominant axis; a tie is the page scrolling', () => {
    expect(lockAxis(20, 10)).toBe('x');
    expect(lockAxis(-20, 10)).toBe('x');
    expect(lockAxis(10, 20)).toBe('y');
    expect(lockAxis(15, 15)).toBe('y');
  });

  it('with a ratio, only a clearly sideways move is x and a slanted one is nobody’s', () => {
    expect(lockAxis(30, 14, 2)).toBe('x');
    expect(lockAxis(30, 15, 2)).toBe('none');
    expect(lockAxis(20, 30, 2)).toBe('none');
    expect(lockAxis(10, 30, 2)).toBe('y');
  });
});

describe('releaseVelocity', () => {
  it('measures the last 100 ms of movement before the release', () => {
    const samples = [
      { t: 0, x: 0, y: 0 },
      { t: 200, x: 0, y: 10 },
      { t: 250, x: 20, y: 30 },
      { t: 300, x: 40, y: 80 },
    ];
    // Only the samples at 250 and 300 are within 100 ms of 320.
    expect(releaseVelocity(samples, 320)).toEqual({ vx: 0.4, vy: 1 });
  });

  it('is zero for a finger that stopped before letting go, or a single sample', () => {
    expect(releaseVelocity([{ t: 0, x: 0, y: 0 }, { t: 10, x: 50, y: 50 }], 300)).toEqual({ vx: 0, vy: 0 });
    expect(releaseVelocity([{ t: 290, x: 50, y: 50 }], 300)).toEqual({ vx: 0, vy: 0 });
  });

  it('keeps the sign: up and left are negative', () => {
    expect(releaseVelocity([{ t: 0, x: 0, y: 0 }, { t: 50, x: -25, y: -50 }], 60)).toEqual({ vx: -0.5, vy: -1 });
  });
});

describe('commits', () => {
  it('commits past a quarter of the size, at most the cap', () => {
    expect(commits(89, 0, 360, 96)).toBe(false);
    expect(commits(90, 0, 360, 96)).toBe(true);
    expect(commits(95, 0, 1200, 96)).toBe(false);
    expect(commits(96, 0, 1200, 96)).toBe(true);
  });

  it('commits a flick that has travelled past its minimum, never backwards', () => {
    expect(commits(20, 0.6, 800, 160)).toBe(true);
    expect(commits(20, 0.49, 800, 160)).toBe(false);
    expect(commits(20, 2, 800, 96, 32)).toBe(false);
    expect(commits(33, 2, 800, 96, 32)).toBe(true);
    expect(commits(-200, 3, 800, 160)).toBe(false);
    expect(commits(0, 3, 800, 160)).toBe(false);
  });
});

describe('settleCurve', () => {
  const parse = (easing: string) => easing.match(/[\d.]+/g)!.map(Number);

  it('starts at the finger’s speed: the curve’s initial slope times distance over time', () => {
    // 200 px left at 1 px/ms: 2.5 × 200 / 1 = 500 ms, clamped to 260; slope 1 × 260 / 200 = 1.3, raised to 2.
    const slow = settleCurve(200, 1);
    expect(slow.ms).toBe(260);
    // 100 px left at 2 px/ms: 125 ms, raised to 160; slope 2 × 160 / 100 = 3.2.
    const fast = settleCurve(100, 2);
    expect(fast.ms).toBe(160);
    const [x1, y1] = parse(fast.easing);
    expect(y1 / x1).toBeCloseTo(3.2, 1);
  });

  it('never overshoots: control points stay within 0..1', () => {
    for (const [d, v] of [[10, 5], [300, 0], [50, -2], [400, 0.3], [1, 10]]) {
      const [x1, y1, x2, y2] = parse(settleCurve(d, v).easing);
      for (const p of [x1, y1, x2, y2]) expect(p).toBeGreaterThanOrEqual(0);
      for (const p of [x1, y1, x2, y2]) expect(p).toBeLessThanOrEqual(1);
    }
  });

  it('eases out gently when the finger had stopped or was moving away', () => {
    expect(settleCurve(80, 0)).toEqual({ ms: 260, easing: 'cubic-bezier(0.333, 0.667, 0.3, 1)' });
    expect(settleCurve(80, -1)).toEqual(settleCurve(80, 0));
  });
});
