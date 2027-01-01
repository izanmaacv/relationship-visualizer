import { expect, it } from "vitest";
import { onPerson } from "../src/app/sprites.ts";
import { boxFor, NODE_RADIUS } from "../src/layout/box.ts";

const box = boxFor(["テオドール・", "ローデン"]);
const plain = { axis: false, colors: [] };

it("3Dで押せるのは丸と名前の上だけで、丸の横や絵の余白は含めない", () => {
  expect(onPerson({ box }, plain, 0, 0)).toBe(true);
  expect(onPerson({ box }, plain, box.halfWidth - 3, NODE_RADIUS + 10)).toBe(true);
  expect(onPerson({ box }, plain, box.halfWidth - 3, 0)).toBe(false);
  expect(onPerson({ box }, plain, 0, box.bottom + 5)).toBe(false);
});

it("軸の人物の外側の輪と、丸からはみ出した所属の印も押せる", () => {
  expect(onPerson({ box }, { ...plain, axis: true }, -(NODE_RADIUS + 6), 0)).toBe(true);
  expect(onPerson({ box }, plain, -(NODE_RADIUS + 6), 0)).toBe(false);
  expect(onPerson({ box }, { ...plain, colors: ["#f00"] }, 0, -(NODE_RADIUS + 4))).toBe(true);
  expect(onPerson({ box }, plain, 0, -(NODE_RADIUS + 4))).toBe(false);
});
