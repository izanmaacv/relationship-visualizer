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

  it("returns equivalent data when there are no minor people", () => {
    const dataset = buildExample("ash-tower");

    expect(hasMinorCharacters(dataset)).toBe(false);
    expect(mainCharactersOnly(dataset)).toEqual(dataset);
  });

  it("keeps a top-level minor who becomes main in a later state", () => {
    const dataset = buildExample("ash-tower");
    const character = dataset.characters.find((person) => person.id === "kai")!;
    character.importance = "minor";
    character.states.push({ from: "vol3", importance: "main" });

    expect(hasMinorCharacters(dataset)).toBe(true);
    expect(mainCharactersOnly(dataset).characters.some((person) => person.id === character.id)).toBe(true);
  });

  it("removes a base-state minor who never becomes main", () => {
    const dataset = buildExample("ash-tower");
    const character = dataset.characters.find((person) => person.id === "kai")!;
    character.states = [{ ...character.states[0]!, from: undefined, reveal_at: undefined, importance: "minor" }];
    dataset.characters = [character];

    expect(mainCharactersOnly(dataset).characters).toEqual([]);
  });
});
