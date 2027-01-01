import { hierarchy, pack } from "d3-hierarchy";
import { forceCollide, forceLink, forceSimulation, forceX, forceY, forceZ, type SimNode } from "d3-force-3d";
import { relationTypesFor } from "../../schema/relationTypes.ts";
import type { Dataset, DatasetRelation, GroupBy, Localized, Meta } from "../../schema/schema.ts";
import type { VisibleGroup, VisibleRelation } from "../../time/snapshot.ts";
import { assignHomes, containerTree, pathToTop, relationsAmong, wholeGroups, type GroupLike } from "../affiliation.ts";
import type { Containers } from "../affiliation.ts";
import type { LayoutSettings } from "../settings.ts";
import { UNASSIGNED_GROUP_ID, type GroupEdge, type LayoutMode, type LayoutRegion, type Point } from "../types.ts";

interface PackItem {
  id: string;
  kind: "group" | "own";
  count: number;
  own?: number;
  children?: PackItem[];
}

interface Cluster extends SimNode {
  id: string;
  radius: number;
}

type DerivedKind = NonNullable<GroupEdge["derived"]>["kind"];
type PlacementBond = { relation: "near" | "far"; strength: number };
type RelationLike = Pick<DatasetRelation | VisibleRelation, "id" | "source" | "target" | "type">;

const GROUP_MIN_RADIUS = 40;
const GROUP_SCALE = 14;
const TITLE_SPACE = 26;
const NEUTRAL_GAP = 150;
const CLUSTER_GAP = 24;
const EDGE_CURVE_STEP = 26;

const derivedLabels: Record<DerivedKind, Localized> = {
  cooperation: { ja: "協力", en: "Cooperation" },
  family: { ja: "家族・恋愛", en: "Family/romance" },
  hostility: { ja: "敵対", en: "Hostility" },
};

const baseClusters = new WeakMap<Dataset, Map<string, Map<string, Point>>>();

export const factionMode: LayoutMode = {
  id: "faction",
  spatial: true,
  label: { ja: "勢力図", en: "Factions" },
  arrange({ dataset, snapshot, settings, view }) {
    const groupBy = view.groupBy ?? settings.faction.groupBy;
    const dimensions = view.dimensions ?? 2;
    const containers = containerTree(snapshot.groups, groupBy);
    const homes = assignHomes(snapshot.groups, groupBy, containers);
    const own = new Map([...containers.keys()].map((id) => [id, 0]));
    let unassigned = 0;
    for (const person of snapshot.characters) {
      const home = homes.get(person.id);
      if (home === undefined) unassigned++;
      else own.set(home, (own.get(home) ?? 0) + 1);
    }
    const count = new Map(own);
    const groupsByDepth = [...containers.keys()].sort(
      (a, b) => pathToTop(b, containers).length - pathToTop(a, containers).length,
    );
    for (const id of groupsByDepth) {
      const parent = containers.get(id);
      if (parent) count.set(parent, (count.get(parent) ?? 0) + (count.get(id) ?? 0));
    }

    const children = new Map<string, string[]>();
    for (const [id, parent] of containers) {
      if (parent) children.set(parent, [...(children.get(parent) ?? []), id]);
    }
    for (const ids of children.values()) ids.sort();
    const tops = [...containers].filter(([, parent]) => parent === null).map(([id]) => id).sort();
    const packed = tops.map((id) => packGroup(id, children, own, count));
    const clusters: Cluster[] = packed.map((group, i) => ({
      id: tops[i]!,
      radius: group.radius,
      x: 0,
      y: 0,
    }));
    const bonds = placementBonds(snapshot.groups, snapshot.relations, containers, homes, dataset.meta, tops);
    placeClusters(clusters, bonds, settings, dimensions, baseFor(dataset, groupBy, settings));

    const regions: LayoutRegion[] = [];
    packed.forEach((group, i) => {
      const cluster = clusters[i]!;
      for (const region of group.regions) {
        regions.push({
          ...region,
          x: region.x + cluster.x,
          y: region.y + cluster.y,
          ...(dimensions === 3 && { z: cluster.z ?? 0 }),
        });
      }
    });
    if (unassigned > 0) {
      regions.push(unassignedRegion(unassigned, clusters, dimensions));
    }

    return {
      nodes: [],
      edges: [],
      regions: regions.sort((a, b) => a.depth - b.depth),
      groupEdges: parallelGroupEdges([
        ...explicitGroupEdges(snapshot.groups, containers),
        ...derivedGroupEdges(snapshot.groups, snapshot.relations, containers, homes, dataset.meta),
      ]),
    };
  },
};

function leafRadius(count: number): number {
  return GROUP_MIN_RADIUS + GROUP_SCALE * Math.sqrt(count);
}

function packGroup(
  id: string,
  children: Map<string, string[]>,
  own: Map<string, number>,
  count: Map<string, number>,
) {
  const build = (groupId: string): PackItem => {
    const ownCount = own.get(groupId) ?? 0;
    const nested = [
      ...(ownCount > 0 ? [{ id: `${groupId}/own`, kind: "own" as const, count: ownCount }] : []),
      ...(children.get(groupId) ?? []).map(build),
    ];
    return {
      id: groupId,
      kind: "group",
      count: count.get(groupId) ?? 0,
      own: ownCount,
      ...(nested.length > 0 && { children: nested }),
    };
  };
  const root = hierarchy(build(id), (item) => item.children).sum((item) => {
    if (item.kind === "own") return leafRadius(item.count) ** 2;
    return item.children?.length ? 0 : leafRadius(item.count) ** 2;
  });
  const packed = pack<PackItem>().padding(TITLE_SPACE).size([1000, 1000])(root);
  const sample = packed.leaves()[0]!;
  const scale = sample.r / leafRadius(sample.data.count);
  packed.each((item) => {
    item.x /= scale;
    item.y /= scale;
    item.r /= scale;
  });
  const regions: LayoutRegion[] = [];
  packed.each((item) => {
    if (item.data.kind === "own") return;
    regions.push({
      groupId: item.data.id,
      radius: item.r,
      depth: item.depth,
      x: item.x - packed.x,
      y: item.y - packed.y,
      count: item.data.count,
      own: item.data.own ?? 0,
    });
  });
  return { regions, radius: packed.r };
}

function unassignedRegion(count: number, clusters: Cluster[], dimensions: 2 | 3): LayoutRegion {
  const radius = leafRadius(count);
  const left = Math.min(0, ...clusters.map((cluster) => cluster.x - cluster.radius));
  const bottom = Math.max(0, ...clusters.map((cluster) => cluster.y + cluster.radius));
  return {
    groupId: UNASSIGNED_GROUP_ID,
    unassigned: true,
    x: left - radius - NEUTRAL_GAP,
    y: bottom + radius + NEUTRAL_GAP,
    ...(dimensions === 3 && { z: 0 }),
    radius,
    depth: 0,
    count,
    own: count,
  };
}

/** 全期間の所属と関係から、時点によらない陣営の基準位置を求める。 */
function baseFor(dataset: Dataset, groupBy: GroupBy, settings: LayoutSettings): Map<string, Point> {
  const cache = baseClusters.get(dataset) ?? new Map<string, Map<string, Point>>();
  baseClusters.set(dataset, cache);
  const cached = cache.get(groupBy);
  if (cached) return cached;

  const groups = wholeGroups(dataset);
  const containers = containerTree(groups, groupBy);
  const homes = assignHomes(groups, groupBy, containers);
  const sizes = new Map<string, number>();
  for (const home of homes.values()) {
    const top = pathToTop(home, containers).at(-1)!;
    sizes.set(top, (sizes.get(top) ?? 0) + 1);
  }
  const clusters: Cluster[] = [...containers]
    .filter(([, parent]) => parent === null)
    .map(([id]) => ({ id, radius: leafRadius(sizes.get(id) ?? 0), x: 0, y: 0 }))
    .sort((a, b) => (a.id < b.id ? -1 : 1));
  const tops = clusters.map((cluster) => cluster.id);
  const bonds = placementBonds(groups, dataset.relations, containers, homes, dataset.meta, tops);
  placeClusters(clusters, bonds, settings, 2);
  const ring = Math.max(0, ...clusters.map((cluster) => cluster.radius)) * Math.max(1, clusters.length / 3);
  const base = new Map(
    clusters.map((cluster, index) => [
      cluster.id,
      {
        x: cluster.x,
        y: cluster.y,
        z: ring * 0.35 * Math.sin((2 * Math.PI * index) / clusters.length),
      },
    ]),
  );
  cache.set(groupBy, base);
  return base;
}

function placementBonds(
  groups: GroupLike[],
  relations: RelationLike[],
  containers: Containers,
  homes: Map<string, string>,
  meta: Meta,
  tops: string[],
): Map<string, PlacementBond> {
  const explicit = relationsAmong(groups, containers, tops);
  const bonds = new Map(
    [...explicit].map(([key, relation]) => [key, { relation, strength: 0.6 } satisfies PlacementBond]),
  );
  const net = new Map<string, number>();
  for (const edge of relationCounts(groups, relations, containers, homes, meta)) {
    const a = pathToTop(edge.a, containers).at(-1);
    const b = pathToTop(edge.b, containers).at(-1);
    if (!a || !b || a === b) continue;
    const key = pairKey(a, b);
    if (explicit.has(key)) continue;
    net.set(key, (net.get(key) ?? 0) + (edge.kind === "hostility" ? -edge.count : edge.count));
  }
  for (const [key, value] of net) {
    if (value !== 0) bonds.set(key, { relation: value > 0 ? "near" : "far", strength: 0.25 });
  }
  return bonds;
}

function relationCounts(
  groups: GroupLike[],
  relations: RelationLike[],
  containers: Containers,
  homes: Map<string, string>,
  meta: Meta,
): { a: string; b: string; kind: DerivedKind; count: number }[] {
  const explicitPairs = new Set<string>();
  for (const group of groups) {
    if (!containers.has(group.id)) continue;
    for (const relation of group.relations) {
      if (containers.has(relation.target)) explicitPairs.add(pairKey(group.id, relation.target));
    }
  }
  const types = relationTypesFor(meta);
  const counts = new Map<string, { a: string; b: string; kind: DerivedKind; ids: Set<string> }>();
  for (const relation of relations) {
    const category = types[relation.type]?.category;
    const kind: DerivedKind | undefined =
      category === "political" || category === "social"
        ? "cooperation"
        : category === "kinship" || category === "romance"
          ? "family"
          : category === "hostile"
            ? "hostility"
            : undefined;
    if (!kind) continue;
    const source = homes.get(relation.source);
    const target = homes.get(relation.target);
    if (!source || !target || source === target) continue;
    if (pathToTop(source, containers).includes(target) || pathToTop(target, containers).includes(source)) continue;
    const [a, b] = source < target ? [source, target] : [target, source];
    if (explicitPairs.has(pairKey(a, b))) continue;
    const key = `${pairKey(a, b)}:${kind}`;
    const current = counts.get(key) ?? { a, b, kind, ids: new Set<string>() };
    current.ids.add(relation.id);
    counts.set(key, current);
  }
  return [...counts.values()].map(({ a, b, kind, ids }) => ({ a, b, kind, count: ids.size }));
}

function explicitGroupEdges(groups: VisibleGroup[], containers: Containers): GroupEdge[] {
  return groups.flatMap((group) =>
    group.relations
      .filter((relation) => containers.has(group.id) && containers.has(relation.target))
      .map((relation, index) => ({
        key: `${group.id}:${index}`,
        type: relation.type,
        label: relation.label,
        source: relation.type === "subject_of" ? relation.target : group.id,
        target: relation.type === "subject_of" ? group.id : relation.target,
      })),
  );
}

function derivedGroupEdges(
  groups: VisibleGroup[],
  relations: VisibleRelation[],
  containers: Containers,
  homes: Map<string, string>,
  meta: Meta,
): GroupEdge[] {
  return relationCounts(groups, relations, containers, homes, meta).map(({ a, b, kind, count }) => ({
    key: `derived:${a}|${b}:${kind}`,
    type: "derived",
    label: {
      ja: `${derivedLabels[kind].ja} ${count}`,
      en: `${derivedLabels[kind].en} ${count}`,
    },
    source: a,
    target: b,
    derived: { kind, count },
  }));
}

function parallelGroupEdges(edges: GroupEdge[]): GroupEdge[] {
  return [...Map.groupBy(edges, (edge) => pairKey(edge.source, edge.target)).values()].flatMap((pair) =>
    pair.map((edge, index) => ({
      ...edge,
      curve: (index - (pair.length - 1) / 2) * EDGE_CURVE_STEP,
    })),
  );
}

function pairKey(a: string, b: string): string {
  return a < b ? `${a}|${b}` : `${b}|${a}`;
}

function placeClusters(
  clusters: Cluster[],
  relations: Map<string, PlacementBond>,
  settings: LayoutSettings,
  dimensions: 2 | 3,
  from?: Map<string, Point>,
): void {
  const ring = Math.max(0, ...clusters.map((cluster) => cluster.radius)) * Math.max(1, clusters.length / 3);
  clusters.forEach((cluster, index) => {
    const angle = (2 * Math.PI * index) / clusters.length;
    const start = { x: ring * Math.cos(angle), y: ring * Math.sin(angle) };
    const base = from?.get(cluster.id);
    Object.assign(cluster, base ?? start, {
      z: dimensions === 3 ? (base?.z ?? ring * 0.35 * Math.sin(angle)) : 0,
    });
  });

  const links = clusters.flatMap((a, i) =>
    clusters.slice(i + 1).map((b, j) => {
      const bond = relations.get(pairKey(a.id, b.id));
      const ratio =
        bond?.relation === "near"
          ? settings.faction.allyDistance
          : bond?.relation === "far"
            ? settings.faction.hostileDistance
            : 1;
      return {
        source: i,
        target: i + 1 + j,
        distance: (a.radius + b.radius + NEUTRAL_GAP) * ratio,
        strength: (bond?.strength ?? 0.15) / Math.sqrt(clusters.length),
      };
    }),
  );
  const simulation = forceSimulation(clusters, dimensions)
    .stop()
    .force(
      "link",
      forceLink(links)
        .distance((link) => link.distance)
        .strength((link) => link.strength),
    )
    .force("collide", forceCollide<Cluster>((cluster) => cluster.radius + TITLE_SPACE / 2 + CLUSTER_GAP / 2).iterations(4))
    .force("x", forceX().strength(0.02))
    .force("y", forceY().strength(0.02));
  if (dimensions === 3) simulation.force("z", forceZ().strength(0.008));
  simulation.tick(300);
  separateClusters(clusters, dimensions);
}

function separateClusters(clusters: Cluster[], dimensions: 2 | 3): void {
  for (let moved = true; moved; ) {
    moved = false;
    clusters.forEach((a, index) => {
      for (const b of clusters.slice(index + 1)) {
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const dz = dimensions === 3 ? (b.z ?? 0) - (a.z ?? 0) : 0;
        const distance = Math.hypot(dx, dy, dz) || 0.01;
        const depth = a.radius + b.radius + CLUSTER_GAP + TITLE_SPACE - distance;
        if (depth <= 0.01) continue;
        moved = true;
        const push = depth / 2 + 0.5;
        const ux = dx / distance || 1;
        const uy = dy / distance;
        const uz = dz / distance;
        a.x -= ux * push;
        a.y -= uy * push;
        b.x += ux * push;
        b.y += uy * push;
        if (dimensions === 3) {
          a.z = (a.z ?? 0) - uz * push;
          b.z = (b.z ?? 0) + uz * push;
        }
      }
    });
  }
}
