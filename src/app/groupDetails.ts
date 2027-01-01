import { assignHomes, containerTree, pathToTop } from "../layout/affiliation.ts";
import type { LayoutResult } from "../layout/types.ts";
import type { GroupBy, Localized, Meta } from "../schema/schema.ts";
import type { Snapshot } from "../time/snapshot.ts";
import { groupEdgeStyle } from "./style.ts";

export interface GroupDetails {
  id: string;
  name: Localized;
  color: string;
  summary?: Localized;
  count: number;
  own: number;
  unassigned: boolean;
  members: { id: string; name: Localized; role?: Localized }[];
  relations: {
    key: string;
    name: Localized;
    label: Localized;
    color: string;
    derived: boolean;
  }[];
}

export function groupDetails(
  snapshot: Snapshot,
  layout: LayoutResult,
  meta: Meta,
  groupBy: GroupBy,
  id: string,
  shown: ReadonlySet<string>,
): GroupDetails | undefined {
  const region = layout.regions.find((item) => item.groupId === id);
  if (!region) return undefined;
  const group = snapshot.groups.find((item) => item.id === id);
  const containers = containerTree(snapshot.groups, groupBy);
  const homes = assignHomes(snapshot.groups, groupBy, containers);
  const ranks = new Map(meta.ranks?.map((rank) => [rank.id, rank.order]));
  const members = snapshot.characters
    .filter((person) => {
      if (!shown.has(person.id)) return false;
      const home = homes.get(person.id);
      return region.unassigned ? home === undefined : home !== undefined && pathToTop(home, containers).includes(id);
    })
    .map((person) => {
      const home = homes.get(person.id);
      const membership = snapshot.groups.find((item) => item.id === home)?.members.find((member) => member.id === person.id);
      return { id: person.id, name: person.name, role: membership?.role, rank: ranks.get(person.rank ?? "") ?? -Infinity };
    })
    .sort((a, b) => b.rank - a.rank || a.id.localeCompare(b.id))
    .map(({ rank: _rank, ...person }) => person);
  const groupById = new Map(snapshot.groups.map((item) => [item.id, item]));
  const relations = layout.groupEdges
    .filter((edge) => edge.source === id || edge.target === id)
    .map((edge) => {
      const other = edge.source === id ? edge.target : edge.source;
      const style = groupEdgeStyle(edge);
      return {
        key: edge.key,
        name: groupById.get(other)?.name ?? { ja: other, en: other },
        label:
          edge.type === "subject_of" && edge.source === id
            ? { ja: "従属させている", en: "Has subject" }
            : style.label,
        color: style.color,
        derived: edge.derived !== undefined,
      };
    });
  return {
    id,
    name: group?.name ?? { ja: "所属なし", en: "Unassigned" },
    color: group?.color ?? "#94a3b8",
    summary: group?.summary,
    count: region.count,
    own: region.own,
    unassigned: region.unassigned === true,
    members,
    relations,
  };
}
