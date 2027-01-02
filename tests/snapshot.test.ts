import { describe, expect, it } from "vitest";
import { buildDataset } from "../src/data/build.ts";
import { mainCharactersOnly } from "../src/data/mainCharacters.ts";
import { personDetails } from "../src/app/personDetails.ts";
import type { Dataset } from "../src/schema/schema.ts";
import { createSnapshot } from "../src/time/snapshot.ts";
import { createTimeScale } from "../src/time/timeScale.ts";
import { buildExample, dissolvingGroupDataset, loadExample } from "./helpers.ts";

const dataset = buildExample("ash-tower");
const { points } = createTimeScale(dataset.meta);

/** 全5巻の値を並べる。examples/ash-tower/README.md の表と対応する。 */
function across<T>(spoilerGuard: boolean, pick: (s: ReturnType<typeof createSnapshot>) => T): T[] {
  return points.map(({ value }) => pick(createSnapshot(dataset, { time: value, spoilerGuard })));
}
const person = (id: string) => (s: ReturnType<typeof createSnapshot>) =>
  s.characters.find((c) => c.id === id);
const between = (source: string, target: string) => (s: ReturnType<typeof createSnapshot>) =>
  s.relations
    .filter((r) => r.source === source && r.target === target)
    .map((r) => r.kind ?? r.type)
    .join("+");

describe("見本の正解表", () => {
  it("表示される人数", () => {
    expect(across(true, (s) => s.characters.length)).toEqual([4, 5, 5, 5, 5]);
    expect(across(false, (s) => s.characters.length)).toEqual([5, 5, 5, 5, 5]);
  });

  it.each([true, false])("主人公の改名（ネタバレ防止: %s）", (guard) => {
    expect(across(guard, (s) => person("rena")(s)?.name.ja)).toEqual([
      "レナ",
      "レナ",
      "レナーテ・ヴァルク",
      "レナーテ・ヴァルク",
      "レナーテ・ヴァルク",
    ]);
  });

  it("誤って信じられていた実母", () => {
    const pick = between("rena", "ira");
    expect(across(true, pick)).toEqual(["biological", "biological", "biological", "biological", "foster"]);
    expect(across(false, pick)).toEqual(Array(5).fill("foster"));
  });

  it("秘密の実母", () => {
    const pick = between("rena", "sylvia");
    expect(across(true, pick)).toEqual(["", "", "", "", "biological"]);
    expect(across(false, pick)).toEqual(Array(5).fill("biological"));
  });

  it.each([true, false])("養子と継承（ネタバレ防止: %s）", (guard) => {
    expect(across(guard, between("rena", "gilbert"))).toEqual([
      "",
      "",
      "adoptive",
      "adoptive+succeeds",
      "adoptive+succeeds",
    ]);
  });

  it("終わりが後で判明する主従", () => {
    const pick = between("kai", "gilbert");
    expect(across(true, pick)).toEqual(["serves", "serves", "serves", "", ""]);
    expect(across(false, pick)).toEqual(["serves", "serves", "", "", ""]);
  });

  it("密偵の肩書", () => {
    const pick = (s: ReturnType<typeof createSnapshot>) => person("kai")(s)?.title?.ja;
    const [knight, spy, officer] = ["ヴァルク家の騎士", "灰の同盟の密偵", "灰の同盟の幹部"];
    expect(across(true, pick)).toEqual([knight, knight, knight, officer, officer]);
    expect(across(false, pick)).toEqual([knight, spy, spy, officer, officer]);
  });

  it("生死と失踪", () => {
    const status = (id: string) => (s: ReturnType<typeof createSnapshot>) => person(id)(s)?.status;
    expect(across(true, status("ira"))).toEqual(["alive", "alive", "missing", "missing", "alive"]);
    expect(across(false, status("ira"))).toEqual(Array(5).fill("alive"));
    expect(across(true, status("gilbert"))).toEqual(["alive", "alive", "alive", "dead", "dead"]);
  });

  it("グループの改名と密偵の所属", () => {
    const league = (s: ReturnType<typeof createSnapshot>) => s.groups.find((g) => g.id === "ash_league");
    const [band, name] = ["正体不明の一団", "灰の同盟"];
    expect(across(true, (s) => league(s)?.name.ja)).toEqual([undefined, band, band, name, name]);
    expect(across(false, (s) => league(s)?.name.ja)).toEqual(Array(5).fill(name));
    expect(across(true, (s) => league(s)?.members.length)).toEqual([undefined, 0, 0, 1, 1]);
  });
});

describe("時点ごとの主要人物フィルター", () => {
  const timeAt = (data: Dataset, id: string) =>
    createTimeScale(data.meta).points.find((point) => point.id === id)!.value;

  it("状態で脇役になった人物とその関係だけを、その時点から隠す", () => {
    const data = buildExample("ash-tower");
    const kai = data.characters.find((character) => character.id === "kai")!;
    kai.states.push({ from: "vol3", importance: "minor" });
    data.relations.push({ id: "importance_friend", type: "friend", source: "kai", target: "rena" });
    const reduced = mainCharactersOnly(data);
    const at = (point: string, characters: "all" | "main") =>
      createSnapshot(reduced, { time: timeAt(data, point), spoilerGuard: true, characters });

    expect(at("vol1", "main").characters.some((character) => character.id === "kai")).toBe(true);
    expect(at("vol3", "main").characters.some((character) => character.id === "kai")).toBe(false);
    expect(at("vol3", "all").characters.some((character) => character.id === "kai")).toBe(true);
    expect(at("vol3", "main").relations.some((relation) => relation.id === "importance_friend")).toBe(false);
    expect(at("vol3", "all").relations.some((relation) => relation.id === "importance_friend")).toBe(true);
  });

  it("hides all-minor and empty groups, but keeps ancestors for kept children and groups with late main members", () => {
    const data = buildExample("ash-tower");
    const kai = data.characters.find((character) => character.id === "kai")!;
    kai.states.push({ from: "vol3", importance: "minor" });
    const late = {
      ...structuredClone(data.characters[0]!),
      id: "late",
      appear_at: "vol3",
      states: [{ from: "vol1", name: { ja: "遅れて登場", en: "Late arrival" }, status: "alive" as const }],
      relations: [],
    };
    const template = structuredClone(data.groups[0]!);
    const group = (
      id: string,
      members: Dataset["groups"][number]["members"],
      belongs_to: Dataset["groups"][number]["belongs_to"] = [],
    ): Dataset["groups"][number] => ({
      ...structuredClone(template),
      id,
      category: "nation",
      appear_at: "vol1",
      states: [{ from: "vol1", name: { ja: id, en: id }, status: "active" }],
      belongs_to,
      members,
      relations: [],
    });
    data.characters.push(late);
    data.groups = [
      group("only_kai", [{ id: "kai", from: "vol4" }]),
      group("parent", [{ id: "kai" }]),
      group("child", [{ id: "rena" }], [{ id: "parent", from: "vol1" }]),
      group("late_group", [{ id: "late" }]),
      group("empty_group", []),
    ];
    const at = (point: string) =>
      createSnapshot(data, { time: timeAt(data, point), spoilerGuard: true, characters: "main" });
    const first = at("vol1");
    const later = at("vol3");
    const all = createSnapshot(data, { time: timeAt(data, "vol3"), spoilerGuard: true, characters: "all" });

    expect(first.groups.map((group) => group.id)).toContain("only_kai");
    expect(first.groups.find((group) => group.id === "late_group")?.members).toEqual([]);
    expect(first.groups.map((group) => group.id)).not.toContain("empty_group");
    expect(later.groups.map((group) => group.id)).not.toContain("only_kai");
    expect(later.groups.map((group) => group.id)).toEqual(["parent", "child", "late_group"]);
    expect(later.groups.find((group) => group.id === "child")?.parents).toEqual(["parent"]);
    expect(all.groups.map((group) => group.id)).toContain("only_kai");
    expect(all.groups.map((group) => group.id)).toContain("empty_group");
  });

  it("hides a memberless parent after its only kept child becomes minor", () => {
    const data = buildExample("ash-tower");
    const permanentMinor = data.characters.find((character) => character.id === "ira")!;
    permanentMinor.importance = "minor";
    const kai = data.characters.find((character) => character.id === "kai")!;
    kai.states.push({ from: "vol3", importance: "minor" });
    const template = structuredClone(data.groups[0]!);
    const group = (
      id: string,
      members: Dataset["groups"][number]["members"],
      belongs_to: Dataset["groups"][number]["belongs_to"] = [],
    ): Dataset["groups"][number] => ({
      ...structuredClone(template),
      id,
      category: "nation",
      appear_at: "vol1",
      states: [{ from: "vol1", name: { ja: id, en: id }, status: "active" }],
      belongs_to,
      members,
      relations: [],
    });
    data.groups = [
      group("parent", [{ id: "ira" }]),
      group("child", [{ id: "kai" }], [{ id: "parent", from: "vol1" }]),
    ];
    const reduced = mainCharactersOnly(data);
    const at = (point: string) =>
      createSnapshot(reduced, { time: timeAt(data, point), spoilerGuard: true, characters: "main" });

    expect(reduced.groups.find((group) => group.id === "parent")?.members).toEqual([]);
    expect(at("vol1").groups.map((group) => group.id)).toEqual(["parent", "child"]);
    expect(at("vol3").groups.map((group) => group.id)).toEqual([]);
  });

  it("keeps a top-level minor who becomes main later and applies the state value", () => {
    const data = buildExample("ash-tower");
    const kai = data.characters.find((character) => character.id === "kai")!;
    kai.importance = "minor";
    kai.states.push({ from: "vol3", importance: "main" });
    const reduced = mainCharactersOnly(data);
    const at = (point: string) =>
      createSnapshot(reduced, { time: timeAt(data, point), spoilerGuard: true, characters: "main" });

    expect(reduced.characters.some((character) => character.id === "kai")).toBe(true);
    expect(at("vol2").characters.some((character) => character.id === "kai")).toBe(false);
    expect(at("vol3").characters.some((character) => character.id === "kai")).toBe(true);
  });

  it("uses the spoiler-visible importance state", () => {
    const data = buildExample("ash-tower");
    const kai = data.characters.find((character) => character.id === "kai")!;
    kai.states.push({ from: "vol3", reveal_at: "vol4", importance: "minor" });
    const reduced = mainCharactersOnly(data);
    const at = (point: string, spoilerGuard: boolean) =>
      createSnapshot(reduced, { time: timeAt(data, point), spoilerGuard, characters: "main" });

    expect(at("vol3", true).characters.some((character) => character.id === "kai")).toBe(true);
    expect(at("vol3", false).characters.some((character) => character.id === "kai")).toBe(false);
    expect(at("vol4", true).characters.some((character) => character.id === "kai")).toBe(false);
  });
});

describe("解散したグループ", () => {
  const data = dissolvingGroupDataset();
  const scale = createTimeScale(data.meta);
  const time = (id: string) => scale.points.find((point) => point.id === id)!.value;
  const at = (id: string, spoilerGuard = true) => createSnapshot(data, { time: time(id), spoilerGuard });

  it("解散状態の判明までは残り、判明後に隠れ、後の再結成で戻る", () => {
    expect(at("vol1").groups.find((group) => group.id === "dissolving")?.members.map((m) => m.id)).toEqual(["p0", "p1"]);
    expect(at("vol2").groups.map((group) => group.id)).toContain("dissolving");
    expect(at("vol2", false).groups.map((group) => group.id)).not.toContain("dissolving");
    const dissolved = at("vol3");
    expect(dissolved.groups.map((group) => group.id)).not.toContain("dissolving");
    expect(dissolved.groups.find((group) => group.id === "child")).toMatchObject({ parents: [], relations: [] });
    expect(personDetails(dissolved, data.meta, "p0")?.groups.map((group) => group.id)).not.toContain("dissolving");
    expect(at("vol4").groups.find((group) => group.id === "dissolving")?.name.ja).toBe("再結成");
  });
});

describe("兄弟の補完", () => {
  const source = loadExample("ash-tower");
  source.characters.find((c) => c.id === "kai")!.relations.push({
    type: "child_of",
    target: "sylvia",
    kind: "biological",
  });
  const secret = buildDataset(source);
  const siblings = (time: number) =>
    createSnapshot(secret, { time, spoilerGuard: true }).relations.filter((r) => r.derived);

  it("秘密の親が判明するまで、兄弟であることも隠す", () => {
    expect(siblings(4)).toEqual([]);
    expect(siblings(5)).toMatchObject([{ source: "kai", target: "rena", kind: "blood" }]);
  });
});

describe("年で進む作品", () => {
  const years = (start: string, end: string) =>
    createTimeScale({
      schema_version: "1.0",
      id: "years",
      title: { ja: "年" },
      default_lang: "ja",
      supported_langs: ["ja"],
      timeline_mode: "continuous",
      timeline: { start, end, step: "year" },
    });
  const scale = years("-0002", "0001");

  it("年の途中で終わるなら、最後の時点もその日で終わる", () => {
    const { points, start, end } = years("1580", "1582-06-21");
    expect(points.map((p) => p.id)).toEqual(["1580", "1581", "1582"]);
    expect(points.at(-1)!.value).toBe(end("1582-06-21"));
    expect(points.at(-1)!.value).toBeLessThan(start("1582-06-22")!);
  });

  it("開始が終わりより後なら、同じ年でも時点を作らない", () => {
    expect(years("1582-06", "1582-05").points).toEqual([]);
  });

  it("長さは1万年まで", () => {
    expect(years("0001", "10000").points).toHaveLength(10_000);
    expect(years("0001", "10001").points).toEqual([]);
    expect(years("1485", "15581231").points).toEqual([]);
  });

  it("存在しない日付は時点にならない", () => {
    for (const date of ["1533-02-30", "1533-02-29", "1533-04-31", "1533-13", "1533-06-00"]) {
      expect(scale.start(date)).toBeUndefined();
    }
    for (const date of ["1532-02-29", "1500-02-29", "1533-12-31"]) {
      expect(scale.start(date)).toBeDefined();
    }
    expect(scale.end("1533-02")!).toBeLessThan(scale.start("1533-03")!);
  });

  it("紀元前をまたいで並ぶ", () => {
    expect(scale.points.map((p) => p.id)).toEqual(["-0002", "-0001", "0000", "0001"]);
    expect(scale.start("-0044")!).toBeLessThan(scale.start("-0043")!);
  });

  it("年だけの to は年末まで含み、不正な日付は受け付けない", () => {
    expect(scale.end("1582")!).toBeGreaterThan(scale.start("1582-06-21")!);
    expect(scale.start("1534~")).toBe(scale.start("1534-01-01"));
    expect(scale.start("1582-13")).toBeUndefined();
  });
});

describe("25人の見本", () => {
  const crowns = buildExample("twin-crowns");
  const find = (id: string, time: number, spoilerGuard: boolean) =>
    createSnapshot(crowns, { time, spoilerGuard }).characters.find((c) => c.id === id);

  it("結婚と養子入りは、その巻まで説明に出ない", () => {
    expect(find("adele", 3, true)?.summary?.ja).not.toContain("結婚");
    expect(find("adele", 4, true)?.summary?.ja).toContain("結婚");
    expect(find("johanna", 1, true)?.summary?.ja).not.toContain("養子");
    expect(find("johanna", 2, true)?.summary?.ja).toContain("養子");
  });

  it("エミールは、ネタバレ防止OFFでも生まれる前には出ない", () => {
    expect(find("emil", 5, false)).toBeUndefined();
    expect(find("emil", 6, false)).toBeDefined();
  });

  it("ルーカスの出自は、判明した巻で説明に出る", () => {
    expect(find("lukas", 4, true)?.summary?.ja).not.toContain("隠し子");
    expect(find("lukas", 5, true)?.summary?.ja).toContain("隠し子");
    expect(find("lukas", 2, false)?.summary?.ja).toContain("隠し子");
  });
});
