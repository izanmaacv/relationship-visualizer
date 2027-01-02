import { relationTypesFor } from "../schema/relationTypes.ts";
import type { Character, Group, Meta, Period } from "../schema/schema.ts";
import { createTimeScale, MAX_YEARS, type TimeScale } from "../time/timeScale.ts";

export interface Issue {
  level: "error" | "warning";
  where: string;
  message: string;
}

export interface SourceDataset {
  meta: Meta;
  characters: Character[];
  groups: Group[];
}

const SUMMARY_LIMIT: Record<string, number> = { ja: 120, en: 240 };
const PERIOD_KEYS = ["from", "to", "reveal_at", "end_reveal_at", "believed_until"] as const;

function periodRange(scale: TimeScale, period: Period): [number, number] {
  const last = period.to
    ? scale.end(period.to)
    : period.believed_until
      ? (scale.start(period.believed_until) ?? Infinity) - 1
      : undefined;
  return [period.from ? (scale.start(period.from) ?? -Infinity) : -Infinity, last ?? Infinity];
}

function overlaps(scale: TimeScale, a: Period, b: Period): boolean {
  const [aStart, aEnd] = periodRange(scale, a);
  const [bStart, bEnd] = periodRange(scale, b);
  return aStart <= bEnd && bStart <= aEnd;
}

function findCycle(edges: Map<string, string[]>): string[] | undefined {
  const done = new Set<string>();
  for (const root of edges.keys()) {
    const path: string[] = [];
    const onPath = new Set<string>();
    const stack: { id: string; next: number }[] = [{ id: root, next: 0 }];
    while (stack.length > 0) {
      const top = stack[stack.length - 1]!;
      if (top.next === 0) {
        path.push(top.id);
        onPath.add(top.id);
      }
      const target = done.has(top.id) ? undefined : edges.get(top.id)?.[top.next++];
      if (target === undefined) {
        done.add(top.id);
        onPath.delete(top.id);
        path.pop();
        stack.pop();
      } else if (onPath.has(target)) {
        return [...path.slice(path.indexOf(target)), target];
      } else if (!done.has(target)) {
        stack.push({ id: target, next: 0 });
      }
    }
  }
  return undefined;
}

export function validateDataset({ meta, characters, groups }: SourceDataset): Issue[] {
  const issues: Issue[] = [];
  const error = (where: string, message: string) =>
    issues.push({ level: "error", where, message });
  const warn = (where: string, message: string) =>
    issues.push({ level: "warning", where, message });

  if (meta.schema_version === "0.1") warn("meta.schema_version", 'schema_version を "1.0" にしてください');

  if (meta.category_labels !== undefined) {
    const [major, minor] = meta.schema_version.split(".").map(Number) as [number, number];
    if (major < 1 || (major === 1 && minor < 1)) {
      error("meta.category_labels", 'category_labels は形式 1.1 以降で使えます。schema_version を "1.1" にしてください');
    }
  }

  const [schemaMajor, schemaMinor] = meta.schema_version.split(".").map(Number) as [number, number];
  const supportsCharacterFilter = schemaMajor > 1 || (schemaMajor === 1 && schemaMinor >= 3);
  if (!supportsCharacterFilter && characters.some((character) => character.importance !== undefined)) {
    error("characters.importance", 'importance は形式 1.3 以降で使えます。schema_version を "1.3" にしてください');
  }
  if (!supportsCharacterFilter && meta.layout?.characters !== undefined) {
    error("meta.layout.characters", 'layout.characters は形式 1.3 以降で使えます。schema_version を "1.3" にしてください');
  }
  const supportsStateImportance = schemaMajor > 1 || (schemaMajor === 1 && schemaMinor >= 4);
  if (
    !supportsStateImportance &&
    characters.some((character) => character.states.some((state) => state.importance !== undefined))
  ) {
    error(
      "characters.states.importance",
      'states の importance は形式 1.4 以降で使えます。schema_version を "1.4" にしてください',
    );
  }
  const supportsTreeCenters = schemaMajor > 1 || (schemaMajor === 1 && schemaMinor >= 5);
  if (!supportsTreeCenters && meta.layout?.tree?.centers !== undefined) {
    error(
      "meta.layout.tree.centers",
      'layout.tree.centers は形式 1.5 以降で使えます。schema_version を "1.5" にしてください',
    );
  }

  const scale = createTimeScale(meta);
  const types = relationTypesFor(meta);
  const ranks = new Set((meta.ranks ?? []).map((r) => r.id));
  const characterById = new Map(characters.map((c) => [c.id, c]));
  const groupById = new Map(groups.map((g) => [g.id, g]));

  const checkTime = (where: string, key: string, value: string | undefined) => {
    if (value !== undefined && scale.start(value) === undefined) {
      error(where, `${key} の時点「${value}」が時間軸にありません`);
    }
  };

  const checkGroupingChanges = (
    path: string,
    field: "group_by_changes" | "direction_by_changes",
    changes: { from: string }[] | undefined,
  ) => {
    if (!changes) return;
    const [major, minor] = meta.schema_version.split(".").map(Number) as [number, number];
    if (major < 1 || (major === 1 && minor < 2)) {
      error(path, `${field} は形式 1.2 以降で使えます。schema_version を "1.2" にしてください`);
    }
    let previous: number | undefined;
    changes.forEach(({ from }, index) => {
      const where = `${path}[${index}].from`;
      checkTime(where, "from", from);
      const at = scale.start(from);
      if (at === undefined) return;
      if (previous !== undefined && at <= previous) {
        error(where, `${field} の from は時間軸の順に昇順で並べてください`);
      }
      previous = at;
    });
  };

  checkGroupingChanges(
    "meta.layout.faction.group_by_changes",
    "group_by_changes",
    meta.layout?.faction?.group_by_changes,
  );
  checkGroupingChanges(
    "meta.layout.network.direction_by_changes",
    "direction_by_changes",
    meta.layout?.network?.direction_by_changes,
  );

  const checkPeriod = (where: string, period: Period, appearAt: string[] = []) => {
    for (const key of PERIOD_KEYS) checkTime(where, key, period[key]);
    if (period.from && period.to) {
      const from = scale.start(period.from);
      const to = scale.end(period.to);
      if (from !== undefined && to !== undefined && from > to) {
        error(where, "from が to より後です");
      }
    }
    if (period.end_reveal_at && !period.to) error(where, "end_reveal_at には to が必要です");
    if (period.to && period.believed_until) {
      error(where, "to と believed_until は同時に使えません");
    }
    const revealed = period.reveal_at ? scale.start(period.reveal_at) : undefined;
    if (revealed !== undefined && appearAt.some((t) => (scale.start(t) ?? -Infinity) > revealed)) {
      warn(where, "reveal_at が、関係する人物・グループの登場より前です");
    }
  };

  const checkLocalized = (where: string, value: unknown): void => {
    if (Array.isArray(value)) {
      value.forEach((item, i) => checkLocalized(`${where}[${i}]`, item));
      return;
    }
    if (typeof value !== "object" || value === null) return;
    const keys = Object.keys(value);
    if (keys.some((k) => meta.supported_langs.includes(k))) {
      const missing = meta.supported_langs.filter((lang) => !keys.includes(lang));
      if (missing.length > 0) warn(where, `訳がありません: ${missing.join(", ")}`);
      return;
    }
    for (const [key, child] of Object.entries(value)) checkLocalized(`${where}.${key}`, child);
  };

  const checkUnique = (kind: string, ids: string[]) => {
    const seen = new Set<string>();
    for (const id of ids) {
      if (seen.has(id)) error(`${kind}/${id}`, "ID が重複しています");
      seen.add(id);
    }
  };

  const checkStates = (where: string, owner: Character | Group) => {
    checkTime(where, "appear_at", owner.appear_at);
    owner.states.forEach((state, i) => {
      checkPeriod(`${where}.states[${i}]`, state, [owner.appear_at]);
      for (const [lang, text] of Object.entries(state.summary ?? {})) {
        const limit = SUMMARY_LIMIT[lang];
        if (limit && text.length > limit) {
          warn(`${where}.states[${i}]`, `説明が長すぎます（${lang}: ${text.length}字）`);
        }
      }
    });
    const [first] = owner.states;
    const appear = scale.start(owner.appear_at) ?? Infinity;
    const known = (t: string | undefined) => t === undefined || (scale.start(t) ?? 0) <= appear;
    if (!first?.name || !first.status || !known(first.from) || !known(first.reveal_at)) {
      error(where, "登場時点で name と status が決まるよう、最初の states に書いてください");
    }
  };

  checkUnique("characters", characters.map((c) => c.id));
  checkUnique("groups", groups.map((g) => g.id));
  if (meta.timeline_mode === "discrete") {
    checkUnique("timeline", meta.timeline.map((p) => p.id));
    checkUnique("timeline.order", meta.timeline.map((p) => String(p.order)));
  } else {
    checkTime("meta.timeline", "start", meta.timeline.start);
    checkTime("meta.timeline", "end", meta.timeline.end);
    if (scale.points.length === 0) error("meta.timeline", `start が end より後か、期間が${MAX_YEARS.toLocaleString("ja")}年を超えています`);
  }
  if (!meta.supported_langs.includes(meta.default_lang)) {
    error("meta", "default_lang が supported_langs にありません");
  }
  for (const person of meta.layout?.network?.axis ?? []) {
    if (!characters.some((c) => c.id === person)) error("meta.layout", `存在しない人物です: ${person}`);
  }
  for (const person of meta.layout?.tree?.centers ?? []) {
    if (!characterById.has(person)) error("meta.layout.tree.centers", `存在しない人物です: ${person}`);
  }
  for (const type of Object.keys(meta.layout?.network?.relation_strength ?? {})) {
    if (!types[type]) error("meta.layout", `未定義の関係です: ${type}`);
  }
  for (const type of meta.layout?.network?.lineage ?? ["child_of"]) {
    if (!types[type]) error("meta.layout", `未定義の系譜関係です: ${type}`);
    else if (!types[type]!.directed) error("meta.layout", `系譜関係は有向である必要があります: ${type}`);
  }
  checkLocalized("meta", meta);

  const connected = new Set<string>();
  const relations = characters.flatMap((c) =>
    c.relations.map((r, i) => ({ ...r, source: c.id, where: `characters/${c.id}.relations[${i}]` })),
  );

  for (const character of characters) {
    const where = `characters/${character.id}`;
    checkLocalized(where, character);
    checkStates(where, character);
    checkTime(`${where}.birth`, "at", character.birth?.at);
    checkTime(`${where}.birth`, "reveal_at", character.birth?.reveal_at);
    character.states.forEach((state, i) => {
      if (state.rank && !ranks.has(state.rank)) {
        error(`${where}.states[${i}]`, `未定義の身分です: ${state.rank}`);
      }
    });
  }

  for (const relation of relations) {
    const { source, target, where } = relation;
    const type = types[relation.type];
    const targetCharacter = characterById.get(target);
    connected.add(source).add(target);
    if (!type) error(where, `未定義の関係です: ${relation.type}`);
    if (!targetCharacter) error(where, `存在しない人物です: ${target}`);
    if (source === target) error(where, "自分自身との関係は書けません");
    if (type?.kindRequired && !relation.kind) error(where, "kind が必要です");
    if (relation.kind && !type?.kinds?.includes(relation.kind)) {
      error(where, `未定義の kind です: ${relation.kind}`);
    }
    checkPeriod(
      where,
      relation,
      [characterById.get(source)?.appear_at, targetCharacter?.appear_at].filter((t) => t !== undefined),
    );
  }

  const byPair = Map.groupBy(relations, (r) => [r.source, r.target].sort().join("|"));
  for (const pair of byPair.values()) {
    pair.forEach((a, i) => {
      for (const b of pair.slice(i + 1)) {
        if (a.type !== b.type || a.kind !== b.kind || !overlaps(scale, a, b)) continue;
        if (a.source === b.source || !types[a.type]?.directed) {
          error(b.where, `同じ期間に同じ関係があります: ${a.where}`);
        } else if (a.type === "serves") {
          warn(b.where, `互いに仕えています: ${a.where}`);
        }
      }
    });
  }

  const parents = Map.groupBy(
    relations.filter((r) => r.type === "child_of" && (r.kind === "biological" || r.kind === "adoptive")),
    (r) => r.source,
  );
  for (const relation of relations.filter((r) => r.type === "sibling" && r.kind !== "sworn")) {
    const mine = new Set(parents.get(relation.source)?.map((r) => r.target));
    if (parents.get(relation.target)?.some((r) => mine.has(r.target))) {
      warn(relation.where, "共通の親がいる兄弟は自動で補うため、書く必要はありません");
    }
  }

  const biological = new Map<string, string[]>();
  for (const r of relations) {
    if (r.type !== "child_of" || r.kind !== "biological" || r.source === r.target) continue;
    biological.set(r.source, [...(biological.get(r.source) ?? []), r.target]);
  }
  const familyCycle = findCycle(biological);
  if (familyCycle) error("characters", `実の親子関係が循環しています: ${familyCycle.join(" → ")}`);

  const memberships: (Group["members"][number] & { group: Group; where: string })[] = [];
  const hierarchy = new Map<string, string[]>();
  for (const group of groups) {
    const where = `groups/${group.id}`;
    checkLocalized(where, group);
    checkStates(where, group);

    group.belongs_to.forEach((parent, i) => {
      const at = `${where}.belongs_to[${i}]`;
      checkPeriod(at, parent, [group.appear_at, groupById.get(parent.id)?.appear_at ?? group.appear_at]);
      if (!groupById.has(parent.id)) error(at, `存在しないグループです: ${parent.id}`);
      if (parent.id === group.id) error(at, "自分自身には所属できません");
      else hierarchy.set(group.id, [...(hierarchy.get(group.id) ?? []), parent.id]);
    });

    group.members.forEach((member, i) => {
      const at = `${where}.members[${i}]`;
      const character = characterById.get(member.id);
      connected.add(member.id);
      if (!character) error(at, `存在しない人物です: ${member.id}`);
      checkPeriod(at, member, [group.appear_at, character?.appear_at ?? group.appear_at]);
      memberships.push({ ...member, group, where: at });
    });

    group.relations.forEach((relation, i) => {
      const at = `${where}.relations[${i}]`;
      if (!groupById.has(relation.target)) error(at, `存在しないグループです: ${relation.target}`);
      if (relation.target === group.id) error(at, "自分自身との関係は書けません");
      checkPeriod(at, relation, [
        group.appear_at,
        groupById.get(relation.target)?.appear_at ?? group.appear_at,
      ]);
      for (const other of groups) {
        other.relations.forEach((existing, j) => {
          if (other.id > group.id || (other === group && j >= i)) return;
          if (existing.type !== relation.type || !overlaps(scale, existing, relation)) return;
          const same = other === group && existing.target === relation.target;
          const mirrored = other.id === relation.target && existing.target === group.id;
          if (same || mirrored) error(at, `同じ期間に同じ関係があります: groups/${other.id}`);
        });
      }
    });
  }
  const groupCycle = findCycle(hierarchy);
  if (groupCycle) error("groups", `グループの上下関係が循環しています: ${groupCycle.join(" → ")}`);

  for (const list of Map.groupBy(memberships, (m) => m.id).values()) {
    list.forEach((a, i) => {
      for (const b of list.slice(i + 1)) {
        if (!overlaps(scale, a, b)) continue;
        if (a.group.id === b.group.id) error(b.where, `同じ期間に重複して所属しています: ${b.id}`);
        else if (a.group.category === b.group.category && Boolean(a.primary) === Boolean(b.primary)) {
          warn(b.where, `${b.id} の主な所属を primary で1つに決めてください（${a.group.id} / ${b.group.id}）`);
        }
      }
    });
  }

  for (const { id } of characters) {
    if (!connected.has(id)) warn(`characters/${id}`, "どの関係にも所属にも出てきません");
  }
  return issues;
}
