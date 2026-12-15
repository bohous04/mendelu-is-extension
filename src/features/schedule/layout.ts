import type { CalEvent } from './model';

/**
 * Vertical space an exam term reserves in the grid. IS gives only the start time, so this is a
 * drawing size, never shown as an end time.
 */
export const EXAM_SLOT_MIN = 60;

export const layoutEnd = (e: CalEvent) => (e.kind === 'exam' ? e.start + EXAM_SLOT_MIN : e.end);

export type Placed = { ev: CalEvent; col: number; cols: number };

/** Side-by-side lanes for overlapping events: each overlap cluster is split evenly. */
export function layoutDay(events: CalEvent[]): Placed[] {
  const sorted = [...events].sort((a, b) => a.start - b.start || layoutEnd(b) - layoutEnd(a));
  const out: Placed[] = [];
  let cluster: Placed[] = [];
  let colEnds: number[] = [];
  let clusterEnd = -1;
  const flush = () => {
    for (const p of cluster) p.cols = colEnds.length;
    out.push(...cluster);
    cluster = [];
    colEnds = [];
  };
  for (const ev of sorted) {
    if (ev.start >= clusterEnd) flush();
    let col = colEnds.findIndex((end) => end <= ev.start);
    if (col < 0) col = colEnds.length;
    colEnds[col] = layoutEnd(ev);
    cluster.push({ ev, col, cols: 0 });
    clusterEnd = Math.max(clusterEnd, layoutEnd(ev));
  }
  flush();
  return out;
}

/** Most lanes any overlap cluster of the day needs (0 for a free day). */
export const laneCount = (placed: Placed[]) => placed.reduce((n, p) => Math.max(n, p.cols), 0);

/**
 * Relative column width of a day: days with side-by-side events get wider so names fit,
 * free days narrower. Equal widths would leave each lane of a busy day too narrow to read.
 */
export const dayWeight = (lanes: number) => (lanes === 0 ? 0.7 : lanes === 1 ? 1 : Math.min(1 + 0.7 * (lanes - 1), 2.4));

/**
 * Minutes from an event's start to the next event drawn below it in the same horizontal band
 * (or to `dayEnd`). An exam card grows to fit its text, but never into the card underneath.
 */
export function roomBelow(placed: Placed[], p: Placed, dayEnd: number): number {
  const band = (q: Placed) => [q.col / q.cols, (q.col + 1) / q.cols];
  const [l, r] = band(p);
  let limit = dayEnd;
  for (const q of placed) {
    if (q === p || q.ev.start <= p.ev.start) continue;
    const [ql, qr] = band(q);
    if (ql < r && qr > l) limit = Math.min(limit, q.ev.start);
  }
  return limit - p.ev.start;
}

/** Text room an exam card may need below its start, for the visible range only (never shown as an end). */
export const EXAM_TEXT_MIN = 90;

/**
 * Hours that cover every event, at least `minSpan` hours, so no empty rows are drawn. The end may
 * be a half hour (e.g. 19.5) when only a late exam card needs the extra room for its text.
 */
export function visibleHours(events: CalEvent[], minSpan = 6): { from: number; to: number } {
  if (!events.length) return { from: 8, to: 8 + minSpan };
  let from = Math.floor(Math.min(...events.map((e) => e.start)) / 60);
  const lessonEnd = Math.ceil(Math.max(...events.map(layoutEnd)) / 60);
  const examEnd = Math.ceil(Math.max(...events.map((e) => (e.kind === 'exam' ? e.start + EXAM_TEXT_MIN : 0))) / 30) / 2;
  let to = Math.max(lessonEnd, examEnd);
  while (to - from < minSpan) {
    if (from > 7) from--;
    if (to - from < minSpan) to++;
  }
  return { from, to };
}
