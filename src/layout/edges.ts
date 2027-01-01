import type { VisibleRelation } from "../time/snapshot.ts";
import type { LayoutEdge } from "./types.ts";

const CURVE_STEP = 26;

/** 同じ2人の間の線を、曲がり方を変えて並べる。 */
export function parallelCurves<E extends { source: string; target: string }>(edges: E[]): (E & { curve: number })[] {
  const pairs = Map.groupBy(edges, (e) => [e.source, e.target].sort().join("|"));
  return [...pairs.values()].flatMap((pair) =>
    pair.map((edge, i) => {
      const offset = (i - (pair.length - 1) / 2) * CURVE_STEP;
      return { ...edge, curve: edge.source < edge.target ? offset : -offset };
    }),
  );
}

/** 強さは、関係に書いた値、作品の設定、共通の初期値の順に使う。 */
export function strengthOf(relation: { type: string; strength?: number }, relationStrength: Record<string, number>): number {
  return relation.strength ?? relationStrength[relation.type] ?? 0;
}

export function relationEdges(relations: VisibleRelation[], relationStrength: Record<string, number>): LayoutEdge[] {
  return parallelCurves(
    relations.map((r) => ({
      key: r.id,
      type: r.type,
      kind: r.kind,
      label: r.label,
      strength: strengthOf(r, relationStrength),
      source: r.source,
      target: r.target,
    })),
  );
}
