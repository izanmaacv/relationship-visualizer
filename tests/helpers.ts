import { buildDataset } from "../src/data/build.ts";
import { validateDataset } from "../src/data/validate.ts";
import type { Dataset } from "../src/schema/schema.ts";
import { loadSource } from "../scripts/loadSource.ts";
import type { SourceDataset } from "../src/data/validate.ts";

export function loadExample(name: string): SourceDataset {
  const { dataset, issues } = loadSource(`examples/${name}`);
  if (!dataset) throw new Error(JSON.stringify(issues));
  return dataset;
}

export function buildExample(name: string): Dataset {
  return buildDataset(loadExample(name));
}

export function messages(source: SourceDataset, level: "error" | "warning"): string[] {
  return validateDataset(source).filter((i) => i.level === level).map((i) => i.message);
}
