import { describe, expect, it } from "vitest";
import { mainCharactersOnly, hasMinorCharacters } from "../src/data/mainCharacters.ts";
import type { Dataset } from "../src/schema/schema.ts";
import { buildExample } from "./helpers.ts";

function datasetWithMinor() {
  const dataset = buildExample("ash-tower");
  const main = structuredClone(dataset.characters[0]!);
  const minor = { ...structuredClone(dataset.characters[1]!), id: "minor", importance: "minor" as const };
  const template = structuredClone(dataset.groups[0]!);
  const group = (
    id: string,
    members: Dataset["groups"][number]["members"],
    belongs_to: Dataset["groups"][number]["belongs_to"] = [],
    relations: Dataset["groups"][number]["relations"] = [],
  ): Dataset["groups"][number] => ({
    ...structuredClone(template),
    id,
    category: "nation",
    belongs_to,
    members,
    relations,
  });

  dataset.characters = [main, minor];
  dataset.relations = [{ id: "minor_friend", type: "friend", source: minor.id, target: main.id }];
  dataset.groups = [
    group("parent", [{ id: minor.id }], [], [{ type: "ally", target: "minor_only" }]),
    group(
      "child",
      [{ id: main.id }, { id: minor.id }],
      [{ id: "parent" }, { id: "missing_group" }],
      [{ type: "ally", target: "minor_only" }],
    ),
    group("minor_only", [{ id: minor.id }]),
  ];
  return { dataset, mainId: main.id };
}

describe("mainCharactersOnly", () => {
  it("removes minor people, their relations, and groups without kept members or descendants", () => {
    const { dataset, mainId } = datasetWithMinor();

    expect(hasMinorCharacters(dataset)).toBe(true);
    const filtered = mainCharactersOnly(dataset);

    expect(filtered.characters.map((character) => character.id)).toEqual([mainId]);
    expect(filtered.relations).toEqual([]);
    expect(filtered.groups.map((group) => group.id)).toEqual(["parent", "child"]);
    expect(filtered.groups.find((group) => group.id === "parent")?.members).toEqual([]);
    expect(filtered.groups.find((group) => group.id === "child")).toMatchObject({
      members: [{ id: mainId }],
      belongs_to: [{ id: "parent" }],
      relations: [],
    });
    expect(filtered.groups.find((group) => group.id === "parent")?.relations).toEqual([]);
    expect(filtered.meta).toBe(dataset.meta);
  });

  it("keeps explicit and implicit main people and only relationships between them", () => {
    const { dataset, mainId } = datasetWithMinor();
    const explicitMain = { ...dataset.characters[0]!, id: "explicit_main", importance: "main" as const };
    const keptRelation = {
      id: "main_friend",
      type: "friend",
      source: mainId,
      target: explicitMain.id,
      label: { ja: "友人" },
      from: "vol2",
      to: "vol3",
      reveal_at: "vol2",
      strength: 4,
    };
    dataset.characters.push(explicitMain);
    dataset.relations.push(keptRelation, { id: "friend_of_minor", type: "friend", source: mainId, target: "minor" });
    const original = structuredClone(dataset);

    const filtered = mainCharactersOnly(dataset);

    expect(filtered.characters).toEqual(original.characters.filter((person) => person.id !== "minor"));
    expect(filtered.relations).toEqual([original.relations.find((relation) => relation.id === "main_friend")]);
    expect(dataset).toEqual(original);
  });

  it("keeps all ancestors across time and preserves retained group links and membership attributes", () => {
    const { dataset, mainId } = datasetWithMinor();
    const [parent, child] = dataset.groups;
    const grandparent = { ...parent!, id: "grandparent", members: [], relations: [] };
    const laterParent = { ...grandparent, id: "later_parent" };
    const membership = { id: mainId, role: { ja: "代表" }, primary: true, from: "vol2", to: "vol4", reveal_at: "vol3" };
    const groupRelation = { type: "ally" as const, target: grandparent.id, from: "vol2", label: { ja: "盟友" } };
    const parentLinks = [
      { id: parent!.id, from: "vol2", to: "vol3" },
      { id: laterParent.id, from: "vol4", reveal_at: "vol4" },
    ];
    parent!.belongs_to = [{ id: grandparent.id }];
    child!.belongs_to = parentLinks;
    child!.members = [membership, { id: "minor" }];
    child!.relations.push(groupRelation);
    dataset.groups.push(grandparent, laterParent);
    const original = structuredClone(dataset);
    const expectedChild = original.groups[1]!;

    const { groups } = mainCharactersOnly(dataset);

    expect(groups.map((group) => group.id)).toEqual(["parent", "child", "grandparent", "later_parent"]);
    expect(groups[0]?.belongs_to).toEqual([{ id: grandparent.id }]);
    expect(groups[1]).toMatchObject({
      members: [expectedChild.members[0]],
      belongs_to: expectedChild.belongs_to,
      relations: [expectedChild.relations[1]],
    });
    expect(dataset).toEqual(original);
  });

  it("produces an empty view when every person is minor", () => {
    const { dataset } = datasetWithMinor();
    dataset.characters.forEach((person) => { person.importance = "minor"; });

    expect(mainCharactersOnly(dataset)).toEqual({
      meta: dataset.meta,
      characters: [],
      groups: [],
      relations: [],
    });
  });

  it("returns equivalent data when there are no minor people", () => {
    const dataset = buildExample("ash-tower");

    expect(hasMinorCharacters(dataset)).toBe(false);
    expect(mainCharactersOnly(dataset)).toEqual(dataset);
    expect(mainCharactersOnly(dataset)).toBe(dataset);
  });
});
