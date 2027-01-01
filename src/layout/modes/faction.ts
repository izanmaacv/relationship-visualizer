import { hierarchy, pack } from "d3-hierarchy";
import { forceCollide, forceLink, forceSimulation, forceX, forceY, type SimNode } from "d3-force-3d";
import type { Dataset, GroupBy } from "../../schema/schema.ts";
import { assignHomes, containerTree, pathToTop, relationsAmong, wholeGroups } from "../affiliation.ts";
import type { Containers } from "../affiliation.ts";
import { createNode } from "../box.ts";
import { relationEdges } from "../edges.ts";
import type { LayoutSettings } from "../settings.ts";
import type { LayoutMode, LayoutNode, LayoutRegion, Point } from "../types.ts";

interface PackItem {
  id: string;
  node?: LayoutNode;
  children?: PackItem[];
}

interface Cluster extends SimNode {
  id: string;
  radius: number;
}

const EMPTY_RADIUS = 44;
const TITLE_SPACE = 26;
/** 3Dで斜めから見ても人物が重なりにくいように、間隔を広げる倍率 */
const SPATIAL_SPREAD = 1.4;
/** 3Dで、下にある陣営ほど手前に置く割合 */
const DEPTH_SLOPE = 0.3;
const NEUTRAL_GAP = 150;
const CLUSTER_GAP = 24;
const UNASSIGNED_COLUMNS = 8;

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
    const rankOrder = new Map(dataset.meta.ranks?.map((r) => [r.id, r.order]));
    const byRank = [...snapshot.characters].sort(
      (a, b) =>
        (rankOrder.get(b.rank ?? "") ?? -Infinity) - (rankOrder.get(a.rank ?? "") ?? -Infinity) ||
        (a.id < b.id ? -1 : 1),
    );

    const residents = new Map<string, LayoutNode[]>();
    const unassigned: LayoutNode[] = [];
    for (const c of byRank) {
      const node = createNode(c.id, c.name, view.lang, { x: 0, y: 0 });
      const home = homes.get(c.id);
      if (home === undefined) unassigned.push(node);
      else residents.set(home, [...(residents.get(home) ?? []), node]);
    }

    const tops = [...containers].filter(([, parent]) => parent === null).map(([id]) => id).sort();
    const spread = dimensions === 3 ? SPATIAL_SPREAD : 1;
    const packed = tops.map((id) => packGroup(id, containers, residents, spread));
    const clusters: Cluster[] = packed.map((p, i) => ({ id: tops[i]!, radius: p.radius, x: 0, y: 0 }));
    const base = baseFor(dataset, groupBy, settings);
    placeClusters(clusters, relationsAmong(snapshot.groups, containers, tops), settings, base);

    const nodes: LayoutNode[] = [];
    const regions: LayoutRegion[] = [];
    packed.forEach((p, i) => {
      const { x, y } = clusters[i]!;
      const move = (at: Point): Point => ({
        x: at.x + x,
        y: at.y + y,
        ...(dimensions === 3 && { z: DEPTH_SLOPE * y }),
      });
      for (const region of p.regions) regions.push({ ...region, ...move(region) });
      for (const node of p.nodes) nodes.push({ ...node, ...move(node) });
    });
    placeUnassigned(unassigned, clusters, spread);
    if (dimensions === 3) for (const node of unassigned) node.z = DEPTH_SLOPE * node.y;

    return {
      nodes: [...nodes, ...unassigned],
      edges: relationEdges(snapshot.relations, settings.network.relationStrength),
      regions: regions.sort((a, b) => a.depth - b.depth),
      groupEdges: snapshot.groups.flatMap((g) =>
        g.relations
          .filter((r) => containers.has(g.id) && containers.has(r.target))
          .map((r, i) => ({ key: `${g.id}:${i}`, type: r.type, label: r.label, source: g.id, target: r.target })),
      ),
    };
  },
};

/** 人物を1つの面に並べて囲む。3Dでもこの並びを使い、円を球に置き換える。 */
function packGroup(id: string, containers: Containers, residents: Map<string, LayoutNode[]>, spread: number) {
  const build = (groupId: string): PackItem => ({
    id: groupId,
    children: [
      ...(residents.get(groupId) ?? []).map((node) => ({ id: node.id, node })),
      ...[...containers].filter(([, parent]) => parent === groupId).map(([child]) => build(child)),
    ],
  });
  const radiusOf = ({ node }: PackItem) =>
    node ? spread * Math.hypot(node.box.halfWidth, (node.box.top + node.box.bottom) / 2) : EMPTY_RADIUS;

  const root = hierarchy(build(id), (item) => (item.children?.length ? item.children : undefined));
  const packed = pack<PackItem>()
    .radius((leaf) => radiusOf(leaf.data))
    .padding((parent) => (parent.children?.some((c) => !c.data.node) ? 32 : 8))(root);

  const nodes: LayoutNode[] = [];
  const regions: LayoutRegion[] = [];
  packed.each((item) => {
    const at = { x: item.x - packed.x, y: item.y - packed.y };
    const { node } = item.data;
    if (node) nodes.push({ ...node, x: at.x, y: at.y - (node.box.bottom - node.box.top) / 2 });
    else regions.push({ groupId: item.data.id, radius: item.r, depth: item.depth, ...at });
  });
  return { nodes, regions, radius: packed.r };
}

/** 全期間の所属と関係から、時点によらない陣営の基準位置を求める。 */
function baseFor(
  dataset: Dataset,
  groupBy: GroupBy,
  settings: LayoutSettings,
): Map<string, Point> {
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
    .map(([id]) => ({ id, radius: EMPTY_RADIUS * Math.sqrt(1 + (sizes.get(id) ?? 0)), x: 0, y: 0 }))
    .sort((a, b) => (a.id < b.id ? -1 : 1));
  const tops = clusters.map((c) => c.id);
  placeClusters(clusters, relationsAmong(groups, containers, tops), settings);
  const base = new Map(clusters.map((c) => [c.id, { x: c.x, y: c.y }]));
  cache.set(groupBy, base);
  return base;
}

function placeClusters(
  clusters: Cluster[],
  relations: Map<string, "near" | "far">,
  settings: LayoutSettings,
  from?: Map<string, Point>,
): void {
  const ring = Math.max(0, ...clusters.map((c) => c.radius)) * Math.max(1, clusters.length / 3);
  clusters.forEach((cluster, i) => {
    const angle = (2 * Math.PI * i) / clusters.length;
    const start = { x: ring * Math.cos(angle), y: ring * Math.sin(angle) };
    Object.assign(cluster, from?.get(cluster.id) ?? start);
  });

  const links = clusters.flatMap((a, i) =>
    clusters.slice(i + 1).map((b, j) => {
      const relation = relations.get([a.id, b.id].sort().join("|"));
      const ratio =
        relation === "near"
          ? settings.faction.allyDistance
          : relation === "far"
            ? settings.faction.hostileDistance
            : 1;
      return {
        source: i,
        target: i + 1 + j,
        distance: (a.radius + b.radius + NEUTRAL_GAP) * ratio,
        strength: (relation ? 0.6 : 0.15) / Math.sqrt(clusters.length),
      };
    }),
  );
  const simulation = forceSimulation(clusters, 2)
    .stop()
    .force(
      "link",
      forceLink(links)
        .distance((l) => l.distance)
        .strength((l) => l.strength),
    )
    .force("collide", forceCollide<Cluster>((c) => c.radius + TITLE_SPACE / 2 + CLUSTER_GAP / 2).iterations(4))
    .force("x", forceX().strength(0.02))
    .force("y", forceY().strength(0.02));
  simulation.tick(300);
  separateClusters(clusters);
}

function separateClusters(clusters: Cluster[]): void {
  for (let moved = true; moved; ) {
    moved = false;
    clusters.forEach((a, i) => {
      for (const b of clusters.slice(i + 1)) {
        const distance = Math.hypot(b.x - a.x, b.y - a.y) || 0.01;
        const depth = a.radius + b.radius + CLUSTER_GAP + TITLE_SPACE - distance;
        if (depth <= 0.01) continue;
        moved = true;
        const push = depth / 2 + 0.5;
        const ux = (b.x - a.x) / distance || 1;
        const uy = (b.y - a.y) / distance;
        a.x -= ux * push;
        a.y -= uy * push;
        b.x += ux * push;
        b.y += uy * push;
      }
    });
  }
}

function placeUnassigned(nodes: LayoutNode[], clusters: Cluster[], spread: number): void {
  const columns = Math.max(UNASSIGNED_COLUMNS, Math.ceil(Math.sqrt(nodes.length * 2)));
  const width = spread * (2 * Math.max(0, ...nodes.map((n) => n.box.halfWidth)) + 16);
  const height = spread * (Math.max(0, ...nodes.map((n) => n.box.top + n.box.bottom)) + 16);
  const left = Math.min(0, ...clusters.map((c) => c.x - c.radius));
  const bottom = Math.max(0, ...clusters.map((c) => c.y + c.radius)) + 90;
  nodes.forEach((node, i) => {
    node.x = left + width * ((i % columns) + 0.5);
    node.y = bottom + height * Math.floor(i / columns);
  });
}
