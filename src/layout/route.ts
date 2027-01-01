import { NODE_RADIUS, overlap } from "./box.ts";
import type { Box, LayoutEdge, LayoutNode, Point } from "./types.ts";

const CELL = 80;
const ARROW_GAP = 4;
const SAMPLE_STEP = 12;
const MAX_SAMPLES = 60;
const CLEARANCE = 5;
const LANE = 9;
const BEND_COST = 0.25;
const BENDS = [0, 18, 36, 56, 78, 102, 130, 162, 200];

const keyOf = (x: number, y: number) => x * 1_000_003 + y;

/** 線がほかの人物や名前を通らず、ほかの線とも重なりにくい曲がり方を選ぶ。 */
export function bendEdges(edges: LayoutEdge[], nodes: LayoutNode[]): void {
  const byKey = new Map(nodes.map((n) => [n.key, n]));
  const grid = new Map<number, LayoutNode[]>();
  for (const node of nodes) {
    const { halfWidth, top, bottom } = node.box;
    for (let x = Math.floor((node.x - halfWidth - CLEARANCE) / CELL); x <= (node.x + halfWidth + CLEARANCE) / CELL; x++) {
      for (let y = Math.floor((node.y - top - CLEARANCE) / CELL); y <= (node.y + bottom + CLEARANCE) / CELL; y++) {
        const list = grid.get(keyOf(x, y));
        if (list) list.push(node);
        else grid.set(keyOf(x, y), [node]);
      }
    }
  }
  const hit = (p: Point, ends: LayoutNode[]) =>
    (grid.get(keyOf(Math.floor(p.x / CELL), Math.floor(p.y / CELL))) ?? []).some(
      (n) =>
        !ends.includes(n) &&
        Math.abs(n.x - p.x) < n.box.halfWidth + CLEARANCE &&
        p.y > n.y - n.box.top - CLEARANCE &&
        p.y < n.y + n.box.bottom + CLEARANCE,
    );

  const used = new Map<number, number>();
  const laneOf = (p: Point) => keyOf(Math.round(p.x / LANE), Math.round(p.y / LANE));
  const length = (e: LayoutEdge) => {
    const [a, b] = [byKey.get(e.source)!, byKey.get(e.target)!];
    return Math.hypot(a.x - b.x, a.y - b.y);
  };
  for (const edge of [...edges].sort((a, b) => length(a) - length(b) || (a.key < b.key ? -1 : 1))) {
    const [a, b] = [byKey.get(edge.source)!, byKey.get(edge.target)!];
    let best: { cost: number; bend: number; lanes: Set<number> } | undefined;
    for (const size of BENDS) {
      if (best && size * BEND_COST >= best.cost) break;
      for (const bend of size === 0 ? [0] : [size, -size]) {
        const lanes = new Set<number>();
        let cost = size * BEND_COST;
        for (const p of curvePoints(a, b, bend)) {
          if (hit(p, [a, b])) cost += 30;
          const lane = laneOf(p);
          if (!lanes.has(lane)) cost += 6 * (used.get(lane) ?? 0);
          lanes.add(lane);
          if (best && cost >= best.cost) break;
        }
        if (!best || cost < best.cost) best = { cost, bend, lanes };
      }
    }
    edge.curve = best!.bend;
    for (const lane of best!.lanes) used.set(lane, (used.get(lane) ?? 0) + 1);
  }
}

/** 2人を結ぶ二次曲線。両端は丸の外側で止める。 */
export function curveBetween(a: Point, b: Point, bend: number): { start: Point; control: Point; end: Point } {
  const distance = Math.hypot(b.x - a.x, b.y - a.y) || 1;
  const control = {
    x: (a.x + b.x) / 2 - ((b.y - a.y) / distance) * bend * 2,
    y: (a.y + b.y) / 2 + ((b.x - a.x) / distance) * bend * 2,
  };
  const trim = (from: Point) => {
    const length = Math.hypot(control.x - from.x, control.y - from.y) || 1;
    const r = Math.min(NODE_RADIUS + ARROW_GAP, length);
    return { x: from.x + ((control.x - from.x) / length) * r, y: from.y + ((control.y - from.y) / length) * r };
  };
  return { start: trim(a), control, end: trim(b) };
}

export function curvePoints(a: Point, b: Point, bend: number): Point[] {
  const { start, control, end } = curveBetween(a, b, bend);
  const length = Math.hypot(end.x - start.x, end.y - start.y) + Math.abs(bend);
  const count = Math.min(MAX_SAMPLES, Math.max(1, Math.ceil(length / SAMPLE_STEP)));
  return Array.from({ length: count + 1 }, (_, i) => {
    const t = i / count;
    const [p, q, r] = [(1 - t) ** 2, 2 * t * (1 - t), t ** 2];
    return { x: p * start.x + q * control.x + r * end.x, y: p * start.y + q * control.y + r * end.y };
  });
}

const ARC_SEGMENTS = 20;
/** 弧の高さ。2人の距離に対する割合 */
const ARC_HEIGHT = 0.16;

/** 3Dで2人を結ぶ弧。間に座る人を避けて手前へふくらませ、同じ2人の間の線は curve の分だけ横へずらす。 */
export function arcPoints(a: Point, b: Point, curve: number, swelling = ARC_HEIGHT): Required<Point>[] {
  const from = { x: a.x, y: a.y, z: a.z ?? 0 };
  const to = { x: b.x, y: b.y, z: b.z ?? 0 };
  const length = Math.hypot(to.x - from.x, to.y - from.y, to.z - from.z) || 1;
  const along = { x: (to.x - from.x) / length, y: (to.y - from.y) / length, z: (to.z - from.z) / length };
  const flat = Math.hypot(along.x, along.y);
  const side = flat > 1e-6 ? { x: -along.y / flat, y: along.x / flat, z: 0 } : { x: 1, y: 0, z: 0 };
  const front = {
    x: side.y * along.z - side.z * along.y,
    y: side.z * along.x - side.x * along.z,
    z: side.x * along.y - side.y * along.x,
  };
  const height = 2 * swelling * length * (front.z < 0 ? -1 : 1);
  const at = (t: number) => {
    const swell = 2 * t * (1 - t);
    const mix = (axis: "x" | "y" | "z") =>
      from[axis] + (to[axis] - from[axis]) * t + swell * (front[axis] * height + side[axis] * curve * 2);
    return { x: mix("x"), y: mix("y"), z: mix("z") };
  };
  const margin = Math.min(0.4, (NODE_RADIUS + ARROW_GAP) / length);
  return Array.from({ length: ARC_SEGMENTS + 1 }, (_, i) => at(margin + ((1 - 2 * margin) * i) / ARC_SEGMENTS));
}

export type Placed = Point & { box: Box };

/** 見える範囲にあり、障害物と重ならない線上の位置を中央に近い順に探す。 */
export function freeSpot(
  from: Point,
  to: Point,
  obstacles: Placed[],
  box: Box,
  visible: (label: Placed, t: number) => boolean = () => true,
  pointAt?: (t: number) => Point,
): number | undefined {
  for (const t of [0.5, 0.35, 0.65, 0.2, 0.8, 0.1, 0.9, 0, 1]) {
    const point = pointAt?.(t) ?? { x: from.x + (to.x - from.x) * t, y: from.y + (to.y - from.y) * t };
    const label = { ...point, box };
    if (visible(label, t) && !obstacles.some((obstacle) => overlap(obstacle, label))) return t;
  }
  return undefined;
}

/**
 * 線の上で文字を置く位置（始点0〜終点1）。中央に近い順に、人物や名前と重ならない所を探す。
 * `titles`（囲みの名前）も避けるが、空いた所がなければ人物を優先して避ける。
 * `visible` を渡すと、文字が画面に収まる所があるかぎり、その中から選ぶ。
 */
export function clearSpot(
  from: Point,
  to: Point,
  nodes: Placed[],
  box: Box,
  { titles = [], visible = () => true }: { titles?: Placed[]; visible?: (label: Placed) => boolean } = {},
): number {
  const all = [0.5, 0.35, 0.65, 0.2, 0.8, 0.1, 0.9, 0, 1].map((t) => ({
    t,
    label: { x: from.x + (to.x - from.x) * t, y: from.y + (to.y - from.y) * t, box },
  }));
  const seen = all.filter(({ label }) => visible(label));
  const spots = seen.length > 0 ? seen : all;
  const free = (obstacles: Placed[]) => spots.find(({ label }) => !obstacles.some((o) => overlap(o, label)));
  return (free([...nodes, ...titles]) ?? free(nodes) ?? spots[0]!).t;
}
