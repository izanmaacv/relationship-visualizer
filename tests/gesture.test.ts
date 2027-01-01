import { describe, expect, it } from "vitest";
import { follow, type Frame } from "../src/app/gesture.ts";
import type { Point } from "../src/layout/types.ts";

const screen: Frame = { x: 10, y: 100, width: 400, height: 600 };
const frame: Frame = { x: -50, y: 20, width: 800, height: 500 };

/** 画面上の点に見えている、図の中の位置 */
function under(point: Point, view: Frame): Point {
  const units = Math.max(view.width / screen.width, view.height / screen.height);
  return {
    x: view.x + view.width / 2 + (point.x - screen.x - screen.width / 2) * units,
    y: view.y + view.height / 2 + (point.y - screen.y - screen.height / 2) * units,
  };
}

function expectSame(a: Point, b: Point) {
  expect(a.x).toBeCloseTo(b.x);
  expect(a.y).toBeCloseTo(b.y);
}

describe("follow", () => {
  it("1本指では、大きさを変えずに指についてくる", () => {
    const [before, after] = [{ x: 100, y: 200 }, { x: 160, y: 170 }];
    const next = follow(frame, screen, [before], [after]);
    expect(next.width).toBe(frame.width);
    expect(next.height).toBe(frame.height);
    expectSame(under(after, next), under(before, frame));
  });

  it("2本指を広げると拡大し、それぞれの指の下にある所は変わらない", () => {
    const before = [{ x: 100, y: 200 }, { x: 150, y: 240 }];
    const after = [{ x: 80, y: 180 }, { x: 180, y: 260 }];
    const next = follow(frame, screen, before, after);
    expect(next.width).toBeCloseTo(frame.width / 2);
    expect(next.height).toBeCloseTo(frame.height / 2);
    after.forEach((point, i) => expectSame(under(point, next), under(before[i]!, frame)));
  });

  it("2本指が同じ位置に重なっても、大きさは壊れない", () => {
    const next = follow(frame, screen, [{ x: 100, y: 200 }, { x: 150, y: 240 }], [{ x: 120, y: 220 }, { x: 120, y: 220 }]);
    expect(next.width).toBe(frame.width);
  });
});
