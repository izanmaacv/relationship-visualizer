import type { Dataset, GroupBy } from "../schema/schema.ts";
import { createTimeScale } from "../time/timeScale.ts";
import { assignHomes, containerTree, pathToTop, relationsAmong, wholeGroups } from "./affiliation.ts";
import type { Containers, GroupLike } from "./affiliation.ts";

interface Slot {
  id: string;
  size: number;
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
