import { describe, expect, it } from "vitest";
import { createEdgeLabeler, type LabelLine } from "../src/layout/edgeLabels.ts";

const line = (key: string, x1: number, y1: number, x2: number, y2: number, more: Partial<LabelLine> = {}): LabelLine => ({
  key,
  text: "友人",
  points: [{ x: x1, y: y1 }, { x: x2, y: y2 }],
  ...more,
});
const keys = (lines: LabelLine[], fontSize = 10, obstacles: Parameters<typeof createEdgeLabeler>[1] = []) =>
  createEdgeLabeler(lines, obstacles)(fontSize).map((l) => l.key);

describe("createEdgeLabeler", () => {
  it("空いている線の中央に関係名を置く", () => {
    expect(createEdgeLabeler([line("a", 0, 0, 200, 0)], [])(10)).toEqual([{ key: "a", text: "友人", x: 100, y: 0 }]);
  });

  it("人物を避けて線の上を動き、空きがなければ出さない", () => {
    const person = (halfWidth: number) => [{ x: 100, y: 0, box: { halfWidth, top: 20, bottom: 40 } }];
    const [label] = createEdgeLabeler([line("a", 0, 0, 200, 0)], person(20))(10);
    expect(Math.abs(label!.x - 100)).toBeGreaterThan(30);
    expect(keys([line("a", 0, 0, 200, 0)], 10, person(100))).toEqual([]);
  });

  it("短い線は、文字が小さくなってから出す", () => {
    expect(keys([line("a", 0, 0, 40, 0)], 20)).toEqual([]);
    expect(keys([line("a", 0, 0, 40, 0)], 8)).toEqual(["a"]);
  });

  it("ほかの線や関係名と重ならず、強い関係を優先する", () => {
    const near = [line("weak", 0, 0, 200, 0, { strength: 1 }), line("strong", 0, 9, 200, 9, { strength: 9 })];
    expect(keys(near, 8)).toEqual(["strong", "weak"]);
    expect(keys(near, 16)).toEqual([]);
    const labels = createEdgeLabeler([line("a", 0, 0, 200, 0), line("b", 100, -100, 100, 100)], [])(10);
    expect(labels).toHaveLength(2);
    for (const { x, y } of labels) expect(Math.hypot(x - 100, y)).toBeGreaterThan(10);
  });

  it("同じ束の線は互いに避けず、指定した部分に先に置く", () => {
    const labelOn = [{ x: 150, y: 0 }, { x: 200, y: 0 }];
    const [label, ...rest] = createEdgeLabeler(
      [line("father", 0, 0, 200, 0, { bundle: "c", labelOn }), line("mother", 0, 0, 200, 0, { bundle: "c", text: "" })],
      [],
    )(10);
    expect(label).toMatchObject({ key: "father", x: 175 });
    expect(rest).toEqual([]);
  });

  it("指定した部分が別の束の線に近ければ、線のほかの所に置く", () => {
    const labelOn = [{ x: 150, y: 0 }, { x: 200, y: 0 }];
    const [label] = createEdgeLabeler(
      [line("foster", 0, 0, 200, 0, { bundle: "foster", labelOn }), line("birth", 140, 6, 200, 6, { bundle: "birth", text: "" })],
      [],
    )(10);
    expect(label!.key).toBe("foster");
    expect(label!.x).toBeLessThan(130);
  });
});
