import { relationTypesFor } from "../schema/relationTypes.ts";
import type { Arrangement, DirectionBy, GroupBy, Meta } from "../schema/schema.ts";
import type { TimeScale } from "../time/timeScale.ts";

export interface LayoutSettings {
  network: {
    relationStrength: Record<string, number>;
    sameGroupPull: number;
    centerPull: number;
    /** boxes: 四角い枠を縦横に並べる。radial: 中央から放射状に並べる */
    arrangement: Arrangement;
    lineage: string[];
    /** 中央に置く軸の人物。省略なら関係の最も多い人 */
    axis?: string[];
    directionBy: DirectionBy;
    directionByChanges: { from: string; direction_by: DirectionBy }[];
    directionPull: number;
  };
  tree: { generations: number | "all"; primaryParent: "adoptive" | "biological" };
  faction: {
    groupBy: GroupBy;
    groupByChanges: { from: string; group_by: GroupBy }[];
    allyDistance: number;
    hostileDistance: number;
  };
}

export function layoutSettings(meta: Meta): LayoutSettings {
  const { network, tree, faction } = meta.layout ?? {};
  const common = Object.entries(relationTypesFor(meta)).map(([type, t]) => [type, t.strength]);
  return {
    network: {
      relationStrength: { ...Object.fromEntries(common), ...network?.relation_strength },
      sameGroupPull: network?.same_group_pull ?? 2,
      centerPull: network?.center_pull ?? 3,
      arrangement: network?.arrangement ?? "generations",
      lineage: network?.lineage ?? ["child_of"],
      axis: network?.axis,
      directionBy: network?.direction_by ?? "nation",
      directionByChanges: network?.direction_by_changes ?? [],
      directionPull: network?.direction_pull ?? 8,
    },
    tree: {
      generations: tree?.generations ?? 2,
      primaryParent: tree?.primary_parent ?? "adoptive",
    },
    faction: {
      groupBy: faction?.group_by ?? "nation",
      groupByChanges: faction?.group_by_changes ?? [],
      allyDistance: faction?.ally_distance ?? 0.7,
      hostileDistance: faction?.hostile_distance ?? 1.6,
    },
  };
}

export function groupByAt(settings: LayoutSettings, scale: TimeScale, time: number): GroupBy {
  let value = settings.faction.groupBy;
  for (const change of settings.faction.groupByChanges) {
    const start = scale.start(change.from);
    if (start !== undefined && start <= time) value = change.group_by;
  }
  return value;
}

export function directionByAt(settings: LayoutSettings, scale: TimeScale, time: number): DirectionBy {
  let value = settings.network.directionBy;
  for (const change of settings.network.directionByChanges) {
    const start = scale.start(change.from);
    if (start !== undefined && start <= time) value = change.direction_by;
  }
  return value;
}
