import type { Dataset, GroupBy } from "../schema/schema.ts";
import { createTimeScale } from "../time/timeScale.ts";
import { assignHomes, containerTree, pathToTop, relationsAmong, wholeGroups } from "./affiliation.ts";
import type { Containers, GroupLike } from "./affiliation.ts";
import { FAR_BOND, NEAR_BOND, type Pulls } from "./boxes.ts";
import { fibonacciSphere } from "./spheres.ts";

interface Slot {
  id: string;
  size: number;
}

interface Heading {
  x: number;
  y: number;
  z: number;
}

/**
 * グループごとの方向（ラジアン）を決める。円周を所属人数に応じて分け、下位グループは上位グループの範囲に収める。
 * 時点を動かしても方向が変わらないよう、全期間の所属から求める。
 */
export function groupDirections(dataset: Dataset, groupBy: GroupBy): Map<string, number> {
  const groups = wholeGroups(dataset);
  const containers = containerTree(groups, groupBy);
  const residents = new Map<string, Set<string>>();
  const total = new Map<string, Set<string>>();
  const add = (index: Map<string, Set<string>>, group: string, person: string) =>
    index.set(group, (index.get(group) ?? new Set()).add(person));
  for (const [person, home] of everyHome(dataset, groups, groupBy, containers)) {
    add(residents, home, person);
    for (const id of pathToTop(home, containers)) add(total, id, person);
  }

  const directions = new Map<string, number>();
  const divide = (parent: string | null, from: number, width: number) => {
    const ids = [...containers].filter(([, p]) => p === parent).map(([id]) => id);
    const slots: Slot[] = ids.map((id) => ({ id, size: 1 + (total.get(id)?.size ?? 0) }));
    slots.sort((a, b) => (a.id < b.id ? -1 : 1));
    const relations = relationsAmong(groups, containers, ids);
    const cost = distanceCost(relations, parent === null);
    let order = relations.size > 0 ? arrange(slots, cost) : slots;
    if (parent !== null && (residents.has(parent) || slots.length === 0)) {
      order = insertOwn(order, { id: parent, size: 1 + (residents.get(parent)?.size ?? 0) }, cost);
    }
    const all = order.reduce((sum, s) => sum + s.size, 0);
    let at = from;
    for (const slot of order) {
      const share = (width * slot.size) / all;
      if (slot.id === parent) directions.set(slot.id, at + share / 2);
      else divide(slot.id, at, share);
      at += share;
    }
    if (parent !== null && !directions.has(parent)) directions.set(parent, from + width / 2);
  };
  divide(null, -Math.PI, 2 * Math.PI);
  return directions;
}

export function groupHeadings3d(dataset: Dataset, groupBy: GroupBy, pulls: Pulls): Map<string, Heading> {
  const groups = wholeGroups(dataset);
  const containers = containerTree(groups, groupBy);
  const residents = new Map<string, Set<string>>();
  const total = new Map<string, Set<string>>();
  const add = (index: Map<string, Set<string>>, group: string, person: string) =>
    index.set(group, (index.get(group) ?? new Set()).add(person));
  for (const [person, home] of everyHome(dataset, groups, groupBy, containers)) {
    add(residents, home, person);
    for (const id of pathToTop(home, containers)) add(total, id, person);
  }

  const top = [...containers].filter(([, parent]) => parent === null).map(([id]) => id).sort();
  const sizes = new Map([...containers.keys()].map((id) => [id, 1 + (total.get(id)?.size ?? 0)]));
  const topTotal = top.reduce((sum, id) => sum + sizes.get(id)!, 0);
  const headings = new Map<string, Heading>();
  if (top.length === 0) return headings;

  const topRelations = relationsAmong(groups, containers, top);
  const topWeights = groupWeights(top, top.map((id) => total.get(id) ?? new Set()), topRelations, pulls);
  const topPoints = assignSphere(top.length, fibonacciSphere(top.length), topWeights);
  const topAreas = new Map(top.map((id) => [id, sizes.get(id)! / topTotal]));
  top.forEach((id, index) => {
    const heading = topPoints[index]!;
    headings.set(id, heading);
    placeChildren(id, topAreas.get(id)!, capAngle(topAreas.get(id)!, top.length), heading);
  });

  function placeChildren(parent: string, area: number, cap: number, heading: Heading) {
    const children = [...containers].filter(([, candidate]) => candidate === parent).map(([id]) => id).sort();
    if (children.length === 0) return;
    const own = residents.get(parent) ?? new Set<string>();
    const members = children.map((id) => total.get(id) ?? new Set<string>());
    const ids = [parent, ...children];
    const relations = relationsAmong(groups, containers, ids);
    const weights = groupWeights(children, members, relations, pulls);
    const fixedLinks = children.map((id, index) => ({
      item: index,
      heading,
      weight: personBond(own, total.get(id) ?? new Set(), pulls) + relationWeight(relations, parent, id),
    }));
    const points = spiral(heading, cap, children.length);
    const assigned = assignSphere(children.length, points, weights, fixedLinks);
    const ownSize = own.size > 0 ? 1 + own.size : 0;
    const childTotal = children.reduce((sum, id) => sum + sizes.get(id)!, 0);
    const denominator = ownSize + childTotal;
    children.forEach((id, index) => {
      const fraction = area * (sizes.get(id)! / denominator);
      const childHeading = assigned[index]!;
      headings.set(id, childHeading);
      const childCap = Math.max(
        0.02,
        Math.min(
          capAngle(fraction, children.length + Number(ownSize > 0)),
          cap - angle(childHeading, heading),
        ),
      );
      placeChildren(id, fraction, childCap, childHeading);
    });
  }

  return headings;
}

function groupWeights(
  ids: string[],
  members: Set<string>[],
  relations: Map<string, "near" | "far">,
  pulls: Pulls,
): number[][] {
  return ids.map((id, index) =>
    ids.map((other, target) =>
      target <= index ? 0 : personBond(members[index]!, members[target]!, pulls) + relationWeight(relations, id, other),
    ),
  );
}

function personBond(a: Set<string>, b: Set<string>, pulls: Pulls): number {
  let sum = 0;
  for (const person of a) {
    for (const [other, weight] of pulls.bonds.get(person) ?? []) {
      if (b.has(other)) sum += weight;
    }
  }
  return sum;
}

function relationWeight(relations: Map<string, "near" | "far">, a: string, b: string): number {
  const relation = relations.get([a, b].sort().join("|"));
  return relation === "near" ? NEAR_BOND : relation === "far" ? FAR_BOND : 0;
}

function assignSphere(
  count: number,
  points: Heading[],
  weights: number[][],
  fixed: { item: number; heading: Heading; weight: number }[] = [],
): Heading[] {
  let best = Array.from({ length: count }, (_, index) => index);
  const cost = (assignment: number[]) => {
    let sum = 0;
    for (let first = 0; first < count; first++) {
      for (let second = first + 1; second < count; second++) {
        sum += weights[first]![second]! * angle(points[assignment[first]!]!, points[assignment[second]!]!);
      }
    }
    for (const link of fixed) {
      sum += link.weight * angle(points[assignment[link.item]!]!, link.heading);
    }
    return sum;
  };
  let bestCost = cost(best);
  let tries = 0;
  for (let improved = true; improved && tries < 3000; ) {
    improved = false;
    for (let first = 0; first < count; first++) {
      for (let second = first + 1; second < count && tries < 3000; second++, tries++) {
        const next = [...best];
        [next[first], next[second]] = [next[second]!, next[first]!];
        const nextCost = cost(next);
        if (nextCost >= bestCost - 1e-9) continue;
        [best, bestCost, improved] = [next, nextCost, true];
      }
    }
  }
  return best.map((index) => points[index]!);
}

function capAngle(fraction: number, count: number): number {
  const angle = Math.acos(Math.max(-1, Math.min(1, 1 - 2 * fraction)));
  return count >= 2 ? Math.min(Math.PI / 2, angle) : angle;
}

function spiral(center: Heading, cap: number, count: number): Heading[] {
  const reference = Math.abs(center.y) < 0.9 ? { x: 0, y: 1, z: 0 } : { x: 1, y: 0, z: 0 };
  const tangent = normalize({
    x: reference.y * center.z - reference.z * center.y,
    y: reference.z * center.x - reference.x * center.z,
    z: reference.x * center.y - reference.y * center.x,
  });
  const bitangent = {
    x: center.y * tangent.z - center.z * tangent.y,
    y: center.z * tangent.x - center.x * tangent.z,
    z: center.x * tangent.y - center.y * tangent.x,
  };
  const golden = Math.PI * (3 - Math.sqrt(5));
  return Array.from({ length: count }, (_, index) => {
    const polar = 0.8 * cap * Math.sqrt((index + 0.5) / count);
    const azimuth = index * golden;
    const sin = Math.sin(polar);
    return normalize({
      x: center.x * Math.cos(polar) + sin * (Math.cos(azimuth) * tangent.x + Math.sin(azimuth) * bitangent.x),
      y: center.y * Math.cos(polar) + sin * (Math.cos(azimuth) * tangent.y + Math.sin(azimuth) * bitangent.y),
      z: center.z * Math.cos(polar) + sin * (Math.cos(azimuth) * tangent.z + Math.sin(azimuth) * bitangent.z),
    });
  });
}

function angle(a: Heading, b: Heading): number {
  return Math.acos(Math.max(-1, Math.min(1, a.x * b.x + a.y * b.y + a.z * b.z)));
}

function normalize(point: Heading): Heading {
  const length = Math.hypot(point.x, point.y, point.z);
  return { x: point.x / length, y: point.y / length, z: point.z / length };
}

/** 各時点での所属先をすべて挙げる。移籍した人は、移籍前と移籍後の両方に数える。 */
function everyHome(dataset: Dataset, groups: GroupLike[], groupBy: GroupBy, containers: Containers) {
  const scale = createTimeScale(dataset.meta);
  const periods = dataset.groups.map((g) =>
    g.members
      .filter((m) => !m.believed_until)
      .map((member) => ({
        member,
        from: member.from ? (scale.start(member.from) ?? Infinity) : -Infinity,
        to: member.to ? (scale.end(member.to) ?? -Infinity) : Infinity,
      })),
  );
  return scale.points.flatMap(({ value }) => {
    const current = groups.map((g, i) => ({
      ...g,
      members: periods[i]!.filter((p) => p.from <= value && value <= p.to).map((p) => p.member),
    }));
    return [...assignHomes(current, groupBy, containers)];
  });
}

const MAX_TRIES = 20_000;

type Cost = (order: Slot[]) => number;

/** 同盟が近く、敵対が遠いほど小さくなる値。 */
function distanceCost(relations: Map<string, "near" | "far">, circular: boolean): Cost {
  const pairs = [...relations].map(([key, kind]) => ({ ids: key.split("|") as [string, string], kind }));
  return (order) => {
    const middle = new Map<string, number>();
    let all = 0;
    for (const { id, size } of order) {
      middle.set(id, all + size / 2);
      all += size;
    }
    return pairs.reduce((sum, { ids: [a, b], kind }) => {
      const gap = Math.abs(middle.get(a)! - middle.get(b)!);
      const distance = circular ? Math.min(gap, all - gap) : gap;
      return sum + (kind === "near" ? distance : -distance);
    }, 0);
  };
}

/** 良くなる限り、2つずつ入れ替える。グループが多いときは途中で打ち切る。 */
function arrange(slots: Slot[], cost: Cost): Slot[] {
  let best = slots;
  let bestCost = cost(best);
  let tries = 0;
  for (let improved = true; improved && tries < MAX_TRIES; ) {
    improved = false;
    for (let i = 0; i < slots.length; i++) {
      for (let j = i + 1; j < slots.length && tries < MAX_TRIES; j++, tries++) {
        const next = [...best];
        [next[i], next[j]] = [next[j]!, next[i]!];
        const nextCost = cost(next);
        if (nextCost >= bestCost - 1e-9) continue;
        [best, bestCost, improved] = [next, nextCost, true];
      }
    }
  }
  return best;
}

/** 直接の所属の枠を、同盟の間を割らない所へ入れる。同じ良さなら、ほかの上位グループとの境目から遠い中ほどを選ぶ。 */
function insertOwn(order: Slot[], own: Slot, cost: Cost): Slot[] {
  const offCenter = (at: number) => Math.abs(at - order.length / 2);
  return Array.from({ length: order.length + 1 }, (_, at) => ({ at, next: order.toSpliced(at, 0, own) }))
    .map((option) => ({ ...option, cost: cost(option.next) }))
    .reduce((best, option) => {
      const gain = best.cost - option.cost;
      return gain > 1e-9 || (gain > -1e-9 && offCenter(option.at) < offCenter(best.at)) ? option : best;
    }).next;
}
