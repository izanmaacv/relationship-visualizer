import { readdirSync, readFileSync } from "node:fs";
import { basename, join } from "node:path";
import type { z } from "zod";
import type { Issue, SourceDataset } from "../src/data/validate.ts";
import { characterSchema, groupSchema, metaSchema } from "../src/schema/schema.ts";

/** 作品フォルダを読み、形式の誤りを issues に集める。誤りがあれば dataset は undefined。 */
export function loadSource(dir: string): { dataset?: SourceDataset; issues: Issue[] } {
  const issues: Issue[] = [];
  const error = (where: string, message: string) =>
    issues.push({ level: "error", where, message });

  const read = <T>(file: string, schema: z.ZodType<T>): T | undefined => {
    try {
      const result = schema.safeParse(JSON.parse(readFileSync(join(dir, file), "utf8")));
      if (result.success) return result.data;
      for (const issue of result.error.issues) {
        error(file, `${issue.path.join(".") || "(全体)"}: ${issue.message}`);
      }
    } catch (cause) {
      error(file, cause instanceof Error ? cause.message : String(cause));
    }
    return undefined;
  };

  const readAll = <T extends { id: string }>(folder: string, schema: z.ZodType<T>): T[] => {
    let files: string[] = [];
    try {
      files = readdirSync(join(dir, folder)).filter((f) => f.endsWith(".json")).sort();
    } catch {
      error(folder, "フォルダがありません");
    }
    return files.flatMap((name) => {
      const file = `${folder}/${name}`;
      const item = read(file, schema);
      if (!item) return [];
      if (item.id !== basename(name, ".json")) error(file, `id「${item.id}」がファイル名と違います`);
      return [item];
    });
  };

  const meta = read("meta.json", metaSchema);
  const characters = readAll("characters", characterSchema);
  const groups = readAll("groups", groupSchema);
  if (!meta || issues.length > 0) return { issues };
  return { dataset: { meta, characters, groups }, issues };
}
