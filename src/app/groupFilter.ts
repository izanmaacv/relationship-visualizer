import { UNASSIGNED_GROUP_ID, type LayoutFrame, type LayoutResult, type Point } from "../layout/types.ts";
import type { Dataset } from "../schema/schema.ts";
import type { Snapshot } from "../time/snapshot.ts";
import type { LayoutView } from "./useLayout.ts";

/** どのグループにも属さない人を表すタグのID。グループIDと重ならない形にする。 */
export const NO_GROUP = UNASSIGNED_GROUP_ID;

/**
 * タグを切り替える。下位グループも一緒に切り替える。
 * まだ登場していない下位グループも含めるので、時点を進めても絞り込みが崩れない。
 */
export function toggleGroup(dataset: Dataset, off: ReadonlySet<string>, id: string): Set<string> {
  const family = new Set([id]);
  for (const parent of family) {
    for (const g of dataset.groups) if (g.belongs_to.some((p) => p.id === parent)) family.add(g.id);
  }
  const next = new Set(off);
  for (const member of family) {
    if (off.has(id)) next.delete(member);
    else next.add(member);
  }
  return next;
}

export function allGroups(dataset: Dataset): Set<string> {
  return new Set([NO_GROUP, ...dataset.groups.map((g) => g.id)]);
}

/** 表示する人。オンのグループに1つでも属していれば残す。 */
export function shownPeople({ characters, groups }: Snapshot, off: ReadonlySet<string>): Set<string> {
  const belongs = new Set(groups.flatMap((g) => g.members.map((m) => m.id)));
  const on = new Set(groups.filter((g) => !off.has(g.id)).flatMap((g) => g.members.map((m) => m.id)));
  return new Set(
    characters.map((c) => c.id).filter((id) => (belongs.has(id) ? on.has(id) : !off.has(NO_GROUP))),
  );
}

/** 囲みを残すグループ。自分か下位グループのどれかがオンなら残す。 */
export function shownRegions({ groups }: Snapshot, off: ReadonlySet<string>): Set<string> {
  const byId = new Map(groups.map((g) => [g.id, g]));
  const shown = new Set(groups.filter((g) => !off.has(g.id)).map((g) => g.id));
  for (const id of shown) for (const parent of byId.get(id)?.parents ?? []) shown.add(parent);
  return shown;
}

/** 表示する人が中にいる枠だけを残す。 */
export function occupiedFrames(frames: LayoutFrame[], people: Point[]): LayoutFrame[] {
  return frames.filter((f) =>
    people.some((p) => Math.abs(p.x - f.x) < f.halfWidth && Math.abs(p.y - f.y) < f.halfHeight),
  );
}

export function hideGroups({ layout, snapshot, request }: LayoutView, off: ReadonlySet<string>): LayoutResult {
  if (off.size === 0 || request.mode === "tree") return layout;
  const people = shownPeople(snapshot, off);
  const regions = shownRegions(snapshot, off);
  if (!off.has(NO_GROUP) && layout.regions.some((region) => region.unassigned)) regions.add(NO_GROUP);
  const nodes = layout.nodes.filter((n) => people.has(n.id));
  const keys = new Set(nodes.map((n) => n.key));
  return {
    ...layout,
    nodes,
    edges: layout.edges.filter((e) => keys.has(e.source) && keys.has(e.target)),
    regions: layout.regions.filter((r) => regions.has(r.groupId)),
    groupEdges: layout.groupEdges.filter((e) => regions.has(e.source) && regions.has(e.target)),
    frames: occupiedFrames(layout.frames ?? [], nodes),
    directions: layout.directions?.filter((d) => !off.has(d.groupId)),
  };
}
