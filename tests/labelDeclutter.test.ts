import { describe, expect, it } from "vitest";
import { groupRelationNames, pickLabels, type LabelBox } from "../src/app/labelDeclutter.ts";
import type { GroupEdge } from "../src/layout/types.ts";

const bounds = { halfWidth: 50, halfHeight: 40 };

function box(id: string, x: number, priority = 1): LabelBox {
  return { id, x, y: 0, halfWidth: 8, top: 5, bottom: 5, priority };
}

describe("pickLabels", () => {
  it("drops overlapping lower-priority labels", () => {
    expect(pickLabels([box("low", 0, 1), box("high", 0, 2)], bounds)).toEqual(new Set(["high"]));
  });

  it("keeps non-overlapping labels", () => {
    expect(pickLabels([box("left", -20), box("right", 20)], bounds)).toEqual(new Set(["left", "right"]));
  });

  it("drops labels extending beyond the bounds", () => {
    expect(pickLabels([box("outside", 45)], bounds)).toEqual(new Set());
  });

  it("treats fixed labels as blockers", () => {
    const fixed = [{ x: 0, y: 0, halfWidth: 8, top: 5, bottom: 5 }];
    expect(pickLabels([box("blocked", 0)], bounds, fixed)).toEqual(new Set());
  });

  it("breaks priority ties by id, independent of input order", () => {
    const reversed = [box("z", -20), box("a", 20)];
    const first = pickLabels(reversed, bounds);
    const second = pickLabels([...reversed].reverse(), bounds);
    expect([...first]).toEqual(["a", "z"]);
    expect(second).toEqual(first);
  });
});

describe("groupRelationNames", () => {
  const edges: GroupEdge[] = [
    { key: "explicit-ab", source: "a", target: "b", type: "ally" },
    { key: "derived-ab", source: "a", target: "b", type: "derived", derived: { kind: "family", count: 2 } },
    { key: "explicit-cd", source: "c", target: "d", type: "hostile" },
    { key: "derived-cd", source: "c", target: "d", type: "derived", derived: { kind: "hostility", count: 1 } },
  ];

  it("names only explicit edges without a group selection", () => {
    expect(groupRelationNames(edges).map(({ key }) => key)).toEqual(["explicit-ab", "explicit-cd"]);
  });

  it("names only touching edges, including derived, for a selected group", () => {
    expect(groupRelationNames(edges, "a").map(({ key }) => key)).toEqual(["explicit-ab", "derived-ab"]);
  });
});
