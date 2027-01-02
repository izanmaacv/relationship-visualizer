import { afterEach, describe, expect, it, vi } from "vitest";
import { DatasetError, fetchDataset, openDataset } from "../src/data/openDataset.ts";
import type { Dataset } from "../src/schema/schema.ts";
import { buildExample } from "./helpers.ts";

function failure(text: string): DatasetError {
  try {
    openDataset(text);
  } catch (cause) {
    if (cause instanceof DatasetError) return cause;
    throw cause;
  }
  throw new Error("エラーになりませんでした");
}
function broken(change: (dataset: Dataset) => void): string {
  const dataset = structuredClone(buildExample("ash-tower"));
  change(dataset);
  return JSON.stringify(dataset);
}

describe("手元の統合JSONを開く", () => {
  it.each(["ash-tower", "twin-crowns"])("統合したデータをそのまま読める: %s", (name) => {
    const dataset = JSON.parse(JSON.stringify(buildExample(name))) as Dataset;
    expect(openDataset(JSON.stringify(dataset))).toEqual(dataset);
    expect(openDataset(`\uFEFF${JSON.stringify(dataset)}`)).toEqual(dataset);
  });

  it("旧形式 0.1 を開ける", () => {
    const dataset = structuredClone(buildExample("ash-tower"));
    dataset.meta.schema_version = "0.1";
    expect(openDataset(JSON.stringify(dataset))).toEqual(dataset);
  });

  it("新しい形式は厳密なオブジェクト検査より先に断る", () => {
    const dataset = structuredClone(buildExample("ash-tower"));
    dataset.meta.schema_version = "1.4";
    expect(failure(JSON.stringify(dataset)).message).toBe(
      "このデータは形式 1.4 です。このアプリは形式 1.3 まで対応しています。新しいアプリで開いてください",
    );
  });

  it("JSONでないファイルや、作品のデータでないファイルを断る", () => {
    expect(failure("{").message).toMatch(/JSONとして読めません/);
    for (const text of ["null", "[]", "{}", '{"id":"kai","states":[]}']) {
      expect(failure(text).message).toMatch(/作品のデータではありません/);
    }
  });

  it("形式の誤りは、場所と一緒に5件まで示す", () => {
    const { message, issues } = failure(broken((d) => d.characters.forEach((c) => (c.id = "だめ"))));
    expect(message).toMatch(/形式が違います/);
    expect(issues[0]).toMatch(/^characters\.0\.id: /);
    expect(failure(broken((d) => d.relations.forEach((r) => (r.target = "だめ")))).issues).toHaveLength(6);
  });

  it("reports the paths of invalid character filter values", () => {
    const dataset = buildExample("ash-tower");
    const invalid = {
      ...dataset,
      meta: { ...dataset.meta, schema_version: "1.3", layout: { ...dataset.meta.layout, characters: "some" } },
      characters: [{ ...dataset.characters[0], importance: "secondary" }, ...dataset.characters.slice(1)],
    };

    const { issues } = failure(JSON.stringify(invalid));
    expect(issues.map((issue) => issue.split(":")[0])).toEqual(["meta.layout.characters", "characters.0.importance"]);
  });

  it.each<[string, RegExp, (d: Dataset) => void]>([
    ["いない相手との関係", /存在しない人物です: nobody/, (d) => (d.relations[0]!.target = "nobody")],
    ["いない人からの関係", /存在しない人物です: nobody/, (d) => (d.relations[0]!.source = "nobody")],
    ["未定義の関係", /未定義の関係/, (d) => (d.relations[0]!.type = "servez")],
    ["オブジェクトの組み込みの名前の関係", /未定義の関係です: constructor/, (d) => (d.relations[0]!.type = "constructor")],
    ["人物がいない", /1人もいません/, (d) => (d.characters = [])],
  ])("図を作れない誤りを断る: %s", (_, expected, change) => {
    expect(failure(broken(change)).issues.join("\n")).toMatch(expected);
  });
});

describe("配信されている統合JSONを取得する", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("取得した内容を読む", async () => {
    const dataset = JSON.parse(JSON.stringify(buildExample("ash-tower"))) as Dataset;
    vi.stubGlobal("fetch", () => Promise.resolve(new Response(JSON.stringify(dataset))));
    expect(await fetchDataset("https://example.com/dataset.json")).toEqual(dataset);
  });

  it("取得できないときは、理由を伝える", async () => {
    vi.stubGlobal("fetch", () => Promise.resolve(new Response("404: Not Found", { status: 404 })));
    await expect(fetchDataset("https://example.com/none.json")).rejects.toThrow(/HTTP 404/);
    vi.stubGlobal("fetch", () => Promise.reject(new TypeError("Failed to fetch")));
    await expect(fetchDataset("https://example.com/none.json")).rejects.toThrow(DatasetError);
  });
});
