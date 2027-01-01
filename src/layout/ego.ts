import type { RelationType } from "../schema/relationTypes.ts";
import { relationCategory, type RelationCategory } from "../schema/schema.ts";
import { parallelCurves } from "./edges.ts";
import type { LayoutEdge, LayoutNode, LayoutResult, Point } from "./types.ts";

export interface EgoLayout {
  nodes: LayoutNode[];
  edges: LayoutEdge[];
  /** 関係の分類ごとの名前の位置 */
  titles: (Required<Point> & { category: RelationCategory; people: string[] })[];
}

const SPACING = 124;
const MIN_RADIUS = 210;
const TITLE_DISTANCE = 100;
/** 横にある分類の名前は幅の分だけさらに離す */
const TITLE_SIDE_DISTANCE = 45;
/** 分類の間に空ける幅。1人分を1とする */
const SECTOR_GAP = 0.6;
/** 1周に並べる人数の目安。超えたら手前と奥にも輪を増やす */
const PEOPLE_PER_RING = 16;
const MAX_RINGS = 5;
const RING_TILT = 0.45;

/**
 * 1人を中央に置き、直接の関係がある人を分類ごとに周りへ並べる。関係のない人は含めない。
 * 複数の関係がある人は、最も強い関係の分類に置く。関係のある人がいなければ undefined。
 */
export function egoLayout(
  { nodes, edges, egoEdges = [] }: LayoutResult,
  id: string,
  types: Record<string, RelationType>,
): EgoLayout | undefined {
  const center = nodes.find((n) => n.id === id);
  if (!center) return undefined;
  const typeOrder = Object.keys(types);
  const strongest = new Map<string, { type: string; strength: number; written: boolean }>();
  const candidates = [...edges, ...egoEdges];
  for (const { type, strength = 0, source, target } of candidates) {
    if (source === target || (source !== center.key && target !== center.key)) continue;
    const other = source === center.key ? target : source;
    const known = strongest.get(other);
    if (known && known.strength >= strength) continue;
    strongest.set(other, { type, strength, written: source === center.key });
  }
  if (strongest.size === 0) return undefined;

  const orderOf = (n: LayoutNode) => {
    const { type, written } = strongest.get(n.key)!;
    return 2 * typeOrder.indexOf(type) + (written ? 0 : 1);
  };
  const around = nodes
    .filter((n) => strongest.has(n.key))
    .sort((a, b) => orderOf(a) - orderOf(b) || (a.key < b.key ? -1 : 1));
  const byCategory = Map.groupBy(around, (n) => types[strongest.get(n.key)!.type]!.category);
  const sectors = relationCategory.options.flatMap((category) => {
    const people = byCategory.get(category);
    return people ? [{ category, people }] : [];
  });

  const rings = Math.min(MAX_RINGS, 2 * Math.ceil((around.length / PEOPLE_PER_RING - 1) / 2) + 1);
  const columnsOf = (people: LayoutNode[]) => Math.ceil(people.length / rings);
  const total = sectors.reduce((sum, s) => sum + columnsOf(s.people) + SECTOR_GAP, 0);
  const turn = (2 * Math.PI) / total;
  const widestTilt = (RING_TILT * (rings - 1)) / 2;
  const radius = Math.max(MIN_RADIUS, SPACING / (turn * Math.cos(widestTilt)), rings > 1 ? SPACING / RING_TILT : 0);

  const placed = new Map<string, LayoutNode>([[center.key, { ...center, x: 0, y: 0, z: 0 }]]);
  const titles: EgoLayout["titles"] = [];
  const on = (angle: number, tilt: number, reach: number) => ({
    x: reach * Math.cos(tilt) * Math.cos(angle),
    y: reach * Math.cos(tilt) * Math.sin(angle),
    z: reach * Math.sin(tilt),
  });
  // 最初の分類の中ほどが真上に来るように始める
  let angle = -Math.PI / 2 - (columnsOf(sectors[0]!.people) / 2) * turn;
  for (const { category, people } of sectors) {
    const columns = columnsOf(people);
    people.forEach((node, i) => {
      const column = Math.floor(i / rings);
      const inColumn = Math.min(rings, people.length - column * rings);
      const tilt = ((i % rings) - (inColumn - 1) / 2) * RING_TILT;
      placed.set(node.key, { ...node, ...on(angle + (column + 0.5) * turn, tilt, radius) });
    });
    const middle = angle + (columns / 2) * turn;
    const reach = radius + TITLE_DISTANCE + TITLE_SIDE_DISTANCE * Math.abs(Math.cos(middle));
    titles.push({ category, people: people.map((n) => n.id), ...on(middle, 0, reach) });
    angle += (columns + SECTOR_GAP) * turn;
  }
  return {
    nodes: [...placed.values()],
    edges: parallelCurves(
      candidates.filter((e) => placed.has(e.source) && placed.has(e.target)).map(({ path: _path, ...edge }) => edge),
    ),
    titles,
  };
}
