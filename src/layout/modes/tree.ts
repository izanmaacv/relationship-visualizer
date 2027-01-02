import { hierarchy, tree } from "d3-hierarchy";
import type { Dataset } from "../../schema/schema.ts";
import type { Snapshot } from "../../time/snapshot.ts";
import { generationLayout } from "../generations.ts";
import type { Pulls } from "../boxes.ts";
import { createNode } from "../box.ts";
import { strengthOf } from "../edges.ts";
import type { LayoutContext, LayoutEdge, LayoutMode, LayoutNode } from "../types.ts";
import { createKinship, type Kinship } from "./kinship.ts";
import { routeTree, startOf, type Bracket, type Descent } from "./treeLines.ts";
import { PARTNER_GAP, UNIT_GAP } from "../treeConstants.ts";

export { PARTNER_GAP, UNIT_GAP } from "../treeConstants.ts";

/** 横に並べる夫婦のまとまり。 */
interface Unit {
  row: number;
  nodes: LayoutNode[];
  /** 子孫側では子のまとまり、先祖側では親のまとまり */
  next: Unit[];
}

export const treeMode: LayoutMode = {
  id: "tree",
  label: { ja: "家系図", en: "Family tree" },
  arrange(context) {
    const { dataset, snapshot, settings, view } = context;
    if (view.treeScope !== "focus") return allFamilyLayout(context);

    const kinship = createKinship(dataset, snapshot, settings.tree.primaryParent);
    const names = new Map(snapshot.characters.map((c) => [c.id, c.name]));
    const focus =
      (view.focus && names.has(view.focus) ? view.focus : undefined) ??
      dataset.meta.layout?.tree?.centers?.find((id) => names.has(id)) ??
      kinship.mostConnected();
    if (!focus) return { nodes: [], edges: [], regions: [], groupEdges: [] };

    const generations = view.generations ?? settings.tree.generations;
    const plan = planTree(
      kinship,
      focus,
      generations === "all" ? Infinity : generations,
      (id) => createNode(id, names.get(id)!, view.lang, { x: 0, y: 0 }),
    );
    place(plan);
    const units = plan.units;
    const { edges, omitted } = drawEdges(
      plan,
      kinship,
      snapshot.relations.filter((r) => r.type === "spouse"),
      settings.network.relationStrength,
    );
    return {
      nodes: units.flatMap((u) => u.nodes),
      edges,
      regions: [],
      groupEdges: [],
      focus,
      omittedEdges: omitted,
    };
  },
};

const familyDatasets = new WeakMap<Dataset, Dataset>();

function allFamilyLayout(context: LayoutContext) {
  const { dataset, snapshot, settings } = context;
  let familyDataset = familyDatasets.get(dataset);
  if (!familyDataset) {
    familyDataset = {
      ...dataset,
      groups: [],
      relations: dataset.relations.filter(isFamilyRelation),
    };
    familyDatasets.set(dataset, familyDataset);
  }

  const relations = snapshot.relations.filter(isFamilyRelation);
  const linked = new Set(relations.flatMap((relation) => [relation.source, relation.target]));
  const familySnapshot: Snapshot = {
    characters: snapshot.characters.filter((person) => linked.has(person.id)),
    relations,
    groups: [],
  };
  const axis = new Set(
    (dataset.meta.layout?.tree?.centers ?? []).filter((id) => familySnapshot.characters.some((person) => person.id === id)),
  );
  const familySettings = { ...settings, network: { ...settings.network, lineage: ["child_of"] } };
  const pulls: Pulls = {
    bonds: new Map(),
    central: new Map([...axis].map((id) => [id, 6])),
  };
  return generationLayout(
    {
      ...context,
      dataset: familyDataset,
      snapshot: familySnapshot,
      settings: familySettings,
      view: { ...context.view, treeScope: "all" },
    },
    "house",
    pulls,
    axis,
  );
}

function isFamilyRelation(relation: { type: string; kind?: string }): boolean {
  return relation.type === "child_of" || relation.type === "spouse" || (relation.type === "sibling" && relation.kind !== "sworn");
}

interface Plan {
  units: Unit[];
  center: Unit;
  focus: LayoutNode;
  older: Unit[];
  younger: Unit[];
  ancestors: Unit;
  /** 配置で直接つながる親子。`子のkey|親のkey` */
  joined: Set<string>;
  occurrences: Map<string, LayoutNode[]>;
  unitOf: Map<string, Unit>;
}

function planTree(
  kinship: Kinship,
  focusId: string,
  generations: number,
  create: (id: string) => LayoutNode,
): Plan {
  const units: Unit[] = [];
  const occurrences = new Map<string, LayoutNode[]>();
  const unitOf = new Map<string, Unit>();
  const joined = new Set<string>();
  const couples = new Set<string>();
  const couple = (a: string, b: string) => [a, b].sort().join("|");

  const addNode = (id: string): LayoutNode => {
    const node = create(id);
    const seen = occurrences.get(id) ?? [];
    if (seen.length > 0) {
      node.key = `${id}#${seen.length + 1}`;
      for (const other of [...seen, node]) other.duplicate = true;
    }
    occurrences.set(id, [...seen, node]);
    return node;
  };
  const addUnit = (row: number, ids: string[]): Unit => {
    const unit: Unit = { row, nodes: ids.map(addNode), next: [] };
    for (const node of unit.nodes) unitOf.set(node.key, unit);
    units.push(unit);
    return unit;
  };
  const newSpouses = (id: string, except: string[] = []) => {
    const found = kinship.spouses(id).filter((s) => !except.includes(s) && !couples.has(couple(id, s)));
    for (const s of found) couples.add(couple(id, s));
    return found;
  };
  /** 夫婦を婚姻順に、本人の両隣から並べる。 */
  const familyUnit = (row: number, id: string, partners: string[]): Unit => {
    const [first, ...rest] = partners;
    if (first === undefined) return addUnit(row, [id]);
    return addUnit(row, rest.length === 0 ? [id, first] : [first, id, ...rest]);
  };
  const withCoParents = (id: string, partners: string[], children: ReturnType<Kinship["children"]>) => {
    const result = [...partners];
    for (const child of children) {
      const set = kinship.parentSets(child.id).find((s) => s.kind === child.kind);
      for (const other of set?.ids ?? []) {
        if (other === id || result.includes(other) || couples.has(couple(id, other))) continue;
        couples.add(couple(id, other));
        result.push(other);
      }
    }
    return result;
  };
  const join = (child: LayoutNode, parents: Unit) => {
    const ids = new Set(kinship.parentSets(child.id).flatMap((s) => s.ids));
    for (const parent of parents.nodes) if (ids.has(parent.id)) joined.add(`${child.key}|${parent.key}`);
  };

  const depth = descendantDepth(kinship, focusId, generations);
  const childrenWithin = (id: string, level: number) => (level < generations ? kinship.children(id) : []);
  const center = familyUnit(
    0,
    focusId,
    withCoParents(focusId, newSpouses(focusId), childrenWithin(focusId, 0)),
  );
  const focus = center.nodes.find((n) => n.id === focusId)!;

  const older: Unit[] = [];
  const younger: Unit[] = [];
  for (const id of kinship.siblings(focusId)) {
    const unit = familyUnit(0, id, newSpouses(id));
    (kinship.byBirth(id, focusId) < 0 ? older : younger).push(unit);
  }

  const ancestors: Unit = { row: 0, nodes: [focus], next: [] };
  const upward: { unit: Unit; child: LayoutNode }[] = [{ unit: ancestors, child: focus }];
  const expandedUp = new Set<string>();
  for (const { unit, child } of upward) {
    if (expandedUp.has(child.id) || -unit.row >= generations) continue;
    expandedUp.add(child.id);
    const sets = kinship.parentSets(child.id);
    const shown = new Set<string>();
    for (const { kind, ids } of sets) {
      const parents = ids.filter((id) => !shown.has(id));
      if (parents.length === 0) continue;
      parents.forEach((a, i) => parents.slice(i + 1).forEach((b) => couples.add(couple(a, b))));
      const [left, ...right] = parents as [string, ...string[]];
      const last = right.at(-1);
      const above = addUnit(unit.row - 1, [
        ...newSpouses(left, parents).reverse(),
        ...parents,
        ...(last ? newSpouses(last, parents) : []),
      ]);
      for (const node of above.nodes) shown.add(node.id);
      unit.next.push(above);
      join(child, above);
      const followed = kind === "biological" || kind === "adoptive" || kind === sets[0]!.kind;
      if (!followed || kind === "step") continue;
      for (const node of above.nodes) {
        if (parents.includes(node.id)) upward.push({ unit: above, child: node });
      }
    }
  }

  const homes = new Map<string, Unit>();
  const downward: { unit: Unit; parent: LayoutNode; level: number }[] = [
    { unit: center, parent: focus, level: 0 },
  ];
  for (const { unit, parent, level } of downward) {
    for (const child of childrenWithin(parent.id, level)) {
      const home = homes.get(child.id);
      if (home?.nodes.some((n) => n.id === parent.id)) continue;
      const [main] = kinship.parentSets(child.id);
      const belongsElsewhere =
        main?.kind !== child.kind && main?.ids.some((id) => (depth.get(id) ?? -1) >= level);
      if (belongsElsewhere) continue;

      const next =
        home || child.id === focusId
          ? addUnit(level + 1, [child.id])
          : familyUnit(
              level + 1,
              child.id,
              withCoParents(child.id, newSpouses(child.id), childrenWithin(child.id, level + 1)),
            );
      const node = next.nodes.find((n) => n.id === child.id)!;
      unit.next.push(next);
      join(node, unit);
      if (home || child.id === focusId) continue;
      homes.set(child.id, unit);
      downward.push({ unit: next, parent: node, level: level + 1 });
    }
  }

  return { units, center, focus, older, younger, ancestors, joined, occurrences, unitOf };
}

function descendantDepth(kinship: Kinship, focus: string, generations: number): Map<string, number> {
  const depth = new Map([[focus, 0]]);
  for (const [id, level] of depth) {
    if (level >= generations) continue;
    for (const child of kinship.children(id)) if (!depth.has(child.id)) depth.set(child.id, level + 1);
  }
  return depth;
}

function unitWidth(unit: Unit): number {
  const boxes = unit.nodes.reduce((sum, n) => sum + 2 * n.box.halfWidth, 0);
  return boxes + PARTNER_GAP * (unit.nodes.length - 1);
}

function placeUnit(unit: Unit, centerX: number): void {
  let x = centerX - unitWidth(unit) / 2;
  for (const node of unit.nodes) {
    node.x = x + node.box.halfWidth;
    // 実際の高さは、線の数が分かってから routeTree が決める
    node.y = unit.row;
    x += 2 * node.box.halfWidth + PARTNER_GAP;
  }
}

function place({ center, focus, older, younger, ancestors }: Plan): void {
  const positions = (root: Unit) =>
    tree<Unit>()
      .nodeSize([1, 1])
      .separation((a, b) => (unitWidth(a.data) + unitWidth(b.data)) / 2 + UNIT_GAP)(
      hierarchy(root, (u) => u.next),
    )
      .descendants();

  for (const { data, x } of positions(center)) placeUnit(data, x);
  const focusX = focus.x;
  for (const { data, x } of positions(ancestors)) if (data !== ancestors) placeUnit(data, focusX + x);

  let left = -unitWidth(center) / 2;
  for (const unit of [...older].reverse()) {
    left -= UNIT_GAP + unitWidth(unit);
    placeUnit(unit, left + unitWidth(unit) / 2);
  }
  let right = unitWidth(center) / 2;
  for (const unit of younger) {
    placeUnit(unit, right + UNIT_GAP + unitWidth(unit) / 2);
    right += UNIT_GAP + unitWidth(unit);
  }
}

type SpouseRelation = Kinship["parentRelations"][number];

function drawEdges(plan: Plan, kinship: Kinship, marriages: SpouseRelation[], relationStrength: Record<string, number>) {
  const { units, joined, occurrences, unitOf } = plan;
  const edges: LayoutEdge[] = [];
  const descents: Descent[] = [];
  const brackets: Bracket[] = [];
  let omitted = 0;

  const nodesOf = (id: string) => occurrences.get(id) ?? [];
  const pairs = (a: string, b: string) => nodesOf(a).flatMap((x) => nodesOf(b).map((y) => [x, y] as const));

  const marriageCount = Map.groupBy(
    marriages.flatMap((r) => [r.source, r.target]),
    (id) => id,
  );
  /** 配偶者の多い側。その人の頭上から、離れた配偶者への線を枝分かれさせる */
  const hubOf = (a: LayoutNode, b: LayoutNode) =>
    marriageCount.get(b.id)!.length > marriageCount.get(a.id)!.length ? b : a;
  for (const r of marriages) {
    pairs(r.source, r.target)
      .filter(([a, b]) => unitOf.get(a.key) === unitOf.get(b.key))
      .forEach(([a, b], i) => {
        const { nodes } = unitOf.get(a.key)!;
        const key = `${r.id}@${i}`;
        const adjacent = Math.abs(nodes.indexOf(a) - nodes.indexOf(b)) === 1;
        if (!adjacent) brackets.push({ key, family: `spouse:${hubOf(a, b).key}`, ends: [a, b] });
        edges.push({
          key,
          type: r.type,
          label: r.label,
          strength: strengthOf(r, relationStrength),
          source: a.key,
          target: b.key,
          curve: 0,
        });
      });
  }

  for (const r of kinship.parentRelations) {
    const possible = pairs(r.source, r.target);
    const above = possible.filter(([child, parent]) => parent.y < child.y);
    const direct = above.filter(([child, parent]) => joined.has(`${child.key}|${parent.key}`));
    const nearest = [...above].sort(
      ([c1, p1], [c2, p2]) =>
        c1.y - p1.y - (c2.y - p2.y) || Math.abs(c1.x - p1.x) - Math.abs(c2.x - p2.x),
    );
    if (possible.length > 0 && above.length === 0) omitted++;
    const kinds = kinship.parentSets(r.source);
    (direct.length > 0 ? direct : nearest.slice(0, 1)).forEach(([child, parent], i) => {
      const unit = unitOf.get(parent.key)!;
      const parents = kinds.find((s) => s.kind === r.kind)!.ids;
      const key = `${r.id}@${i}`;
      const family = `${r.kind}:${parents}`;
      descents.push({ key, family, start: startOf(parent, unit.row, unit.nodes, parents), child });
      edges.push({
        key,
        type: r.type,
        kind: r.kind,
        label: r.label,
        strength: strengthOf(r, relationStrength),
        source: child.key,
        target: parent.key,
        curve: 0,
      });
    });
  }

  for (const id of [...plan.older, ...plan.younger].flatMap((u) => u.nodes.map((n) => n.id))) {
    if (!kinship.siblings(plan.focus.id).includes(id)) continue;
    const parentsOf = (person: string) => kinship.parentSets(person).flatMap((s) => s.ids);
    const mine = parentsOf(plan.focus.id);
    if (parentsOf(id).some((p) => mine.includes(p) && occurrences.has(p))) continue;
    const node = nodesOf(id).find((n) => n.y === 0)!;
    const key = `sibling:${node.key}`;
    brackets.push({ key, family: "sibling", ends: [node, plan.focus] });
    edges.push({
      key,
      type: "sibling",
      strength: strengthOf({ type: "sibling" }, relationStrength),
      source: node.key,
      target: plan.focus.key,
      curve: 0,
    });
  }

  const rows = new Map(
    [...Map.groupBy(units, (u) => u.row)].map(([row, list]) => [row, list.flatMap((u) => u.nodes)]),
  );
  const paths = routeTree(rows, descents, brackets).paths;
  const byKey = new Map(units.flatMap((u) => u.nodes).map((n) => [n.key, n]));
  for (const edge of edges) {
    edge.path =
      paths.get(edge.key) ?? [edge.source, edge.target].map((key) => byKey.get(key)!).map(({ x, y }) => ({ x, y }));
  }
  return { edges, omitted };
}
