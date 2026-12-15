import type { CalEvent } from './model';

/**
 * Vertical space an exam term takes in the grid. IS gives only the start time, so this is a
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

/** Whole hours that cover every event, at least `minSpan` hours, so no empty rows are drawn. */
export function visibleHours(events: CalEvent[], minSpan = 6): { from: number; to: number } {
  if (!events.length) return { from: 8, to: 8 + minSpan };
  let from = Math.floor(Math.min(...events.map((e) => e.start)) / 60);
  let to = Math.ceil(Math.max(...events.map(layoutEnd)) / 60);
  while (to - from < minSpan) {
    if (from > 7) from--;
    if (to - from < minSpan) to++;
  }
  return { from, to };
}
