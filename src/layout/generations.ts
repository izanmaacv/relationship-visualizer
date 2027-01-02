import type { Dataset, DirectionBy } from "../schema/schema.ts";
import { upperEndpoint } from "../schema/relationTypes.ts";
import { isActive, type Snapshot } from "../time/snapshot.ts";
import { createTimeScale } from "../time/timeScale.ts";
import { assignHomes, containerTree, pathToTop, relationsAmong, wholeGroups } from "./affiliation.ts";
import { arrangeInLattice, latticeShape, type Cell } from "./lattice.ts";
import {
  bestOrder,
  blockPulls,
  buildBlocks,
  DEPTH_PADDING,
  FRAME_GAP,
  FRAME_GAP_3D,
  FRAME_PADDING,
  FRAME_TITLE,
  HALF_THICKNESS,
  measureSpatialBlocks,
  spatialCellsFor,
  visit,
  type Block,
  type Pulls,
  type Seat,
} from "./boxes.ts";
import { createNode } from "./box.ts";
import { relationEdges } from "./edges.ts";
import { bendEdges } from "./route.ts";
import { PARTNER_GAP, UNIT_GAP } from "./treeConstants.ts";
import { routeTree, startOf, type Bracket, type Descent } from "./modes/treeLines.ts";
import type { LayoutContext, LayoutFrame, LayoutNode, LayoutResult } from "./types.ts";

interface Unit {
  people: string[];
  width: number;
}

interface WholeOrder {
  children: Map<string, string[]>;
  people: Map<string, number>;
  levels: Map<string, number>;
  cells?: Map<string, Seat>;
  pitches?: Map<string, number>;
}

interface Column {
  left: number;
  right: number;
  z?: number;
}

interface Span {
  minRow: number;
  maxRow: number;
  startDepth: number;
  endDepth: number;
  nodes: LayoutNode[];
}

const generationsCache = new WeakMap<Dataset, Map<string, Map<string, number>>>();
const orderCache = new WeakMap<Dataset, Map<string, WholeOrder>>();
const ROW_HEIGHT = 160;

export function generationNumbers(dataset: Dataset, lineage: readonly string[] = ["child_of"]): Map<string, number> {
  const key = JSON.stringify(lineage);
  const cache = generationsCache.get(dataset) ?? new Map<string, Map<string, number>>();
  generationsCache.set(dataset, cache);
  const cached = cache.get(key);
  if (cached) return cached;

  const ids = dataset.characters.map((c) => c.id).sort();
  const parents = new Map(ids.map((id) => [id, new Set<string>()]));
  const children = new Map(ids.map((id) => [id, new Set<string>()]));
  const spouses = new Map(ids.map((id) => [id, new Set<string>()]));
  const lineageTypes = new Set(lineage);
  for (const relation of dataset.relations) {
    if (lineageTypes.has(relation.type)) {
      const { upper, lower } = lineageEndpoints(relation, dataset.meta);
      if (parents.has(lower) && parents.has(upper)) {
        parents.get(lower)!.add(upper);
        children.get(upper)!.add(lower);
      }
    }
    if (relation.type === "spouse" && spouses.has(relation.source) && spouses.has(relation.target)) {
      spouses.get(relation.source)!.add(relation.target);
      spouses.get(relation.target)!.add(relation.source);
    }
  }

  const layers = new Map(ids.map((id) => [id, 0]));
  const remaining = new Map(ids.map((id) => [id, parents.get(id)!.size]));
  const pending = ids.filter((id) => remaining.get(id) === 0);
  const topological: string[] = [];
  for (let at = 0; at < pending.length; at++) {
    const parent = pending[at]!;
    topological.push(parent);
    for (const child of children.get(parent)!) {
      layers.set(child, Math.max(layers.get(child)!, layers.get(parent)! + 1));
      remaining.set(child, remaining.get(child)! - 1);
      if (remaining.get(child) === 0) pending.push(child);
    }
  }
  topological.push(...ids.filter((id) => !topological.includes(id)));

  const propagate = () => {
    for (let pass = 0; pass < Math.min(ids.length, 8); pass++) {
      let changed = false;
      for (const parent of topological) {
        for (const child of children.get(parent)!) {
          const next = Math.max(layers.get(child)!, layers.get(parent)! + 1);
          if (next === layers.get(child)) continue;
          layers.set(child, next);
          changed = true;
        }
      }
      if (!changed) break;
    }
  };
  for (const id of ids) {
    if (parents.get(id)!.size > 0) continue;
    const next = [...children.get(id)!].map((child) => layers.get(child)!);
    if (next.length > 0) layers.set(id, Math.min(...next) - 1);
  }
  propagate();

  const marriages = dataset.relations.filter((r) => r.type === "spouse");
  for (let pass = 0; pass < ids.length; pass++) {
    let changed = false;
    for (const marriage of marriages) {
      const a = layers.get(marriage.source);
      const b = layers.get(marriage.target);
      if (a === undefined || b === undefined || a === b) continue;
      layers.set(marriage.source, Math.max(a, b));
      layers.set(marriage.target, Math.max(a, b));
      changed = true;
    }
    if (!changed) break;
    propagate();
  }

  const components: string[][] = [];
  const neighbours = new Map(
    ids.map((id) => [id, new Set([...parents.get(id)!, ...children.get(id)!, ...spouses.get(id)!])]),
  );
  const unseen = new Set(ids);
  while (unseen.size > 0) {
    const first = [...unseen].sort()[0]!;
    const component: string[] = [];
    const queue = [first];
    unseen.delete(first);
    for (let at = 0; at < queue.length; at++) {
      const person = queue[at]!;
      component.push(person);
      for (const other of neighbours.get(person)!) {
        if (!unseen.delete(other)) continue;
        queue.push(other);
      }
    }
    components.push(component);
  }
  components.sort((a, b) => b.length - a.length || a[0]!.localeCompare(b[0]!));

  const scale = createTimeScale(dataset.meta);
  const birth = new Map(
    dataset.characters.flatMap((person) => {
      const at = person.birth?.at ? scale.start(person.birth.at) : undefined;
      return at === undefined ? [] : [[person.id, at] as const];
    }),
  );
  const means = new Map<number, number[]>();
  const recordBirths = (component: string[]) => {
    for (const id of component) {
      const year = birth.get(id);
      if (year === undefined) continue;
      const row = layers.get(id)!;
      means.set(row, [...(means.get(row) ?? []), year]);
    }
  };
  const addComponent = (component: string[], offset: number) => {
    for (const id of component) layers.set(id, layers.get(id)! + offset);
    recordBirths(component);
  };
  if (components.length > 0) recordBirths(components[0]!);
  for (const component of components.slice(1)) {
    const knownBirths = component.filter((id) => birth.has(id));
    const rows = [...means.keys()];
    let offset = -Math.min(...component.map((id) => layers.get(id)!));
    if (knownBirths.length > 0 && rows.length > 0) {
      const rowMeans = new Map(rows.map((row) => [row, mean(means.get(row)!)]));
      const nearestMean = (row: number) =>
        rowMeans.get(row) ??
        rowMeans.get([...rows].sort((a, b) => Math.abs(a - row) - Math.abs(b - row) || a - b)[0]!);
      const min = Math.min(...component.map((id) => layers.get(id)!));
      const max = Math.max(...component.map((id) => layers.get(id)!));
      const minOffset = Math.min(...rows) - max - 1;
      const maxOffset = Math.max(...rows) - min + 1;
      let best = Infinity;
      for (let candidate = minOffset; candidate <= maxOffset; candidate++) {
        const cost = knownBirths.reduce(
          (sum, id) => sum + Math.abs(nearestMean(layers.get(id)! + candidate)! - birth.get(id)!),
          0,
        );
        if (cost < best || (cost === best && (Math.abs(candidate) < Math.abs(offset) || candidate < offset))) {
          [best, offset] = [cost, candidate];
        }
      }
    }
    addComponent(component, offset);
  }
  const minimum = Math.min(0, ...layers.values());
  for (const [id, row] of layers) layers.set(id, row - minimum);
  cache.set(key, layers);
  return layers;
}

export function generationLayout(
  { dataset, snapshot, settings, time, spoilerGuard, view }: LayoutContext,
  by: Exclude<DirectionBy, "none">,
  pulls: Pulls,
  axis: Set<string>,
): LayoutResult {
  const lineage = settings.network.lineage;
  const lineageTypes = new Set(lineage);
  const generations = generationNumbers(dataset, lineage);
  const spatial = view.dimensions === 3;
  const order = orderFor(dataset, by, pulls, generations, lineage, spatial);
  const visibleGenerations = [...new Set(snapshot.characters.map((person) => generations.get(person.id) ?? 0))].sort(
    (a, b) => a - b,
  );
  const rowOfGeneration = new Map(visibleGenerations.map((generation, row) => [generation, row]));
  const rowOfPerson = new Map(snapshot.characters.map((person) => [person.id, rowOfGeneration.get(generations.get(person.id) ?? 0)!]));
  const people = new Map(
    snapshot.characters.map((person) => [person.id, createNode(person.id, person.name, view.lang, { x: 0, y: 0 })]),
  );
  const groups = groupsWithFormerMembers(dataset, snapshot, by, time, spoilerGuard);
  const { root } = buildBlocks(
    snapshot.characters.map((person) => person.id).sort(),
    groups,
    by,
  );
  if (spatial) root.children = root.children.filter((block) => block.id !== "*loners" || block.people.length > 0);
  applyBlockOrder(root, order.children);

  const spouses = spouseAdjacency(snapshot.relations);
  const unitsByBlock = new Map<string, Map<number, Unit[]>>();
  const unitOf = new Map<string, Unit>();
  const leafBlocks: Block[] = [];
  const blockOfPerson = new Map<string, { block: Block; insideFrame: boolean }>();
  const collectLeaves = (block: Block, insideFrame = false): void => {
    const nested = insideFrame || !!block.groupId;
    if (block.children.length === 0) {
      leafBlocks.push(block);
      for (const id of block.people) blockOfPerson.set(id, { block, insideFrame: nested });
      return;
    }
    block.children.forEach((child) => collectLeaves(child, nested));
  };
  collectLeaves(root);
  for (const block of leafBlocks) {
    const byRow = Map.groupBy(block.people, (id) => rowOfPerson.get(id)!);
    const rows = new Map<number, Unit[]>();
    for (const [row, ids] of byRow) {
      const units = components(ids, spouses).map((members) => ({
        people: members.toSorted(
          (a, b) => (order.people.get(a) ?? Number.MAX_SAFE_INTEGER) - (order.people.get(b) ?? Number.MAX_SAFE_INTEGER) || a.localeCompare(b),
        ),
        width: 0,
      }));
      for (const unit of units) {
        unit.width = unit.people.reduce((sum, id) => sum + 2 * people.get(id)!.box.halfWidth, 0) + PARTNER_GAP * (unit.people.length - 1);
        for (const id of unit.people) unitOf.set(id, unit);
      }
      units.sort((a, b) => rankOf(a, order.people) - rankOf(b, order.people) || a.people[0]!.localeCompare(b.people[0]!));
      rows.set(row, units);
    }
    unitsByBlock.set(block.id, rows);
  }
  measureBlocks(root, unitsByBlock);
  if (spatial) measureSpatialBlocks(root, order.cells!, order.pitches!, false, false, true);
  const columns = spatial ? columnsOfSpatial(root, order.cells!, order.pitches!) : columnsOf(root);
  const parents = new Map<string, string[]>();
  for (const relation of snapshot.relations) {
    if (!lineageTypes.has(relation.type)) continue;
    const { upper, lower } = lineageEndpoints(relation, dataset.meta);
    if (!people.has(lower) || !people.has(upper)) continue;
    parents.set(lower, [...(parents.get(lower) ?? []), upper]);
  }
  placeVisibleRows(leafBlocks, unitsByBlock, columns, people, rowOfPerson, parents);
  if (view.treeScope === "all") placeStableX(dataset, people, generations, order.people, view.lang);
  const depths = spatial ? spatialDepths(root, columns) : undefined;
  if (spatial) {
    for (const [id, placement] of blockOfPerson) {
      people.get(id)!.z = columns.get(placement.block.id)?.z ?? 0;
    }
  }

  const rows = new Map<number, LayoutNode[]>();
  for (const [id, node] of people) {
    const row = rowOfPerson.get(id)!;
    rows.set(row, [...(rows.get(row) ?? []), node]);
  }
  const edges = relationEdges(snapshot.relations, settings.network.relationStrength).filter(
    (edge) => people.has(edge.source) && people.has(edge.target),
  );
  const descents: Descent[] = [];
  const brackets: Bracket[] = [];
  const adjacentSpouses = new Set<string>();
  const skipped = new Set<string>();
  const parentIds = new Map<string, Set<string>>();
  for (const relation of snapshot.relations) {
    if (relation.type !== "child_of" || !people.has(relation.source) || !people.has(relation.target)) continue;
    const parentsOf = parentIds.get(relation.source) ?? new Set<string>();
    parentsOf.add(relation.target);
    parentIds.set(relation.source, parentsOf);
  }
  const marriageCounts = new Map<string, number>();
  for (const relation of snapshot.relations.filter((r) => r.type === "spouse")) {
    marriageCounts.set(relation.source, (marriageCounts.get(relation.source) ?? 0) + 1);
    marriageCounts.set(relation.target, (marriageCounts.get(relation.target) ?? 0) + 1);
  }
  for (const edge of edges) {
    const source = people.get(edge.source)!;
    const target = people.get(edge.target)!;
    if (lineageTypes.has(edge.type)) {
      const { upper, lower } = lineageEndpoints(edge, dataset.meta);
      const child = people.get(lower)!;
      const parent = people.get(upper)!;
      if (rowOfPerson.get(parent.id)! >= rowOfPerson.get(child.id)!) continue;
      const parentSet = [...new Set(
        snapshot.relations
          .filter((relation) => relation.type === edge.type && relation.kind === edge.kind)
          .map((relation) => lineageEndpoints(relation, dataset.meta))
          .filter((endpoints) => endpoints.lower === child.id && people.has(endpoints.upper))
          .map((endpoints) => endpoints.upper),
      )];
      const unit = unitOf.get(parent.id)!;
      descents.push({
        key: edge.key,
        family:
          edge.type === "child_of"
            ? `${edge.kind ?? ""}:${parentSet}`
            : `${edge.type}:${edge.kind ?? ""}:${parentSet}`,
        start: startOf(parent, rowOfPerson.get(parent.id)!, unit.people.map((id) => people.get(id)!), parentSet),
        child,
      });
    } else if (edge.type === "spouse" && rowOfPerson.get(source.id) === rowOfPerson.get(target.id)) {
      const unit = unitOf.get(source.id);
      const adjacent = unit === unitOf.get(target.id) && Math.abs(unit!.people.indexOf(source.id) - unit!.people.indexOf(target.id)) === 1;
      if (adjacent) {
        adjacentSpouses.add(edge.key);
      } else {
        const hub = (marriageCounts.get(target.id) ?? 0) > (marriageCounts.get(source.id) ?? 0) ? target : source;
        brackets.push({ key: edge.key, family: `spouse:${hub.id}`, ends: [source, target] });
      }
    } else if (edge.type === "sibling") {
      const common = [...(parentIds.get(source.id) ?? [])].some((id) => parentIds.get(target.id)?.has(id));
      if (common) {
        skipped.add(edge.key);
      } else if (rowOfPerson.get(source.id) === rowOfPerson.get(target.id)) {
        const row = rowOfPerson.get(source.id)!;
        brackets.push({ key: edge.key, family: `sibling:${row}`, ends: [source, target] });
      }
    }
  }
  const spans = spansOf(root, people, rowOfPerson);
  const above = new Map<number, number>();
  const below = new Map<number, number>();
  for (const [block, range] of spans) {
    if (!block.groupId) continue;
    above.set(range.minRow, Math.max(above.get(range.minRow) ?? 0, (range.startDepth + 1) * (FRAME_TITLE + FRAME_PADDING)));
    below.set(range.maxRow + 1, Math.max(below.get(range.maxRow + 1) ?? 0, (range.endDepth + 1) * FRAME_PADDING));
  }
  const routed = routeTree(rows, descents, brackets, {
    extraAbove: (row) => above.get(row) ?? 0,
    extraBelow: (row) => below.get(row) ?? 0,
  });
  const visibleEdges = edges.filter((edge) => !skipped.has(edge.key));
  const egoEdges = edges.filter((edge) => skipped.has(edge.key));
  for (const edge of visibleEdges) {
    if (adjacentSpouses.has(edge.key)) {
      const source = people.get(edge.source)!;
      const target = people.get(edge.target)!;
      edge.path = [{ x: source.x, y: source.y }, { x: target.x, y: target.y }];
    } else {
      edge.path ??= routed.paths.get(edge.key);
    }
  }
  if (spatial) addPathDepths(visibleEdges, people);
  bendEdges(visibleEdges.filter((edge) => !edge.path), [...people.values()]);

  return {
    nodes: [...people.values()],
    edges: visibleEdges,
    regions: [],
    groupEdges: [],
    axis: snapshot.characters.map((person) => person.id).filter((id) => axis.has(id)),
    frames: framesOf(root, columns, spans, rowOfPerson, routed.rowY, routed.busTop, depths),
    ...(egoEdges.length > 0 ? { egoEdges } : {}),
  };
}

function placeStableX(
  dataset: Dataset,
  nodes: Map<string, LayoutNode>,
  generations: Map<string, number>,
  order: Map<string, number>,
  lang: string,
): void {
  const people = dataset.characters
    .map((person) => {
      const halfWidth = Math.max(
        ...person.states.map((state) =>
          createNode(person.id, state.name ?? { [dataset.meta.default_lang]: person.id }, lang, { x: 0, y: 0 }).box.halfWidth,
        ),
      );
      return {
        id: person.id,
        generation: generations.get(person.id) ?? 0,
        rank: order.get(person.id) ?? Number.MAX_SAFE_INTEGER,
        halfWidth,
      };
    })
    .sort(
      (a, b) =>
        a.generation - b.generation ||
        a.rank - b.rank ||
        a.id.localeCompare(b.id),
    );
  const width = people.reduce((sum, person) => sum + 2 * person.halfWidth, 0) + UNIT_GAP * Math.max(0, people.length - 1);
  let x = -width / 2;
  for (const person of people) {
    const node = nodes.get(person.id);
    if (node) node.x = x + person.halfWidth;
    x += 2 * person.halfWidth + UNIT_GAP;
  }
}

function addPathDepths(edges: LayoutResult["edges"], nodes: Map<string, LayoutNode>): void {
  for (const edge of edges) {
    if (!edge.path || edge.path.length === 0) continue;
    const source = nodes.get(edge.source);
    const target = nodes.get(edge.target);
    if (!source || !target) continue;
    const first = edge.path[0]!;
    const sourceDistance = Math.hypot(first.x - source.x, first.y - source.y);
    const targetDistance = Math.hypot(first.x - target.x, first.y - target.y);
    const startsAtSource = sourceDistance <= targetDistance;
    const startZ = (startsAtSource ? source : target).z ?? 0;
    const endZ = (startsAtSource ? target : source).z ?? 0;
    const last = edge.path.length - 1;
    edge.path = edge.path.map((point, index) => ({ ...point, z: index === last ? endZ : startZ }));
  }
}

function groupsWithFormerMembers(
  dataset: Dataset,
  snapshot: Snapshot,
  by: Exclude<DirectionBy, "none">,
  time: number,
  spoilerGuard: boolean,
): Snapshot["groups"] {
  const groups = snapshot.groups.map((group) => ({ ...group, members: [...group.members] }));
  const current = assignHomes(groups, by, containerTree(groups, by));
  const visible = new Map(groups.map((group) => [group.id, group]));
  const whole = wholeGroups(dataset).filter((group) => visible.has(group.id));
  const containers = containerTree(whole, by);
  const scale = createTimeScale(dataset.meta);
  const lastMemberships = new Map<string, { end: number; groups: Set<string> }>();
  for (const group of dataset.groups) {
    if (!containers.has(group.id)) continue;
    for (const member of group.members) {
      if (!member.to) continue;
      const end = scale.end(member.to);
      if (end === undefined || end > time) continue;
      if (
        !isActive(
          scale,
          { from: member.from, reveal_at: member.reveal_at, believed_until: member.believed_until },
          { time, spoilerGuard },
        )
      ) {
        continue;
      }
      const last = lastMemberships.get(member.id);
      if (!last || end > last.end) {
        lastMemberships.set(member.id, { end, groups: new Set([group.id]) });
      } else if (end === last.end) {
        last.groups.add(group.id);
      }
    }
  }
  const formerGroups = whole.map((group) => ({
    ...group,
    members: group.members.filter((member) => lastMemberships.get(member.id)?.groups.has(group.id)),
  }));
  const former = assignHomes(formerGroups, by, containers);
  for (const { id } of snapshot.characters) {
    if (current.has(id)) continue;
    const home = former.get(id);
    if (!home) continue;
    const frame = pathToTop(home, containers).find((groupId) => visible.has(groupId));
    const group = frame ? visible.get(frame) : undefined;
    if (group && !group.members.some((member) => member.id === id)) group.members.push({ id });
  }
  return groups;
}

function orderFor(
  dataset: Dataset,
  by: Exclude<DirectionBy, "none">,
  pulls: Pulls,
  generations: Map<string, number>,
  lineage: readonly string[],
  spatial = false,
): WholeOrder {
  const key = JSON.stringify([by, lineage, spatial]);
  const cached = orderCache.get(dataset)?.get(key);
  if (cached) return cached;
  const groups = wholeGroups(dataset);
  const ids = dataset.characters.map((person) => person.id).sort();
  const { root, containers } = buildBlocks(ids, groups, by, true);
  const spouses = spouseAdjacency(dataset.relations);
  const timeOrder = marriageOrder(dataset);
  const nodes = new Map(
    dataset.characters.map((person) => [
      person.id,
      createNode(person.id, person.states[0]!.name ?? { [dataset.meta.default_lang]: person.id }, dataset.meta.default_lang, { x: 0, y: 0 }),
    ]),
  );
  const unitsByBlock = new Map<string, Map<number, Unit[]>>();
  const rawRows = [...new Set(generations.values())].sort((a, b) => a - b);
  const rowRank = new Map(rawRows.map((row, i) => [row, i]));
  visit(root, (block) => {
    if (block.children.length > 0) return;
    const byRow = Map.groupBy(block.people, (id) => generations.get(id) ?? 0);
    const rows = new Map<number, Unit[]>();
    for (const [row, members] of byRow) {
      const units = components(members, spouses).map((ids) => {
        const family = familyOrder(ids, spouses, timeOrder);
        return {
          people: family,
          width: family.reduce((sum, id) => sum + 2 * nodes.get(id)!.box.halfWidth, 0) + PARTNER_GAP * (family.length - 1),
        };
      });
      units.sort((a, b) => a.people[0]!.localeCompare(b.people[0]!));
      rows.set(row, units);
    }
    unitsByBlock.set(block.id, rows);
  });
  measureBlocks(root, unitsByBlock, rowRank);
  const childOrder = new Map<string, string[]>();
  const cells = spatial ? new Map<string, Seat>() : undefined;
  const pitches = spatial ? new Map<string, number>() : undefined;
  const orderBlocks = (block: Block) => {
    if (spatial) {
      block.children.sort(
        (a, b) =>
          Number(a.id === "*loners") - Number(b.id === "*loners") ||
          a.id.localeCompare(b.id),
      );
    }
    for (const child of block.children) orderBlocks(child);
    block.children.forEach((child) => (child.row = 0));
    if (spatial && block.children.length > 0) {
      const childIds = block.children.flatMap((child) => (child.groupId ? [child.groupId] : []));
      const shape = latticeShape(block.children.length, true);
      const weights = blockPulls(block.children, pulls, relationsAmong(groups, containers, childIds));
      const symmetric = Array.from({ length: block.children.length }, () => new Map<number, number>());
      weights.pull.forEach((others, index) => {
        for (const [other, weight] of others) {
          symmetric[index]!.set(other, weight);
          symmetric[other]!.set(index, weight);
        }
      });
      const assigned = arrangeInLattice(block.children.length, symmetric, weights.centering, shape);
      block.children.forEach((child, index) => {
        const cell = assigned[index]!;
        cells!.set(child.id, {
          index: cell.layer * shape.cols + cell.col,
          cell,
        });
      });
      block.children.sort(
        (a, b) =>
          (cells!.get(a.id)?.index ?? Number.MAX_SAFE_INTEGER) -
            (cells!.get(b.id)?.index ?? Number.MAX_SAFE_INTEGER) ||
          a.id.localeCompare(b.id),
      );
    } else if (block.children.length > 1) {
      const childIds = block.children.flatMap((child) => (child.groupId ? [child.groupId] : []));
      block.children = bestOrder(block.children, pulls, relationsAmong(groups, containers, childIds));
    }
    childOrder.set(block.id, block.children.map((child) => child.id));
  };
  orderBlocks(root);
  if (spatial) measureSpatialBlocks(root, cells!, pitches!, true, false, true);
  const columns = spatial ? columnsOfSpatial(root, cells!, pitches!) : columnsOf(root);
  const x = new Map<string, number>();
  for (const generation of rawRows) placeWholeRow(generation, unitsByBlock, columns, nodes, x);

  const parentIds = new Map<string, string[]>();
  const childIds = new Map<string, string[]>();
  const lineageTypes = new Set(lineage);
  for (const relation of dataset.relations) {
    if (!lineageTypes.has(relation.type)) continue;
    const { upper, lower } = lineageEndpoints(relation, dataset.meta);
    parentIds.set(lower, [...(parentIds.get(lower) ?? []), upper]);
    childIds.set(upper, [...(childIds.get(upper) ?? []), lower]);
  }
  const leaves: Block[] = [];
  visit(root, (block) => block.children.length === 0 && leaves.push(block));
  const sweep = (descending: boolean) => {
    const rowList = descending ? rawRows : [...rawRows].reverse();
    for (const generation of rowList) {
      for (const block of leaves) {
        const units = unitsByBlock.get(block.id)?.get(generation);
        const column = columns.get(block.id);
        if (!units?.length || !column) continue;
        const neighbors = descending ? parentIds : childIds;
        const reordered = reorderWholeUnits(units, neighbors, x);
        unitsByBlock.get(block.id)!.set(generation, reordered);
        placeWholeRow(generation, unitsByBlock, columns, nodes, x, [block]);
      }
    }
  };
  for (let pass = 0; pass < 3; pass++) {
    sweep(true);
    sweep(false);
  }
  const peopleOrder = new Map<string, number>();
  for (const generation of rawRows) {
    const idsInRow = ids
      .filter((id) => generations.get(id) === generation)
      .sort((a, b) => (x.get(a) ?? 0) - (x.get(b) ?? 0) || a.localeCompare(b));
    idsInRow.forEach((id, index) => peopleOrder.set(id, index));
  }
  const levels = new Map<string, number>();
  for (const top of root.children) {
    const plates: Block[] = [];
    visit(top, (block) => block.children.length === 0 && plates.push(block));
    plates.forEach(({ id }, index) => levels.set(id, index - (plates.length - 1) / 2));
  }
  const result = {
    children: childOrder,
    people: peopleOrder,
    levels,
    ...(spatial ? { cells, pitches } : {}),
  };
  const cache = orderCache.get(dataset) ?? new Map<string, WholeOrder>();
  orderCache.set(dataset, cache);
  cache.set(key, result);
  return result;
}

function lineageEndpoints(
  relation: { source: string; target: string; type: string },
  meta: Dataset["meta"],
): { upper: string; lower: string } {
  return upperEndpoint(meta, relation.type) === "source"
    ? { upper: relation.source, lower: relation.target }
    : { upper: relation.target, lower: relation.source };
}

function applyBlockOrder(block: Block, order: Map<string, string[]>) {
  const ranks = new Map((order.get(block.id) ?? []).map((id, index) => [id, index]));
  block.children.sort(
    (a, b) => (ranks.get(a.id) ?? Number.MAX_SAFE_INTEGER) - (ranks.get(b.id) ?? Number.MAX_SAFE_INTEGER) || a.id.localeCompare(b.id),
  );
  for (const child of block.children) {
    child.row = 0;
    applyBlockOrder(child, order);
  }
}

function measureBlocks(root: Block, unitsByBlock: Map<string, Map<number, Unit[]>>, rowRank?: Map<number, number>) {
  const measure = (block: Block): void => {
    block.children.forEach(measure);
    if (block.children.length > 0) {
      block.width = block.children.reduce((sum, child) => sum + child.width, 0) + FRAME_GAP * (block.children.length - 1);
      block.height = Math.max(ROW_HEIGHT, ...block.children.map((child) => child.height));
    } else {
      const rows = unitsByBlock.get(block.id);
      const widths = [...(rows?.values() ?? [])].map((units) => packedWidth(units.map((unit) => unit.width)));
      block.width = Math.max(0, ...widths);
      block.height = Math.max(1, rowRank?.size ?? rows?.size ?? 1) * ROW_HEIGHT;
    }
    if (block.groupId) {
      block.width += 2 * FRAME_PADDING;
      block.height += 2 * FRAME_PADDING + FRAME_TITLE;
    }
  };
  measure(root);
}

function columnsOf(root: Block): Map<string, Column> {
  const columns = new Map<string, Column>();
  const place = (block: Block, left: number) => {
    const pad = block.groupId ? FRAME_PADDING : 0;
    const innerLeft = left + pad;
    const innerRight = left + block.width - pad;
    columns.set(block.id, { left: innerLeft, right: innerRight });
    if (block.children.length === 0) {
      return;
    }
    let x = innerLeft;
    for (const child of block.children) {
      place(child, x);
      x += child.width + FRAME_GAP;
    }
  };
  place(root, -root.width / 2);
  return columns;
}

function columnsOfSpatial(root: Block, cells: Map<string, Seat>, pitches: Map<string, number>): Map<string, Column> {
  const columns = new Map<string, Column>();
  const place = (block: Block, left: number, anchorZ: number) => {
    const pad = block.groupId ? FRAME_PADDING : 0;
    const innerLeft = left + pad;
    const innerRight = left + block.width - pad;
    columns.set(block.id, { left: innerLeft, right: innerRight, z: anchorZ });
    if (block.children.length === 0) return;
    const layoutCells = spatialCellsFor(block, cells, true);
    const cellOf = (child: Block): Cell => layoutCells.get(child)!;
    const widths = new Map<number, number>();
    for (const child of block.children) {
      const col = cellOf(child).col;
      widths.set(col, Math.max(widths.get(col) ?? 0, child.width));
    }
    const colLeft = new Map<number, number>();
    let x = innerLeft;
    const cols = [...widths.keys()].sort((a, b) => a - b);
    for (const col of cols) {
      colLeft.set(col, x);
      x += widths.get(col)! + FRAME_GAP_3D;
    }
    const layers = [...new Set(block.children.map((child) => cellOf(child).layer))].sort((a, b) => a - b);
    const layerRank = new Map(layers.map((layer, index) => [layer, index - (layers.length - 1) / 2]));
    const pitch = block.layerPitch ?? pitches.get(block.id) ?? 2 * HALF_THICKNESS + 2 * DEPTH_PADDING;
    for (const child of block.children) {
      const cell = cellOf(child);
      place(child, colLeft.get(cell.col)!, anchorZ + layerRank.get(cell.layer)! * pitch);
    }
  };
  place(root, -root.width / 2, 0);
  return columns;
}

function spatialDepths(
  root: Block,
  columns: Map<string, Column>,
): Map<Block, { z: number; halfDepth: number }> {
  const depths = new Map<Block, { z: number; halfDepth: number }>();
  visit(root, (block) => {
    if (!block.groupId) return;
    depths.set(block, {
      z: (columns.get(block.id)?.z ?? 0) + (block.zOffset ?? 0),
      halfDepth: block.halfDepth ?? 44,
    });
  });
  return depths;
}

function placeWholeRow(
  generation: number,
  unitsByBlock: Map<string, Map<number, Unit[]>>,
  columns: Map<string, Column>,
  nodes: Map<string, LayoutNode>,
  positions: Map<string, number>,
  only?: Block[],
) {
  const blocks = only ?? [...unitsByBlock.keys()].map((id) => ({ id }) as Block);
  for (const block of blocks) {
    const units = unitsByBlock.get(block.id)?.get(generation);
    const column = columns.get(block.id);
    if (!units || !column) continue;
    const centers = packedCenters(units.map((unit) => unit.width), column.left, column.right);
    units.forEach((unit, index) => placeUnit(unit, centers[index]!, nodes, positions));
  }
}

function placeUnit(unit: Unit, center: number, nodes: Map<string, LayoutNode>, positions: Map<string, number>) {
  let x = center - unit.width / 2;
  for (const id of unit.people) {
    const node = nodes.get(id)!;
    node.x = x + node.box.halfWidth;
    positions.set(id, node.x);
    x += 2 * node.box.halfWidth + PARTNER_GAP;
  }
}

function reorderWholeUnits(units: Unit[], neighbors: Map<string, string[]>, x: Map<string, number>): Unit[] {
  return units
    .map((unit, index) => {
      const connected = [...new Set(unit.people.flatMap((id) => neighbors.get(id) ?? []))].filter((id) => x.has(id));
      const preferred = connected.length ? mean(connected.map((id) => x.get(id)!)) : mean(unit.people.map((id) => x.get(id) ?? 0));
      return { unit, index, preferred };
    })
    .sort((a, b) => a.preferred - b.preferred || a.index - b.index)
    .map(({ unit }) => unit);
}

function placeVisibleRows(
  leaves: Block[],
  unitsByBlock: Map<string, Map<number, Unit[]>>,
  columns: Map<string, Column>,
  nodes: Map<string, LayoutNode>,
  rowOfPerson: Map<string, number>,
  parents: Map<string, string[]>,
) {
  const rowCount = Math.max(0, ...rowOfPerson.values()) + 1;
  const x = new Map<string, number>();
  for (let row = 0; row < rowCount; row++) {
    for (const block of leaves) {
      const units = unitsByBlock.get(block.id)?.get(row);
      const column = columns.get(block.id);
      if (!units?.length || !column) continue;
      const widths = units.map((unit) => unit.people.reduce((sum, id) => sum + 2 * nodes.get(id)!.box.halfWidth, 0) + PARTNER_GAP * (unit.people.length - 1));
      const packed = packedCenters(widths, column.left, column.right);
      const preferred = units.map((unit, i) => {
        const above = [...new Set(unit.people.flatMap((id) => parents.get(id) ?? []))]
          .filter((id) => rowOfPerson.get(id)! < row && x.has(id))
          .map((id) => x.get(id)!);
        return above.length ? mean(above) : packed[i]!;
      });
      const centers = packedCenters(widths, column.left, column.right, preferred);
      units.forEach((unit, i) => {
        const width = widths[i]!;
        let at = centers[i]! - width / 2;
        for (const id of unit.people) {
          const node = nodes.get(id)!;
          node.x = at + node.box.halfWidth;
          x.set(id, node.x);
          at += 2 * node.box.halfWidth + PARTNER_GAP;
        }
      });
    }
  }
}

function packedCenters(widths: number[], left: number, right: number, preferred?: number[]): number[] {
  if (widths.length === 0) return [];
  const total = packedWidth(widths);
  const start = left + (right - left - total) / 2;
  const packed = widths.map((width, index) => {
    const at = start + widths.slice(0, index).reduce((sum, prior) => sum + prior + UNIT_GAP, 0);
    return at + width / 2;
  });
  if (!preferred) return packed;
  const prefix = [0];
  for (let i = 1; i < widths.length; i++) prefix.push(prefix[i - 1]! + widths[i - 1]! / 2 + widths[i]! / 2 + UNIT_GAP);
  const lower = left + widths[0]! / 2;
  const upper = right - widths.at(-1)! / 2 - prefix.at(-1)!;
  const clusters: { start: number; end: number; sum: number; count: number }[] = [];
  preferred.forEach((value, i) => {
    clusters.push({ start: i, end: i, sum: value - prefix[i]!, count: 1 });
    while (clusters.length > 1) {
      const a = clusters.at(-2)!;
      const b = clusters.at(-1)!;
      if (a.sum / a.count <= b.sum / b.count) break;
      clusters.splice(-2, 2, { start: a.start, end: b.end, sum: a.sum + b.sum, count: a.count + b.count });
    }
  });
  const adjusted = Array(widths.length);
  for (const cluster of clusters) {
    const value = Math.max(lower, Math.min(upper, cluster.sum / cluster.count));
    for (let i = cluster.start; i <= cluster.end; i++) adjusted[i] = value + prefix[i]!;
  }
  return adjusted;
}

function spansOf(root: Block, people: Map<string, LayoutNode>, rowOfPerson: Map<string, number>): Map<Block, Span> {
  const spans = new Map<Block, Span>();
  const span = (block: Block): Span | undefined => {
    const childSpans = block.children.flatMap((child) => {
      const result = span(child);
      return result ? [{ block: child, span: result }] : [];
    });
    const own = block.children.length === 0 ? block.people.flatMap((id) => (people.has(id) ? [people.get(id)!] : [])) : [];
    const nodes = [...own, ...childSpans.flatMap(({ span: child }) => child.nodes)];
    if (nodes.length === 0) return undefined;
    const rows = nodes.map((node) => rowOfPerson.get(node.id)!);
    const minRow = Math.min(...rows);
    const maxRow = Math.max(...rows);
    const startDepth = Math.max(
      0,
      ...childSpans
        .filter(({ span: child }) => child.minRow === minRow)
        .map(({ block: child, span }) => span.startDepth + Number(!!child.groupId)),
    );
    const endDepth = Math.max(
      0,
      ...childSpans
        .filter(({ span: child }) => child.maxRow === maxRow)
        .map(({ block: child, span }) => span.endDepth + Number(!!child.groupId)),
    );
    const result = { minRow, maxRow, startDepth, endDepth, nodes };
    spans.set(block, result);
    return result;
  };
  span(root);
  return spans;
}

function framesOf(
  root: Block,
  columns: Map<string, Column>,
  spans: Map<Block, Span>,
  rowOfPerson: Map<string, number>,
  rowY: Map<number, number>,
  busTop: Map<number, number>,
  depths?: Map<Block, { z: number; halfDepth: number }>,
): LayoutFrame[] {
  const frames: LayoutFrame[] = [];
  const add = (block: Block, depth: number) => {
    if (block.groupId) {
      const range = spans.get(block);
      const column = columns.get(block.id);
      if (range && column) {
        const top = busTop.get(range.minRow)! - FRAME_PADDING - range.startDepth * (FRAME_TITLE + FRAME_PADDING) - FRAME_TITLE;
        const bottom =
          rowY.get(range.maxRow)! +
          Math.max(...range.nodes.filter((node) => rowOfPerson.get(node.id) === range.maxRow).map((node) => node.box.bottom)) +
          FRAME_PADDING * (1 + range.endDepth);
        frames.push({
          groupId: block.groupId,
          x: (column.left + column.right) / 2,
          y: (top + bottom) / 2,
          halfWidth: block.width / 2,
          halfHeight: (bottom - top) / 2,
          depth,
          ...(depths?.get(block) ?? {}),
        });
      }
    }
    for (const child of block.children) add(child, depth + Number(!!block.groupId));
  };
  add(root, 0);
  return frames;
}

function spouseAdjacency(relations: Snapshot["relations"]): Map<string, string[]> {
  const result = new Map<string, string[]>();
  for (const relation of relations.filter((r) => r.type === "spouse")) {
    result.set(relation.source, [...(result.get(relation.source) ?? []), relation.target]);
    result.set(relation.target, [...(result.get(relation.target) ?? []), relation.source]);
  }
  return result;
}

function marriageOrder(dataset: Dataset): Map<string, string[]> {
  const scale = createTimeScale(dataset.meta);
  const result = new Map<string, string[]>();
  const marriages = dataset.relations
    .filter((relation) => relation.type === "spouse")
    .toSorted(
      (a, b) =>
        (scale.start(a.from ?? "") ?? -Infinity) - (scale.start(b.from ?? "") ?? -Infinity) ||
        a.id.localeCompare(b.id),
    );
  for (const relation of marriages) {
    result.set(relation.source, [...(result.get(relation.source) ?? []), relation.target]);
    result.set(relation.target, [...(result.get(relation.target) ?? []), relation.source]);
  }
  return result;
}

function components(people: string[], adjacency: Map<string, string[]>): string[][] {
  const allowed = new Set(people);
  const unseen = new Set(people);
  const result: string[][] = [];
  while (unseen.size > 0) {
    const first = [...unseen].sort()[0]!;
    const unit = [first];
    unseen.delete(first);
    for (let at = 0; at < unit.length; at++) {
      for (const other of adjacency.get(unit[at]!) ?? []) {
        if (!allowed.has(other) || !unseen.delete(other)) continue;
        unit.push(other);
      }
    }
    result.push(unit);
  }
  return result;
}

function familyOrder(people: string[], adjacency: Map<string, string[]>, marriageOrder: Map<string, string[]>): string[] {
  if (people.length < 2) return people;
  const members = new Set(people);
  const hub = people.toSorted(
    (a, b) =>
      (adjacency.get(b)?.filter((id) => members.has(id)).length ?? 0) -
        (adjacency.get(a)?.filter((id) => members.has(id)).length ?? 0) ||
      a.localeCompare(b),
  )[0]!;
  const partners: string[] = [];
  const seen = new Set([hub]);
  const queue = [hub];
  for (let at = 0; at < queue.length; at++) {
    const person = queue[at]!;
    for (const partner of (marriageOrder.get(person) ?? adjacency.get(person) ?? []).filter((id) => members.has(id))) {
      if (!seen.has(partner)) {
        seen.add(partner);
        partners.push(partner);
        queue.push(partner);
      }
    }
  }
  const left: string[] = [];
  const right: string[] = [];
  partners.forEach((person, index) => (index % 2 === 0 ? left : right).push(person));
  return [...left.reverse(), hub, ...right];
}

function rankOf(unit: Unit, ranks: Map<string, number>): number {
  return mean(unit.people.map((id) => ranks.get(id) ?? Number.MAX_SAFE_INTEGER));
}

const packedWidth = (widths: number[]) => widths.reduce((sum, width) => sum + width, UNIT_GAP * Math.max(0, widths.length - 1));
const mean = (values: number[]) => values.reduce((sum, value) => sum + value, 0) / values.length;
