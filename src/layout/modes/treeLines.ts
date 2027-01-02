import { NODE_RADIUS } from "../box.ts";
import type { LayoutNode, Point } from "../types.ts";

/** 親側の線の出発点。普段は room まで、線が多いときは maxRoom まで左右にずらす */
export interface Start {
  id: string;
  row: number;
  x: number;
  /** 親の段の中心からの高さ */
  below: number;
  room: number;
  maxRoom: number;
}

export interface Descent {
  key: string;
  /** 種類と親の組。同じなら1本の線から枝分かれさせる */
  family: string;
  start: Start;
  child: LayoutNode;
}

/** 同じ段の2人を、頭の上を通して結ぶ線。 */
export interface Bracket {
  key: string;
  family: string;
  ends: [LayoutNode, LayoutNode];
}

const COUPLE_ROOM = 10;
const PARENT_ROOM = 14;

/** 隣り合う両親ならその間、それ以外は親の名前の下。 */
export function startOf(parent: LayoutNode, row: number, nodes: LayoutNode[], parents: string[]): Start {
  const at = nodes.indexOf(parent);
  const partner = [nodes[at - 1], nodes[at + 1]].find((n) => n && parents.includes(n.id));
  if (!partner) {
    const maxRoom = parent.box.halfWidth;
    return { id: parent.key, row, x: parent.x, below: parent.box.bottom, room: PARENT_ROOM, maxRoom };
  }
  const [left, right] = partner.x < parent.x ? [partner, parent] : [parent, partner];
  return {
    id: `${left.key}|${right.key}`,
    row,
    x: (left.x + left.box.halfWidth + right.x - right.box.halfWidth) / 2,
    below: 0,
    room: COUPLE_ROOM,
    maxRoom: COUPLE_ROOM,
  };
}

export interface TreeRoutes {
  paths: Map<string, Point[]>;
  rowY: Map<number, number>;
  busTop: Map<number, number>;
}

export interface RouteSpacing {
  extraAbove?: (row: number) => number;
  extraBelow?: (row: number) => number;
}

/** 段と段の間で、1本の横線を共有する線のまとまり。 */
interface Net {
  tops: Lane[];
  bottoms: Lane[];
  track: number;
}

/** 縦線の位置。 */
interface Lane {
  x: number;
}

interface Trunk extends Lane {
  start: Start;
  room: number;
}

interface Bundle {
  row: number;
  descents: Descent[];
  brackets: Bracket[];
}

const MIN_ROW_HEIGHT = 160;
const TRACK_STEP = 12;
/** 一番下の横線から人物の丸まで。関係名を1つ置ける高さ */
const DROP = 24;
const NAME_GAP = 12;
const CHILD_SLOT_STEP = 12;
const CHILD_SLOT_REACH = 15;
const TRUNK_STEP = 10;
const LANE_BLOCK_GAP = 8;
const LANE_GAP = 6;
const PERSON_GAP = 6;
const OVERLAP_COST = 1000;
const MAX_PASSES = 10;

/** 違う親子の線が重ならないように通り道を決め、線の数に合わせて段の高さも決める。 */
export function routeTree(
  rows: Map<number, LayoutNode[]>,
  descents: Descent[],
  brackets: Bracket[],
  spacing: RouteSpacing = {},
): TreeRoutes {
  const bundles = bundle(rows, descents, brackets);
  const slots = childSlots(bundles);
  const trunks = startTrunks(bundles, slots);
  const channels = new Map<number, Net[]>([...rows.keys()].map((row) => [row, []]));
  const netOf = new Map<Bundle, Net>();
  /** 2段以上離れた親子の線が、途中の段を通る所 */
  const passes = new Map<Trunk, { lane: Lane; net: Net }>();

  const taken = (from: number, to: number): Lane[] => [
    ...[...passes.values()].map(({ lane }) => lane),
    ...[...trunks.values()].flat().filter(({ start }) => start.row > from && start.row < to),
    ...bundles.filter(({ row }) => row > from && row <= to).flatMap((b) => [...slots.get(b)!.values()]),
  ];
  for (const b of bundles) {
    const own = trunks.get(b)!;
    const tops = own.map((trunk): Lane => {
      if (b.row - trunk.start.row < 2) return trunk;
      const lane = { x: freeColumn(trunk, b.row, rows, taken(trunk.start.row, b.row)) };
      const net: Net = { tops: [trunk], bottoms: [lane], track: 0 };
      passes.set(trunk, { lane, net });
      channels.get(trunk.start.row + 1)!.push(net);
      for (let row = trunk.start.row + 2; row < b.row; row++) {
        channels.get(row)!.push({ tops: [lane], bottoms: [lane], track: 0 });
      }
      return lane;
    });
    const net: Net = { tops, bottoms: [...slots.get(b)!.values()], track: 0 };
    netOf.set(b, net);
    channels.get(b.row)!.push(net);
  }

  const movable = new Map([...trunks.values()].flat().map((t) => [t as Lane, t]));
  const baseline = new Map<number, number>();
  let height = 0;
  const orderedRows = [...rows.keys()].sort((a, b) => a - b);
  for (const row of orderedRows) {
    const nets = channels.get(row)!;
    separateLanes(nets, movable);
    const tracks = assignTracks(nets);
    const above = rows.get(row - 1);
    if (above) {
      const names = Math.max(...above.map((n) => n.box.bottom));
      height +=
        Math.max(MIN_ROW_HEIGHT, names + NAME_GAP + (tracks - 1) * TRACK_STEP + DROP + NODE_RADIUS) +
        (spacing.extraAbove?.(row) ?? 0) +
        (spacing.extraBelow?.(row) ?? 0);
    }
    baseline.set(row, height);
  }
  const origin = baseline.get(0) ?? baseline.get(orderedRows[0] ?? 0) ?? 0;
  const rowY = new Map([...baseline].map(([row, y]) => [row, y - origin]));
  const yOf = (row: number) => rowY.get(row)!;
  for (const [row, nodes] of rows) for (const node of nodes) node.y = yOf(row);

  const busY = (row: number, net: Net) => yOf(row) - NODE_RADIUS - DROP - net.track * TRACK_STEP;
  const landing = (node: LayoutNode, { x }: Lane) => ({
    x,
    y: node.y - Math.sqrt(NODE_RADIUS ** 2 - (x - node.x) ** 2),
  });
  const paths = new Map<string, Point[]>();
  for (const b of bundles) {
    const y = busY(b.row, netOf.get(b)!);
    const slot = slots.get(b)!;
    for (const { key, start, child } of b.descents) {
      const trunk = trunks.get(b)!.find((t) => t.start.id === start.id)!;
      const points: Point[] = [{ x: trunk.x, y: yOf(start.row) + start.below }];
      let x = trunk.x;
      const pass = passes.get(trunk);
      if (pass) {
        const turn = busY(start.row + 1, pass.net);
        points.push({ x, y: turn }, { x: pass.lane.x, y: turn });
        x = pass.lane.x;
      }
      const end = landing(child, slot.get(child)!);
      paths.set(key, simplify([...points, { x, y }, { x: end.x, y }, end]));
    }
    for (const { key, ends } of b.brackets) {
      const [from, to] = ends.map((node) => landing(node, slot.get(node)!)) as [Point, Point];
      paths.set(key, [from, { x: from.x, y }, { x: to.x, y }, to]);
    }
  }
  const busTop = new Map(
    orderedRows.map((row) => [
      row,
      Math.min(yOf(row) - NODE_RADIUS - DROP, ...channels.get(row)!.map((net) => busY(row, net))),
    ]),
  );
  return { paths, rowY, busTop };
}

/** 種類と親の組が同じ線を、出発点か子を共有するものどうしでまとめる。 */
function bundle(rows: Map<number, LayoutNode[]>, descents: Descent[], brackets: Bracket[]): Bundle[] {
  const rowOf = new Map([...rows].flatMap(([row, nodes]) => nodes.map((n) => [n, row] as const)));
  const bundles: Bundle[] = [];
  for (const group of Map.groupBy(descents, (d) => `${d.family}|${rowOf.get(d.child)}`).values()) {
    let separate: Descent[][] = [];
    for (const descent of group) {
      const touches = (list: Descent[]) =>
        list.some((d) => d.start.id === descent.start.id || d.child === descent.child);
      separate = [...separate.filter((l) => !touches(l)), [...separate.filter(touches).flat(), descent]];
    }
    for (const list of separate) bundles.push({ row: rowOf.get(list[0]!.child)!, descents: list, brackets: [] });
  }
  for (const list of Map.groupBy(brackets, (b) => b.family).values()) {
    bundles.push({ row: rowOf.get(list[0]!.ends[0])!, descents: [], brackets: list });
  }
  return bundles;
}

const mean = (values: number[]) => values.reduce((sum, v) => sum + v, 0) / values.length;

function spread(count: number, reach: number, preferredStep: number): number[] {
  const step = count > 1 ? Math.min(preferredStep, (2 * reach) / (count - 1)) : 0;
  return Array.from({ length: count }, (_, i) => (i - (count - 1) / 2) * step);
}

/** 1人に入る複数の線を、来る方向の順に頭の上へ並べる。 */
function childSlots(bundles: Bundle[]): Map<Bundle, Map<LayoutNode, Lane>> {
  const slots = new Map(bundles.map((b) => [b, new Map<LayoutNode, Lane>()]));
  const arriving = new Map<LayoutNode, { bundle: Bundle; from: number }[]>();
  for (const b of bundles) {
    const people = new Set([...b.descents.map((d) => d.child), ...b.brackets.flatMap((k) => k.ends)]);
    for (const node of people) {
      const others = [...people].filter((p) => p !== node).map((p) => p.x);
      const from = mean(b.descents.length > 0 ? b.descents.map((d) => d.start.x) : others);
      arriving.set(node, [...(arriving.get(node) ?? []), { bundle: b, from }]);
    }
  }
  for (const [node, list] of arriving) {
    list.sort((a, b) => a.from - b.from);
    const offsets = spread(list.length, CHILD_SLOT_REACH, CHILD_SLOT_STEP);
    list.forEach((item, i) => slots.get(item.bundle)!.set(node, { x: node.x + offsets[i]! }));
  }
  return slots;
}

/** 同じ親から出る複数の線を、行き先の順に並べる。 */
function startTrunks(
  bundles: Bundle[],
  slots: Map<Bundle, Map<LayoutNode, Lane>>,
): Map<Bundle, Trunk[]> {
  const trunks = new Map<Bundle, Trunk[]>(bundles.map((b) => [b, []]));
  const leaving = new Map<string, { bundle: Bundle; start: Start; to: number }[]>();
  for (const b of bundles) {
    const to = mean([...slots.get(b)!.values()].map((lane) => lane.x));
    for (const start of new Map(b.descents.map((d) => [d.start.id, d.start])).values()) {
      leaving.set(start.id, [...(leaving.get(start.id) ?? []), { bundle: b, start, to }]);
    }
  }
  for (const list of leaving.values()) {
    list.sort((a, b) => a.to - b.to);
    const { room: usual, maxRoom } = list[0]!.start;
    const room = Math.min(maxRoom, Math.max(usual, (list.length * TRUNK_STEP) / 2));
    const offsets = spread(list.length, room, TRUNK_STEP);
    list.forEach(({ bundle: b, start }, i) => trunks.get(b)!.push({ start, room, x: start.x + offsets[i]! }));
  }
  return trunks;
}

/** 途中の段の人物・名前・ほかの線を避けて通れる、最も近い縦の位置。 */
function freeColumn(trunk: Trunk, row: number, rows: Map<number, LayoutNode[]>, taken: Lane[]): number {
  const people = [...rows].filter(([r]) => r > trunk.start.row && r < row).flatMap(([, nodes]) => nodes);
  const blocked = [
    ...people.map((n) => [n.x - n.box.halfWidth - PERSON_GAP, n.x + n.box.halfWidth + PERSON_GAP] as const),
    ...taken.map(({ x }) => [x - LANE_BLOCK_GAP, x + LANE_BLOCK_GAP] as const),
  ];
  return [trunk.x, ...blocked.flat()]
    .filter((x) => !blocked.some(([from, to]) => x > from && x < to))
    .reduce((best, x) => (Math.abs(x - trunk.x) < Math.abs(best - trunk.x) ? x : best));
}

/** 親側の縦線を、ほかの縦線と重ならず、できれば子の真上に来るようにずらす。 */
function separateLanes(nets: Net[], movable: Map<Lane, Trunk>): void {
  const lanes = nets.flatMap((net) => [...net.tops, ...net.bottoms].map((lane) => ({ net, lane })));
  for (const net of nets) {
    for (const top of net.tops) {
      const trunk = movable.get(top);
      if (!trunk) continue;
      const { start, room } = trunk;
      const others = lanes.filter((l) => l.net !== net && l.lane !== top).map((l) => l.lane.x);
      const near = (a: number, b: number) => Math.abs(a - top.x) - Math.abs(b - top.x);
      const steps = Array.from({ length: room + 1 }, (_, i) => [start.x - i, start.x + i]).flat();
      const candidates = [...net.bottoms.map((b) => b.x).sort(near), top.x, ...steps.sort(near)];
      top.x =
        candidates.find(
          (x) => Math.abs(x - start.x) <= room && others.every((o) => Math.abs(o - x) >= LANE_GAP),
        ) ?? top.x;
    }
  }
}

/** 横に重なるまとまりを別の高さに分ける。交差が少ない上下の順を選び、使った高さの数を返す。 */
function assignTracks(nets: Net[]): number {
  const spans = new Map(
    nets.map((net) => {
      const xs = [...net.tops, ...net.bottoms].map((lane) => lane.x);
      return [net, { from: Math.min(...xs), to: Math.max(...xs) }] as const;
    }),
  );
  const width = (net: Net) => spans.get(net)!.to - spans.get(net)!.from;
  const inside = (lanes: Lane[], net: Net) => {
    const { from, to } = spans.get(net)!;
    return lanes.filter(({ x }) => x > from && x < to).length;
  };
  /** upper を lower より上に通したときの、交差と縦線の重なり */
  const cost = (upper: Net, lower: Net) =>
    inside(lower.tops, upper) +
    inside(upper.bottoms, lower) +
    OVERLAP_COST *
      upper.bottoms.filter((a) => lower.tops.some((b) => Math.abs(a.x - b.x) < LANE_GAP)).length;

  const order = nets.filter((net) => width(net) > 0.01).sort((a, b) => width(a) - width(b));
  for (let pass = 0, moved = true; moved && pass < MAX_PASSES; pass++) {
    moved = false;
    for (const net of [...order]) {
      const from = order.indexOf(net);
      order.splice(from, 1);
      let total = order.reduce((sum, other) => sum + cost(other, net), 0);
      const totals = [total, ...order.map((other) => (total += cost(net, other) - cost(other, net)))];
      const best = Math.min(...totals);
      const to = totals[from] === best ? from : totals.indexOf(best);
      order.splice(to, 0, net);
      moved ||= to !== from;
    }
  }

  order.forEach((net, i) => {
    const { from, to } = spans.get(net)!;
    const below = order.slice(0, i).filter((other) => {
      const span = spans.get(other)!;
      return span.from < to + LANE_GAP && span.to > from - LANE_GAP;
    });
    net.track = Math.max(-1, ...below.map((other) => other.track)) + 1;
  });
  return Math.max(0, ...order.map((net) => net.track)) + 1;
}

/** まっすぐ続く所の途中の点を除く。 */
function simplify(points: Point[]): Point[] {
  const same = (a: number, b: number) => Math.abs(a - b) < 0.01;
  return points.filter((p, i) => {
    const [before, after] = [points[i - 1], points[i + 1]];
    if (!before || !after) return true;
    return !(same(before.x, p.x) && same(p.x, after.x)) && !(same(before.y, p.y) && same(p.y, after.y));
  });
}
