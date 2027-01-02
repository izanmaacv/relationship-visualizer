import type { GroupEdge, LayoutEdge, Point } from "../layout/types.ts";
import type { RelationType } from "../schema/relationTypes.ts";
import type { Localized, RelationCategory } from "../schema/schema.ts";
import type { LayoutView } from "./useLayout.ts";

export const ANIMATION_MS = 450;

type Line = RelationType["line"];

const dashes: Record<Line, string | undefined> = {
  solid: undefined,
  dashed: "8 5",
  dotted: "2 5",
  double: undefined,
};

export const parentKinds: Record<string, { label: Localized; color: string; dash?: string }> = {
  biological: { label: { ja: "実の親子", en: "Biological" }, color: "#0f766e" },
  adoptive: { label: { ja: "養子", en: "Adoptive" }, color: "#7c3aed", dash: "8 5" },
  foster: { label: { ja: "育ての親子", en: "Foster" }, color: "#ea580c", dash: "2 5" },
  step: { label: { ja: "義理の親子", en: "Step" }, color: "#64748b", dash: "10 4 2 4" },
};

export function edgeColor(edge: Pick<LayoutEdge, "type" | "kind">, type: RelationType): string {
  return edge.type === "child_of" && edge.kind ? (parentKinds[edge.kind]?.color ?? type.color) : type.color;
}

export function haloGroups(edges: readonly LayoutEdge[]): LayoutEdge[][] {
  const parents = edges.map((_, index) => index);
  const find = (index: number): number => {
    if (parents[index] !== index) parents[index] = find(parents[index]!);
    return parents[index]!;
  };
  const union = (a: number, b: number) => {
    const roots = [find(a), find(b)];
    if (roots[0] !== roots[1]) parents[roots[1]!] = roots[0]!;
  };
  const starts = new Map<string, number>();
  const landings = new Map<string, number>();
  const joinAt = (points: Map<string, number>, index: number, edge: LayoutEdge, point: Point) => {
    const key = `${edge.kind ?? ""}|${Math.round(point.x)}|${Math.round(point.y)}`;
    const other = points.get(key);
    if (other === undefined) points.set(key, index);
    else union(index, other);
  };
  for (const [index, edge] of edges.entries()) {
    if (!edge.path?.length || edge.type === "spouse") continue;
    joinAt(starts, index, edge, edge.path[0]!);
    joinAt(landings, index, edge, edge.path.at(-1)!);
  }

  const groups: LayoutEdge[][] = [];
  const byRoot = new Map<number, LayoutEdge[]>();
  for (const [index, edge] of edges.entries()) {
    if (!edge.path?.length || edge.type === "spouse") {
      groups.push([edge]);
      continue;
    }
    const root = find(index);
    let group = byRoot.get(root);
    if (!group) {
      group = [];
      byRoot.set(root, group);
      groups.push(group);
    }
    group.push(edge);
  }
  return groups;
}

export const categories: Record<RelationCategory, { label: Localized; color: string }> = {
  kinship: { label: { ja: "血縁・養子", en: "Family" }, color: "#0f766e" },
  romance: { label: { ja: "婚姻・恋愛", en: "Marriage & love" }, color: "#db2777" },
  political: { label: { ja: "主従・政治", en: "Politics" }, color: "#2563eb" },
  social: { label: { ja: "交友・師弟", en: "Friends & mentors" }, color: "#65a30d" },
  hostile: { label: { ja: "敵対", en: "Hostile" }, color: "#dc2626" },
  other: { label: { ja: "その他", en: "Other" }, color: "#475569" },
};

export const groupRelations: Record<string, { label: Localized; color: string; line: Line; width: number }> = {
  ally: { label: { ja: "同盟", en: "Allied" }, color: "#0284c7", line: "dashed", width: 3 },
  hostile: { label: { ja: "敵対", en: "Hostile" }, color: "#dc2626", line: "double", width: 5 },
  at_war: { label: { ja: "交戦中", en: "At war" }, color: "#b91c1c", line: "solid", width: 6 },
  subject_of: { label: { ja: "従属", en: "Subject of" }, color: "#475569", line: "solid", width: 3 },
};

export const derivedGroupRelations: Record<
  NonNullable<GroupEdge["derived"]>["kind"],
  { label: Localized; color: string }
> = {
  cooperation: { label: { ja: "協力", en: "Cooperation" }, color: "#2563eb" },
  family: { label: { ja: "家族・恋愛", en: "Family/romance" }, color: "#db2777" },
  hostility: { label: { ja: "敵対", en: "Hostility" }, color: "#dc2626" },
};

export function groupEdgeStyle(edge: GroupEdge) {
  if (edge.derived) {
    const style = derivedGroupRelations[edge.derived.kind];
    return {
      label: edge.label ?? {
        ja: `${style.label.ja} ${edge.derived.count}`,
        en: `${style.label.en} ${edge.derived.count}`,
      },
      color: style.color,
      width: Math.min(2.5, 1 + 0.5 * Math.log2(edge.derived.count)),
      dash: "4 3",
      opacity: 0.7,
    };
  }
  const style = groupRelations[edge.type]!;
  return {
    label: edge.label ?? style.label,
    color: style.color,
    width: Math.max(3, style.width),
    dash: dashFor(style.line),
    opacity: 1,
  };
}

export function dashFor(line: Line, type?: string, kind?: string): string | undefined {
  return type === "child_of" && kind ? parentKinds[kind]?.dash : dashes[line];
}

export function arrowEnd(type: RelationType): "start" | "end" | undefined {
  if (!type.directed) return undefined;
  return type.arrowAtSource ? "start" : "end";
}

export function edgeLabel(edge: LayoutEdge, type: RelationType): Localized {
  return edge.label ?? (edge.type === "child_of" ? parentKinds[edge.kind ?? ""]?.label : undefined) ?? type.label;
}

/** 所属の色。勢力図では、すでに囲みで示しているグループを除く。 */
export function badgeColors({ layout, snapshot }: LayoutView): Map<string, string[]> {
  const colors = new Map<string, string[]>();
  const nodes = new Map(layout.nodes.map((n) => [n.id, n]));
  const regions = new Map(layout.regions.map((r) => [r.groupId, r]));
  for (const group of snapshot.groups) {
    const region = regions.get(group.id);
    for (const { id } of group.members) {
      const node = nodes.get(id);
      if (!node) continue;
      if (region && Math.hypot(region.x - node.x, region.y - node.y, (region.z ?? 0) - (node.z ?? 0)) < region.radius) continue;
      colors.set(id, [...(colors.get(id) ?? []), group.color]);
    }
  }
  return colors;
}
