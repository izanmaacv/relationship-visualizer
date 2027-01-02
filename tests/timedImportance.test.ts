import { describe, expect, it } from "vitest";
import { mainCharactersOnly } from "../src/data/mainCharacters.ts";
import { createSnapshot } from "../src/time/snapshot.ts";
import { createTimeScale } from "../src/time/timeScale.ts";
import { buildExample } from "./helpers.ts";

describe("time-dependent character importance", () => {
  it("keeps a person main until a from-less minor state is revealed", () => {
    const data = buildExample("ash-tower");
    const kai = data.characters.find((character) => character.id === "kai")!;
    delete kai.importance;
    kai.states = [
      { ...kai.states[0]!, from: undefined, reveal_at: undefined },
      { importance: "minor", reveal_at: "vol2" },
    ];
    const reduced = mainCharactersOnly(data);
    const scale = createTimeScale(data.meta);
    const timeAt = (point: string) => scale.points.find((item) => item.id === point)!.value;
    const at = (point: string) =>
      createSnapshot(reduced, { time: timeAt(point), spoilerGuard: true, characters: "main" });

    expect(reduced.characters.some((character) => character.id === "kai")).toBe(true);
    expect(at("vol1").characters.some((character) => character.id === "kai")).toBe(true);
    expect(at("vol2").characters.some((character) => character.id === "kai")).toBe(false);
  });
});
