import { describe, expect, it } from "vitest";
import { arrangeInLattice, latticeShape } from "../src/layout/lattice.ts";

describe("3D lattice", () => {
  it.each([
    [1, { cols: 1, rows: 1, layers: 1 }],
    [2, { cols: 2, rows: 1, layers: 1 }],
    [3, { cols: 2, rows: 2, layers: 1 }],
    [4, { cols: 2, rows: 1, layers: 2 }],
    [8, { cols: 2, rows: 2, layers: 2 }],
    [9, { cols: 3, rows: 2, layers: 2 }],
    [27, { cols: 3, rows: 3, layers: 3 }],
  ])("uses the expected 3D shape for %i items", (count, expected) => {
    expect(latticeShape(count)).toEqual(expected);
  });

  it.each([
    [1, { cols: 1, rows: 1, layers: 1 }],
    [2, { cols: 2, rows: 1, layers: 1 }],
    [3, { cols: 2, rows: 1, layers: 2 }],
    [8, { cols: 3, rows: 1, layers: 3 }],
  ])("uses an x-z plane for %i planar items", (count, expected) => {
    expect(latticeShape(count, true)).toEqual(expected);
  });

  it("keeps a strongly bonded pair one cell apart", () => {
    const pulls = [new Map([[1, 100]]), new Map([[0, 100]])];
    const [a, b] = arrangeInLattice(2, pulls, [0, 0], { cols: 2, rows: 2, layers: 2 });
    expect(Math.hypot(a!.col - b!.col, a!.row - b!.row, a!.layer - b!.layer)).toBe(1);
  });

  it("puts a hostile pair at the maximum distance in a 2×2×2 lattice", () => {
    const pulls = [new Map([[1, -100]]), new Map([[0, -100]])];
    const [a, b] = arrangeInLattice(2, pulls, [0, 0], { cols: 2, rows: 2, layers: 2 });
    expect(Math.hypot(a!.col - b!.col, a!.row - b!.row, a!.layer - b!.layer)).toBe(Math.sqrt(3));
  });
});
