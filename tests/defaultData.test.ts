import { describe, expect, it } from "vitest";
import { DEFAULT_DATA_FALLBACK, resolveDefaultData } from "../src/data/defaultData.ts";

describe("既定のデータセット", () => {
  it("環境変数が未設定ならサンプルを使う", () => {
    expect(resolveDefaultData(undefined)).toBe(DEFAULT_DATA_FALLBACK);
  });

  it("指定された値を使う", () => {
    expect(resolveDefaultData("owner/repository")).toBe("owner/repository");
  });

  it("空文字なら既定データを使わない", () => {
    expect(resolveDefaultData("")).toBe("");
  });
});
