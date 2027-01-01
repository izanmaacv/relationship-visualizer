import { describe, expect, it } from "vitest";
import { computeLayout } from "../src/layout/engine.ts";
import { allGroups, NO_GROUP, occupiedFrames, shownPeople, shownRegions, toggleGroup } from "../src/app/groupFilter.ts";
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
});
