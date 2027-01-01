import { describe, expect, it } from "vitest";
import { arrowEnd } from "../src/app/style.ts";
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
