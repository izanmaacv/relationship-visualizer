import { NODE_RADIUS } from "../src/layout/box.ts";
import type { LayoutEdge, LayoutResult, Point } from "../src/layout/types.ts";

const CLOSE = 5;

const segments = (path: Point[]) =>
  path.slice(1).map((b, i) => {
    const a = path[i]!;
    const vertical = Math.abs(a.x - b.x) < 0.01;
    const [at, from, to] = vertical ? [a.x, a.y, b.y] : [a.y, a.x, b.x];
    return { vertical, at, start: Math.min(from, to), end: Math.max(from, to) };
  });

const person = (key: string) => key.split("#")[0]!;

/** 途中まで1本にまとめてよい線は比べない。種類と親の組が同じ親子と、同じ人の婚姻がそれにあたる。 */
export function overlappingLines({ edges }: LayoutResult): string[] {
  const child = (e: LayoutEdge) => `${e.type}:${e.kind}:${person(e.source)}`;
  const parents = Map.groupBy(edges, child);
  const family = (e: LayoutEdge) => {
    if (e.type === "sibling") return e.type;
    if (e.type === "spouse") return [e.source, e.target].sort().join();
    return `${e.kind}:${[...new Set(parents.get(child(e))!.map((p) => person(p.target)))].sort()}`;
  };
  const lines = edges.map((e) => ({
    key: e.key,
    family: family(e),
    spouses: e.type === "spouse" ? [e.source, e.target] : undefined,
    segments: segments(e.path!),
  }));
  return lines.flatMap((a, i) =>
    lines
      .slice(i + 1)
      .filter(
        (b) =>
          a.family !== b.family &&
          !(a.spouses && b.spouses && a.spouses.some((s) => b.spouses!.includes(s))) &&
          a.segments.some((s) =>
            b.segments.some(
              (t) =>
                s.vertical === t.vertical &&
                Math.abs(s.at - t.at) < CLOSE &&
                Math.min(s.end, t.end) - Math.max(s.start, t.start) > 1,
            ),
          ),
      )
      .map((b) => `${a.key} / ${b.key}`),
  );
}

export function linesThroughPeople({ nodes, edges }: LayoutResult): string[] {
  return edges
    .filter((e) => e.type === "child_of")
    .flatMap((e) =>
      nodes
        .filter((n) => {
          const own = n.key === e.source || n.key === e.target;
          const [top, bottom] = own ? [NODE_RADIUS - 5, NODE_RADIUS - 5] : [n.box.top, n.box.bottom];
          const half = own ? NODE_RADIUS - 5 : n.box.halfWidth;
          return segments(e.path!).some((s) => {
            const [x1, x2, y1, y2] = s.vertical ? [s.at, s.at, s.start, s.end] : [s.start, s.end, s.at, s.at];
            return x2 > n.x - half + 1 && x1 < n.x + half - 1 && y2 > n.y - top + 1 && y1 < n.y + bottom - 1;
          });
        })
        .map((n) => `${e.key} / ${n.key}`),
    );
}
