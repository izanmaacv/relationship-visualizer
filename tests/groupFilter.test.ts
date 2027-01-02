import { describe, expect, it } from "vitest";
import { groupDetails } from "../src/app/groupDetails.ts";
import { mainCharactersOnly } from "../src/data/mainCharacters.ts";
import { computeLayout } from "../src/layout/engine.ts";
import { allGroups, hideGroups, NO_GROUP, occupiedFrames, shownPeople, shownRegions, toggleGroup } from "../src/app/groupFilter.ts";
import { createSnapshot } from "../src/time/snapshot.ts";
import { buildExample } from "./helpers.ts";

const crowns = buildExample("twin-crowns");
const at = (time: number) => createSnapshot(crowns, { time, spoilerGuard: true });

describe("グループのタグ", () => {
  it("すべてオンなら全員、すべてオフなら誰も出ない", () => {
    expect(shownPeople(at(5), new Set()).size).toBe(at(5).characters.length);
    expect(shownPeople(at(5), allGroups(crowns)).size).toBe(0);
  });

  it("オフのグループだけに属する人を隠し、ほかのオンのグループにも属する人は残す", () => {
    const shown = shownPeople(at(5), toggleGroup(crowns, new Set(), "house_elster"));
    expect(shown).not.toContain("otto");
    expect(shown).toContain("adele");
    expect(shown).toContain("viktor");
  });

  it("上位グループは下位グループごと切り替え、後の巻で現れる下位グループにも効く", () => {
    const off = toggleGroup(crowns, new Set(), "rhoden");
    expect(off).toContain("house_rhoden");
    expect(shownPeople(at(5), off)).not.toContain("felix");
    expect(off).toContain("leopold_party");
    expect(toggleGroup(crowns, off, "rhoden").size).toBe(0);
  });

  it("主要人物のみでも、除外された下位グループをタグ操作に含める", () => {
    const dataset = structuredClone(crowns);
    const minor = {
      ...structuredClone(dataset.characters.find((person) => person.id === "otto")!),
      id: "filter_minor",
      importance: "minor" as const,
    };
    const template = structuredClone(dataset.groups[0]!);
    const period = dataset.groups.find((group) => group.belongs_to.length > 0)!.belongs_to[0]!;
    const parent = {
      ...structuredClone(template),
      id: "filter_parent",
      belongs_to: [],
      members: [{ id: "ragnar" }],
      relations: [],
    };
    const child = {
      ...structuredClone(template),
      id: "filter_child",
      belongs_to: [{ ...period, id: "filter_parent" }],
      members: [{ id: minor.id }],
      relations: [],
    };
    dataset.characters.push(minor);
    dataset.groups.push(parent, child);

    const filtered = mainCharactersOnly(dataset);
    expect(filtered.groups.some((group) => group.id === child.id)).toBe(false);
    expect(toggleGroup(dataset, new Set(), parent.id)).toContain(child.id);
    expect(allGroups(dataset)).toContain(child.id);
    expect(toggleGroup(filtered, new Set(), parent.id)).not.toContain(child.id);
  });

  it("下位グループだけをオンにすると、上位の囲みも残す", () => {
    const only = toggleGroup(crowns, allGroups(crowns), "house_garm");
    expect([...shownPeople(at(5), only)].sort()).toEqual(["iselda", "ragnar", "sigrid"]);
    expect([...shownRegions(at(5), only)].sort()).toEqual(["garm_empire", "house_garm"]);
  });

  it("所属のない人は「所属なし」で切り替える", () => {
    const snapshot = at(5);
    const loner = { ...snapshot, groups: snapshot.groups.map((g) => ({ ...g, members: g.members.filter((m) => m.id !== "greta") })) };
    expect(shownPeople(loner, new Set())).toContain("greta");
    expect(shownPeople(loner, new Set([NO_GROUP]))).not.toContain("greta");
  });

  it("表示する人がいなくなった枠は消す", () => {
    const { layout } = computeLayout(crowns, { mode: "network", time: 5, spoilerGuard: true, lang: "ja" });
    const frames = (people: string[]) =>
      occupiedFrames(layout.frames!, layout.nodes.filter((n) => people.includes(n.id))).map((f) => f.groupId).sort();
    expect(frames([])).toEqual([]);
    expect(frames(["ragnar"])).toEqual(["garm_empire", "house_garm"]);
    expect(frames(["konrad"])).toEqual(["garm_empire"]);
  });

  it("グループ詳細の一覧ではタグで隠した人を除き、領域の人数は保つ", () => {
    const snapshot = at(5);
    const { layout } = computeLayout(crowns, {
      mode: "faction",
      groupBy: "house",
      time: 5,
      spoilerGuard: true,
      lang: "ja",
    });
    const all = new Set(snapshot.characters.map((person) => person.id));
    const before = groupDetails(snapshot, layout, crowns.meta, "house", "house_elster", all)!;
    const off = toggleGroup(crowns, new Set(), "house_elster");
    const shown = shownPeople(snapshot, off);
    const after = groupDetails(snapshot, layout, crowns.meta, "house", "house_elster", shown)!;

    expect(before.members.map((person) => person.id)).toContain("otto");
    expect(shown.has("otto")).toBe(false);
    expect(after.members.map((person) => person.id)).not.toContain("otto");
    expect(after.count).toBe(before.count);
  });

  it("オフのグループと未所属の領域を隠し、接続する派生線も隠す", () => {
    const snapshot = at(5);
    const regions = [
      { groupId: "rhoden", x: 0, y: 0, radius: 80, depth: 0, count: 1, own: 1 },
      { groupId: "garm_empire", x: 200, y: 0, radius: 80, depth: 0, count: 1, own: 1 },
      { groupId: NO_GROUP, x: 400, y: 0, radius: 80, depth: 0, count: 1, own: 1, unassigned: true as const },
    ];
    const layout = {
      nodes: [],
      edges: [],
      regions,
      groupEdges: [
        {
          key: "derived:rhoden|garm_empire:cooperation",
          type: "derived",
          source: "rhoden",
          target: "garm_empire",
          derived: { kind: "cooperation" as const, count: 2 },
        },
      ],
    };
    const isolated = { ...snapshot, groups: snapshot.groups.map((group) => ({ ...group, parents: [] })) };
    const filtered = hideGroups(
      {
        layout,
        snapshot: isolated,
        request: { mode: "faction", time: 5, spoilerGuard: true, lang: "ja" },
      } as Parameters<typeof hideGroups>[0],
      new Set(["rhoden", NO_GROUP]),
    );
    expect(filtered.regions.map((region) => region.groupId)).toEqual(["garm_empire"]);
    expect(filtered.groupEdges).toEqual([]);
  });
});
