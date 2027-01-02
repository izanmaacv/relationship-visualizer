import { describe, expect, it } from "vitest";
import { computeLayout, type LayoutRequest } from "../src/layout/engine.ts";
import { UNIT_GAP } from "../src/layout/treeConstants.ts";
import type { Dataset } from "../src/schema/schema.ts";
import { createTimeScale } from "../src/time/timeScale.ts";
import { buildExample } from "./helpers.ts";

function familyDataset(): Dataset {
  const data = buildExample("ash-tower");
  const template = structuredClone(data.characters[0]!);
  const person = (id: string, appear_at: string, importance?: "main" | "minor") => ({
    ...structuredClone(template),
    id,
    appear_at,
    importance,
    birth: undefined,
    states: [{ from: appear_at, reveal_at: appear_at, name: { ja: id, en: id }, status: "alive" as const }],
  });

  data.meta.schema_version = "1.5";
  data.meta.layout = { tree: { centers: ["a", "d"] } };
  data.characters = [
    person("a", "vol1"),
    person("b", "vol1"),
    person("c", "vol1", "minor"),
    person("d", "vol2"),
    person("e", "vol2"),
    person("lonely", "vol1"),
    person("sworn", "vol1"),
  ];
  data.groups = [];
  data.relations = [
    { id: "child:b:a", type: "child_of", kind: "biological", source: "b", target: "a", from: "vol1", reveal_at: "vol1" },
    { id: "spouse:a:c", type: "spouse", source: "a", target: "c", from: "vol1", reveal_at: "vol1" },
    { id: "sibling:d:e", type: "sibling", source: "d", target: "e", from: "vol2", reveal_at: "vol2" },
    { id: "sibling:sworn:a", type: "sibling", kind: "sworn", source: "sworn", target: "a", from: "vol1", reveal_at: "vol1" },
    { id: "friend:lonely:b", type: "friend", source: "lonely", target: "b", from: "vol1", reveal_at: "vol1" },
  ];
  return data;
}

function layout(data: Dataset, point: string, options: Partial<LayoutRequest> = {}) {
  const time = createTimeScale(data.meta).start(point)!;
  return computeLayout(data, {
    mode: "tree",
    time,
    spoilerGuard: true,
    lang: "ja",
    ...options,
  });
}

function xOrder(nodes: { id: string; x: number }[], ids: string[]) {
  const included = new Set(ids);
  return nodes
    .filter((node) => included.has(node.id))
    .toSorted((a, b) => a.x - b.x || a.id.localeCompare(b.id))
    .map((node) => node.id);
}

function xExtent(nodes: { x: number; box: { halfWidth: number } }[]) {
  return Math.max(...nodes.map((node) => node.x + node.box.halfWidth)) -
    Math.min(...nodes.map((node) => node.x - node.box.halfWidth));
}

function visibleWidthBudget(nodes: { box: { halfWidth: number } }[]) {
  return nodes.reduce((sum, node) => sum + 2 * node.box.halfWidth, UNIT_GAP * Math.max(0, nodes.length - 1));
}

describe("家系図の範囲", () => {
  it("既定の全員表示では、見えている親族だけを出し、枠を作らない", () => {
    const result = layout(familyDataset(), "vol1").layout;

    expect(new Set(result.nodes.map((node) => node.id))).toEqual(new Set(["a", "b", "c"]));
    expect(result.frames).toEqual([]);
  });

  it("親は子より上、配偶者は同じ段に置く", () => {
    const result = layout(familyDataset(), "vol1").layout;
    const nodes = new Map(result.nodes.map((node) => [node.id, node]));

    expect(nodes.get("a")!.y).toBeLessThan(nodes.get("b")!.y);
    expect(nodes.get("a")!.y).toBe(nodes.get("c")!.y);
  });

  it("新しい家族が現れても、既に見えていた人の左右順は変わらない", () => {
    const data = familyDataset();
    const before = layout(data, "vol1").layout;
    const after = layout(data, "vol2").layout;

    expect(xOrder(before.nodes, ["a", "b", "c"])).toEqual(xOrder(after.nodes, ["a", "b", "c"]));
    expect(xExtent(before.nodes)).toBeLessThan(visibleWidthBudget(before.nodes));
    expect(xExtent(after.nodes)).toBeLessThan(visibleWidthBudget(after.nodes));
  });

  it("主要人物フィルターを切り替えても、残る人の左右順は変わらない", () => {
    const data = familyDataset();
    const all = layout(data, "vol2", { characters: "all" }).layout;
    const main = layout(data, "vol2", { characters: "main" }).layout;

    expect(xOrder(all.nodes, ["a", "b", "d", "e"])).toEqual(xOrder(main.nodes, ["a", "b", "d", "e"]));
    expect(xExtent(all.nodes)).toBeLessThan(visibleWidthBudget(all.nodes));
    expect(xExtent(main.nodes)).toBeLessThan(visibleWidthBudget(main.nodes));
  });

  it("中心人物は見えている家族ノードだけを軸にする", () => {
    const data = familyDataset();

    expect(layout(data, "vol1").layout.axis).toEqual(["a"]);
    expect(layout(data, "vol2").layout.axis).toEqual(["a", "d"]);
  });

  it("フォーカス範囲は最初に見える中心を使い、なければ最多接続者を使う", () => {
    const data = familyDataset();
    data.meta.layout!.tree!.centers = ["d", "a"];

    expect(layout(data, "vol1", { treeScope: "focus" }).layout.focus).toBe("a");
    expect(layout(data, "vol2", { treeScope: "focus" }).layout.focus).toBe("d");

    data.meta.layout!.tree!.centers = ["d"];
    expect(layout(data, "vol1", { treeScope: "focus" }).layout.focus).toBe("a");
  });

  it("フォーカス範囲では選択人物を中心にし、中心設定に左右されない", () => {
    const withCenters = familyDataset();
    const withoutCenters = structuredClone(withCenters);
    delete withoutCenters.meta.layout!.tree!.centers;

    const selected = layout(withCenters, "vol1", { treeScope: "focus", focus: "b" }).layout;
    const baseline = layout(withoutCenters, "vol1", { treeScope: "focus", focus: "b" }).layout;

    expect(selected.focus).toBe("b");
    expect(selected).toEqual(baseline);
  });
});
