import type { Dataset } from "../../schema/schema.ts";
import type { Snapshot, VisibleRelation } from "../../time/snapshot.ts";
import { createTimeScale } from "../../time/timeScale.ts";

export type ParentKind = "biological" | "adoptive" | "foster" | "step";

/** 見えている関係だけから作った、家系図用の親子・夫婦・兄弟の索引。 */
export interface Kinship {
  /** 段を決める親を先頭にした、種類別の親 */
  parentSets(id: string): { kind: ParentKind; ids: string[] }[];
  /** 生まれ順の子。kind は親子の種類 */
  children(id: string): { id: string; kind: ParentKind }[];
  spouses(id: string): string[];
  siblings(id: string): string[];
  byBirth(a: string, b: string): number;
  parentRelations: VisibleRelation[];
  mostConnected(): string | undefined;
}

export function createKinship(
  dataset: Dataset,
  snapshot: Snapshot,
  primary: "adoptive" | "biological",
): Kinship {
  const scale = createTimeScale(dataset.meta);
  const time = (value: string | undefined) => (value ? scale.start(value) : undefined);
  const people = new Map(snapshot.characters.map((c) => [c.id, c]));

  const compare = (a: number | undefined, b: number | undefined) =>
    a === undefined || b === undefined ? 0 : a - b;
  const compareId = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
  const byBirth = (a: string, b: string) => {
    const [x, y] = [people.get(a)?.birth, people.get(b)?.birth];
    return compare(x?.order, y?.order) || compare(time(x?.at), time(y?.at)) || compareId(a, b);
  };

  const parentRelations = snapshot.relations.filter((r) => r.type === "child_of");
  const upward = Map.groupBy(parentRelations, (r) => r.source);
  const downward = Map.groupBy(parentRelations, (r) => r.target);
  const kindOrder: ParentKind[] =
    primary === "adoptive"
      ? ["adoptive", "biological", "foster", "step"]
      : ["biological", "adoptive", "foster", "step"];

  const neighbours = (relations: VisibleRelation[]) => {
    const index = new Map<string, string[]>();
    for (const { source, target } of relations) {
      for (const [a, b] of [[source, target], [target, source]] as const) {
        const list = index.get(a) ?? [];
        if (!list.includes(b)) index.set(a, [...list, b]);
      }
    }
    return index;
  };
  const marriages = snapshot.relations
    .filter((r) => r.type === "spouse")
    .sort((a, b) => (time(a.from) ?? -Infinity) - (time(b.from) ?? -Infinity) || compareId(a.id, b.id));
  const spouses = neighbours(marriages);
  const siblings = neighbours(
    snapshot.relations.filter((r) => r.type === "sibling" && r.kind !== "sworn"),
  );

  const parentSets: Kinship["parentSets"] = (id) => {
    const parents = upward.get(id) ?? [];
    return kindOrder.flatMap((kind) => {
      const ids = parents.filter((r) => r.kind === kind).map((r) => r.target);
      return ids.length > 0 ? [{ kind, ids: [...new Set(ids)].sort(compareId) }] : [];
    });
  };

  return {
    parentSets,
    children: (id) => {
      const kinds = new Map<string, ParentKind>();
      for (const r of downward.get(id) ?? []) {
        const kind = r.kind as ParentKind;
        const known = kinds.get(r.source);
        if (!known || kindOrder.indexOf(kind) < kindOrder.indexOf(known)) kinds.set(r.source, kind);
      }
      return [...kinds].map(([child, kind]) => ({ id: child, kind })).sort((a, b) => byBirth(a.id, b.id));
    },
    spouses: (id) => spouses.get(id) ?? [],
    siblings: (id) => [...(siblings.get(id) ?? [])].sort(byBirth),
    byBirth,
    parentRelations,
    mostConnected: () => {
      const count = new Map<string, number>();
      for (const { source, target } of [...parentRelations, ...marriages]) {
        for (const id of [source, target]) count.set(id, (count.get(id) ?? 0) + 1);
      }
      return [...people.keys()].sort(
        (a, b) => (count.get(b) ?? 0) - (count.get(a) ?? 0) || compareId(a, b),
      )[0];
    },
  };
}
