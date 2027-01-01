import type { Dataset, DirectionBy } from "../schema/schema.ts";
import type { Snapshot } from "../time/snapshot.ts";
import { assignHomes, containerTree, relationsAmong, wholeGroups, type GroupLike } from "./affiliation.ts";
import type { LayoutFrame, Point } from "./types.ts";

/** 人物を引き寄せる力。 */
export interface Pulls {
  /** つながる相手と強さ（0〜10） */
  bonds: Map<string, Map<string, number>>;
  /** 中央へ寄せる強さ */
  central: Map<string, number>;
}

/** 四角いまとまり。people を直接持つか、children を持つかのどちらか。 */
export interface Block {
  id: string;
  /** 枠を描くグループ。直接の所属だけを集めたまとまりや、所属なしなら undefined */
  groupId?: string;
  people: string[];
  children: Block[];
  /** 親の中で何段目に置くか。未定なら幅から決める */
  row?: number;
  columns: number;
  width: number;
  height: number;
}

interface Placed extends Point {
  width: number;
  height: number;
}

interface Slot extends Point {
  person?: string;
}

const CELL_WIDTH = 124;
const CELL_HEIGHT = 104;
export const FRAME_PADDING = 14;
export const FRAME_TITLE = 26;
export const FRAME_GAP = 34;
const ASPECT = 1.5;
/** 名前の分だけ下に長いので、丸を枠の中ほどより上に置く */
const NODE_RAISE = 14;
const MAX_ORDER_TRIES = 3000;
const MAX_SWAP_PASSES = 12;
const MAX_SWAP_SLOTS = 400;
/** 3Dで、枠を奥行き方向に離す間隔と、全体の奥行きの上限 */
export const LEVEL_GAP = 140;
export const MAX_DEPTH = 2400;
export const HALF_THICKNESS = 44;
export const DEPTH_PADDING = 18;
const NEAR_BOND = 8;
const FAR_BOND = -4;

/** 並び順と、枠なら何段目か。level は3Dの前後の位置で、人を直接持つまとまりだけに決める */
export interface Seat {
  index: number;
  row?: number;
  level?: number;
}

const orders = new WeakMap<Dataset, Map<DirectionBy, Map<string, Seat>>>();

export interface BoxLayout {
  positions: Map<string, Point>;
  frames: LayoutFrame[];
}

/** 陣営ごとの四角い枠を縦横に並べ、枠の中では人物を列に揃える。 */
export function boxLayout(
  dataset: Dataset,
  snapshot: Snapshot,
  by: Exclude<DirectionBy, "none">,
  pulls: Pulls,
  wholePulls: () => Pulls,
  spatial = false,
): BoxLayout {
  const people = snapshot.characters.map((c) => c.id).sort();
  const order = orderFor(dataset, by, wholePulls);
  const rank = (id: string) => order.get(id)?.index ?? Infinity;
  const { root } = buildBlocks(people, snapshot.groups, by);
  const byRank = (a: string, b: string) => rank(a) - rank(b) || (a < b ? -1 : 1);
  visit(root, (block) => {
    block.children.sort((a, b) => byRank(a.id, b.id));
    block.people.sort(byRank);
    block.row = order.get(block.id)?.row;
  });
  measure(root);
  const placed = place(root);
  const slots = seat(placed, pulls);
  const depths = spatial ? depthsOf(root, order) : undefined;
  const levelOf = new Map([...placed.keys()].flatMap((b) => b.people.map((p) => [p, depths?.get(b)?.z] as const)));
  return {
    positions: new Map(
      slots.flatMap(({ person, x, y }) => {
        if (!person) return [];
        const z = levelOf.get(person);
        return [[person, z === undefined ? { x, y } : { x, y, z }]];
      }),
    ),
    frames: [...placed]
      .filter(([block]) => block.groupId)
      .map(([block, { x, y, width, height, depth }]) => ({
        groupId: block.groupId!,
        x: x + width / 2,
        y: y + height / 2,
        halfWidth: width / 2,
        halfHeight: height / 2,
        depth,
        ...depths?.get(block),
      })),
  };
}

/** 3Dの奥行き。人を持つまとまりを1枚ずつ、下の段ほど手前へずらす。上位の枠は中の枠をすべて含む厚さにする。 */
export function depthsOf(root: Block, order: Map<string, Seat>): Map<Block, { z: number; halfDepth: number }> {
  const count = 2 * Math.max(...[...order.values()].map((s) => s.level ?? 0)) + 1;
  const step = Math.min(LEVEL_GAP, MAX_DEPTH / count);
  const thickness = Math.min(HALF_THICKNESS, step * 0.3);
  const depths = new Map<Block, { z: number; halfDepth: number }>();
  const measureDepth = (block: Block): { z: number; halfDepth: number } => {
    const inner = block.children.map(measureDepth);
    let depth = { z: (order.get(block.id)?.level ?? 0) * step, halfDepth: thickness };
    if (inner.length > 0) {
      const front = Math.max(...inner.map((d) => d.z + d.halfDepth)) + DEPTH_PADDING;
      const back = Math.min(...inner.map((d) => d.z - d.halfDepth)) - DEPTH_PADDING;
      depth = { z: (front + back) / 2, halfDepth: (front - back) / 2 };
    }
    depths.set(block, depth);
    return depth;
  };
  measureDepth(root);
  return depths;
}

/** 時点を動かしても枠の並びが変わらないよう、全期間のデータから順番と段を決める。 */
function orderFor(
  dataset: Dataset,
  by: Exclude<DirectionBy, "none">,
  wholePulls: () => Pulls,
): Map<string, Seat> {
  const cache = orders.get(dataset) ?? new Map<DirectionBy, Map<string, Seat>>();
  orders.set(dataset, cache);
  const cached = cache.get(by);
  if (cached) return cached;

  const pulls = wholePulls();
  const groups = wholeGroups(dataset);
  const { root, containers } = buildBlocks(dataset.characters.map((c) => c.id).sort(), groups, by, true);
  const order = new Map<string, Seat>();
  const sortChildren = (block: Block): void => {
    block.children.forEach(sortChildren);
    if (block.children.length > 1) {
      const ids = block.children.flatMap((c) => (c.groupId ? [c.groupId] : []));
      block.children = bestOrder(block.children, pulls, relationsAmong(groups, containers, ids));
    }
    if (block.children.length > 0) {
      shelves(block.children).rows.forEach((row, i) => row.forEach((child) => (child.row = i)));
    }
    block.children.forEach(({ id, row }, index) => order.set(id, { index, row }));
    measureOne(block);
  };
  sortChildren(root);
  for (const top of root.children) {
    const plates: Block[] = [];
    visit(top, (block) => block.children.length === 0 && plates.push(block));
    plates.forEach(({ id }, i) => (order.get(id)!.level = i - (plates.length - 1) / 2));
  }
  seat(place(root), pulls).forEach(({ person }, i) => person && order.set(person, { index: i }));
  cache.set(by, order);
  return order;
}

/** everything を付けると、人のいないまとまりも含める。どの時点でも段と順番が決まっているようにするため。 */
export function buildBlocks(
  people: string[],
  groups: GroupLike[],
  by: Exclude<DirectionBy, "none">,
  everything = false,
) {
  const containers = containerTree(groups, by);
  const homes = assignHomes(groups, by, containers);
  const residents = Map.groupBy(people, (id) => homes.get(id));
  const leaf = (id: string, members: string[], groupId?: string): Block => ({
    id,
    groupId,
    people: [...members],
    children: [],
    columns: 0,
    width: 0,
    height: 0,
  });
  const build = (id: string): Block | undefined => {
    const own = residents.get(id) ?? [];
    const children = childrenOf(id);
    if (children.length === 0) return own.length > 0 || everything ? leaf(id, own, id) : undefined;
    if (own.length > 0 || everything) children.push(leaf(`${id}/own`, own));
    return { ...leaf(id, [], id), children };
  };
  const childrenOf = (parent: string | null) =>
    [...containers].filter(([, p]) => p === parent).flatMap(([id]) => build(id) ?? []);
  const top = childrenOf(null);
  const loners = residents.get(undefined) ?? [];
  if (loners.length > 0 || everything) top.push(leaf("*loners", loners));
  return { root: { ...leaf("*root", []), children: top } as Block, containers };
}

export function visit(block: Block, action: (block: Block) => void): void {
  action(block);
  for (const child of block.children) visit(child, action);
}

function measure(block: Block): void {
  block.children.forEach(measure);
  measureOne(block);
}

function measureOne(block: Block): void {
  if (block.children.length === 0) {
    const count = Math.max(1, block.people.length);
    block.columns = Math.min(count, Math.max(1, Math.round(Math.sqrt((count * CELL_HEIGHT * ASPECT) / CELL_WIDTH))));
    block.width = block.columns * CELL_WIDTH;
    block.height = Math.ceil(count / block.columns) * CELL_HEIGHT;
  } else {
    const { width, height } = shelves(block.children);
    block.width = width;
    block.height = height;
  }
  if (block.groupId) {
    block.width += 2 * FRAME_PADDING;
    block.height += 2 * FRAME_PADDING + FRAME_TITLE;
  }
}

interface Shelves {
  rows: Block[][];
  width: number;
  height: number;
  /** 縦横比のずれと空きの多さ。0が最良 */
  waste: number;
}

/** 順番を保って段に分ける。段が決まっていればそれに従う。なければ、段の幅を変えて試し、画面の比率に近く空きの少ないものを選ぶ。 */
function shelves(blocks: Block[]): Shelves {
  const known = Map.groupBy(blocks, (b) => b.row);
  if (blocks.length > 0 && !known.has(undefined)) return measureRows([...known].sort(([a], [b]) => a! - b!).map(([, row]) => row));
  const area = areaOf(blocks);
  const widest = Math.max(...blocks.map((b) => b.width));
  let best: Shelves | undefined;
  for (let i = 0; i < 9; i++) {
    const limit = Math.max(widest, Math.sqrt(area * ASPECT) * (0.7 + i * 0.12));
    const rows: Block[][] = [];
    let used = Infinity;
    for (const block of blocks) {
      if (used + block.width > limit + 0.1) {
        rows.push([]);
        used = 0;
      }
      rows.at(-1)!.push(block);
      used += block.width + FRAME_GAP;
    }
    const next = measureRows(rows);
    if (!best || next.waste < best.waste - 1e-9) best = next;
  }
  return best!;
}

function measureRows(rows: Block[][]): Shelves {
  const width = Math.max(...rows.map(rowWidth));
  const height = rows.reduce((sum, row) => sum + rowHeight(row) + FRAME_GAP, -FRAME_GAP);
  const area = areaOf(rows.flat());
  return { rows, width, height, waste: Math.abs(Math.log(width / height / ASPECT)) + (width * height) / area - 1 };
}

const areaOf = (blocks: Block[]) =>
  blocks.reduce((sum, b) => sum + (b.width + FRAME_GAP) * (b.height + FRAME_GAP), 0);

const rowWidth = (row: Block[]) => row.reduce((sum, b) => sum + b.width + FRAME_GAP, -FRAME_GAP);
const rowHeight = (row: Block[]) => Math.max(...row.map((b) => b.height));

/** 段の中の枠を、段の高さと全体の幅いっぱいに広げて置く。 */
function place(root: Block): Map<Block, Placed & { depth: number }> {
  const placed = new Map<Block, Placed & { depth: number }>();
  const put = (block: Block, at: Placed, depth: number): void => {
    placed.set(block, { ...at, depth });
    if (block.children.length === 0) return;
    const inner = inside(block, at);
    const { rows, height } = shelves(block.children);
    const extraHeight = (inner.height - height) / rows.length;
    let y = inner.y;
    for (const row of rows) {
      const tall = rowHeight(row) + extraHeight;
      const extraWidth = (inner.width - rowWidth(row)) / row.length;
      let x = inner.x;
      for (const child of row) {
        put(child, { x, y, width: child.width + extraWidth, height: tall }, block.groupId ? depth + 1 : depth);
        x += child.width + extraWidth + FRAME_GAP;
      }
      y += tall + FRAME_GAP;
    }
  };
  put(root, { x: -root.width / 2, y: -root.height / 2, width: root.width, height: root.height }, 0);
  return placed;
}

function inside(block: Block, { x, y, width, height }: Placed): Placed {
  if (!block.groupId) return { x, y, width, height };
  return {
    x: x + FRAME_PADDING,
    y: y + FRAME_PADDING + FRAME_TITLE,
    width: width - 2 * FRAME_PADDING,
    height: height - 2 * FRAME_PADDING - FRAME_TITLE,
  };
}

/** 関係の強い枠同士と同盟を近く、敵対を遠く、軸の人物や関係の多い人を中央寄りにする順番を探す。 */
export function bestOrder(
  blocks: Block[],
  { bonds, central }: Pulls,
  relations: Map<string, "near" | "far">,
): Block[] {
  const owner = new Map<string, number>();
  blocks.forEach((block, i) => visit(block, (b) => b.people.forEach((p) => owner.set(p, i))));
  const pull = blocks.map(() => new Map<number, number>());
  const add = (a: number, b: number, weight: number) => pull[a]!.set(b, (pull[a]!.get(b) ?? 0) + weight);
  for (const [person, i] of owner) {
    for (const [other, strength] of bonds.get(person) ?? []) {
      const j = owner.get(other);
      if (j !== undefined && i < j) add(i, j, strength);
    }
  }
  blocks.forEach((a, i) =>
    blocks.forEach((b, j) => {
      if (i >= j || !a.groupId || !b.groupId) return;
      const relation = relations.get([a.groupId, b.groupId].sort().join("|"));
      if (relation) add(i, j, relation === "near" ? NEAR_BOND : FAR_BOND);
    }),
  );
  const centering = blocks.map(() => 0);
  for (const [person, i] of owner) centering[i]! += central.get(person) ?? 0;
  const total = pull.reduce((sum, m) => sum + [...m.values()].reduce((a, b) => a + Math.abs(b), 0), 1);

  const index = new Map(blocks.map((b, i) => [b, i]));
  const cost = (order: Block[]) => {
    const { rows, width, height, waste } = shelves(order);
    const at: Point[] = [];
    let y = 0;
    for (const row of rows) {
      const tall = rowHeight(row);
      let x = (width - rowWidth(row)) / 2;
      for (const block of row) {
        at[index.get(block)!] = { x: x + block.width / 2, y: y + tall / 2 };
        x += block.width + FRAME_GAP;
      }
      y += tall + FRAME_GAP;
    }
    const size = Math.hypot(width, height);
    let sum = 2 * waste * total;
    pull.forEach((others, i) => {
      for (const [j, weight] of others) sum += (weight * Math.hypot(at[i]!.x - at[j]!.x, at[i]!.y - at[j]!.y)) / size;
      sum += (centering[i]! * Math.hypot(at[i]!.x - width / 2, at[i]!.y - height / 2)) / size;
    });
    return sum;
  };

  let best = blocks;
  let bestCost = cost(best);
  let tries = 0;
  for (let improved = true; improved && tries < MAX_ORDER_TRIES; ) {
    improved = false;
    for (let i = 0; i < blocks.length; i++) {
      for (let j = 0; j < blocks.length && tries < MAX_ORDER_TRIES; j++) {
        if (i === j) continue;
        const moved = best.toSpliced(i, 1).toSpliced(j, 0, best[i]!);
        const swapped = best.with(i, best[j]!).with(j, best[i]!);
        for (const next of i < j ? [moved, swapped] : [moved]) {
          tries++;
          const nextCost = cost(next);
          if (nextCost >= bestCost - 1e-9) continue;
          [best, bestCost, improved] = [next, nextCost, true];
        }
      }
    }
  }
  return best;
}

/** 枠の中の席に人を座らせ、関係の強い人が近くなる限り席を入れ替える。 */
function seat(placed: Map<Block, Placed & { depth: number }>, { bonds, central }: Pulls): Slot[] {
  const rooms = [...placed]
    .filter(([block]) => block.people.length > 0)
    .map(([block, at]) => {
      const { x, y, width, height } = inside(block, at);
      const rows = Math.ceil(block.people.length / block.columns);
      const [w, h] = [width / block.columns, height / rows];
      return Array.from(
        { length: rows * block.columns },
        (_, i): Slot => ({
          person: block.people[i],
          x: x + w * ((i % block.columns) + 0.5),
          y: y + h * (Math.floor(i / block.columns) + 0.5) - NODE_RAISE,
        }),
      );
    });
  const seats = new Map<string, Slot>();
  for (const slot of rooms.flat()) if (slot.person) seats.set(slot.person, slot);

  const costAt = (person: string | undefined, at: Point, partner?: string) => {
    if (!person) return 0;
    let sum = (central.get(person) ?? 0) * Math.hypot(at.x, at.y);
    for (const [other, strength] of bonds.get(person) ?? []) {
      const seatOf = other === partner ? undefined : seats.get(other);
      if (seatOf) sum += strength * Math.hypot(at.x - seatOf.x, at.y - seatOf.y);
    }
    return sum;
  };
  for (let pass = 0, improved = true; improved && pass < MAX_SWAP_PASSES; pass++) {
    improved = false;
    for (const room of rooms) {
      for (let i = 0; i < room.length; i++) {
        for (let j = i + 1; j < Math.min(room.length, i + MAX_SWAP_SLOTS); j++) {
          const [a, b] = [room[i]!, room[j]!];
          if (!a.person && !b.person) continue;
          const now = costAt(a.person, a, b.person) + costAt(b.person, b, a.person);
          const then = costAt(a.person, b, b.person) + costAt(b.person, a, a.person);
          if (then >= now - 1e-6) continue;
          [a.person, b.person] = [b.person, a.person];
          if (a.person) seats.set(a.person, a);
          if (b.person) seats.set(b.person, b);
          improved = true;
        }
      }
    }
  }
  return rooms.flat();
}
