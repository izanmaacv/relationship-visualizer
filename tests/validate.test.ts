import { describe, expect, it } from "vitest";
import { buildDataset } from "../src/data/build.ts";
import { openDataset } from "../src/data/openDataset.ts";
import type { SourceDataset } from "../src/data/validate.ts";
import { characterSchema, metaSchema } from "../src/schema/schema.ts";
import { loadExample, messages } from "./helpers.ts";

function broken(change: (source: SourceDataset) => void): SourceDataset {
  const source = structuredClone(loadExample("ash-tower"));
  change(source);
  return source;
}
const character = (s: SourceDataset, id: string) => s.characters.find((c) => c.id === id)!;
const group = (s: SourceDataset, id: string) => s.groups.find((g) => g.id === id)!;

it("見本にエラーも警告もない", () => {
  const source = loadExample("ash-tower");
  expect(messages(source, "error")).toEqual([]);
  expect(messages(source, "warning")).toEqual([]);
});

describe("category_labels", () => {
  const category_labels = { house: { ja: "寮", en: "House" } };

  it("既知の分類名を読み、未知の分類を拒む", () => {
    const meta = { ...loadExample("ash-tower").meta, schema_version: "1.1" };
    expect(metaSchema.parse({ ...meta, category_labels }).category_labels).toEqual(category_labels);
    expect(metaSchema.safeParse({ ...meta, category_labels: { other: { ja: "その他" } } }).success).toBe(false);
  });

  it.each(["0.1", "1.0"])("形式 %s では拒む", (schema_version) => {
    const source = broken((s) => Object.assign(s.meta, { schema_version, category_labels }));
    expect(messages(source, "error")).toEqual([
      'category_labels は形式 1.1 以降で使えます。schema_version を "1.1" にしてください',
    ]);
  });

  it("形式 1.1 では読み込める", () => {
    const source = broken((s) => Object.assign(s.meta, { schema_version: "1.1", category_labels }));
    expect(messages(source, "error")).toEqual([]);
    expect(openDataset(JSON.stringify(buildDataset(source))).meta.category_labels).toEqual(category_labels);
  });
});

describe("time-based grouping settings", () => {
  it("keeps format 1.1 data without grouping changes valid", () => {
    const source = broken((s) => {
      s.meta.schema_version = "1.1";
    });
    expect(messages(source, "error")).toEqual([]);
    expect(openDataset(JSON.stringify(buildDataset(source))).meta.schema_version).toBe("1.1");
  });

  it("accepts valid grouping change lists and rejects unknown values or keys", () => {
    const meta = {
      ...loadExample("ash-tower").meta,
      schema_version: "1.2",
      layout: {
        faction: { group_by_changes: [{ from: "vol2", group_by: "house" }] },
        network: { direction_by_changes: [{ from: "vol3", direction_by: "none" }] },
      },
    };
    expect(metaSchema.parse(meta).layout).toEqual(meta.layout);
    expect(
      metaSchema.safeParse({
        ...meta,
        layout: { faction: { group_by_changes: [{ from: "vol2", group_by: "other" }] } },
      }).success,
    ).toBe(false);
    expect(
      metaSchema.safeParse({
        ...meta,
        layout: { network: { direction_by_changes: [{ from: "vol2", direction_by: "other" }] } },
      }).success,
    ).toBe(false);
    expect(
      metaSchema.safeParse({
        ...meta,
        layout: { network: { direction_by_changes: [{ from: "vol2", direction_by: "house", extra: true }] } },
      }).success,
    ).toBe(false);
  });

  it("requires each change list to use strictly ascending timeline positions", () => {
    const source = broken((s) => {
      s.meta.schema_version = "1.2";
      s.meta.layout = {
        faction: { group_by_changes: [{ from: "vol3", group_by: "house" }, { from: "vol2", group_by: "nation" }] },
        network: { direction_by_changes: [{ from: "vol2", direction_by: "none" }, { from: "vol1", direction_by: "house" }] },
      };
    });
    const errors = messages(source, "error").join("\n");
    expect(errors).toContain("group_by_changes の from は時間軸の順に昇順で並べてください");
    expect(errors).toContain("direction_by_changes の from は時間軸の順に昇順で並べてください");
  });

  it("rejects unknown time IDs and requires schema_version 1.2", () => {
    const unknown = broken((s) => {
      s.meta.schema_version = "1.2";
      s.meta.layout = { faction: { group_by_changes: [{ from: "vol9", group_by: "house" }] } };
    });
    expect(messages(unknown, "error").join("\n")).toContain('from の時点「vol9」が時間軸にありません');

    const old = broken((s) => {
      s.meta.schema_version = "1.1";
      s.meta.layout = {
        faction: { group_by_changes: [{ from: "vol2", group_by: "house" }] },
        network: { direction_by_changes: [{ from: "vol3", direction_by: "none" }] },
      };
    });
    expect(messages(old, "error")).toEqual([
      'group_by_changes は形式 1.2 以降で使えます。schema_version を "1.2" にしてください',
      'direction_by_changes は形式 1.2 以降で使えます。schema_version を "1.2" にしてください',
    ]);
  });
});

describe("main character filter fields", () => {
  it("rejects importance and layout.characters before format 1.3", () => {
    const source = broken((s) => {
      s.meta.schema_version = "1.2";
      character(s, "kai").importance = "minor";
      s.meta.layout = { characters: "main" };
    });
    expect(messages(source, "error")).toEqual([
      'importance は形式 1.3 以降で使えます。schema_version を "1.3" にしてください',
      'layout.characters は形式 1.3 以降で使えます。schema_version を "1.3" にしてください',
    ]);
  });

  it("accepts both fields in format 1.3 and retains importance in the built dataset", () => {
    const source = broken((s) => {
      s.meta.schema_version = "1.3";
      character(s, "kai").importance = "minor";
      s.meta.layout = { characters: "main" };
    });
    expect(messages(source, "error")).toEqual([]);
    expect(metaSchema.parse(source.meta).layout?.characters).toBe("main");
    expect(buildDataset(source).characters.find((person) => person.id === "kai")?.importance).toBe("minor");
  });
});

describe("time-dependent character importance", () => {
  it("rejects states.importance before format 1.4", () => {
    const source = broken((s) => {
      s.meta.schema_version = "1.3";
      character(s, "kai").states[0]!.importance = "minor";
    });
    expect(messages(source, "error")).toContain(
      'states の importance は形式 1.4 以降で使えます。schema_version を "1.4" にしてください',
    );
  });

  it("accepts states.importance in format 1.4 and retains it in the built dataset", () => {
    const source = broken((s) => {
      s.meta.schema_version = "1.4";
      character(s, "kai").states[0]!.importance = "minor";
    });
    expect(messages(source, "error")).toEqual([]);
    expect(buildDataset(source).characters.find((person) => person.id === "kai")?.states[0]?.importance).toBe("minor");
  });
});

describe("tree centers", () => {
  it("requires format 1.5 and known people", () => {
    const old = broken((s) => {
      s.meta.schema_version = "1.4";
      s.meta.layout = { tree: { centers: ["kai"] } };
    });
    expect(messages(old, "error")).toContain(
      'layout.tree.centers は形式 1.5 以降で使えます。schema_version を "1.5" にしてください',
    );

    const unknown = broken((s) => {
      s.meta.schema_version = "1.5";
      s.meta.layout = { tree: { centers: ["nobody"] } };
    });
    expect(messages(unknown, "error")).toContain("存在しない人物です: nobody");
  });

  it("accepts non-empty known centers in format 1.5", () => {
    const source = broken((s) => {
      s.meta.schema_version = "1.5";
      s.meta.layout = { tree: { centers: ["kai"] } };
    });
    expect(metaSchema.parse(source.meta).layout?.tree?.centers).toEqual(["kai"]);
    expect(messages(source, "error")).toEqual([]);
    expect(
      metaSchema.safeParse({
        ...source.meta,
        layout: { tree: { centers: [] } },
      }).success,
    ).toBe(false);
  });
});

describe("エラー", () => {
  it.each<[string, RegExp, (s: SourceDataset) => void]>([
    ["存在しない人物", /存在しない人物/, (s) => (character(s, "kai").relations[0]!.target = "nobody")],
    ["存在しない時点", /時間軸にありません/, (s) => (character(s, "kai").relations[0]!.to = "vol9")],
    ["未定義の関係", /未定義の関係/, (s) => (character(s, "kai").relations[0]!.type = "servez")],
    ["未定義の系譜関係", /未定義の系譜関係/, (s) => (s.meta.layout!.network!.lineage = ["x_unknown"])],
    ["無向の系譜関係", /有向である必要/, (s) => (s.meta.layout!.network!.lineage = ["friend"])],
    ["未定義の身分", /未定義の身分/, (s) => (character(s, "kai").states[0]!.rank = "king")],
    ["存在しない軸の人物", /存在しない人物/, (s) => (s.meta.layout!.network!.axis = ["nobody"])],
    ["自分自身との関係", /自分自身/, (s) => (character(s, "kai").relations[0]!.target = "kai")],
    ["親子の区分がない", /kind が必要/, (s) => delete character(s, "rena").relations[0]!.kind],
    [
      "対等な関係を両側に書いた",
      /同じ期間に同じ関係/,
      (s) => character(s, "sylvia").relations.push({ type: "sibling", kind: "blood", target: "gilbert" }),
    ],
    [
      "親子の循環",
      /循環/,
      (s) => character(s, "sylvia").relations.push({ type: "child_of", kind: "biological", target: "rena" }),
    ],
    ["グループの循環", /循環/, (s) => group(s, "kingdom").belongs_to.push({ id: "house_valk" })],
    ["所属の重複", /重複して所属/, (s) => group(s, "house_valk").members.push({ id: "kai", from: "vol2" })],
    ["期間が逆", /from が to より後/, (s) => (character(s, "rena").relations[5]!.from = "vol5")],
    ["終わりのない end_reveal_at", /to が必要/, (s) => delete character(s, "kai").relations[0]!.to],
    ["登場時の名前がない", /name と status/, (s) => delete character(s, "kai").states[0]!.name],
  ])("%s", (_name, expected, change) => {
    expect(messages(broken(change), "error").join("\n")).toMatch(expected);
  });

  it("安全でない外部リンクを拒む", () => {
    const kai = structuredClone(character(loadExample("ash-tower"), "kai"));
    kai.states[0]!.external_links = [{ label: { ja: "x" }, url: { ja: "javascript:alert(1)" } }];
    expect(characterSchema.safeParse(kai).success).toBe(false);
  });
});

describe("警告", () => {
  it.each<[string, RegExp, (s: SourceDataset) => void]>([
    ["訳がない", /訳がありません: en/, (s) => delete character(s, "kai").states[0]!.name!.en],
    ["登場前の開示", /登場より前/, (s) => (character(s, "gilbert").relations[0]!.reveal_at = "vol1")],
    ["主な所属が決まらない", /primary/, (s) => group(s, "royalist").members.push({ id: "kai", from: "vol4" })],
  ])("%s", (_name, expected, change) => {
    expect(messages(broken(change), "warning").join("\n")).toMatch(expected);
  });

  it("期間が重ならない再婚は指摘しない", () => {
    const source = broken((s) =>
      character(s, "kai").relations.push(
        { type: "spouse", target: "ira", to: "vol2" },
        { type: "spouse", target: "ira", from: "vol4" },
      ),
    );
    expect(messages(source, "error")).toEqual([]);
  });

  it('旧形式 "0.1" は読み込める警告を出し、build後も値を保つ', () => {
    const source = broken((s) => (s.meta.schema_version = "0.1"));
    expect(messages(source, "warning")).toContain('schema_version を "1.0" にしてください');
    const dataset = buildDataset(source);
    expect(dataset.meta.schema_version).toBe("0.1");
    expect(openDataset(JSON.stringify(dataset))).toEqual(dataset);
  });
});
