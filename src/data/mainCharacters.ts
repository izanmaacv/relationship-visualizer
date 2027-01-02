import type { Dataset } from "../schema/schema.ts";
import { createTimeScale } from "../time/timeScale.ts";

export function hasMinorCharacters(dataset: Dataset): boolean {
  return dataset.characters.some(
    (character) =>
      character.importance === "minor" || character.states.some((state) => state.importance === "minor"),
  );
}

export function mainCharactersOnly(dataset: Dataset): Dataset {
  if (!hasMinorCharacters(dataset)) return dataset;

  const scale = createTimeScale(dataset.meta);
  const firstTime =
    dataset.meta.timeline_mode === "continuous"
      ? scale.start(dataset.meta.timeline.start)
      : scale.points[0]?.value;
  const isMinorFromAppearance = (character: Dataset["characters"][number]) =>
    character.states.some((state) => {
      if (state.from !== undefined || state.importance !== "minor") return false;
      if (state.reveal_at === undefined) return true;
      const revealAt = scale.start(state.reveal_at);
      const appearance = character.appear_at === undefined ? firstTime : scale.start(character.appear_at);
      return revealAt !== undefined && appearance !== undefined && revealAt <= appearance;
    });

  const characters = dataset.characters.filter(
    (character) =>
      !(
        (character.importance === "minor" || isMinorFromAppearance(character)) &&
        !character.states.some((state) => state.importance === "main")
      ),
  );
  const characterIds = new Set(characters.map((character) => character.id));
  const groupsById = new Map(dataset.groups.map((group) => [group.id, group]));
  const keptGroupIds = new Set(
    dataset.groups
      .filter((group) => group.members.some((member) => characterIds.has(member.id)))
      .map((group) => group.id),
  );
  const pending = [...keptGroupIds];
  for (let index = 0; index < pending.length; index++) {
    const group = groupsById.get(pending[index]!);
    for (const parent of group?.belongs_to ?? []) {
      if (groupsById.has(parent.id) && !keptGroupIds.has(parent.id)) {
        keptGroupIds.add(parent.id);
        pending.push(parent.id);
      }
    }
  }

  return {
    ...dataset,
    characters,
    relations: dataset.relations.filter(
      (relation) => characterIds.has(relation.source) && characterIds.has(relation.target),
    ),
    groups: dataset.groups
      .filter((group) => keptGroupIds.has(group.id))
      .map((group) => ({
        ...group,
        members: group.members.filter((member) => characterIds.has(member.id)),
        belongs_to: group.belongs_to.filter((parent) => keptGroupIds.has(parent.id)),
        relations: group.relations.filter((relation) => keptGroupIds.has(relation.target)),
      })),
  };
}
