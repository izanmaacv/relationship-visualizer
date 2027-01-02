import { memo, useMemo } from "react";
import { localize, NODE_RADIUS, textWidth, TITLE_FONT_SIZE } from "../layout/box.ts";
import { createEdgeLabeler, type LabelLine } from "../layout/edgeLabels.ts";
import { curvePoints } from "../layout/route.ts";
import type { LayoutResult } from "../layout/types.ts";
import type { RelationType } from "../schema/relationTypes.ts";
import { edgeColor, edgeLabel } from "./style.ts";
import type { LayoutView } from "./useLayout.ts";

const FRAME_TITLE_SIZE = 14;
/** 画面での文字の大きさ（px） */
const LABEL_SIZE = 11;
/** 拡大しても、図の中でこれより小さくはしない */
const MIN_SIZE = 8;
/** 図の中でこれより大きくなるほど縮小しているとき（表示領域がつぶれたときを含む）は出さない */
const MAX_SIZE = 100;

/** 文字の大きさ。少し拡大するたびに置き直さないよう、段階で変える。 */
export function labelSize(unitsPerPixel: number): number {
  return Math.max(MIN_SIZE, LABEL_SIZE * 2 ** (Math.round(Math.log2(unitsPerPixel) * 4) / 4));
}

interface Props {
  view: LayoutView;
  layout: LayoutResult;
  types: Record<string, RelationType>;
  fontSize: number;
}

/** 空きのある線の上に出す関係名。 */
export const EdgeLabels = memo(function EdgeLabels({ view, layout, types, fontSize }: Props) {
  const place = useMemo(() => labelerFor(view, layout, types), [view, layout, types]);
  const colors = new Map(layout.edges.map((e) => [e.key, edgeColor(e, types[e.type]!)]));
  if (fontSize > MAX_SIZE) return null;
  return place(fontSize).map(({ key, text, x, y }) => (
    <text key={key} className="edge-label" x={x} y={y} fill={colors.get(key)} style={{ fontSize, strokeWidth: fontSize / 3 }}>
      {text}
    </text>
  ));
});

function labelerFor({ snapshot, request: { lang } }: LayoutView, layout: LayoutResult, types: Props["types"]) {
  const nodes = new Map(layout.nodes.map((n) => [n.key, n]));
  const groups = new Map(snapshot.groups.map((g) => [g.id, localize(g.name, lang)]));
  const named = new Set<string>();
  const strongestFirst = [...layout.edges].sort((a, b) => (b.strength ?? 0) - (a.strength ?? 0));
  const lines = strongestFirst.map((edge): LabelLine => {
    const { key, path, strength } = edge;
    const text = localize(edgeLabel(edge, types[edge.type]!), lang);
    if (!path) return { key, text, strength, points: curvePoints(nodes.get(edge.source)!, nodes.get(edge.target)!, edge.curve) };
    if (edge.type !== "child_of") return { key, text, strength, points: path };
    // 家系図の両親への線は途中まで重なる。なるべく子の真上に、同じ名前は最も強い線に1回だけ書く
    const once = `${edge.source}|${text}`;
    const repeated = named.has(once);
    named.add(once);
    return { key, text: repeated ? "" : text, strength, points: path, labelOn: path.slice(-2), bundle: once };
  });

  const axis = new Set(layout.axis);
  const ring = NODE_RADIUS + 8;
  const title = (x: number, y: number, halfWidth: number, size: number) => ({ x, y, box: { halfWidth, top: size / 2, bottom: size / 2 } });
  const obstacles = [
    ...layout.nodes.map(({ id, x, y, box }) => ({
      x,
      y,
      box: axis.has(id) ? { ...box, halfWidth: Math.max(box.halfWidth, ring), top: ring } : box,
    })),
    ...(layout.frames ?? []).map((f) => {
      const halfWidth = textWidth(groups.get(f.groupId)!, FRAME_TITLE_SIZE) / 2;
      return title(f.x - f.halfWidth + 12 + halfWidth, f.y - f.halfHeight + 15, halfWidth, FRAME_TITLE_SIZE);
    }),
    ...(layout.directions ?? []).map((d) =>
      title(d.x, d.y, textWidth(groups.get(d.groupId)!, TITLE_FONT_SIZE) / 2, TITLE_FONT_SIZE),
    ),
  ];
  return createEdgeLabeler(lines, obstacles);
}
