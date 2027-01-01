import { describe, expect, it } from "vitest";
import { groupDetails } from "../src/app/groupDetails.ts";
import type { LayoutResult } from "../src/layout/types.ts";
import { createSnapshot } from "../src/time/snapshot.ts";
import { buildExample } from "./helpers.ts";

describe("グループ詳細", () => {
  it("subject_of を上位側では「従属させている」、下位側では「従属」と表示する", () => {
    const data = buildExample("twin-crowns");
    const source = createSnapshot(data, { time: 5, spoilerGuard: true });
    const template = source.groups[0]!;
    const groups = [
      {
        ...template,
        id: "upper",
        name: { ja: "上位", en: "Upper" },
        category: "nation" as const,
        parents: [],
        members: [],
        relations: [],
      },
      {
        ...template,
        id: "lower",
        name: { ja: "下位", en: "Lower" },
        category: "nation" as const,
        parents: [],
        members: [],
        relations: [],
      },
    ];
    const snapshot = { ...source, characters: [], groups };
    const layout: LayoutResult = {
      nodes: [],
      edges: [],
      regions: groups.map((group, index) => ({
        groupId: group.id,
        x: index * 100,
        y: 0,
        radius: 50,
        depth: 0,
        count: 0,
        own: 0,
      })),
      groupEdges: [{ key: "subject_of:upper|lower", type: "subject_of", source: "upper", target: "lower" }],
    };
    const upper = groupDetails(snapshot, layout, data.meta, "nation", "upper", new Set())!;
    const lower = groupDetails(snapshot, layout, data.meta, "nation", "lower", new Set())!;

    expect(upper.relations[0]?.label).toEqual({ ja: "従属させている", en: "Has subject" });
    expect(lower.relations[0]?.label).toEqual({ ja: "従属", en: "Subject of" });
  });
});
