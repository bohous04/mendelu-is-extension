import { describe, expect, it } from 'vitest';
import { astar, type Edges } from '../../src/features/map/nav/astar';

/** An explicit graph: [from, to, cost], undirected. */
function graph(list: [number, number, number][]): Edges {
  const adj = new Map<number, [number, number][]>();
  for (const [a, b, c] of list) {
    (adj.get(a) ?? adj.set(a, []).get(a)!).push([b, c]);
    (adj.get(b) ?? adj.set(b, []).get(b)!).push([a, c]);
  }
  return (n, edge) => adj.get(n)?.forEach(([to, c]) => edge(to, c));
}
const zero = () => 0;
const one = (n: number, c = 0) => new Map([[n, c]]);

describe('astar', () => {
  it('finds the cheapest path, not the one with fewest edges', () => {
    const g = graph([
      [1, 2, 10],
      [1, 3, 1],
      [3, 4, 1],
      [4, 2, 1],
    ]);
    expect(astar(one(1), one(2), g, zero)).toEqual({ path: [1, 3, 4, 2], cost: 3 });
  });

  it('returns undefined when the goal cannot be reached', () => {
    const g = graph([
      [1, 2, 1],
      [3, 4, 1],
    ]);
    expect(astar(one(1), one(4), g, zero)).toBeUndefined();
  });

  it('a start that is a goal is a path of one node', () => {
    expect(astar(one(5), one(5, 2), graph([]), zero)).toEqual({ path: [5], cost: 2 });
  });

  it('counts a goal’s extra cost, so a nearer but dearer goal loses', () => {
    const g = graph([
      [1, 2, 1],
      [1, 3, 5],
    ]);
    const goals = new Map([
      [2, 100],
      [3, 0],
    ]);
    expect(astar(one(1), goals, g, zero)).toEqual({ path: [1, 3], cost: 5 });
  });

  it('starts from the best of several starts, counting their initial costs', () => {
    const g = graph([
      [1, 9, 4],
      [2, 9, 1],
    ]);
    const starts = new Map([
      [1, 0],
      [2, 10],
    ]);
    expect(astar(starts, one(9), g, zero)).toEqual({ path: [1, 9], cost: 4 });
  });

  it('with an admissible heuristic on a grid it finds an optimal path', () => {
    // 10x10 grid with a wall at x=5 except y=9; 4-neighbour moves of cost 1.
    const W = 10;
    const wall = (x: number, y: number) => x === 5 && y !== 9;
    const edges: Edges = (n, edge) => {
      const x = n % W;
      const y = Math.floor(n / W);
      for (const [dx, dy] of [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ]) {
        const nx = x + dx;
        const ny = y + dy;
        if (nx >= 0 && ny >= 0 && nx < W && ny < W && !wall(nx, ny)) edge(ny * W + nx, 1);
      }
    };
    const goal = 0 * W + 9;
    const h = (n: number) => Math.abs((n % W) - 9) + Math.abs(Math.floor(n / W) - 0);
    const found = astar(one(0), one(goal), edges, h)!;
    // Down to the gap at y=9, across, and back up: 9 + 9 + 9 moves.
    expect(found.cost).toBe(27);
    expect(found.path[0]).toBe(0);
    expect(found.path.at(-1)).toBe(goal);
    expect(found.path.some((n) => n % W === 5 && Math.floor(n / W) !== 9)).toBe(false);
    expect(astar(one(0), one(goal), edges, zero)!.cost).toBe(27);
  });
});
