import type { Dataset, Period } from "../schema/schema.ts";
import { createTimeScale } from "../time/timeScale.ts";
import type { SourceDataset } from "./validate.ts";

/** 検証済みのデータを、省略された reveal_at を補って1つにまとめる。 */
export function buildDataset({ meta, characters, groups }: SourceDataset): Dataset {
  const scale = createTimeScale(meta);
  const groupAppear = new Map(groups.map((g) => [g.id, g.appear_at]));
  const characterAppear = new Map(characters.map((c) => [c.id, c.appear_at]));

  const latest = (times: (string | undefined)[]) =>
    times
      .filter((t) => t !== undefined)
      .reduce((a, b) => ((scale.start(b) ?? 0) > (scale.start(a) ?? 0) ? b : a));
  const withReveal = <T extends Period>(item: T, appear: (string | undefined)[]): T => ({
    ...item,
    reveal_at: item.reveal_at ?? latest([item.from, ...appear]),
  });

  return {
    meta,
    characters: characters.map(({ relations: _relations, ...c }) => ({
      ...c,
      states: c.states.map((s) => withReveal(s, [c.appear_at])),
    })),
    relations: characters.flatMap((c) =>
      c.relations.map((r, i) => ({
        ...withReveal(r, [c.appear_at, characterAppear.get(r.target)]),
        id: `${c.id}:${i}`,
        source: c.id,
      })),
    ),
    groups: groups.map((g) => ({
      ...g,
      states: g.states.map((s) => withReveal(s, [g.appear_at])),
      belongs_to: g.belongs_to.map((b) => withReveal(b, [g.appear_at, groupAppear.get(b.id)])),
      members: g.members.map((m) => withReveal(m, [g.appear_at, characterAppear.get(m.id)])),
      relations: g.relations.map((r) => withReveal(r, [g.appear_at, groupAppear.get(r.target)])),
    })),
  };
}
