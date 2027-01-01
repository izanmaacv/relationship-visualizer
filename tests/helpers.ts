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

export function dissolvingGroupDataset(): Dataset {
  const data = buildExample("ash-tower");
  data.characters = data.characters.slice(0, 2).map((person, index) => ({
    ...structuredClone(person),
    id: `p${index}`,
    appear_at: "vol1",
    states: [{ from: "vol1", name: { ja: `人物${index}`, en: `Person ${index}` }, status: "alive" }],
  }));
  data.relations = [];
  const template = structuredClone(data.groups[0]!);
  const group: Dataset["groups"][number] = {
    ...template,
    id: "dissolving",
    category: "nation",
    appear_at: "vol1",
    states: [
      { from: "vol1", name: { ja: "存続中", en: "Active" }, status: "active" },
      { from: "vol2", reveal_at: "vol3", name: { ja: "解散", en: "Dissolved" }, status: "dissolved" },
      { from: "vol4", name: { ja: "再結成", en: "Reactivated" }, status: "active" },
    ],
    belongs_to: [],
    members: [
      { id: "p0", from: "vol1" },
      { id: "p1", from: "vol1", to: "vol1" },
    ],
    relations: [],
  };
  const child: Dataset["groups"][number] = {
    ...structuredClone(template),
    id: "child",
    category: "nation",
    appear_at: "vol1",
    states: [{ from: "vol1", name: { ja: "子グループ", en: "Child group" }, status: "active" }],
    belongs_to: [{ id: "dissolving" }],
    members: [],
    relations: [{ type: "ally", target: "dissolving" }],
  };
  data.groups = [group, child];
  return data;
}

export function messages(source: SourceDataset, level: "error" | "warning"): string[] {
  return validateDataset(source).filter((i) => i.level === level).map((i) => i.message);
}
