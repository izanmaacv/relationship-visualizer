import { describe, expect, it } from "vitest";
import { fit } from "../src/app/Diagram.tsx";
import { arrowEnd, edgeColor, haloGroups, parentKinds } from "../src/app/style.ts";
import type { LayoutEdge, LayoutResult } from "../src/layout/types.ts";
import { coreRelationTypes } from "../src/schema/relationTypes.ts";

describe("arrowEnd", () => {
  it("親子・主従・継承・師弟の矢印は書いた側に向ける", () => {
    expect([
      coreRelationTypes.child_of!,
      coreRelationTypes.serves!,
      coreRelationTypes.succeeds!,
      coreRelationTypes.disciple_of!,
    ].map((type) => arrowEnd(type))).toEqual(["start", "start", "start", "start"]);
  });

  it("ほかの有向関係は相手側に向ける", () => {
    expect(arrowEnd(coreRelationTypes.loves!)).toBe("end");
  });

  it("無向関係には矢印を付けない", () => {
    expect(arrowEnd(coreRelationTypes.spouse!)).toBeUndefined();
  });

  it("succeedsの表示名は継承で、相手側の呼び名は後継者", () => {
    expect(coreRelationTypes.succeeds?.label).toEqual({ ja: "継承", en: "Succession" });
    expect(coreRelationTypes.succeeds?.inverseLabel).toEqual({ ja: "後継者", en: "Successor" });
  });
});

describe("edgeColor", () => {
  it("uses parent-kind colors and falls back to the relation type color", () => {
    const child = coreRelationTypes.child_of!;
    expect(edgeColor({ type: "child_of", kind: "biological" }, child)).toBe("#0f766e");
    expect(edgeColor({ type: "child_of", kind: "adoptive" }, child)).toBe("#7c3aed");
    expect(edgeColor({ type: "child_of", kind: "foster" }, child)).toBe("#ea580c");
    expect(edgeColor({ type: "child_of", kind: "step" }, child)).toBe("#64748b");
    expect(edgeColor({ type: "child_of", kind: "unknown" }, child)).toBe(child.color);
    expect(edgeColor({ type: "spouse", kind: "foster" }, coreRelationTypes.spouse!)).toBe(
      coreRelationTypes.spouse!.color,
    );
    expect(Object.fromEntries(Object.entries(parentKinds).map(([kind, style]) => [kind, style.dash]))).toEqual({
      biological: undefined,
      adoptive: "8 5",
      foster: "2 5",
      step: "10 4 2 4",
    });
  });
});

describe("haloGroups", () => {
  it("groups sibling paths by parent start and kind", () => {
    const edge = (key: string, kind: string, x: number): LayoutEdge => ({
      key,
      type: "child_of",
      kind,
      source: `${key}-child`,
      target: `${key}-parent`,
      curve: 0,
      path: [{ x, y: 10 }, { x, y: 20 }],
    });
    expect(
      haloGroups([
        edge("sibling-1", "biological", 0),
        edge("sibling-2", "biological", 0),
        edge("other-couple", "biological", 100),
        edge("other-kind", "adoptive", 0),
      ]).map((group) => group.map(({ key }) => key)),
    ).toEqual([["sibling-1", "sibling-2"], ["other-couple"], ["other-kind"]]);
  });

  it("joins parent paths with different starts at a shared rounded child landing", () => {
    const incoming = (key: string, kind: string, startX: number, endX: number, endY: number): LayoutEdge => ({
      key,
      type: "child_of",
      kind,
      source: `${key}-child`,
      target: `${key}-parent`,
      curve: 0,
      path: [{ x: startX, y: 10 }, { x: endX, y: endY }],
    });
    expect(
      haloGroups([
        incoming("parent-a", "biological", 0, 50.1, 20.1),
        incoming("parent-b", "biological", 30, 50.4, 20.3),
        incoming("different-kind", "adoptive", 60, 50.1, 20.1),
      ]).map((group) => group.map(({ key }) => key)),
    ).toEqual([["parent-a", "parent-b"], ["different-kind"]]);
  });

  it("does not group spouse lines or curved edges for halos", () => {
    const edge = (key: string, type: string, path?: LayoutEdge["path"]): LayoutEdge => ({
      key,
      type,
      source: `${key}-source`,
      target: `${key}-target`,
      curve: 0,
      ...(path ? { path } : {}),
    });
    const spousePath = [{ x: 0, y: 0 }, { x: 10, y: 10 }];
    expect(
      haloGroups([edge("spouse", "spouse", spousePath), edge("curve", "friend")]).map((g) =>
        g.map((e) => e.key),
      ),
    ).toEqual([["spouse"], ["curve"]]);
  });
});

describe("fit", () => {
  it("includes routed edge points in the initial view bounds", () => {
    const layout: LayoutResult = {
      nodes: [
        {
          key: "child",
          id: "child",
          x: 0,
          y: 0,
          lines: ["Child"],
          box: { halfWidth: 10, top: 10, bottom: 10 },
        },
      ],
      edges: [
        {
          key: "parent-child",
          type: "child_of",
          source: "child",
          target: "parent",
          curve: 0,
          path: [{ x: 0, y: -100 }, { x: 20, y: -50 }],
        },
      ],
      regions: [],
      groupEdges: [],
    };
    expect(fit(layout).y).toBeLessThan(-100);
  });
});
