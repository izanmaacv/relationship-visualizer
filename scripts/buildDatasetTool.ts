import { execFileSync } from "node:child_process";
import { copyFileSync, mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { build } from "esbuild";
import { APP_VERSION } from "../src/schema/version.ts";

const [target] = process.argv.slice(2);
if (!target) {
  console.error("使い方: npm run dataset-tool -- <出力先>");
  process.exit(2);
}

const outfile = resolve(target);
const sourceCommit = execFileSync("git", ["rev-parse", "--short", "HEAD"], { encoding: "utf8" }).trim();
mkdirSync(dirname(outfile), { recursive: true });
await build({
  entryPoints: ["scripts/dataset.ts"],
  bundle: true,
  platform: "node",
  format: "esm",
  outfile,
  banner: {
    js: `// relationship-visualizer v${APP_VERSION}（${sourceCommit}）の scripts/dataset.ts から生成。手で編集しない。relationship-visualizer（MIT License, Copyright (c) 2026 izanmaacv）とZod（MIT License, Copyright (c) 2025 Colin McDonnell）を含む。`,
  },
});
copyFileSync("scripts/THIRD_PARTY_LICENSES.txt", resolve(dirname(outfile), "THIRD_PARTY_LICENSES.txt"));
console.log(`${outfile} を作成しました`);
