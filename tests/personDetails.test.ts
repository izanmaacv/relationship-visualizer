import { describe, expect, it } from "vitest";
import { personDetails } from "../src/app/personDetails.ts";
import { createSnapshot } from "../src/time/snapshot.ts";
import { buildExample } from "./helpers.ts";

const crowns = buildExample("twin-crowns");
const details = (id: string, time: number, spoilerGuard = true) =>
  personDetails(createSnapshot(crowns, { time, spoilerGuard }), crowns.meta, id);

const relations = (id: string, time: number, spoilerGuard = true) =>
  Object.fromEntries(
    details(id, time, spoilerGuard)!.relations.map((s) => [
      s.label.ja,
      s.people.map((p) => [p.id, ...p.notes.map((n) => n.ja)].join(" ")).sort(),
    ]),
  );

describe("詳細パネル", () => {
  it("親子を、開いた人から見た言い方で出す", () => {
    expect(relations("lukas", 2)["親"]).toEqual(["greta 育ての親子", "johanna 養子縁組", "viktor 養子縁組"]);
    expect(relations("greta", 2)["子"]).toEqual(["lukas 育ての親子"]);
    expect(relations("greta", 2)["親"]).toBeUndefined();
    expect(Object.keys(relations("leopold", 5)).slice(0, 2)).toEqual(["親", "子"]);
  });

  it("まだ判明していない関係は、どちらの人を開いても出さない", () => {
    expect(relations("lukas", 4)["親"]).not.toContain("leopold");
    expect(relations("leopold", 4)["子"] ?? []).not.toContain("lukas");
    expect(relations("lukas", 5)["親"]).toContain("leopold");
    expect(relations("leopold", 5)["子"]).toContain("lukas");
    expect(relations("lukas", 4, false)["親"]).toContain("leopold");
  });

  it("その時点の身分と所属を出す", () => {
    expect(details("lukas", 1)!.rank?.ja).toBe("平民");
    expect(details("lukas", 2)!.rank?.ja).toBe("貴族");
    const groups = (time: number) => details("lukas", time)!.groups.map((g) => g.id);
    expect(groups(1)).not.toContain("house_elster");
    expect(groups(2)).toContain("house_elster");
  });

  it("血縁、恋愛、主従、敵対の順に並べる", () => {
    const order = ["kinship", "romance", "political", "social", "hostile", "other"];
    for (const { id } of crowns.characters) {
      const seen = (details(id, 5)?.relations ?? []).map((s) => order.indexOf(s.style.category));
      expect(seen).toEqual([...seen].sort((a, b) => a - b));
    }
  });

  it("まだ登場していない人は開けない", () => {
    expect(details("masked", 1)).toBeUndefined();
  });
});
