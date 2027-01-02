import { describe, expect, it } from "vitest";
import {
  groupRelationNames,
  pickLabels,
  regionLabelPriority,
  type LabelBox,
} from "../src/app/labelDeclutter.ts";
import type { GroupEdge } from "../src/layout/types.ts";

const bounds = { halfWidth: 50, halfHeight: 40 };

function box(id: string, x: number, priority = 1): LabelBox {
  return { id, x, y: 0, halfWidth: 8, top: 5, bottom: 5, priority };
}

describe("pickLabels", () => {
  it("drops overlapping lower-priority labels", () => {
    expect(pickLabels([box("low", 0, 1), box("high", 0, 2)], bounds)).toEqual(new Map([["high", 0]]));
  });

  it("keeps non-overlapping labels", () => {
    expect(pickLabels([box("left", -20), box("right", 20)], bounds)).toEqual(
      new Map([
        ["left", 0],
        ["right", 0],
      ]),
    );
  });

  it("drops labels extending beyond the bounds", () => {
    expect(pickLabels([box("outside", 45)], bounds)).toEqual(new Map());
  });

  it("treats fixed labels as blockers", () => {
    const fixed = [{ x: 0, y: 0, halfWidth: 8, top: 5, bottom: 5 }];
    expect(pickLabels([box("blocked", 0)], bounds, fixed)).toEqual(new Map());
  });

  it("breaks priority ties by id, independent of input order", () => {
    const reversed = [box("z", -20), box("a", 20)];
    const first = pickLabels(reversed, bounds);
    const second = pickLabels([...reversed].reverse(), bounds);
    expect([...first]).toEqual([
      ["a", 0],
      ["z", 0],
    ]);
    expect(second).toEqual(first);
  });

  it("chooses the first available alternative when earlier positions are blocked", () => {
    const candidate = { ...box("move", 0), alternatives: [{ x: 20, y: 0 }, { x: -30, y: 0 }] };
    const fixed = [
      { x: 0, y: 0, halfWidth: 8, top: 5, bottom: 5 },
      { x: 20, y: 0, halfWidth: 8, top: 5, bottom: 5 },
    ];
    expect(pickLabels([candidate], bounds, fixed)).toEqual(new Map([["move", 2]]));
  });

  it("hides a label when every alternative is blocked", () => {
    const candidate = { ...box("blocked", 0), alternatives: [{ x: 20, y: 0 }, { x: -30, y: 0 }] };
    const fixed = [
      { x: 0, y: 0, halfWidth: 8, top: 5, bottom: 5 },
      { x: 20, y: 0, halfWidth: 8, top: 5, bottom: 5 },
      { x: -30, y: 0, halfWidth: 8, top: 5, bottom: 5 },
    ];
    expect(pickLabels([candidate], bounds, fixed)).toEqual(new Map());
  });

  it("uses an alternative's own size for bounds and overlap", () => {
    const candidate = {
      ...box("small", 0),
      halfWidth: 20,
      alternatives: [{ x: 45, y: 0, halfWidth: 4 }],
    };
    const fixed = [{ x: 0, y: 0, halfWidth: 20, top: 5, bottom: 5 }];
    expect(pickLabels([candidate], bounds, fixed)).toEqual(new Map([["small", 1]]));
  });
});

describe("regionLabelPriority", () => {
  it("prioritizes the selected group over a nearer group", () => {
    const selected = {
      ...box("selected", 0),
      priority: regionLabelPriority({ selected: true, frontDistance: 20, count: 1 }),
    };
    const nearer = {
      ...box("nearer", 0),
      priority: regionLabelPriority({ selected: false, frontDistance: 2, count: 100 }),
    };
    expect(pickLabels([nearer, selected], bounds)).toEqual(new Map([["selected", 0]]));
  });

  it("prioritizes a nearer group over a group with more members", () => {
    const nearer = {
      ...box("nearer", 0),
      priority: regionLabelPriority({ selected: false, frontDistance: 2, count: 1 }),
    };
    const larger = {
      ...box("larger", 0),
      priority: regionLabelPriority({ selected: false, frontDistance: 3, count: 100 }),
    };
    expect(pickLabels([larger, nearer], bounds)).toEqual(new Map([["nearer", 0]]));
  });

  it("uses member count to break equal-distance ties", () => {
    const larger = {
      ...box("larger", 0),
      priority: regionLabelPriority({ selected: false, frontDistance: 2, count: 100 }),
    };
    const smaller = {
      ...box("smaller", 0),
      priority: regionLabelPriority({ selected: false, frontDistance: 2, count: 1 }),
    };
    expect(pickLabels([smaller, larger], bounds)).toEqual(new Map([["larger", 0]]));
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
