// A* over an implicit graph of integer node ids: the caller supplies the edges of a node on demand, so a
// building's floor grids are never turned into an explicit edge list.

/** Calls `edge` once per edge leaving `node`; cost must be >= 0. */
export type Edges = (node: number, edge: (to: number, cost: number) => void) => void;

export type Found = { path: number[]; cost: number };

/** Binary min-heap of node ids keyed by a number; stale entries are skipped by the caller. */
class Heap {
  private ids: number[] = [];
  private keys: number[] = [];
  get size() {
    return this.ids.length;
  }
  push(id: number, key: number) {
    const { ids, keys } = this;
    let i = ids.length;
    ids.push(id);
    keys.push(key);
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (keys[p] <= key) break;
      ids[i] = ids[p];
      keys[i] = keys[p];
      i = p;
    }
    ids[i] = id;
    keys[i] = key;
  }
  pop(): [number, number] {
    const { ids, keys } = this;
    const top: [number, number] = [ids[0], keys[0]];
    const id = ids.pop()!;
    const key = keys.pop()!;
    if (ids.length) {
      let i = 0;
      for (;;) {
        const l = 2 * i + 1;
        if (l >= ids.length) break;
        const r = l + 1;
        const c = r < ids.length && keys[r] < keys[l] ? r : l;
        if (keys[c] >= key) break;
        ids[i] = ids[c];
        keys[i] = keys[c];
        i = c;
      }
      ids[i] = id;
      keys[i] = key;
    }
    return top;
  }
}

/**
 * The cheapest path from any of `starts` (node → cost already spent there) to any of `goals` (node → cost
 * still to pay after reaching it, e.g. the last steps into a room). `heuristic` must never overestimate the
 * remaining cost to the nearest goal (0 makes this Dijkstra). Undefined when no goal is reachable.
 */
export function astar(starts: Map<number, number>, goals: Map<number, number>, edges: Edges, heuristic: (node: number) => number): Found | undefined {
  // The goals' extra costs make "reaching a goal" an edge to one virtual end node, so a nearer goal with a
  // larger extra cost cannot win over a farther one that is cheaper overall.
  const END = -1;
  const g = new Map<number, number>();
  const from = new Map<number, number>();
  const heap = new Heap();
  for (const [node, cost] of starts) {
    if (cost < (g.get(node) ?? Infinity)) {
      g.set(node, cost);
      heap.push(node, cost + heuristic(node));
    }
  }
  const done = new Set<number>();
  while (heap.size) {
    const [node] = heap.pop();
    if (done.has(node)) continue;
    done.add(node);
    if (node === END) break;
    const base = g.get(node)!;
    const relax = (to: number, cost: number) => {
      const next = base + cost;
      if (next < (g.get(to) ?? Infinity)) {
        g.set(to, next);
        from.set(to, node);
        heap.push(to, next + (to === END ? 0 : heuristic(to)));
      }
    };
    const extra = goals.get(node);
    if (extra !== undefined) relax(END, extra);
    edges(node, relax);
  }
  if (!g.has(END)) return undefined;
  const path: number[] = [];
  for (let n = from.get(END); n !== undefined; n = from.get(n)) path.push(n);
  return { path: path.reverse(), cost: g.get(END)! };
}
