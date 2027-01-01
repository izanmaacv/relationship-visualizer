import { forceCollide, forceLink, forceManyBody, forceSimulation, forceX, forceY, forceZ, type SimNode } from "d3-force-3d";
import type { Dataset, DirectionBy, GroupBy } from "../../schema/schema.ts";
import type { VisibleGroup } from "../../time/snapshot.ts";
import { assignHomes, containerTree, wholeGroups, type GroupLike } from "../affiliation.ts";
import { createNode, localize, NODE_RADIUS, overlap, separateBoxes, textWidth, TITLE_FONT_SIZE } from "../box.ts";
import { boxLayout, type Pulls } from "../boxes.ts";
import { groupDirections, groupHeadings3d } from "../directions.ts";
import { relationEdges } from "../edges.ts";
import { generationLayout } from "../generations.ts";
import { bendEdges } from "../route.ts";
import type { LayoutSettings } from "../settings.ts";
import { fibonacciSphere } from "../spheres.ts";
import type { DirectionTitle, LayoutContext, LayoutMode, LayoutNode, LayoutResult, Point } from "../types.ts";

interface Link {
  source: number;
  target: number;
  strength: number;
}

interface Graph {
  ids: string[];
  relations: { source: string; target: string; type: string; strength?: number }[];
  groups: string[][];
  axis: Set<string>;
  /** 人物ごとの、所属グループの方向。同じグループの人は同じ値を共有する */
  headings: Map<string, Heading>;
}

type Heading = Required<Point>;
type Dimensions = 2 | 3;

interface Base {
  positions: Map<string, Point>;
  directions: Map<string, Heading>;
  axis: Set<string>;
}

const BASE_TICKS = 300;
const ADJUST_TICKS = 120;
const ADJUST_ALPHA = 0.4;
const AXIS_PULL = 0.8;
/** 四角い枠で中央へ寄せる強さ。軸の人物と、center_pull が10で関係の最も多い人 */
const AXIS_BOND = 6;
const CENTER_BOND = 6;
/** これより人数の多いグループは、同じ所属でも近くに集めない */
const MAX_CLOSE_GROUP = 60;
/** 方向の違うグループをまたぐ線の引き寄せを弱める割合（direction_pull が10のとき） */
const CROSS_LINK_CUT = 0.9;
/** 中央から最低限離す距離。人物の広がりに対する倍率 */
const DIRECTION_REACH = 3.5;
const TITLE_GAP = 6;
/** 3Dで、グループの方向を上下に振り分ける角度（ラジアン） */
const TILT = 0.6;
const PERSON_RADIUS = 52;

const bases = new WeakMap<Dataset, Map<string, Base>>();

export const networkMode: LayoutMode = {
  id: "network",
  label: { ja: "相関図", en: "Relationships" },
  spatial: true,
  arrange({ dataset, snapshot, settings, time, spoilerGuard, view }) {
    const by = view.directionBy ?? settings.network.directionBy;
    const dimensions = view.dimensions ?? 2;
    const arrangement = view.arrangement ?? settings.network.arrangement;
    if (by !== "none" && arrangement === "boxes") {
      return arrangeBoxes({ dataset, snapshot, settings, time, spoilerGuard, view }, by);
    }
    if (by !== "none" && arrangement === "generations") {
      const lineage = new Set(settings.network.lineage);
      if (!dataset.relations.some((relation) => lineage.has(relation.type))) {
        return arrangeBoxes({ dataset, snapshot, settings, time, spoilerGuard, view }, by);
      }
      const context = { dataset, snapshot, settings, time, spoilerGuard, view };
      const axis = new Set(settings.network.axis ?? mostRelated(dataset));
      return generationLayout(
        context,
        by,
        pullsOf(dataset.relations, wholeGroups(dataset), by, axis, settings),
        axis,
      );
    }
    const base = baseFor(dataset, by, settings, dimensions);
    const homes = homesOf(snapshot.groups, by);
    const characters = [...snapshot.characters].sort((a, b) => (a.id < b.id ? -1 : 1));
    const positions = simulate(
      {
        ids: characters.map((c) => c.id),
        relations: snapshot.relations,
        groups: snapshot.groups.map((g) => g.members.map((m) => m.id)),
        axis: base.axis,
        headings: headingsOf(homes, base.directions),
      },
      settings,
      dimensions,
      base.positions,
    );
    const nodes = characters.map((c) => createNode(c.id, c.name, view.lang, positions.get(c.id)!));
    if (dimensions === 2) separateBoxes(nodes);
    return {
      nodes,
      edges: relationEdges(snapshot.relations, settings.network.relationStrength),
      regions: [],
      groupEdges: [],
      axis: characters.map((c) => c.id).filter((id) => base.axis.has(id)),
      directions: directionTitles(nodes, base.axis, homes, base.directions, snapshot.groups, view.lang, dimensions),
    };
  },
};

function arrangeBoxes({ dataset, snapshot, settings, view }: LayoutContext, by: GroupBy): LayoutResult {
  const axis = new Set(settings.network.axis ?? mostRelated(dataset));
  const { positions, frames } = boxLayout(
    dataset,
    snapshot,
    by,
    pullsOf(snapshot.relations, snapshot.groups, by, axis, settings),
    () => pullsOf(dataset.relations, wholeGroups(dataset), by, axis, settings),
    view.dimensions === 3,
  );
  const characters = [...snapshot.characters].sort((a, b) => (a.id < b.id ? -1 : 1));
  const nodes = characters.map((c) => createNode(c.id, c.name, view.lang, positions.get(c.id)!));
  const edges = relationEdges(snapshot.relations, settings.network.relationStrength);
  bendEdges(edges, nodes);
  return {
    nodes,
    edges,
    regions: [],
    groupEdges: [],
    axis: characters.map((c) => c.id).filter((id) => axis.has(id)),
    frames,
  };
}

function pullsOf(
  relations: Graph["relations"],
  groups: GroupLike[],
  by: GroupBy,
  axis: ReadonlySet<string>,
  settings: LayoutSettings,
): Pulls {
  const { relationStrength, centerPull, sameGroupPull } = settings.network;
  const bonds: Pulls["bonds"] = new Map();
  const bond = (a: string, b: string, merge: (known: number) => number) => {
    const mine = bonds.get(a) ?? new Map<string, number>();
    bonds.set(a, mine.set(b, merge(mine.get(b) ?? 0)));
  };
  for (const r of relations) {
    const strength = r.strength ?? relationStrength[r.type] ?? 0;
    bond(r.source, r.target, (known) => Math.max(known, strength));
    bond(r.target, r.source, (known) => Math.max(known, strength));
  }

  const most = Math.max(1, ...[...bonds.values()].map((others) => others.size));
  const central = new Map([...bonds].map(([id, others]) => [id, (centerPull / 10) * CENTER_BOND * (others.size / most)]));
  for (const id of axis) central.set(id, AXIS_BOND);

  const homes = homesOf(groups, by);
  for (const group of groups) {
    const members = [...new Set(group.members.map((m) => m.id))];
    if (sameGroupPull === 0 || members.length > MAX_CLOSE_GROUP) continue;
    for (const a of members) {
      for (const b of members) {
        const sameFrame = homes.get(a) === group.id && homes.get(b) === group.id;
        if (a !== b && !sameFrame) bond(a, b, (known) => known + sameGroupPull / Math.sqrt(members.length));
      }
    }
  }
  return { bonds, central };
}

function homesOf(groups: GroupLike[], by: DirectionBy): Map<string, string> {
  return by === "none" ? new Map() : assignHomes(groups, by, containerTree(groups, by));
}

function headingsOf(homes: Map<string, string>, directions: Map<string, Heading>): Map<string, Heading> {
  return new Map([...homes].map(([person, group]) => [person, directions.get(group)!]));
}

/** 全期間の関係と所属から、時点によらない基準の位置を求める。 */
function baseFor(dataset: Dataset, by: DirectionBy, settings: LayoutSettings, dimensions: Dimensions): Base {
  const cache = bases.get(dataset) ?? new Map<string, Base>();
  bases.set(dataset, cache);
  const key = `${by}:${dimensions}`;
  const cached = cache.get(key);
  if (cached) return cached;

  const axis = by === "none" ? new Set<string>() : new Set(settings.network.axis ?? mostRelated(dataset));
  const directions =
    by === "none"
      ? new Map<string, Heading>()
      : dimensions === 3
        ? groupHeadings3d(dataset, by, pullsOf(dataset.relations, wholeGroups(dataset), by, axis, settings))
        : toHeadings(groupDirections(dataset, by), 2);
  const positions = simulate(
    {
      ids: dataset.characters.map((c) => c.id).sort(),
      relations: dataset.relations,
      groups: dataset.groups.map((g) => [...new Set(g.members.map((m) => m.id))]),
      axis,
      headings: headingsOf(homesOf(wholeGroups(dataset), by), directions),
    },
    settings,
    dimensions,
  );
  const base = { positions, directions, axis };
  cache.set(key, base);
  return base;
}

/** 角度を向きに直す。3Dでは、隣り合うグループを前後に振り分ける。 */
function toHeadings(angles: Map<string, number>, dimensions: Dimensions): Map<string, Heading> {
  const sorted = [...angles].sort((a, b) => a[1] - b[1] || (a[0] < b[0] ? -1 : 1));
  return new Map(
    sorted.map(([id, angle], i) => {
      const tilt = dimensions === 2 ? 0 : i % 2 ? -TILT : TILT;
      return [id, { x: Math.cos(angle) * Math.cos(tilt), y: Math.sin(angle) * Math.cos(tilt), z: Math.sin(tilt) }];
    }),
  );
}

function mostRelated(dataset: Dataset): string[] {
  const count = new Map<string, number>();
  for (const r of dataset.relations) {
    for (const id of [r.source, r.target]) count.set(id, (count.get(id) ?? 0) + 1);
  }
  return [...count].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).slice(0, 1).map(([id]) => id);
}

/** 所属する人のさらに外で、人物やほかのグループ名と重ならない所へグループ名を置く。 */
function directionTitles(
  nodes: LayoutNode[],
  axis: Set<string>,
  homes: Map<string, string>,
  directions: Map<string, Heading>,
  groups: VisibleGroup[],
  lang: string,
  dimensions: Dimensions,
): DirectionTitle[] {
  const members = Map.groupBy(
    nodes.filter((n) => homes.has(n.id) && !axis.has(n.id)),
    (n) => homes.get(n.id)!,
  );
  const titles: DirectionTitle[] = [];
  for (const { id, name } of groups) {
    const group = members.get(id);
    if (!group) continue;
    const heading = directions.get(id)!;
    const title: DirectionTitle = {
      groupId: id,
      x: 0,
      y: 0,
      box: {
        halfWidth: textWidth(localize(name, lang), TITLE_FONT_SIZE) / 2,
        top: TITLE_FONT_SIZE / 2,
        bottom: TITLE_FONT_SIZE / 2,
      },
    };
    let reach = Math.max(0, ...group.map((n) => n.x * heading.x + n.y * heading.y + (n.z ?? 0) * heading.z)) + NODE_RADIUS;
    const put = () => {
      reach += TITLE_FONT_SIZE / 2;
      Object.assign(title, { x: reach * heading.x, y: reach * heading.y });
    };
    if (dimensions === 3) {
      reach += PERSON_RADIUS;
      put();
      titles.push({ ...title, z: reach * heading.z });
      continue;
    }
    do put();
    while ([...nodes, ...titles].some((other) => overlap(title, other, TITLE_GAP)));
    titles.push(title);
  }
  return titles;
}

function strongestLinks(graph: Graph, index: Map<string, number>, settings: LayoutSettings): Link[] {
  const links = new Map<string, Link>();
  for (const r of graph.relations) {
    const strength = r.strength ?? settings.network.relationStrength[r.type] ?? 0;
    const [source, target] = [index.get(r.source)!, index.get(r.target)!].sort((a, b) => a - b) as [
      number,
      number,
    ];
    const key = `${source}|${target}`;
    if (strength > (links.get(key)?.strength ?? 0)) links.set(key, { source, target, strength });
  }
  return [...links.values()];
}

function simulate(
  graph: Graph,
  settings: LayoutSettings,
  dimensions: Dimensions,
  from?: Map<string, Point>,
): Map<string, Point> {
  const index = new Map(graph.ids.map((id, i) => [id, i]));
  const links = strongestLinks(graph, index, settings);
  const degree = graph.ids.map(() => 0);
  for (const { source, target } of links) {
    degree[source]! += 1;
    degree[target]! += 1;
  }
  const maxDegree = Math.max(1, ...degree);
  const spread = 14 * Math.sqrt(graph.ids.length);
  const ball = dimensions === 3 && !from ? fibonacciSphere(graph.ids.length) : [];
  const nodes: SimNode[] = graph.ids.map((id, i) => {
    const angle = i * Math.PI * (3 - Math.sqrt(5));
    const radius = spread * Math.sqrt((i + 0.5) / graph.ids.length);
    const seat = ball[i];
    if (seat) return { x: seat.x * radius, y: seat.y * radius, z: seat.z * radius };
    return { ...(from?.get(id) ?? { x: radius * Math.cos(angle), y: radius * Math.sin(angle) }) };
  });

  const { directionPull } = settings.network;
  const apart = ({ source, target }: Link) => {
    const [a, b] = [source, target].map((i) => graph.headings.get(graph.ids[i]!));
    return a !== undefined && b !== undefined && a !== b;
  };
  const linkStrengths = links.map(
    (l) =>
      ((l.strength / 10) * (apart(l) ? 1 - (directionPull / 10) * CROSS_LINK_CUT : 1)) /
      Math.sqrt(Math.min(degree[l.source]!, degree[l.target]!)),
  );
  const linkDistances = links.map((l) => 70 + (10 - l.strength) * 12);
  const centerPull = (_: SimNode, i: number) =>
    graph.axis.has(graph.ids[i]!)
      ? AXIS_PULL
      : (settings.network.centerPull / 10) * (0.08 + (0.25 * degree[i]!) / maxDegree);

  const simulation = forceSimulation(nodes, dimensions)
    .stop()
    .force("charge", forceManyBody().strength(-420).distanceMax(900))
    .force(
      "link",
      forceLink(links)
        .distance((_, i) => linkDistances[i]!)
        .strength((_, i) => linkStrengths[i]!),
    )
    .force("x", forceX().strength(centerPull))
    .force("y", forceY().strength(centerPull))
    .force("group", groupForce(nodes, graph.groups, index, settings.network.sameGroupPull))
    .force("direction", directionForce(nodes, graph, spread, directionPull));
  if (dimensions === 3) {
    simulation.force("z", forceZ().strength(centerPull)).force("collide", forceCollide(PERSON_RADIUS).iterations(2));
  }
  if (from) simulation.alpha(ADJUST_ALPHA).alphaDecay(1 - (0.001 / ADJUST_ALPHA) ** (1 / ADJUST_TICKS));
  simulation.tick(from ? ADJUST_TICKS : BASE_TICKS);

  return new Map(
    graph.ids.map((id, i) => {
      const { x, y, z } = nodes[i]!;
      return [id, dimensions === 3 ? { x, y, z } : { x, y }];
    }),
  );
}

function groupForce(nodes: SimNode[], groups: string[][], index: Map<string, number>, pull: number) {
  const members = groups
    .map((ids) => ids.map((id) => nodes[index.get(id)!]!))
    .filter((group) => group.length > 1);
  return (alpha: number) => {
    for (const group of members) {
      const x = group.reduce((sum, n) => sum + n.x, 0) / group.length;
      const y = group.reduce((sum, n) => sum + n.y, 0) / group.length;
      const z = group.reduce((sum, n) => sum + (n.z ?? 0), 0) / group.length;
      for (const node of group) {
        node.vx! += (x - node.x) * (pull / 10) * 0.2 * alpha;
        node.vy! += (y - node.y) * (pull / 10) * 0.2 * alpha;
        if (node.z !== undefined) node.vz! += (z - node.z) * (pull / 10) * 0.2 * alpha;
      }
    }
  };
}

/** 中央からの距離はなるべく変えず、所属グループの方向へ回す。軸の人物は動かさない。 */
function directionForce(nodes: SimNode[], { ids, axis, headings }: Graph, spread: number, pull: number) {
  const directed = nodes.flatMap((node, i) => {
    const heading = headings.get(ids[i]!);
    return heading && !axis.has(ids[i]!) ? [{ node, heading }] : [];
  });
  return (alpha: number) => {
    for (const { node, heading } of directed) {
      const radius = Math.max(Math.hypot(node.x, node.y, node.z ?? 0), spread * DIRECTION_REACH);
      node.vx! += (heading.x * radius - node.x) * (pull / 10) * alpha;
      node.vy! += (heading.y * radius - node.y) * (pull / 10) * alpha;
      if (node.z !== undefined) node.vz! += (heading.z * radius - node.z) * (pull / 10) * alpha;
    }
  };
}
