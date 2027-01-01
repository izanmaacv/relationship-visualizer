import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { buildDataset } from "../src/data/build.ts";
import { validateDataset } from "../src/data/validate.ts";
import { APP_VERSION, FORMAT_VERSION, checkFormatVersion } from "../src/schema/version.ts";
import { loadSource } from "./loadSource.ts";

const [command, ...dirs] = process.argv.slice(2);
if (command === "version") {
  console.log(`relationship-visualizer ${APP_VERSION} / データ形式 ${FORMAT_VERSION}`);
  process.exit(0);
}
if ((command !== "validate" && command !== "build") || dirs.length === 0) {
  console.error("使い方: dataset.mjs version / validate <作品フォルダ>... / build <作品フォルダ>...");
  process.exit(2);
}

let failed = false;
for (const dir of dirs) {
  let rawMeta: unknown;
  try {
    rawMeta = JSON.parse(readFileSync(join(dir, "meta.json"), "utf8"));
  } catch {
    rawMeta = undefined;
  }
  if (rawMeta !== undefined) {
    const meta = typeof rawMeta === "object" && rawMeta !== null ? rawMeta : {};
    const version = checkFormatVersion("schema_version" in meta ? meta.schema_version : undefined);
    if (!version.ok) {
      console.error(`${dir}/meta.json: ${version.message}`);
      if (version.message.startsWith("このデータは形式")) {
        console.error("新しい形式のデータには tools/dataset.mjs を更新してください。");
      }
      failed = true;
      continue;
    }
  }
  const { dataset, issues } = loadSource(dir);
  if (dataset) issues.push(...validateDataset(dataset));
  for (const { level, where, message } of issues) {
    console.log(`${level === "error" ? "エラー" : "警告"} ${dir}/${where}: ${message}`);
  }
  const errors = issues.filter((i) => i.level === "error").length;
  console.log(`${dir}: エラー ${errors}件、警告 ${issues.length - errors}件`);
  if (errors > 0 || !dataset) {
    failed = true;
  } else if (command === "build") {
    const out = join(dir, "dist");
    mkdirSync(out, { recursive: true });
    writeFileSync(join(out, "dataset.json"), JSON.stringify(buildDataset(dataset)));
    console.log(`${join(out, "dataset.json")} を作成しました`);
  }
}
process.exit(failed ? 1 : 0);
