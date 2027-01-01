export interface Cell {
  col: number;
  row: number;
  layer: number;
}

export interface LatticeShape {
  cols: number;
  rows: number;
  layers: number;
}

const MAX_LATTICE_TRIES = 3000;
const IMPROVEMENT = 1e-9;

export function latticeShape(count: number, planar = false): LatticeShape {
  if (!Number.isInteger(count) || count < 0) throw new RangeError("Lattice size must be a non-negative integer");
  if (planar) {
    const layers = Math.max(1, Math.round(Math.sqrt(count)));
    return { cols: Math.max(1, Math.ceil(count / layers)), rows: 1, layers };
  }
  const layers = Math.max(1, Math.round(Math.cbrt(count)));
  const rest = Math.ceil(count / layers);
  const cols = Math.max(1, Math.ceil(Math.sqrt(rest)));
  return { cols, rows: Math.max(1, Math.ceil(rest / cols)), layers };
}

export function arrangeInLattice(
  count: number,
  pull: Map<number, number>[],
  centering: number[],
  shape: LatticeShape,
): Cell[] {
  if (!Number.isInteger(count) || count < 0) throw new RangeError("Lattice item count must be a non-negative integer");
  if (count === 0) return [];
  const cells = Array.from(
    { length: shape.cols * shape.rows * shape.layers },
    (_, index): Cell => ({
      col: Math.floor(index / shape.rows) % shape.cols,
      row: index % shape.rows,
      layer: Math.floor(index / (shape.cols * shape.rows)),
    }),
  );
  if (cells.length < count) throw new RangeError("Lattice shape has fewer cells than items");

  const pairs: { a: number; b: number; weight: number }[] = [];
  for (let a = 0; a < count; a++) {
    for (const [b, weight] of pull[a] ?? []) {
      if (b > a && b < count && weight !== 0) pairs.push({ a, b, weight });
    }
  }
  const center = {
    col: (shape.cols - 1) / 2,
    row: (shape.rows - 1) / 2,
    layer: (shape.layers - 1) / 2,
  };
  const cost = (assignment: number[]) => {
    let sum = 0;
    for (const { a, b, weight } of pairs) {
      const from = cells[assignment[a]!]!;
      const to = cells[assignment[b]!]!;
      sum += weight * Math.hypot(from.col - to.col, from.row - to.row, from.layer - to.layer);
    }
    for (let index = 0; index < count; index++) {
      const point = cells[assignment[index]!]!;
      sum +=
        (centering[index] ?? 0) *
        Math.hypot(point.col - center.col, point.row - center.row, point.layer - center.layer);
    }
    return sum;
  };

  let best = Array.from({ length: count }, (_, index) => index);
  let bestCost = cost(best);
  let tries = 0;
  for (let improved = true; improved && tries < MAX_LATTICE_TRIES; ) {
    improved = false;
    for (let item = 0; item < count && tries < MAX_LATTICE_TRIES; item++) {
      for (let target = 0; target < cells.length && tries < MAX_LATTICE_TRIES; target++) {
        if (best[item] === target) continue;
        const next = [...best];
        const occupant = next.indexOf(target);
        if (occupant < 0) {
          next[item] = target;
        } else {
          [next[item], next[occupant]] = [next[occupant]!, next[item]!];
        }
        tries++;
        const nextCost = cost(next);
        if (nextCost >= bestCost - IMPROVEMENT) continue;
        [best, bestCost, improved] = [next, nextCost, true];
      }
    }
  }
  return best.map((index) => cells[index]!);
}
