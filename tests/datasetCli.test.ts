import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

let tempDir: string | undefined;

function run(...args: string[]) {
  return spawnSync(process.execPath, ["--import", "tsx", "scripts/dataset.ts", ...args], {
    cwd: process.cwd(),
    encoding: "utf8",
  });
}

afterEach(() => {
  if (tempDir) rmSync(tempDir, { recursive: true, force: true });
  tempDir = undefined;
});

describe("dataset CLI", () => {
  it("version prints both independent versions", () => {
    const result = run("version");
    expect(result.status).toBe(0);
    expect(result.stdout).toMatch(/relationship-visualizer 1\.10\.1 \/ データ形式 1\.5/);
  });

  it.each(["validate", "build"])("%s refuses newer formats and suggests updating the bundle", (command) => {
    tempDir = mkdtempSync(join(tmpdir(), "dataset-version-"));
    writeFileSync(join(tempDir, "meta.json"), JSON.stringify({ schema_version: "1.6" }));
    const result = run(command, tempDir);
    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain("このデータは形式 1.6 です");
    expect(result.stderr).toContain("tools/dataset.mjs を更新してください");
  });
});
