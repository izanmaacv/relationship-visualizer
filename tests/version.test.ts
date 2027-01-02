import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { APP_VERSION, checkFormatVersion, FORMAT_VERSION } from "../src/schema/version.ts";

describe("データ形式の番号", () => {
  it("package.json とアプリの版が一致する", () => {
    const packageJson = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")) as {
      version: string;
    };
    expect(APP_VERSION).toBe(packageJson.version);
  });

  it.each([
    ["0.1", { ok: true, legacy: true }],
    ["1.0", { ok: true, legacy: false }],
    ["1.1", { ok: true, legacy: false }],
    ["1.2", { ok: true, legacy: false }],
    ["1.3", { ok: true, legacy: false }],
    ["1.4", { ok: true, legacy: false }],
    ["1.5", { ok: true, legacy: false }],
  ] as const)("対応している形式を受け入れる: %s", (version, expected) => {
    expect(checkFormatVersion(version)).toEqual(expected);
  });

  it.each(["1.6", "2.0"])("新しい形式を断る: %s", (version) => {
    const result = checkFormatVersion(version);
    expect(result).toEqual({
      ok: false,
      message: `このデータは形式 ${version} です。このアプリは形式 ${FORMAT_VERSION} まで対応しています。新しいアプリで開いてください`,
    });
  });

  it.each(["abc", 1, undefined, "0.2", "1", "1.0.0"])("不正な形式番号を断る: %s", (version) => {
    expect(checkFormatVersion(version)).toEqual({ ok: false, message: "対応していない形式の番号です" });
  });
});
