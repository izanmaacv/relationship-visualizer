import type { Character, Dataset, DatasetRelation, Group, Period } from "../schema/schema.ts";
import { createTimeScale, type TimeScale } from "./timeScale.ts";

type CharacterState = Omit<Character["states"][number], "from" | "reveal_at">;
type GroupState = Omit<Group["states"][number], "from" | "reveal_at">;

export interface VisibleCharacter extends CharacterState {
  id: string;
  name: NonNullable<CharacterState["name"]>;
  birth?: Character["birth"];
}

export interface VisibleRelation extends DatasetRelation {
  /** 共通の親から補った兄弟関係 */
  derived?: true;
}

export interface VisibleGroup extends GroupState {
  id: string;
  name: NonNullable<GroupState["name"]>;
  category: Group["category"];
  color: string;
  parents: string[];
  members: Pick<Group["members"][number], "id" | "role" | "primary">[];
  relations: Pick<Group["relations"][number], "type" | "target" | "label">[];
}

export interface Snapshot {
  characters: VisibleCharacter[];
  relations: VisibleRelation[];
  groups: VisibleGroup[];
}

export interface SnapshotOptions {
  time: number;
  spoilerGuard: boolean;
  characters?: "all" | "main";
}

const start = (scale: TimeScale, time: string | undefined) =>
  time === undefined ? -Infinity : (scale.start(time) ?? Infinity);

export function isActive(scale: TimeScale, item: Period, { time, spoilerGuard }: SnapshotOptions) {
  if (time < start(scale, item.from)) return false;
  if (spoilerGuard && time < start(scale, item.reveal_at)) return false;
  if (item.believed_until) return spoilerGuard && time < start(scale, item.believed_until);
  if (item.to === undefined || time <= (scale.end(item.to) ?? -Infinity)) return true;
  return spoilerGuard && item.end_reveal_at !== undefined && time < start(scale, item.end_reveal_at);
}

/** 項目ごとに、from が最も新しい値を選ぶ。同じなら reveal_at が遅い値、次に後に書いた値。 */
function resolveState<S extends { from?: string; reveal_at?: string }>(
  scale: TimeScale,
  states: S[],
  options: SnapshotOptions,
): Omit<S, "from" | "reveal_at"> {
  const ordered = states
    .filter((state) => isActive(scale, { from: state.from, reveal_at: state.reveal_at }, options))
    .sort((a, b) => {
      const byFrom = compare(start(scale, a.from), start(scale, b.from));
      return byFrom || compare(start(scale, a.reveal_at), start(scale, b.reveal_at));
    });
  const { from: _from, reveal_at: _reveal, ...resolved } = Object.assign({}, ...ordered) as S;
  return resolved;
}

function compare(a: number, b: number): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

function isPresent(
  scale: TimeScale,
  owner: { appear_at: string; states: { from?: string }[] },
  { time, spoilerGuard }: SnapshotOptions,
): boolean {
  return time >= start(scale, spoilerGuard ? owner.appear_at : owner.states[0]?.from);
}

/** 見えている親子関係だけから補うので、隠れた親の存在は漏れない。 */
function deriveSiblings(relations: DatasetRelation[]): VisibleRelation[] {
  const parentsOf = new Map<string, Map<string, "biological" | "adoptive">>();
  const childrenOf = new Map<string, string[]>();
  for (const r of relations) {
    if (r.type !== "child_of" || (r.kind !== "biological" && r.kind !== "adoptive")) continue;
    const parents = parentsOf.get(r.source) ?? new Map<string, "biological" | "adoptive">();
    parentsOf.set(r.source, parents);
    if (parents.get(r.target) !== "biological") parents.set(r.target, r.kind);
    const children = childrenOf.get(r.target) ?? [];
    if (!children.includes(r.source)) childrenOf.set(r.target, [...children, r.source]);
  }

  const known = new Set(
    relations.filter((r) => r.type === "sibling").map((r) => [r.source, r.target].sort().join("|")),
  );
  const siblings: VisibleRelation[] = [];
  for (const children of childrenOf.values()) {
    children.forEach((a, i) => {
      for (const b of children.slice(i + 1)) {
        const key = [a, b].sort().join("|");
        if (known.has(key)) continue;
        known.add(key);
        const [source, target] = [a, b].sort() as [string, string];
        siblings.push({
          id: `sibling:${key}`,
          source,
          target,
          type: "sibling",
          kind: siblingKind(parentsOf.get(a)!, parentsOf.get(b)!),
          derived: true,
        });
      }
    });
  }
  return siblings;
}

function siblingKind(
  a: Map<string, "biological" | "adoptive">,
  b: Map<string, "biological" | "adoptive">,
): "blood" | "half" | "adoptive" {
  const biological = (parents: typeof a) =>
    [...parents].filter(([, kind]) => kind === "biological").map(([id]) => id);
  const [mine, theirs] = [biological(a), biological(b)];
  const shared = mine.filter((id) => theirs.includes(id)).length;
  if (shared === 0) return "adoptive";
  return mine.length > shared && theirs.length > shared ? "half" : "blood";
}

export function createSnapshot(dataset: Dataset, options: SnapshotOptions): Snapshot {
  const scale = createTimeScale(dataset.meta);
  const characterStates = new Map<string, CharacterState>();
  const importanceById = new Map<string, "main" | "minor">();
  for (const character of dataset.characters) {
    const state = resolveState(scale, character.states, options);
    characterStates.set(character.id, state);
    importanceById.set(character.id, state.importance ?? character.importance ?? "main");
  }

  const characters = dataset.characters.flatMap((c): VisibleCharacter[] => {
    if (!isPresent(scale, c, options)) return [];
    const state = characterStates.get(c.id)!;
    if (!state.name || (options.characters === "main" && importanceById.get(c.id) === "minor")) return [];
    const birthKnown = isActive(scale, { reveal_at: c.birth?.reveal_at }, options);
    return [{ ...state, id: c.id, name: state.name, birth: birthKnown ? c.birth : undefined }];
  });
  const characterIds = new Set(characters.map((c) => c.id));

  const relations = dataset.relations.filter(
    (r) => characterIds.has(r.source) && characterIds.has(r.target) && isActive(scale, r, options),
  );

  let resolvedGroups = dataset.groups.flatMap((group) => {
    if (!isPresent(scale, group, options)) return [];
    const state = resolveState(scale, group.states, options);
    if (!state.name || state.status === "dissolved") return [];
    return [{ group, state }];
  });
  if (options.characters === "main") {
    const groupsById = new Map(resolvedGroups.map(({ group }) => [group.id, group]));
    const keptGroupIds = new Set(
      resolvedGroups
        .filter(
          ({ group }) =>
            group.members.length === 0 || group.members.some((member) => importanceById.get(member.id) !== "minor"),
        )
        .map(({ group }) => group.id),
    );
    const pending = [...keptGroupIds];
    for (let index = 0; index < pending.length; index++) {
      const group = groupsById.get(pending[index]!);
      for (const parent of group?.belongs_to ?? []) {
        if (
          groupsById.has(parent.id) &&
          isActive(scale, parent, options) &&
          !keptGroupIds.has(parent.id)
        ) {
          keptGroupIds.add(parent.id);
          pending.push(parent.id);
        }
      }
    }
    resolvedGroups = resolvedGroups.filter(({ group }) => keptGroupIds.has(group.id));
  }
  const groupIds = new Set(resolvedGroups.map(({ group }) => group.id));
  const groups: VisibleGroup[] = resolvedGroups.map(({ group: g, state }) => {
    return {
      ...state,
      id: g.id,
      name: state.name!,
      category: g.category,
      color: g.color,
      parents: g.belongs_to
        .filter((p) => groupIds.has(p.id) && isActive(scale, p, options))
        .map((p) => p.id),
      members: g.members
        .filter((m) => characterIds.has(m.id) && isActive(scale, m, options))
        .map(({ id, role, primary }) => ({ id, role, primary })),
      relations: g.relations
        .filter((r) => groupIds.has(r.target) && isActive(scale, r, options))
        .map(({ type, target, label }) => ({ type, target, label })),
    };
  });

  return { characters, relations: [...relations, ...deriveSiblings(relations)], groups };
}
