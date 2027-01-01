import { describe, expect, it } from "vitest";
import { pickRegion } from "../src/app/regionPicking.ts";

describe("3D領域の選択", () => {
  it("重なった領域では、最も深い階層を選ぶ", () => {
    expect(
      pickRegion([
        { groupId: "parent", depth: 0, radius: 100 },
        { groupId: "child", depth: 1, radius: 60 },
        { groupId: "grandchild", depth: 2, radius: 30 },
      ]),
    ).toBe("grandchild");
  });

  it("同じ階層なら小さい半径を選ぶ", () => {
    expect(
      pickRegion([
        { groupId: "large", depth: 1, radius: 70 },
        { groupId: "small", depth: 1, radius: 30 },
      ]),
    ).toBe("small");
  });

  it("領域がなければ選択しない", () => {
    expect(pickRegion([])).toBeUndefined();
  });
});
