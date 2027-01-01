import type { Dataset, DirectionBy } from "../schema/schema.ts";
import type { Snapshot } from "../time/snapshot.ts";
import { assignHomes, containerTree, relationsAmong, wholeGroups, type GroupLike } from "./affiliation.ts";
import { arrangeInLattice, latticeShape, type Cell } from "./lattice.ts";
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
  zOffset?: number;
  halfDepth?: number;
  layerPitch?: number;
}

interface Placed extends Point {
  width: number;
  height: number;
}

interface SpatialPlaced extends Placed {
  z: number;
  halfDepth: number;
  depth: number;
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
export const FRAME_GAP_3D = 80;
const MAX_SWAP_PASSES = 12;
const MAX_SWAP_SLOTS = 400;
export const HALF_THICKNESS = 44;
export const DEPTH_PADDING = 18;
export const NEAR_BOND = 8;
export const FAR_BOND = -4;

/** 並び順と、枠なら何段目か。level は3Dの前後の位置で、人を直接持つまとまりだけに決める */
export interface Seat {
  index: number;
  row?: number;
  cell?: Cell;
}

const orders = new WeakMap<Dataset, Map<DirectionBy, Map<string, Seat>>>();
const spatialOrders = new WeakMap<Dataset, Map<DirectionBy, { order: Map<string, Seat>; pitches: Map<string, number> }>>();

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
  if (spatial) return spatialBoxLayout(dataset, snapshot, by, pulls, wholePulls);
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
  return {
    positions: new Map(
      slots.flatMap(({ person, x, y }) => {
        if (!person) return [];
        return [[person, { x, y }]];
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
      })),
  };
}

function spatialBoxLayout(
  dataset: Dataset,
  snapshot: Snapshot,
  by: Exclude<DirectionBy, "none">,
  pulls: Pulls,
  wholePulls: () => Pulls,
): BoxLayout {
  const spatial = spatialOrderFor(dataset, by, wholePulls);
  const rank = (id: string) => spatial.order.get(id)?.index ?? Infinity;
  const { root } = buildBlocks(
    snapshot.characters.map((character) => character.id).sort(),
    snapshot.groups,
    by,
  );
  root.children = root.children.filter((block) => block.id !== "*loners" || block.people.length > 0);
  visit(root, (block) => {
    block.children.sort((a, b) => rank(a.id) - rank(b.id) || a.id.localeCompare(b.id));
    block.people.sort((a, b) => rank(a) - rank(b) || a.localeCompare(b));
  });
  measureSpatialBlocks(root, spatial.order, spatial.pitches, false);
  const placed = placeSpatial(root, spatial.order, spatial.pitches);
  const slots = seatSpatial(placed, pulls);
  return {
    positions: new Map(
      slots.flatMap(({ person, x, y, z }) => (person ? [[person, { x, y, z }]] : [])),
    ),
    frames: [...placed]
      .filter(([block]) => block.groupId)
      .map(([block, at]) => ({
        groupId: block.groupId!,
        x: at.x + at.width / 2,
        y: at.y + at.height / 2,
        z: at.z,
        halfWidth: at.width / 2,
        halfHeight: at.height / 2,
        halfDepth: at.halfDepth,
        depth: at.depth,
      })),
  };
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
  seat(place(root), pulls).forEach(({ person }, i) => person && order.set(person, { index: i }));
  cache.set(by, order);
  return order;
}

function spatialOrderFor(
  dataset: Dataset,
  by: Exclude<DirectionBy, "none">,
  wholePulls: () => Pulls,
): { order: Map<string, Seat>; pitches: Map<string, number> } {
  const cache =
    spatialOrders.get(dataset) ?? new Map<DirectionBy, { order: Map<string, Seat>; pitches: Map<string, number> }>();
  spatialOrders.set(dataset, cache);
  const cached = cache.get(by);
  if (cached) return cached;

  const groups = wholeGroups(dataset);
  const { root, containers } = buildBlocks(dataset.characters.map((character) => character.id).sort(), groups, by, true);
  const pulls = wholePulls();
  const order = new Map<string, Seat>();
  const arrange = (block: Block): void => {
    block.children.sort(
      (a, b) =>
        Number(a.id === "*loners") - Number(b.id === "*loners") ||
        a.id.localeCompare(b.id),
    );
    block.children.forEach(arrange);
    if (block.children.length === 0) return;
    const shape = latticeShape(block.children.length);
    const ids = block.children.flatMap((child) => (child.groupId ? [child.groupId] : []));
    const weights = blockPulls(block.children, pulls, relationsAmong(groups, containers, ids));
    const symmetric = Array.from({ length: block.children.length }, () => new Map<number, number>());
    weights.pull.forEach((others, index) => {
      for (const [other, weight] of others) {
        symmetric[index]!.set(other, weight);
        symmetric[other]!.set(index, weight);
      }
    });
    const cells = arrangeInLattice(block.children.length, symmetric, weights.centering, shape);
    block.children.forEach((child, index) => {
      const cell = cells[index]!;
      order.set(child.id, {
        index: cell.layer * shape.cols * shape.rows + cell.row * shape.cols + cell.col,
        cell,
      });
    });
  };
  arrange(root);
  const pitches = new Map<string, number>();
  measureSpatialBlocks(root, order, pitches, true);
  const result = { order, pitches };
  cache.set(by, result);
  return result;
}

export function blockPulls(
  blocks: Block[],
  { bonds, central }: Pulls,
  relations: Map<string, "near" | "far">,
): { pull: Map<number, number>[]; centering: number[]; total: number } {
  const owner = new Map<string, number>();
  blocks.forEach((block, index) => visit(block, (nested) => nested.people.forEach((person) => owner.set(person, index))));
  const pull = blocks.map(() => new Map<number, number>());
  const add = (a: number, b: number, weight: number) => pull[a]!.set(b, (pull[a]!.get(b) ?? 0) + weight);
  for (const [person, index] of owner) {
    for (const [other, strength] of bonds.get(person) ?? []) {
      const target = owner.get(other);
      if (target !== undefined && index < target) add(index, target, strength);
    }
  }
  blocks.forEach((a, index) =>
    blocks.forEach((b, target) => {
      if (index >= target || !a.groupId || !b.groupId) return;
      const relation = relations.get([a.groupId, b.groupId].sort().join("|"));
      if (relation) add(index, target, relation === "near" ? NEAR_BOND : FAR_BOND);
    }),
  );
  const centering = blocks.map(() => 0);
  for (const [person, index] of owner) centering[index]! += central.get(person) ?? 0;
  const total = pull.reduce((sum, weights) => sum + [...weights.values()].reduce((a, b) => a + Math.abs(b), 0), 1);
  return { pull, centering, total };
}

interface SpatialGrid {
  cells: Map<Block, Cell>;
  columns: Map<number, number>;
  rows: Map<number, number>;
}

export function spatialCellsFor(block: Block, order: Map<string, Seat>, planar = false): Map<Block, Cell> {
  const cells = new Map<Block, Cell>();
  const missing: Block[] = [];
  const occupied = new Set<string>();
  let maxLayer = -1;
  for (const child of [...block.children].sort((a, b) => a.id.localeCompare(b.id))) {
    const cell = order.get(child.id)?.cell;
    if (cell) {
      const key = `${cell.col},${cell.row},${cell.layer}`;
      if (occupied.has(key)) {
        missing.push(child);
        continue;
      }
      occupied.add(key);
      cells.set(child, cell);
      maxLayer = Math.max(maxLayer, cell.layer);
    } else {
      missing.push(child);
    }
  }
  missing.sort((a, b) => a.id.localeCompare(b.id));
  const cols = Math.ceil(Math.sqrt(missing.length));
  if (planar) {
    missing.forEach((child, index) =>
      cells.set(child, { col: index % cols, row: 0, layer: maxLayer + 1 + Math.floor(index / cols) }),
    );
  } else {
    const rows = Math.ceil(missing.length / cols);
    missing.forEach((child, index) =>
      cells.set(child, {
        col: index % cols,
        row: Math.floor(index / cols),
        layer: maxLayer + 1 + Math.floor(index / (cols * rows)),
      }),
    );
  }
  return cells;
}

function spatialGrid(block: Block, order: Map<string, Seat>, planar = false): SpatialGrid {
  const cells = new Map<Block, Cell>();
  const columns = new Map<number, number>();
  const rows = new Map<number, number>();
  for (const [child, cell] of spatialCellsFor(block, order, planar)) {
    cells.set(child, cell);
    columns.set(cell.col, Math.max(columns.get(cell.col) ?? 0, child.width));
    rows.set(cell.row, Math.max(rows.get(cell.row) ?? 0, child.height));
  }
  return { cells, columns, rows };
}

export function measureSpatialBlocks(
  root: Block,
  order: Map<string, Seat>,
  pitches: Map<string, number>,
  whole: boolean,
  measureLeaves = true,
  planar = false,
): void {
  measureSpatialBlock(root, order, pitches, whole, measureLeaves, planar);
}

function measureSpatialBlock(
  block: Block,
  order: Map<string, Seat>,
  pitches: Map<string, number>,
  whole: boolean,
  measureLeaves: boolean,
  planar: boolean,
): void {
  if (block.children.length === 0) {
    if (measureLeaves) measureOne(block);
    block.zOffset = 0;
    block.halfDepth = HALF_THICKNESS;
    return;
  }
  block.children.forEach((child) => measureSpatialBlock(child, order, pitches, whole, measureLeaves, planar));
  const grid = spatialGrid(block, order, planar);
  const columnWidths = [...grid.columns.values()];
  const rowHeights = [...grid.rows.values()];
  block.width = columnWidths.reduce((sum, width) => sum + width, FRAME_GAP_3D * Math.max(0, columnWidths.length - 1));
  block.height = rowHeights.reduce((sum, height) => sum + height, FRAME_GAP_3D * Math.max(0, rowHeights.length - 1));
  if (block.groupId) {
    block.width += 2 * FRAME_PADDING;
    block.height += 2 * FRAME_PADDING + FRAME_TITLE;
  }

  const depthFloor =
    2 *
      Math.max(
        ...block.children.map((child) => Math.abs(child.zOffset ?? 0) + (child.halfDepth ?? HALF_THICKNESS)),
      ) +
    2 * DEPTH_PADDING;
  const pitchFloor = Math.max(
    depthFloor,
    block.children.reduce((sum, child) => sum + (child.width + child.height) / 2, 0) / block.children.length,
    ...block.children.map((child) => child.height + FRAME_GAP_3D + 1),
  );
  const cachedPitch = pitches.get(block.id);
  const pitch = whole
    ? Math.max(cachedPitch ?? 0, pitchFloor)
    : Math.max(cachedPitch ?? depthFloor, depthFloor);
  block.layerPitch = pitch;
  if (whole) pitches.set(block.id, pitch);
  const layerIds = [...new Set([...grid.cells.values()].map((cell) => cell.layer))].sort((a, b) => a - b);
  const layerRanks = new Map(layerIds.map((layer, index) => [layer, index]));
  const offsets = new Map(layerIds.map((layer) => [layer, (layerRanks.get(layer)! - (layerIds.length - 1) / 2) * pitch]));
  const front = Math.max(
    ...block.children.map((child) => offsets.get(grid.cells.get(child)!.layer)! + (child.zOffset ?? 0) + (child.halfDepth ?? HALF_THICKNESS)),
  );
  const back = Math.min(
    ...block.children.map((child) => offsets.get(grid.cells.get(child)!.layer)! + (child.zOffset ?? 0) - (child.halfDepth ?? HALF_THICKNESS)),
  );
  block.zOffset = (front + back) / 2;
  block.halfDepth = (front - back) / 2 + (block.groupId ? DEPTH_PADDING : 0);
}

function placeSpatial(root: Block, order: Map<string, Seat>, pitches: Map<string, number>): Map<Block, SpatialPlaced> {
  const placed = new Map<Block, SpatialPlaced>();
  const put = (block: Block, at: Placed, anchorZ: number, depth: number): void => {
    placed.set(block, {
      ...at,
      z: anchorZ + (block.zOffset ?? 0),
      halfDepth: block.halfDepth ?? HALF_THICKNESS,
      depth,
    });
    if (block.children.length === 0) return;
    const inner = inside(block, at);
    const grid = spatialGrid(block, order);
    const columns = [...grid.columns.keys()].sort((a, b) => a - b);
    const rows = [...grid.rows.keys()].sort((a, b) => a - b);
    const left = new Map<number, number>();
    const top = new Map<number, number>();
    let x = inner.x;
    for (const col of columns) {
      left.set(col, x);
      x += grid.columns.get(col)! + FRAME_GAP_3D;
    }
    let y = inner.y;
    for (const row of rows) {
      top.set(row, y);
      y += grid.rows.get(row)! + FRAME_GAP_3D;
    }
    const layerRanks = new Map(
      [...new Set([...grid.cells.values()].map((cell) => cell.layer))]
        .sort((a, b) => a - b)
        .map((layer, index, layers) => [layer, index - (layers.length - 1) / 2]),
    );
    const pitch = block.layerPitch ?? pitches.get(block.id) ?? 2 * HALF_THICKNESS + 2 * DEPTH_PADDING;
    for (const child of block.children) {
      const cell = grid.cells.get(child)!;
      put(
        child,
        {
          x: left.get(cell.col)!,
          y: top.get(cell.row)!,
          width: child.width,
          height: child.height,
        },
        anchorZ + layerRanks.get(cell.layer)! * pitch,
        depth + Number(!!block.groupId),
      );
    }
  };
  put(root, { x: -root.width / 2, y: -root.height / 2, width: root.width, height: root.height }, 0, 0);
  return placed;
}

function seatSpatial(placed: Map<Block, SpatialPlaced>, { bonds, central }: Pulls): Slot[] {
  const rooms = [...placed]
    .filter(([block]) => block.people.length > 0)
    .map(([block, at]) => {
      const inner = inside(block, at);
      const rows = Math.ceil(block.people.length / block.columns);
      const [width, height] = [inner.width / block.columns, inner.height / rows];
      return Array.from(
        { length: rows * block.columns },
        (_, index): Slot => ({
          person: block.people[index],
          x: inner.x + width * ((index % block.columns) + 0.5),
          y: inner.y + height * (Math.floor(index / block.columns) + 0.5) - NODE_RAISE,
          z: at.z,
        }),
      );
    });
  const seats = new Map<string, Slot>();
  for (const slot of rooms.flat()) if (slot.person) seats.set(slot.person, slot);
  const costAt = (person: string | undefined, at: Point, partner?: string) => {
    if (!person) return 0;
    let sum = (central.get(person) ?? 0) * Math.hypot(at.x, at.y, at.z ?? 0);
    for (const [other, strength] of bonds.get(person) ?? []) {
      const seatOf = other === partner ? undefined : seats.get(other);
      if (seatOf) sum += strength * Math.hypot(at.x - seatOf.x, at.y - seatOf.y, (at.z ?? 0) - (seatOf.z ?? 0));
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
  pulls: Pulls,
  relations: Map<string, "near" | "far">,
): Block[] {
  const { pull, centering, total } = blockPulls(blocks, pulls, relations);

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
