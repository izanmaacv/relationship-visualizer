import type { Dataset, GroupBy } from "../schema/schema.ts";
import type { VisibleGroup } from "../time/snapshot.ts";

export type GroupLike = Pick<VisibleGroup, "id" | "category" | "parents" | "members" | "relations">;

export type Containers = Map<string, string | null>;

/** 分け方に沿ったグループと、その上位グループ（最上位なら null）。 */
export function containerTree(groups: GroupLike[], groupBy: GroupBy): Containers {
  const byId = new Map(groups.map((g) => [g.id, g]));
  const reaches = new Map<string, boolean>();
  const reachesCategory = (id: string): boolean => {
    const known = reaches.get(id);
    if (known !== undefined) return known;
    reaches.set(id, false);
    const group = byId.get(id);
    const result = !!group && (group.category === groupBy || group.parents.some(reachesCategory));
    reaches.set(id, result);
    return result;
  };
  return new Map(
    groups
      .filter((g) => reachesCategory(g.id))
      .map((g) => [g.id, g.parents.find((p) => reachesCategory(p)) ?? null]),
  );
}

export function pathToTop(id: string, containers: Containers): string[] {
  const path: string[] = [];
  for (let at: string | null | undefined = id; at && !path.includes(at); at = containers.get(at)) {
    path.push(at);
  }
  return path;
}

/** 1人を1つのグループに決める。順に、直接の所属、primary、上位グループ経由。 */
export function assignHomes(
  groups: GroupLike[],
  groupBy: GroupBy,
  containers: Containers,
): Map<string, string> {
  const memberships = new Map<string, { group: GroupLike; primary: boolean; path: string[] }[]>();
  for (const group of groups) {
    if (!containers.has(group.id)) continue;
    const path = pathToTop(group.id, containers);
    for (const m of group.members) {
      const list = memberships.get(m.id) ?? [];
      memberships.set(m.id, [...list, { group, primary: m.primary ?? false, path }]);
    }
  }
  const homes = new Map<string, string>();
  for (const [person, list] of memberships) {
    const preferred = [...list].sort(
      (a, b) =>
        Number(b.group.category === groupBy) - Number(a.group.category === groupBy) ||
        Number(b.primary) - Number(a.primary) ||
        b.path.length - a.path.length ||
        (a.group.id < b.group.id ? -1 : 1),
    )[0]!;
    const inside = list
      .filter((m) => m.path.includes(preferred.group.id))
      .sort((a, b) => b.path.length - a.path.length || Number(b.primary) - Number(a.primary));
    homes.set(person, inside[0]!.group.id);
  }
  return homes;
}

/** ids のグループ同士（下位グループの分も含む）の近さ。キーは `小さいID|大きいID`。 */
export function relationsAmong(groups: GroupLike[], containers: Containers, ids: string[]) {
  const among = new Set(ids);
  const ownerOf = (id: string) => pathToTop(id, containers).find((g) => among.has(g));
  const relations = new Map<string, "near" | "far">();
  for (const group of groups) {
    for (const r of group.relations) {
      if (!containers.has(group.id) || !containers.has(r.target)) continue;
      const [a, b] = [ownerOf(group.id), ownerOf(r.target)].sort();
      if (!a || !b || a === b) continue;
      const far = r.type === "hostile" || r.type === "at_war";
      if (far || !relations.has(`${a}|${b}`)) relations.set(`${a}|${b}`, far ? "far" : "near");
    }
  }
  return relations;
}

/** 全期間の所属と関係をまとめた、時点によらないグループ。 */
export function wholeGroups(dataset: Dataset): GroupLike[] {
  return dataset.groups.map((g) => ({ ...g, parents: g.belongs_to.map((p) => p.id) }));
}
