import { datasetSchema, type Dataset } from "../schema/schema.ts";
import { checkFormatVersion } from "../schema/version.ts";
import { validateDataset } from "./validate.ts";

const SHOWN_ISSUES = 5;

export class DatasetError extends Error {
  readonly issues: string[];

  constructor(message: string, issues: string[] = []) {
    super(message);
    this.issues =
      issues.length > SHOWN_ISSUES
        ? [...issues.slice(0, SHOWN_ISSUES), `ほか${issues.length - SHOWN_ISSUES}件`]
        : issues;
  }
}

/** 配信されている統合JSONを取得して読む。 */
export async function fetchDataset(url: string, signal?: AbortSignal): Promise<Dataset> {
  const response = await fetch(url, { signal }).catch(() => {
    throw new DatasetError("取得できません。通信の状態か、データの公開設定を確かめてください。");
  });
  if (!response.ok) throw new DatasetError(`取得できません（HTTP ${response.status}）。データの場所か公開設定を確かめてください。`);
  return openDataset(await response.text());
}

/** 統合JSONを読む。図を作れない内容なら DatasetError を投げる。 */
export function openDataset(text: string): Dataset {
  let json: unknown;
  try {
    json = JSON.parse(text.replace(/^\uFEFF/, ""));
  } catch {
    throw new DatasetError("JSONとして読めません。");
  }
  if (typeof json !== "object" || json === null || !("meta" in json && "characters" in json)) {
    throw new DatasetError("作品のデータではありません。作品フォルダの dist/dataset.json が必要です。");
  }
  const meta = (json as { meta: unknown }).meta;
  if (typeof meta === "object" && meta !== null && "schema_version" in meta) {
    const version = checkFormatVersion(meta.schema_version);
    if (!version.ok) throw new DatasetError(version.message);
  }

  const { success, data: dataset, error } = datasetSchema.safeParse(json);
  if (!success) {
    throw new DatasetError(
      "データの形式が違います。",
      error.issues.map((i) => `${i.path.join(".") || "(全体)"}: ${i.message}`),
    );
  }

  const errors = checkBuilt(dataset);
  if (errors.length > 0) throw new DatasetError("データに誤りがあります。", errors);
  return dataset;
}

function checkBuilt({ meta, characters, relations, groups }: Dataset): string[] {
  const people = new Set(characters.map((c) => c.id));
  const bySource = Map.groupBy(relations, (r) => r.source);
  const source = {
    meta,
    characters: characters.map((c) => ({ ...c, relations: bySource.get(c.id) ?? [] })),
    groups,
  };
  return [
    ...(characters.length === 0 ? ["人物が1人もいません"] : []),
    ...relations.filter((r) => !people.has(r.source)).map((r) => `relations/${r.id}: 存在しない人物です: ${r.source}`),
    ...validateDataset(source)
      .filter((i) => i.level === "error")
      .map((i) => `${i.where}: ${i.message}`),
  ];
}
