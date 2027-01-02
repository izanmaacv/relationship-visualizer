import { describe, expect, it } from "vitest";
import { arrowEnd } from "../src/app/style.ts";
import { assignHomes, containerTree, pathToTop, wholeGroups } from "../src/layout/affiliation.ts";
import { NODE_RADIUS, overlap } from "../src/layout/box.ts";
import { spatialCellsFor, type Block } from "../src/layout/boxes.ts";
import { groupDirections, groupHeadings3d } from "../src/layout/directions.ts";
import { egoLayout } from "../src/layout/ego.ts";
import { computeLayout, layoutModes, type LayoutRequest } from "../src/layout/engine.ts";
import { generationNumbers } from "../src/layout/generations.ts";
import { arcPoints, clearSpot, curvePoints, freeSpot } from "../src/layout/route.ts";
import type { LayoutResult, Point } from "../src/layout/types.ts";
import { mainCharactersOnly } from "../src/data/mainCharacters.ts";
import { relationTypesFor } from "../src/schema/relationTypes.ts";
import type { Dataset } from "../src/schema/schema.ts";
import { createTimeScale } from "../src/time/timeScale.ts";
import { buildExample, dissolvingGroupDataset } from "./helpers.ts";
import { linesThroughPeople, overlappingLines } from "./treeLines.ts";

const crowns = buildExample("twin-crowns");
const times = createTimeScale(crowns.meta).points.map((p) => p.value);

function layout(options: Partial<LayoutRequest> & { mode: string }, dataset: Dataset = crowns) {
  return computeLayout(dataset, {
    time: 1,
    spoilerGuard: true,
    lang: "ja",
    ...(options.mode === "tree" && options.treeScope === undefined ? { treeScope: "focus" } : {}),
    ...options,
  });
}
const at = (result: LayoutResult, id: string) => result.nodes.find((n) => n.id === id)!;

function mainFilterLayoutDatasets(): { withMinor: Dataset; withoutMinor: Dataset; groupId: string } {
  const withoutMinor = buildExample("ash-tower");
  const withMinor = structuredClone(withoutMinor);
  const mainId = withoutMinor.characters[0]!.id;
  const minor = { ...structuredClone(withMinor.characters[0]!), id: "minor", importance: "minor" as const };
  const template = structuredClone(withoutMinor.groups[0]!);
  const groupId = "filter_group";
  const group = (members: Dataset["groups"][number]["members"]): Dataset["groups"][number] => ({
    ...structuredClone(template),
    id: groupId,
    category: "nation",
    belongs_to: [],
    members,
    relations: [],
  });

  withMinor.characters.push(minor);
  withMinor.relations.push({ id: "minor_friend", type: "friend", source: minor.id, target: mainId });
  withMinor.groups = [group([{ id: mainId }, { id: minor.id }])];
  withoutMinor.groups = [group([{ id: mainId }])];
  return { withMinor, withoutMinor, groupId };
}

function setLineage(dataset: Dataset, lineage: string[]) {
  dataset.meta.layout = {
    ...dataset.meta.layout,
    network: { ...dataset.meta.layout?.network, lineage },
  };
}

it("recomputes faction counts and network positions from main characters only", () => {
  const { withMinor, withoutMinor, groupId } = mainFilterLayoutDatasets();
  const dataset = mainCharactersOnly(withMinor);
  const time = createTimeScale(dataset.meta).points.at(-1)!.value;
  const factionRequest: LayoutRequest = {
    mode: "faction",
    time,
    spoilerGuard: true,
    lang: "ja",
    groupBy: "nation",
  };
  const region = (data: Dataset) =>
    computeLayout(data, factionRequest).layout.regions.find((item) => item.groupId === groupId)!;
  const filteredRegion = region(dataset);
  const baselineRegion = region(withoutMinor);
  const unfilteredRegion = region(withMinor);

  expect(filteredRegion.count).toBe(baselineRegion.count);
  expect(filteredRegion.count).toBe(1);
  expect(unfilteredRegion.count).toBe(2);

  const networkRequest: LayoutRequest = { mode: "network", time, spoilerGuard: true, lang: "ja", directionBy: "none" };
  const positions = (data: Dataset) =>
    computeLayout(data, networkRequest).layout.nodes
      .map(({ id, x, y, z }) => ({ id, x, y, z }))
      .sort((a, b) => a.id.localeCompare(b.id));
  expect(positions(dataset)).toEqual(positions(withoutMinor));
});

it("updates faction counts when a character becomes minor at a later time", () => {
  const data = buildExample("ash-tower");
  const kai = data.characters.find((character) => character.id === "kai")!;
  kai.states.push({ from: "vol3", importance: "minor" });
  const template = structuredClone(data.groups[0]!);
  data.groups = [
    {
      ...template,
      id: "timed_members",
      category: "nation",
      appear_at: "vol1",
      states: [{ from: "vol1", name: { ja: "領域", en: "Region" }, status: "active" }],
      belongs_to: [],
      members: [{ id: "kai" }, { id: "rena" }],
      relations: [],
    },
  ];
  const dataset = mainCharactersOnly(data);
  const scale = createTimeScale(data.meta);
  const time = (id: string) => scale.points.find((point) => point.id === id)!.value;
  const request: LayoutRequest = {
    mode: "faction",
    time: time("vol1"),
    spoilerGuard: true,
    lang: "ja",
    groupBy: "nation",
    characters: "main",
  };
  const regionCount = (at: number, characters: "all" | "main") =>
    computeLayout(dataset, { ...request, time: at, characters }).layout.regions.find(
      (region) => region.groupId === "timed_members",
    )!.count;

  expect(regionCount(time("vol1"), "main")).toBe(2);
  expect(regionCount(time("vol3"), "main")).toBe(1);
  expect(regionCount(time("vol3"), "all")).toBe(2);
});

function groupingDataset(): Dataset {
  const data = structuredClone(crowns);
  data.characters = Array.from({ length: 16 }, (_, index) => {
    const person = structuredClone(crowns.characters[index % crowns.characters.length]!);
    person.id = `p${index}`;
    person.appear_at = "vol1";
    person.states = [{ from: "vol1", name: { ja: `人物${index}`, en: `Person ${index}` }, status: "alive" }];
    return person;
  });
  const group = (index: number) => ({
    ...structuredClone(crowns.groups[0]!),
    id: `group_${String.fromCharCode(97 + index)}`,
    category: "nation" as const,
    appear_at: "vol1",
    belongs_to: [],
    members: [0, 1].map((person) => ({ id: `p${index * 2 + person}` })),
    relations: [],
  });
  data.groups = Array.from({ length: 8 }, (_, index) => group(index));
  data.relations = [];
  data.meta.layout = {
    network: { arrangement: "boxes", direction_by: "nation", axis: [], center_pull: 0, same_group_pull: 0 },
  };
  return data;
}

function factionMemberDataset(): Dataset {
  const data = groupingDataset();
  const template = structuredClone(data.groups[0]!);
  const group = (
    id: string,
    category: "nation" | "house",
    members: string[],
    parent?: string,
  ): Dataset["groups"][number] => ({
    ...structuredClone(template),
    id,
    category,
    belongs_to: parent ? [{ id: parent }] : [],
    members: members.map((person) => ({ id: person })),
    relations: [],
  });
  data.characters = data.characters.slice(0, 7);
  data.groups = [
    group("group_a", "nation", ["p0"]),
    group("house_a", "house", ["p1"], "group_a"),
    group("group_b", "nation", ["p2", "p3"]),
    group("group_c", "nation", ["p4", "p5"]),
  ];
  return data;
}

function derivedGroupsDataset(): Dataset {
  const data = factionMemberDataset();
  data.meta.custom_relation_types = [
    {
      id: "x_rival",
      label: { ja: "競争相手", en: "Rival" },
      category: "hostile",
      directed: false,
      style: { color: "#991b1b", line: "solid" },
      strength: 1,
    },
  ];
  data.relations = [
    { id: "hostile_a", type: "hostile", source: "p0", target: "p2" },
    { id: "hostile_b", type: "hostile", source: "p0", target: "p3" },
    { id: "spouse", type: "spouse", source: "p0", target: "p2" },
    { id: "friend", type: "friend", source: "p0", target: "p3" },
    { id: "custom_hostile", type: "x_rival", source: "p1", target: "p2" },
    { id: "ancestor", type: "friend", source: "p0", target: "p1" },
  ];
  return data;
}

function reparentingDataset(): Dataset {
  const data = groupingDataset();
  data.characters = data.characters.slice(0, 10);
  const group = (
    id: string,
    category: "nation" | "house",
    members: string[],
    belongs_to: Dataset["groups"][number]["belongs_to"] = [],
  ): Dataset["groups"][number] => ({
    ...structuredClone(data.groups[0]!),
    id,
    category,
    members: members.map((person) => ({ id: person })),
    belongs_to,
    relations: [],
  });
  data.groups = [
    group("parent_a", "nation", []),
    group("parent_b", "nation", ["p0", "p1"]),
    group("parent_c", "nation", []),
    group("parent_d", "nation", []),
    group("parent_e", "nation", []),
    group("changing_a", "house", ["p2", "p3"], [
      { id: "parent_a", from: "vol1", to: "vol2" },
      { id: "parent_b", from: "vol3" },
    ]),
    group("changing_b", "house", ["p4", "p5"], [
      { id: "parent_c", from: "vol1", to: "vol2" },
      { id: "parent_b", from: "vol3" },
    ]),
    group("changing_c", "house", ["p6", "p7"], [
      { id: "parent_d", from: "vol1", to: "vol2" },
      { id: "parent_b", from: "vol3" },
    ]),
    group("changing_d", "house", ["p8", "p9"], [
      { id: "parent_e", from: "vol1", to: "vol2" },
      { id: "parent_b", from: "vol3" },
    ]),
  ];
  return data;
}

function asymmetricNestedDataset(): Dataset {
  const data = groupingDataset();
  const group = (
    id: string,
    category: "nation" | "house" | "organization",
    parent: string | undefined,
    people: string[],
  ): Dataset["groups"][number] => ({
    ...structuredClone(data.groups[0]!),
    id,
    category,
    members: people.map((person) => ({ id: person })),
    belongs_to: parent ? [{ id: parent }] : [],
    relations: [],
  });
  data.groups = [
    group("root_a", "nation", undefined, ["p0", "p1"]),
    group("root_b", "nation", undefined, ["p2", "p3"]),
    group("root_c", "nation", undefined, ["p4", "p5"]),
    group("root_d", "nation", undefined, ["p6", "p7"]),
    group("branch", "house", "root_a", ["p8", "p9"]),
    group("side_a", "house", "root_a", ["p10"]),
    group("side_b", "house", "root_a", ["p11"]),
    group("side_c", "house", "root_a", ["p12"]),
    group("leaf_a", "organization", "branch", ["p13"]),
    group("leaf_b", "organization", "branch", ["p14"]),
    group("leaf_c", "organization", "branch", ["p15"]),
    group("deep", "organization", "leaf_a", []),
  ];
  return data;
}

function changingNameDataset(): Dataset {
  const data = groupingDataset();
  data.characters = data.characters.slice(0, 5);
  data.characters[1]!.states = [
    { from: "vol1", name: { ja: "短名", en: "Short" }, status: "alive" },
    { from: "vol2", name: { ja: "長名".repeat(200), en: "Long".repeat(200) }, status: "alive" },
  ];
  const group = (
    id: string,
    category: "nation" | "house",
    members: string[],
    parent?: string,
  ): Dataset["groups"][number] => ({
    ...structuredClone(data.groups[0]!),
    id,
    category,
    members: members.map((person) => ({ id: person })),
    belongs_to: parent ? [{ id: parent }] : [],
    relations: [],
  });
  data.groups = [
    group("parent_a", "nation", ["p0"]),
    group("parent_b", "nation", ["p4"]),
    group("alpha", "house", ["p1"], "parent_a"),
    group("beta", "house", ["p2"], "parent_a"),
    group("gamma", "house", ["p3"], "parent_a"),
  ];
  return data;
}

function overlapping({ nodes }: LayoutResult): string[] {
  return nodes.flatMap((a, i) =>
    nodes.slice(i + 1).flatMap((b) => (overlap(a, b) ? [`${a.key}×${b.key}`] : [])),
  );
}

describe.each(layoutModes.map((m) => m.id))("%s: 共通の約束", (mode) => {
  it.each(["ja", "en"])("どの時点でも、人物の丸と名前が重ならない（%s）", (lang) => {
    for (const time of times) {
      for (const spoilerGuard of [true, false]) {
        expect(overlapping(layout({ mode, time, spoilerGuard, lang, generations: "all" }).layout)).toEqual([]);
      }
    }
  });

  it("どの時点から来ても、同じ時点は同じ配置になる", () => {
    const first = layout({ mode, time: 3 }).layout;
    layout({ mode, time: 6 });
    expect(layout({ mode, time: 3 }).layout).toEqual(first);
    expect(layout({ mode, time: 3 }, structuredClone(crowns)).layout).toEqual(first);
  });

  it("まだ見えない人物・関係・グループを結果に含めない", () => {
    const { layout: result } = layout({ mode, time: 1 });
    const text = JSON.stringify(result);
    for (const hidden of ["emil", "sigrid", "bjorn", "masked", "night_owls", "leopold_party"]) {
      expect(text).not.toContain(hidden);
    }
    const secret = layout({ mode, time: 4, focus: "lukas", generations: "all" }).layout;
    expect(secret.edges.some((e) => e.kind === "biological" && e.source === "lukas")).toBe(false);
  });
});

describe("相関図", () => {
  it("関係の強い人ほど近い", () => {
    const { layout: result, snapshot } = layout({ mode: "network", time: 4 });
    const distance = (a: string, b: string) =>
      Math.hypot(at(result, a).x - at(result, b).x, at(result, a).y - at(result, b).y);
    const mean = (values: number[]) => values.reduce((a, b) => a + b, 0) / values.length;
    const married = snapshot.relations.filter((r) => r.type === "spouse");
    const everyone = result.nodes.flatMap((a, i) => result.nodes.slice(i + 1).map((b) => distance(a.id, b.id)));
    expect(mean(married.map((r) => distance(r.source, r.target)))).toBeLessThan(mean(everyone) * 0.6);
  });

  it("同じ2人の間の線は重ならない", () => {
    const { edges } = layout({ mode: "network", time: 5 }).layout;
    const pair = edges.filter((e) => [e.source, e.target].sort().join() === "leopold,lukas");
    expect(pair.length).toBeGreaterThan(1);
    const bends = pair.map((e) => (e.source < e.target ? e.curve : -e.curve));
    expect(new Set(bends).size).toBe(pair.length);
  });

  it("時点を1つ動かしても、移動は小さい", () => {
    const [before, after] = [3, 4].map(
      (time) => layout({ mode: "network", time, arrangement: "radial" }).layout,
    );
    const moved = before!.nodes
      .filter((n) => at(after!, n.id))
      .map((n) => Math.hypot(n.x - at(after!, n.id).x, n.y - at(after!, n.id).y));
    const width = Math.max(...before!.nodes.map((n) => n.x)) - Math.min(...before!.nodes.map((n) => n.x));
    expect(moved.reduce((a, b) => a + b, 0) / moved.length).toBeLessThan(width * 0.1);
  });
});

describe("相関図: 円形", () => {
  const network = (time: number, options: Partial<LayoutRequest> = {}) =>
    layout({ mode: "network", time, arrangement: "radial", ...options }).layout;
  const mean = (values: number[]) => values.reduce((a, b) => a + b, 0) / values.length;
  const centerOf = (result: LayoutResult, ids: string[]) => ({
    x: mean(ids.map((id) => at(result, id).x)),
    y: mean(ids.map((id) => at(result, id).y)),
  });
  const turn = (a: number, b: number) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));

  it("軸の人物を中央に置く。指定がなければ関係の最も多い人にする", () => {
    for (const time of times) {
      const result = network(time);
      expect(result.axis).toEqual(["lukas", "theodor"]);
      const far = Math.max(...result.nodes.map((n) => Math.hypot(n.x, n.y)));
      for (const id of result.axis!) expect(Math.hypot(at(result, id).x, at(result, id).y)).toBeLessThan(far * 0.3);
    }
    const unset = structuredClone(crowns);
    delete unset.meta.layout;
    expect(layout({ mode: "network", time: 1 }, unset).layout.axis).toHaveLength(1);
  });

  it("同じ所属の人は、グループの方向に集まる", () => {
    const directions = groupDirections(crowns, "nation");
    const members = {
      house_garm: ["ragnar", "sigrid"],
      house_elster: ["otto", "viktor", "johanna"],
      house_rhoden: ["helga", "aldric", "leopold", "felix"],
    };
    for (const [group, ids] of Object.entries(members)) {
      const { x, y } = centerOf(network(5), ids);
      expect(turn(Math.atan2(y, x), directions.get(group)!), group).toBeLessThan(Math.PI / 4);
    }
  });

  it("寝返った人は、新しい所属の方向へ移る", () => {
    const garm = groupDirections(crowns, "nation").get("garm_empire")!;
    const offset = (time: number) => {
      const { x, y } = at(network(time), "konrad");
      return turn(Math.atan2(y, x), garm);
    };
    expect(offset(3)).toBeGreaterThan(Math.PI / 2);
    expect(offset(5)).toBeLessThan(Math.PI / 4);
  });

  it("移籍する前の所属にも、下位グループと別の方向を割り当てる", () => {
    const directions = groupDirections(crowns, "nation");
    const own = directions.get("rhoden")!;
    for (const id of ["house_rhoden", "house_elster", "crown_party", "leopold_party"]) {
      expect(turn(own, directions.get(id)!), id).toBeGreaterThan(Math.PI / 12);
    }
  });

  it("上位グループの直接の枠は、同盟する下位グループの間に入らない", () => {
    const directions = groupDirections(crowns, "nation");
    const between = (id: string) =>
      [directions.get("house_rhoden")!, directions.get("house_elster")!].map((d) => Math.sign(d - directions.get(id)!));
    for (const id of ["rhoden", "crown_party", "leopold_party"]) expect(Math.abs(between(id)[0]! + between(id)[1]!), id).toBe(2);
  });

  it("グループが多くても、方向の計算が終わる", () => {
    const data = structuredClone(crowns);
    data.groups = Array.from({ length: 1000 }, (_, i) => ({
      ...structuredClone(crowns.groups[0]!),
      id: `n${i}`,
      category: "nation" as const,
      belongs_to: [],
      members: [],
      relations: i === 1 ? [{ type: "ally" as const, target: "n900" }] : [],
    }));
    const began = performance.now();
    expect(groupDirections(data, "nation").size).toBe(1000);
    expect(performance.now() - began).toBeLessThan(3000);
  });

  it("同盟は敵対より近い方向になる", () => {
    const data = structuredClone(crowns);
    const group = (id: string, relations: Dataset["groups"][number]["relations"] = []) => ({
      ...structuredClone(data.groups[0]!),
      id,
      category: "nation" as const,
      belongs_to: [],
      members: [],
      relations,
    });
    data.groups = [
      group("a", [{ type: "hostile", target: "b" }, { type: "ally", target: "c" }]),
      group("b"),
      group("c"),
      group("d"),
    ];
    const directions = groupDirections(data, "nation");
    const gap = (a: string, b: string) => turn(directions.get(a)!, directions.get(b)!);
    expect(gap("a", "b")).toBeCloseTo(Math.PI);
    expect(gap("a", "c")).toBeCloseTo(Math.PI / 2);
  });

  it.each(["nation", "house", "faction", "organization"] as const)(
    "グループ名は人物とも互いとも重ならない（%s）",
    (directionBy) => {
      for (const time of times) {
        const { nodes, directions } = network(time, { directionBy });
        directions!.forEach((title, i) => {
          for (const other of [...nodes, ...directions!.slice(i + 1)]) expect(overlap(title, other)).toBeUndefined();
        });
      }
    },
  );

  it("「なし」にすると、偏りをかけない", () => {
    const result = network(5, { directionBy: "none" });
    expect(result.axis).toEqual([]);
    expect(result.directions).toEqual([]);
  });
});

describe("相関図: 四角い枠", () => {
  const boxes = (time: number, options: Partial<LayoutRequest> = {}) =>
    layout({ mode: "network", time, arrangement: "boxes", ...options }).layout;
  type Frame = NonNullable<LayoutResult["frames"]>[number];
  const frame = (result: LayoutResult, id: string) => result.frames!.find((f) => f.groupId === id)!;
  const inside = (outer: Frame, x: number, y: number, halfWidth: number, top: number, bottom: number) =>
    x - halfWidth >= outer.x - outer.halfWidth &&
    x + halfWidth <= outer.x + outer.halfWidth &&
    y - top >= outer.y - outer.halfHeight &&
    y + bottom <= outer.y + outer.halfHeight;
  const holds = (outer: Frame, f: Frame) => inside(outer, f.x, f.y, f.halfWidth, f.halfHeight, f.halfHeight);

  it.each(["nation", "house", "faction", "organization"] as const)(
    "枠は入れ子か、離れているかのどちらかで、途中で重ならない（%s）",
    (directionBy) => {
      for (const time of times) {
        const { frames } = boxes(time, { directionBy });
        frames!.forEach((a, i) => {
          for (const b of frames!.slice(i + 1)) {
            const apart =
              Math.abs(a.x - b.x) >= a.halfWidth + b.halfWidth || Math.abs(a.y - b.y) >= a.halfHeight + b.halfHeight;
            expect(apart || holds(a, b) || holds(b, a), `${a.groupId}×${b.groupId}`).toBe(true);
          }
        });
      }
    },
  );

  it("人物を所属する枠に入れ、寝返った人は新しい枠へ移す", () => {
    const within = (time: number, group: string, person: string) => {
      const result = boxes(time);
      const { x, y, box } = at(result, person);
      return inside(frame(result, group), x, y, box.halfWidth, box.top, box.bottom);
    };
    expect(within(3, "rhoden", "konrad")).toBe(true);
    expect(within(3, "garm_empire", "konrad")).toBe(false);
    expect(within(5, "garm_empire", "konrad")).toBe(true);
    expect(within(5, "house_rhoden", "leopold")).toBe(true);
    expect(holds(frame(boxes(5), "rhoden"), frame(boxes(5), "house_rhoden"))).toBe(true);
  });

  it("時点を動かしても、枠同士の上下左右の並びが変わらない", () => {
    const side = (result: LayoutResult, a: string, b: string) => {
      const [f, g] = [frame(result, a), frame(result, b)];
      return Math.abs(f.y - g.y) >= f.halfHeight + g.halfHeight ? Math.sign(f.y - g.y) : 2 * Math.sign(f.x - g.x);
    };
    const pairs = [["rhoden", "garm_empire"], ["rhoden", "myrte"], ["house_rhoden", "house_elster"], ["house_rhoden", "crown_party"]];
    for (const [a, b] of pairs) {
      expect(new Set(times.map((time) => side(boxes(time), a!, b!))).size, `${a}×${b}`).toBe(1);
    }
  });

  it("新しい陣営が登場しても、前からある枠は同じ段に残る", () => {
    const tower = buildExample("ash-tower");
    const side = (time: number) => {
      const result = layout({ mode: "network", time }, tower).layout;
      const royalist = frame(result, "royalist");
      const ira = at(result, "ira");
      return Math.abs(ira.y - royalist.y) < royalist.halfHeight ? "同じ段" : Math.sign(ira.y - royalist.y);
    };
    expect(new Set([1, 2, 3, 4, 5].map(side)).size).toBe(1);
  });

  it("same_group_pull と center_pull が席に効く", () => {
    const ids = crowns.characters.filter((c) => c.appear_at === "vol1").map((c) => c.id).sort().slice(0, 12);
    const [first, last] = [ids[0]!, ids.at(-1)!];
    const group = (id: string, category: "nation" | "organization", members: string[]) => ({
      ...structuredClone(crowns.groups[0]!),
      id,
      category,
      appear_at: "vol1",
      belongs_to: [],
      relations: [],
      members: members.map((m) => ({ id: m })),
    });
    const tuned = (network: object) => {
      const data = structuredClone(crowns);
      data.meta.layout = { network: { axis: [], ...network } };
      data.characters = data.characters.filter((c) => ids.includes(c.id));
      data.groups = [group("land", "nation", ids), group("club", "organization", [first, last])];
      data.relations = [{ id: "r", type: "friend", source: ids[0]!, target: ids[1]! }];
      return layout({ mode: "network", time: 1 }, data).layout;
    };
    const gap = (result: LayoutResult) =>
      Math.hypot(at(result, first).x - at(result, last).x, at(result, first).y - at(result, last).y);
    expect(gap(tuned({ same_group_pull: 10 }))).toBeLessThan(gap(tuned({ same_group_pull: 0 })));
    const fromCenter = (result: LayoutResult) =>
      [ids[0]!, ids[1]!].reduce((sum, id) => sum + Math.hypot(at(result, id).x, at(result, id).y), 0);
    expect(fromCenter(tuned({ center_pull: 10, same_group_pull: 0 }))).toBeLessThan(
      fromCenter(tuned({ center_pull: 0, same_group_pull: 0 })),
    );
  });

  it("線を曲げて、ほかの人物を通る線を減らす", () => {
    const { nodes, edges } = boxes(5);
    const byKey = new Map(nodes.map((n) => [n.key, n]));
    const crossing = (bend: (e: (typeof edges)[number]) => number) =>
      edges.filter((e) => {
        const [a, b] = [byKey.get(e.source)!, byKey.get(e.target)!];
        return curvePoints(a, b, bend(e)).some((p) =>
          nodes.some((n) => n !== a && n !== b && Math.hypot(n.x - p.x, n.y - p.y) < NODE_RADIUS),
        );
      }).length;
    expect(crossing(() => 0)).toBeGreaterThan(3);
    expect(crossing((e) => e.curve)).toBeLessThanOrEqual(1);
  });
});

describe("相関図: 世代順", () => {
  const generations = (time: number, dataset: Dataset = crowns) =>
    layout({ mode: "network", time, arrangement: "generations" }, dataset);
  const inside = (f: NonNullable<LayoutResult["frames"]>[number], n: LayoutResult["nodes"][number]) =>
    n.x - n.box.halfWidth >= f.x - f.halfWidth &&
    n.x + n.box.halfWidth <= f.x + f.halfWidth &&
    n.y - n.box.top >= f.y - f.halfHeight &&
    n.y + n.box.bottom <= f.y + f.halfHeight;
  const holds = (
    outer: NonNullable<LayoutResult["frames"]>[number],
    inner: NonNullable<LayoutResult["frames"]>[number],
  ) =>
    inner.x - inner.halfWidth >= outer.x - outer.halfWidth &&
    inner.x + inner.halfWidth <= outer.x + outer.halfWidth &&
    inner.y - inner.halfHeight >= outer.y - outer.halfHeight &&
    inner.y + inner.halfHeight <= outer.y + outer.halfHeight;

  it("親子を上下に置き、夫婦を同じ段に置いて家系図の線を引く", () => {
    for (const time of times) {
      const { snapshot, layout: result } = generations(time);
      const nodes = new Map(result.nodes.map((node) => [node.id, node]));
      for (const edge of result.edges.filter((e) => e.type === "child_of")) {
        expect(edge.path, edge.key).toBeDefined();
        expect(nodes.get(edge.target)!.y, edge.key).toBeLessThan(nodes.get(edge.source)!.y);
      }
      for (const relation of snapshot.relations.filter((r) => r.type === "spouse")) {
        if (!nodes.has(relation.source) || !nodes.has(relation.target)) continue;
        expect(nodes.get(relation.source)!.y, relation.id).toBe(nodes.get(relation.target)!.y);
      }
      expect(overlapping(result)).toEqual([]);
    }
  });

  it("人物をホームの枠に入れ、入れ子の枠を含める", () => {
    for (const time of times) {
      const { snapshot, layout: result } = generations(time);
      const homes = assignHomes(snapshot.groups, "nation", containerTree(snapshot.groups, "nation"));
      for (const [person, home] of homes) {
        const node = result.nodes.find((candidate) => candidate.id === person)!;
        const f = result.frames?.find((candidate) => candidate.groupId === home);
        expect(f, `${person} → ${home}`).toBeDefined();
        expect(inside(f!, node), `${person} → ${home}`).toBe(true);
      }
      for (const group of snapshot.groups) {
        const inner = result.frames?.find((candidate) => candidate.groupId === group.id);
        if (!inner) continue;
        for (const parent of group.parents) {
          const outer = result.frames?.find((candidate) => candidate.groupId === parent);
          if (outer) expect(holds(outer, inner), `${parent} contains ${group.id}`).toBe(true);
        }
      }
    }
  });

  it("所属期間が終わった人を最後のホームの枠に残す", () => {
    const data = structuredClone(crowns);
    data.groups.find((group) => group.id === "garm_empire")!.members.find((member) => member.id === "konrad")!.to =
      "vol5";
    const { snapshot, layout: result } = generations(times.at(-1)!, data);
    const current = assignHomes(snapshot.groups, "nation", containerTree(snapshot.groups, "nation"));
    const node = at(result, "konrad");
    const home = result.frames!.find((f) => f.groupId === "garm_empire")!;
    expect(current.has("konrad")).toBe(false);
    expect(inside(home, node)).toBe(true);
  });

  it("まだ公開されていない所属を枠に反映しない", () => {
    const { layout: result } = layout({
      mode: "network",
      time: 3,
      directionBy: "faction",
      arrangement: "generations",
    });
    const frame = result.frames?.find((candidate) => candidate.groupId === "night_owls");
    for (const id of ["otto", "nils"]) {
      expect(frame && inside(frame, at(result, id))).toBe(false);
    }
  });

  it("選択した陣営と別カテゴリの後発所属にホームを奪われない", () => {
    const data = structuredClone(crowns);
    const group = (id: string, category: "nation" | "organization", to: string) => ({
      ...structuredClone(crowns.groups[0]!),
      id,
      category,
      appear_at: "vol1",
      belongs_to: [],
      relations: [],
      members: [{ id: "sigrid", to }],
    });
    data.characters = data.characters.filter((person) => ["ragnar", "sigrid", "otto"].includes(person.id));
    data.groups = [group("former_nation", "nation", "vol2"), group("later_org", "organization", "vol4")];
    data.relations = [{ id: "parent", type: "child_of", source: "sigrid", target: "ragnar" }];

    const { layout: result } = layout({
      mode: "network",
      time: 6,
      directionBy: "nation",
      arrangement: "generations",
    }, data);
    const nation = result.frames!.find((frame) => frame.groupId === "former_nation")!;
    expect(inside(nation, at(result, "sigrid"))).toBe(true);
  });

  it("段の異なる兄弟線をそれぞれ自分の段の上で束ねる", () => {
    const data = structuredClone(crowns);
    data.characters = data.characters.filter((person) => ["ragnar", "otto", "sigrid", "aldric", "felix", "helga"].includes(person.id));
    data.groups = [];
    data.relations = [
      { id: "sigrid-parent", type: "child_of", source: "sigrid", target: "ragnar" },
      { id: "aldric-parent", type: "child_of", source: "aldric", target: "otto" },
      { id: "felix-parent", type: "child_of", source: "felix", target: "sigrid" },
      { id: "helga-parent", type: "child_of", source: "helga", target: "aldric" },
      { id: "siblings-first-row", type: "sibling", source: "sigrid", target: "aldric" },
      { id: "siblings-second-row", type: "sibling", source: "felix", target: "helga" },
    ];
    const { layout: result } = generations(6, data);
    const nodes = new Map(result.nodes.map((node) => [node.id, node]));
    const siblings = result.edges.filter((edge) => edge.type === "sibling");
    expect(siblings).toHaveLength(2);
    expect(new Set(siblings.map((edge) => nodes.get(edge.source)!.y)).size).toBe(2);

    for (const edge of siblings) {
      const row = nodes.get(edge.source)!.y;
      const previousRow = Math.max(...result.nodes.map((node) => node.y).filter((y) => y < row));
      const horizontal = edge.path!.find(
        (point, index) => index > 0 && point.x !== edge.path![index - 1]!.x && point.y === edge.path![index - 1]!.y,
      )!;
      expect(horizontal.y).toBeGreaterThan(previousRow);
      expect(horizontal.y).toBeLessThan(row);
    }
  });

  const siblingTree = (people: [string, string][], pairs: [string, string][]) => {
    const data = structuredClone(crowns);
    data.characters = people.map(([id, label]) => ({
      id,
      appear_at: "vol1",
      states: [{ from: "vol1", name: { ja: label, en: label }, status: "alive" as const }],
    }));
    data.groups = [];
    data.relations = pairs.map(([source, target], index) => ({
      id: `sibling-${index}`,
      type: "sibling" as const,
      kind: "blood",
      source,
      target,
    }));
    return layout({ mode: "tree", treeScope: "all", time: 1, characters: "all" }, data).layout;
  };
  const siblingBus = (edge: LayoutResult["edges"][number]) => {
    const path = edge.path!;
    const index = path.findIndex(
      (point, at) => at > 0 && point.x !== path[at - 1]!.x && point.y === path[at - 1]!.y,
    );
    return { y: path[index]!.y, from: path[index - 1]!.x, to: path[index]!.x };
  };

  it("同じ段でも無関係な兄弟組は別の横線に分ける", () => {
    const result = siblingTree(
      [
        ["a", "A"],
        ["b", "C"],
        ["c", "B"],
        ["d", "D"],
      ],
      [
        ["a", "c"],
        ["b", "d"],
      ],
    );
    const siblings = result.edges.filter((edge) => edge.type === "sibling");
    expect([...result.nodes].sort((a, b) => a.x - b.x).map((node) => node.id)).toEqual(["a", "b", "c", "d"]);
    expect(siblings).toHaveLength(2);
    const buses = siblings.map(siblingBus);
    expect(Math.max(...buses.map(({ from, to }) => Math.min(from, to)))).toBeLessThan(
      Math.min(...buses.map(({ from, to }) => Math.max(from, to))),
    );
    expect(new Set(buses.map(({ y }) => y)).size).toBe(2);
  });

  it("人物を共有する兄弟組は同じ横線を使う", () => {
    const result = siblingTree(
      [
        ["a", "A"],
        ["b", "B"],
        ["c", "C"],
      ],
      [
        ["a", "b"],
        ["b", "c"],
      ],
    );
    const siblings = result.edges.filter((edge) => edge.type === "sibling");
    expect(siblings).toHaveLength(2);
    expect(new Set(siblings.map((edge) => siblingBus(edge).y)).size).toBe(1);
  });

  it("同じ段の左右順を時点間で保つ", () => {
    const rows = generationNumbers(crowns);
    const results = times.map((time) => generations(time).layout);
    const pair = ["aldric", "helga"] as const;
    expect(rows.get(pair[0])).toBe(rows.get(pair[1]));
    const sides = results.map((result) => Math.sign(at(result, pair[0]).x - at(result, pair[1]).x));
    expect(sides.every((side) => side !== 0)).toBe(true);
    expect(new Set(sides).size).toBe(1);
  });

  it("夫婦のパスを、時点をまたいで夫婦の丸につなぐ", () => {
    const synthetic = structuredClone(crowns);
    synthetic.characters = synthetic.characters.filter((person) => ["ragnar", "sigrid", "otto"].includes(person.id));
    synthetic.groups = [];
    synthetic.relations = [
      { id: "lineage", type: "child_of", kind: "biological", source: "sigrid", target: "ragnar" },
      { id: "marriage", type: "spouse", source: "sigrid", target: "otto" },
    ];
    for (const dataset of [crowns, synthetic]) {
      for (const time of createTimeScale(dataset.meta).points.map((point) => point.value)) {
        const result = generations(time, dataset).layout;
        const nodes = new Map(result.nodes.map((node) => [node.key, node]));
        for (const edge of result.edges.filter((candidate) => candidate.type === "spouse" && candidate.path)) {
          const source = nodes.get(edge.source)!;
          const target = nodes.get(edge.target)!;
          const first = edge.path![0]!;
          const last = edge.path!.at(-1)!;
          const forward = Math.max(Math.hypot(first.x - source.x, first.y - source.y), Math.hypot(last.x - target.x, last.y - target.y));
          const reverse = Math.max(Math.hypot(first.x - target.x, first.y - target.y), Math.hypot(last.x - source.x, last.y - source.y));
          expect(Math.min(forward, reverse), edge.key).toBeLessThanOrEqual(NODE_RADIUS + 2);
        }
      }
    }
  });

  it("lineageを省略した配置はchild_ofだけを指定した配置と同じ", () => {
    const explicit = structuredClone(crowns);
    setLineage(explicit, ["child_of"]);
    expect(layout({ mode: "network", time: 5, arrangement: "generations" }, explicit).layout).toEqual(
      layout({ mode: "network", time: 5, arrangement: "generations" }).layout,
    );
  });

  it("succeedsを系譜に加えると先代より後継者を下に置き、3D経路にも奥行きを付ける", () => {
    const makeDataset = () => {
      const synthetic = structuredClone(crowns);
      synthetic.characters = synthetic.characters.filter((person) => ["ragnar", "otto"].includes(person.id));
      synthetic.groups = [];
      synthetic.relations = [{ id: "succession", type: "succeeds", source: "otto", target: "ragnar" }];
      return synthetic;
    };
    const withoutLineage = layout(
      { mode: "network", time: 1, arrangement: "generations" },
      makeDataset(),
    ).layout;
    expect(withoutLineage.edges.find((edge) => edge.type === "succeeds")!.path).toBeUndefined();

    const synthetic = makeDataset();
    setLineage(synthetic, ["child_of", "succeeds"]);
    const result = layout({ mode: "network", time: 1, arrangement: "generations" }, synthetic).layout;
    expect(at(result, "ragnar").y).toBeLessThan(at(result, "otto").y);
    expect(result.edges.find((edge) => edge.type === "succeeds")!.path).toBeDefined();

    const spatial = layout({ mode: "network", time: 1, dimensions: 3, arrangement: "generations" }, synthetic).layout;
    const path = spatial.edges.find((edge) => edge.type === "succeeds")!.path!;
    expect(path.every((point) => typeof point.z === "number")).toBe(true);
  });

  it("disciple_ofを系譜にすると師弟4人を順に並べる", () => {
    const synthetic = structuredClone(crowns);
    const chain = ["ragnar", "otto", "sigrid", "felix"];
    synthetic.characters = synthetic.characters.filter((person) => chain.includes(person.id));
    synthetic.groups = [];
    synthetic.relations = chain.slice(1).map((disciple, index) => ({
      id: `disciple-${index}`,
      type: "disciple_of",
      source: disciple,
      target: chain[index]!,
    }));
    setLineage(synthetic, ["disciple_of"]);
    const result = layout({ mode: "network", time: times.at(-1)!, arrangement: "generations" }, synthetic).layout;
    const rows = chain.map((id) => at(result, id).y);
    expect(rows.every((row, index) => index === 0 || rows[index - 1]! < row)).toBe(true);
  });

  it("custom lineageのupper targetを上段に置き、矢印をsource側へ向ける", () => {
    const synthetic = structuredClone(crowns);
    synthetic.characters = synthetic.characters.filter((person) => ["ragnar", "otto"].includes(person.id));
    synthetic.groups = [];
    synthetic.relations = [{ id: "heir", type: "x_heir", source: "otto", target: "ragnar" }];
    synthetic.meta.custom_relation_types = [
      {
        id: "x_heir",
        label: { ja: "後継", en: "Heir" },
        category: "political",
        directed: true,
        upper: "target",
        style: { color: "#123456", line: "solid" },
        strength: 5,
      },
    ];
    setLineage(synthetic, ["x_heir"]);
    const result = layout({ mode: "network", time: 1, arrangement: "generations" }, synthetic).layout;
    expect(at(result, "ragnar").y).toBeLessThan(at(result, "otto").y);
    expect(arrowEnd(relationTypesFor(synthetic.meta).x_heir!)).toBe("start");
  });

  it("3Dでも世代順を使い、child_ofのないデータだけ四角い枠へフォールバックする", () => {
    const generation3d = layout({ mode: "network", time: 5, dimensions: 3, arrangement: "generations" }).layout;
    const boxes3d = layout({ mode: "network", time: 5, dimensions: 3, arrangement: "boxes" }).layout;
    expect(generation3d.edges.filter((edge) => edge.type === "child_of").every((edge) => edge.path)).toBe(true);
    expect(generation3d.nodes.map((node) => [node.id, node.x, node.y])).not.toEqual(
      boxes3d.nodes.map((node) => [node.id, node.x, node.y]),
    );
    const withoutParents = structuredClone(crowns);
    withoutParents.relations = withoutParents.relations.filter((relation) => relation.type !== "child_of");
    expect(
      layout({ mode: "network", time: 5, dimensions: 3, arrangement: "generations" }, withoutParents).layout,
    ).toEqual(layout({ mode: "network", time: 5, dimensions: 3, arrangement: "boxes" }, withoutParents).layout);
    expect(
      layout({ mode: "network", time: 5, arrangement: "generations" }, withoutParents).layout,
    ).toEqual(layout({ mode: "network", time: 5, arrangement: "boxes" }, withoutParents).layout);
    expect(buildExample("ash-tower").relations.some((relation) => relation.type === "child_of")).toBe(true);
  });

  it("親を共有する兄弟も3D世代順の選択画面に表示する", () => {
    const { layout: result } = layout({ mode: "network", time: 1, dimensions: 3, arrangement: "generations" });
    const sibling = (edge: LayoutResult["edges"][number]) =>
      edge.type === "sibling" && [edge.source, edge.target].includes("clara") && [edge.source, edge.target].includes("viktor");
    expect(result.edges.some(sibling)).toBe(false);
    expect(egoLayout(result, "clara", relationTypesFor(crowns.meta))!.nodes.map((node) => node.id)).toContain("viktor");
  });

  it("同じ親から伸びる子のパスは、奥行きを親の位置で共有する", () => {
    const synthetic = structuredClone(crowns);
    synthetic.characters = synthetic.characters.filter((person) => ["otto", "clara", "viktor"].includes(person.id));
    synthetic.relations = synthetic.relations.filter(
      (relation) =>
        relation.type === "child_of" &&
        relation.target === "otto" &&
        ["clara", "viktor"].includes(relation.source),
    );
    synthetic.groups = synthetic.groups.filter((group) => ["rhoden", "house_elster", "house_rhoden"].includes(group.id));
    synthetic.groups.find((group) => group.id === "rhoden")!.members = [];
    synthetic.groups.find((group) => group.id === "house_elster")!.members = [{ id: "otto" }, { id: "viktor" }];
    synthetic.groups.find((group) => group.id === "house_rhoden")!.members = [{ id: "clara" }];
    const { layout: result } = layout(
      { mode: "network", time: 1, dimensions: 3, arrangement: "generations" },
      synthetic,
    );
    const parent = at(result, "otto");
    const paths = result.edges.filter((edge) => edge.type === "child_of" && edge.target === "otto");
    expect(paths).toHaveLength(2);

    for (const edge of paths) {
      const child = at(result, edge.source);
      const first = edge.path![0]!;
      const parentDistance = Math.hypot(first.x - parent.x, first.y - parent.y);
      const childDistance = Math.hypot(first.x - child.x, first.y - child.y);
      const start = parentDistance <= childDistance ? parent : child;
      const end = parentDistance <= childDistance ? child : parent;
      expect(start.id).toBe("otto");
      expect(edge.path!.slice(0, -1).every((point) => Math.abs(point.z! - start.z!) < 1e-8)).toBe(true);
      expect(edge.path!.at(-1)!.z).toBeCloseTo(end.z!);
    }
  });

  it("上位グループの直接メンバーにも、その葉ブロックの奥行きを付ける", () => {
    const synthetic = structuredClone(crowns);
    const members = ["otto", "viktor", "johanna", "adele", "felix", "clara", "theodor", "sophie", "leopold"];
    synthetic.characters = synthetic.characters.filter((person) => members.includes(person.id));
    delete synthetic.meta.layout;
    synthetic.relations = [
      { id: "lineage", type: "child_of", kind: "biological", source: "viktor", target: "otto" },
    ];
    const group = (
      id: string,
      parent: string | undefined,
      people: string[],
    ): Dataset["groups"][number] => ({
      id,
      category: id === "realm" ? "nation" : "house",
      appear_at: "vol1",
      color: "#123456",
      states: [{ name: { ja: id, en: id }, status: "active" }],
      belongs_to: parent ? [{ id: parent }] : [],
      members: people.map((person) => ({ id: person })),
      relations: [],
    });
    synthetic.groups = [
      group("realm", undefined, []),
      group("other1", "realm", ["otto", "viktor"]),
      group("other2", "realm", ["johanna"]),
      group("other3", "realm", ["adele"]),
      group("other4", "realm", ["felix"]),
      group("upper", "realm", ["clara"]),
      group("sub1", "upper", ["theodor"]),
      group("sub2", "upper", ["sophie"]),
      group("sub3", "upper", ["leopold"]),
    ];
    const { layout: result } = layout(
      { mode: "network", time: 1, dimensions: 3, arrangement: "generations" },
      synthetic,
    );
    const frame = result.frames!.find((candidate) => candidate.groupId === "upper")!;
    const direct = at(result, "clara");
    expect(direct.x - direct.box.halfWidth).toBeGreaterThanOrEqual(frame.x - frame.halfWidth);
    expect(direct.x + direct.box.halfWidth).toBeLessThanOrEqual(frame.x + frame.halfWidth);
    expect(direct.y - direct.box.top).toBeGreaterThanOrEqual(frame.y - frame.halfHeight);
    expect(direct.y + direct.box.bottom).toBeLessThanOrEqual(frame.y + frame.halfHeight);
    expect(direct.z).toBeGreaterThanOrEqual(frame.z! - frame.halfDepth!);
    expect(direct.z).toBeLessThanOrEqual(frame.z! + frame.halfDepth!);
  });
});

describe("家系図", () => {
  it("線に関係の強さが付き、関係に書いた値を優先する", () => {
    const dataset = structuredClone(crowns);
    const marriage = dataset.relations.find((r) => r.type === "spouse" && [r.source, r.target].includes("edmund"))!;
    marriage.strength = 3;
    const { edges } = layout({ mode: "tree", time: 1, focus: "edmund" }, dataset).layout;
    expect(edges.find((e) => e.key.startsWith(`${marriage.id}@`))!.strength).toBe(3);
    expect(edges.filter((e) => e.type === "child_of").every((e) => e.strength! > 0)).toBe(true);
  });

  const everyFocus = (check: (result: LayoutResult, id: string) => void, dataset = crowns) => {
    for (const time of times) {
      for (const { id } of crowns.characters) {
        check(layout({ mode: "tree", time, focus: id, generations: "all" }, dataset).layout, id);
      }
    }
  };

  it("違う親子の線が重ならず、人物や名前も横切らない", () => {
    everyFocus((result, id) => {
      expect(overlappingLines(result), id).toEqual([]);
      expect(linesThroughPeople(result), id).toEqual([]);
    });
  });

  it("養子・里子・再婚・世代をまたぐ親子が増えても、線が重ならない", () => {
    const tangled = structuredClone(crowns);
    const link = (type: string, source: string, target: string, kind?: string) =>
      tangled.relations.push({ id: `extra:${tangled.relations.length}`, type, kind, source, target });
    link("child_of", "felix", "viktor", "adoptive");
    link("child_of", "felix", "johanna", "adoptive");
    link("child_of", "felix", "otto", "foster");
    link("child_of", "theodor", "aldric", "foster");
    link("child_of", "sophie", "leopold", "step");
    link("child_of", "sophie", "clara", "adoptive");
    link("child_of", "lukas", "aldric", "step");
    link("spouse", "leopold", "maria");
    link("spouse", "leopold", "greta");
    everyFocus((result, id) => {
      expect(overlappingLines(result), id).toEqual([]);
      expect(linesThroughPeople(result), id).toEqual([]);
    }, tangled);
  });

  it("誰を中心にしても、親が子より上で、重ならない", () => {
    everyFocus((result, id) => {
      const byKey = new Map(result.nodes.map((n) => [n.key, n]));
      for (const e of result.edges.filter((edge) => edge.type === "child_of")) {
        expect(byKey.get(e.target)!.y, `${id}: ${e.key}`).toBeLessThan(byKey.get(e.source)!.y);
      }
      expect(overlapping(result), id).toEqual([]);
      expect(new Set(result.nodes.map((n) => n.key)).size).toBe(result.nodes.length);
    });
  });

  it("夫婦の間に、その夫婦の別の配偶者以外の人が入らない", () => {
    everyFocus((result) => {
      const byKey = new Map(result.nodes.map((n) => [n.key, n]));
      const spouses = result.edges.filter((e) => e.type === "spouse");
      for (const e of spouses) {
        const [a, b] = [byKey.get(e.source)!, byKey.get(e.target)!];
        expect(a.y).toBe(b.y);
        const between = result.nodes.filter(
          (n) => n.y === a.y && n.x > Math.min(a.x, b.x) && n.x < Math.max(a.x, b.x),
        );
        for (const n of between) {
          expect(spouses.some((s) => [s.source, s.target].includes(n.key))).toBe(true);
        }
      }
    });
  });

  it("全世代で、先祖と子孫が最後まで出る", () => {
    const { nodes } = layout({ mode: "tree", time: 6, focus: "emil", generations: "all" }).layout;
    const ids = new Set(nodes.map((n) => n.id));
    for (const id of ["felix", "adele", "leopold", "clara", "viktor", "johanna", "aldric", "helga", "otto"]) {
      expect(ids).toContain(id);
    }
    const down = layout({ mode: "tree", time: 6, focus: "aldric", generations: "all" }).layout;
    for (const id of ["edmund", "leopold", "theodor", "sophie", "felix", "lukas", "emil"]) {
      expect(at(down, id)).toBeDefined();
    }
  });

  it("世代数を絞れる。初期値は前後2世代", () => {
    const rows = (generations?: number) =>
      new Set(layout({ mode: "tree", time: 6, focus: "emil", generations }).layout.nodes.map((n) => n.y)).size;
    expect(rows(1)).toBe(2);
    expect(rows()).toBe(3);
    expect(rows(3)).toBe(4);
  });

  it("親戚同士の結婚で2か所に出る人に印を付ける", () => {
    const { nodes } = layout({ mode: "tree", time: 6, focus: "emil", generations: "all" }).layout;
    const otto = nodes.filter((n) => n.id === "otto");
    expect(otto).toHaveLength(2);
    expect(otto.every((n) => n.duplicate)).toBe(true);
  });

  it("再婚した人の両隣に、婚姻の早い順で配偶者を置く", () => {
    const { layout: result } = layout({ mode: "tree", time: 1, focus: "edmund" });
    expect(at(result, "maria").x).toBeLessThan(at(result, "edmund").x);
    expect(at(result, "edmund").x).toBeLessThan(at(result, "iselda").x);
    expect(at(result, "theodor").x).toBeLessThan(at(result, "sophie").x);
  });

  function palaceOf(emperor: string) {
    const palace = structuredClone(crowns);
    const person = (id: string) =>
      palace.characters.push({ ...structuredClone(crowns.characters[0]!), id, birth: undefined });
    person("emperor");
    for (let i = 0; i < 10; i++) {
      person(`consort${i}`);
      person(`heir${i}`);
      const link = (type: string, source: string, target: string, kind?: string) =>
        palace.relations.push({ id: `${type}:${source}:${target}`, type, kind, source, target });
      link("spouse", `consort${i}`, "emperor");
      link("child_of", `heir${i}`, "emperor", "biological");
      link("child_of", `heir${i}`, `consort${i}`, "biological");
    }
    palace.characters.find((c) => c.id === "emperor")!.states[0]!.name = { ja: emperor };
    return palace;
  }

  it("配偶者が10人いて、それぞれに子がいても、線が重ならない", () => {
    const palace = palaceOf("アルドリック・ローデン");
    for (const focus of ["emperor", "heir0", "heir9"]) {
      const { layout: result } = layout({ mode: "tree", time: 1, focus }, palace);
      expect(result.nodes.length).toBeGreaterThan(2);
      expect(overlappingLines(result), focus).toEqual([]);
      expect(linesThroughPeople(result), focus).toEqual([]);
    }
  });

  it("名前の短い親から多くの線が出ても、線は親の表示枠の内側から始まる", () => {
    const { layout: result } = layout({ mode: "tree", time: 1, focus: "emperor" }, palaceOf("王"));
    const emperor = result.nodes.find((n) => n.key === "emperor")!;
    const below = result.edges
      .filter((e) => e.type === "child_of" && e.target === "emperor")
      .map((e) => e.path![0]!)
      .filter((start) => start.y > emperor.y);
    expect(below.length).toBeGreaterThan(5);
    for (const { x } of below) expect(Math.abs(x - emperor.x)).toBeLessThanOrEqual(emperor.box.halfWidth);
  });

  it("3種類の親セットから来る線は子の丸に12pxずつ離れて到着する", () => {
    const data = structuredClone(crowns);
    data.characters = data.characters.filter((person) => ["ragnar", "sigrid", "otto", "felix"].includes(person.id));
    data.groups = [];
    data.relations = [
      { id: "parent:bio", type: "child_of", kind: "biological", source: "felix", target: "ragnar" },
      { id: "parent:adoptive", type: "child_of", kind: "adoptive", source: "felix", target: "sigrid" },
      { id: "parent:foster", type: "child_of", kind: "foster", source: "felix", target: "otto" },
    ];
    const { layout: result } = layout({ mode: "network", time: times.at(-1)!, arrangement: "generations" }, data);
    const child = at(result, "felix");
    const landings = result.edges
      .filter((edge) => edge.type === "child_of" && edge.source === "felix")
      .map((edge) => edge.path!.at(-1)!);
    const offsets = landings.map((point) => point.x - child.x).sort((a, b) => a - b);
    expect(landings).toHaveLength(3);
    expect(offsets[0]).toBeCloseTo(-12);
    expect(offsets[1]).toBeCloseTo(0);
    expect(offsets[2]).toBeCloseTo(12);
    expect(offsets[1]! - offsets[0]!).toBeGreaterThanOrEqual(10);
    expect(offsets[2]! - offsets[1]!).toBeGreaterThanOrEqual(10);
    for (const point of landings) expect(Math.hypot(point.x - child.x, point.y - child.y)).toBeCloseTo(NODE_RADIUS);
  });

  it("養子は養親の下に置き、実の親とも線で結ぶ", () => {
    const { layout: result } = layout({ mode: "tree", time: 5, focus: "otto", generations: "all" });
    const lukas = result.edges.filter((e) => e.source === "lukas").map((e) => `${e.kind}:${e.target}`);
    expect(lukas.sort()).toEqual(["adoptive:johanna", "adoptive:viktor", "biological:leopold"]);
    expect(result.nodes.filter((n) => n.id === "lukas")).toHaveLength(1);
  });

  it("5人の見本: 養女・実母・育ての母が揃う", () => {
    const { layout: result } = layout(
      { mode: "tree", time: 5, focus: "rena" },
      buildExample("ash-tower"),
    );
    expect(result.edges.filter((e) => e.type === "child_of").map((e) => e.kind).sort()).toEqual([
      "adoptive",
      "biological",
      "foster",
    ]);
  });

  it.each(["foster", "step"] as const)("実の親や養親がいる子も、%s の親を中心にすると出る", (kind) => {
    const tower = buildExample("ash-tower");
    tower.relations.find((r) => r.kind === "foster")!.kind = kind;
    const { layout: result } = layout({ mode: "tree", time: 5, focus: "ira" }, tower);
    expect(at(result, "rena").y).toBeGreaterThan(at(result, "ira").y);
    expect(result.edges).toContainEqual(expect.objectContaining({ kind, source: "rena", target: "ira" }));
  });

  it("親子が循環するデータでも停止する", () => {
    const looped = structuredClone(crowns);
    looped.relations.push(
      { id: "loop:0", type: "child_of", kind: "adoptive", source: "aldric", target: "emil" },
      { id: "loop:1", type: "child_of", kind: "adoptive", source: "helga", target: "sophie" },
    );
    for (const { id } of looped.characters) {
      const result = layout({ mode: "tree", time: 6, focus: id, generations: "all" }, looped).layout;
      expect(result.nodes.length).toBeLessThan(200);
    }
  });
});

describe("勢力図", () => {
  it("人物ノードを作らず、各グループと未所属の人数を領域にまとめる", () => {
    const { layout: result } = layout({ mode: "faction" }, factionMemberDataset());
    const byId = new Map(result.regions.map((region) => [region.groupId, region]));
    expect(result.nodes).toEqual([]);
    expect(result.edges).toEqual([]);
    expect(new Set(result.regions.map((region) => region.groupId))).toEqual(
      new Set(["group_a", "house_a", "group_b", "group_c", "*unassigned"]),
    );
    expect(byId.get("group_a")).toMatchObject({ own: 1, count: 2 });
    expect(byId.get("house_a")).toMatchObject({ own: 1, count: 1 });
    expect(byId.get("group_b")).toMatchObject({ own: 2, count: 2 });
    expect(byId.get("*unassigned")).toMatchObject({ unassigned: true, own: 1, count: 1 });
  });

  it.each([2, 3] as const)("%sDでは子領域を包含し、無関係な領域を重ねない", (dimensions) => {
    for (const example of ["ash-tower", "twin-crowns"] as const) {
      const data = buildExample(example);
      for (const time of createTimeScale(data.meta).points.map((point) => point.value)) {
        const { layout: result, snapshot } = layout({ mode: "faction", dimensions, time }, data);
        const containers = containerTree(snapshot.groups, "nation");
        const apart = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y, dimensions === 3 ? (a.z ?? 0) - (b.z ?? 0) : 0);
        result.regions.forEach((a, index) => {
          for (const b of result.regions.slice(index + 1)) {
            const aPath = containers.has(a.groupId) ? pathToTop(a.groupId, containers) : [];
            const bPath = containers.has(b.groupId) ? pathToTop(b.groupId, containers) : [];
            if (aPath.includes(b.groupId)) {
              expect(apart(a, b) + a.radius).toBeLessThanOrEqual(b.radius + 0.01);
            } else if (bPath.includes(a.groupId)) {
              expect(apart(a, b) + b.radius).toBeLessThanOrEqual(a.radius + 0.01);
            } else {
              expect(apart(a, b)).toBeGreaterThanOrEqual(a.radius + b.radius - 0.01);
            }
          }
        });
      }
    }
  });

  it.each(["ash-tower", "twin-crowns"] as const)("%s は時点に応じて領域の人数が変わる", (example) => {
    const data = buildExample(example);
    const counts = createTimeScale(data.meta).points.map((point) => {
      const { regions } = layout({ mode: "faction", time: point.value }, data).layout;
      return JSON.stringify(regions.map(({ groupId, count }) => [groupId, count]).sort());
    });
    expect(new Set(counts).size).toBeGreaterThan(1);
  });

  it("派生関係を分類して数え、祖先・子孫間は除外する", () => {
    const { groupEdges } = layout({ mode: "faction" }, derivedGroupsDataset()).layout;
    const derived = groupEdges.filter((edge) => edge.derived);
    const relation = (a: string, b: string, kind: "cooperation" | "family" | "hostility") =>
      derived.find((edge) => [edge.source, edge.target].sort().join("|") === [a, b].sort().join("|") && edge.derived?.kind === kind);
    expect(relation("group_a", "group_b", "hostility")).toMatchObject({
      derived: { kind: "hostility", count: 2 },
      label: { ja: "敵対 2", en: "Hostility 2" },
    });
    expect(relation("group_a", "group_b", "family")?.derived?.count).toBe(1);
    expect(relation("group_a", "group_b", "cooperation")?.derived?.count).toBe(1);
    expect(relation("house_a", "group_b", "hostility")?.derived?.count).toBe(1);
    expect(derived.some((edge) => [edge.source, edge.target].includes("house_a") && [edge.source, edge.target].includes("group_a"))).toBe(
      false,
    );
  });

  it("明示したグループ関係が同じ組の派生関係を抑える", () => {
    const data = derivedGroupsDataset();
    data.groups.find((group) => group.id === "group_a")!.relations = [{ type: "ally", target: "group_b" }];
    const { groupEdges } = layout({ mode: "faction" }, data).layout;
    expect(
      groupEdges.some(
        (edge) =>
          edge.derived &&
          [edge.source, edge.target].sort().join("|") === "group_a|group_b",
      ),
    ).toBe(false);
    expect(groupEdges.some((edge) => edge.type === "ally" && edge.source === "group_a" && edge.target === "group_b")).toBe(true);
  });

  it("subject_of の矢印は上位グループから下位グループへ向ける", () => {
    const data = factionMemberDataset();
    data.groups.find((group) => group.id === "group_b")!.relations = [{ type: "subject_of", target: "group_a" }];
    const edge = layout({ mode: "faction" }, data).layout.groupEdges.find((item) => item.type === "subject_of");
    expect(edge).toMatchObject({ source: "group_a", target: "group_b" });
  });

  it("3Dの上位領域は奥行きを使い、同時点の配置は安定する", () => {
    const data = groupingDataset();
    const first = layout({ mode: "faction", dimensions: 3 }, data).layout;
    const second = layout({ mode: "faction", dimensions: 3 }, data).layout;
    const topDepths = new Set(
      first.regions.filter((region) => region.depth === 0).map((region) => (region.z ?? 0).toFixed(5)),
    );
    expect(topDepths.size).toBeGreaterThan(1);
    expect(second.regions).toEqual(first.regions);
  });
});

describe("解散グループの配置", () => {
  const dataset = dissolvingGroupDataset();
  const scale = createTimeScale(dataset.meta);
  const time = (id: string) => scale.points.find((point) => point.id === id)!.value;

  it.each(["boxes", "generations"] as const)("%s の枠は解散後に消える（2D・3D）", (arrangement) => {
    for (const dimensions of [2, 3] as const) {
      const request = { mode: "network", arrangement, directionBy: "nation", dimensions, spoilerGuard: true, lang: "ja" } as const;
      const active = computeLayout(dataset, { ...request, time: time("vol1") });
      expect(active.layout.frames?.some((frame) => frame.groupId === "dissolving")).toBe(true);

      const pending = computeLayout(dataset, { ...request, time: time("vol2") });
      expect(pending.snapshot.groups.some((group) => group.id === "dissolving")).toBe(true);

      const dissolved = computeLayout(dataset, { ...request, time: time("vol3") });
      expect(dissolved.snapshot.groups.some((group) => group.id === "dissolving")).toBe(false);
      expect(dissolved.layout.frames?.some((frame) => frame.groupId === "dissolving")).toBe(false);

      const reactivated = computeLayout(dataset, { ...request, time: time("vol4") });
      expect(reactivated.layout.frames?.some((frame) => frame.groupId === "dissolving")).toBe(true);
    }
  });

  it.each([2, 3] as const)("勢力図の領域と所属も状態に合わせて変わる（%sD）", (dimensions) => {
    const request = { mode: "faction", groupBy: "nation", dimensions, spoilerGuard: true, lang: "ja" } as const;
    const active = computeLayout(dataset, { ...request, time: time("vol1") });
    expect(active.layout.regions.some((region) => region.groupId === "dissolving")).toBe(true);
    const hasDissolvingEdge = (edges: typeof active.layout.groupEdges) =>
      edges.some((edge) => [edge.source, edge.target].sort().join("|") === "child|dissolving");
    expect(hasDissolvingEdge(active.layout.groupEdges)).toBe(true);

    const dissolved = computeLayout(dataset, { ...request, time: time("vol3") });
    expect(dissolved.layout.regions.some((region) => region.groupId === "dissolving")).toBe(false);
    expect(hasDissolvingEdge(dissolved.layout.groupEdges)).toBe(false);
    expect(assignHomes(dissolved.snapshot.groups, "nation", containerTree(dissolved.snapshot.groups, "nation")).has("p0")).toBe(
      false,
    );

    const reactivated = computeLayout(dataset, { ...request, time: time("vol4") });
    expect(reactivated.layout.regions.some((region) => region.groupId === "dissolving")).toBe(true);
  });
});

describe("3D", () => {
  const spatial = (options: Partial<LayoutRequest> & { mode: string }, dataset?: Dataset) =>
    layout({ ...options, dimensions: 3 }, dataset);
  const apart = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y, a.z! - b.z!);
  const views: (Partial<LayoutRequest> & { mode: string })[] = [
    { mode: "network", arrangement: "boxes" },
    { mode: "network", arrangement: "radial" },
    { mode: "network", arrangement: "generations" },
    { mode: "network", directionBy: "none" },
    { mode: "faction" },
  ];
  const inside = (frame: NonNullable<LayoutResult["frames"]>[number], node: LayoutResult["nodes"][number]) =>
    node.x - node.box.halfWidth >= frame.x - frame.halfWidth &&
    node.x + node.box.halfWidth <= frame.x + frame.halfWidth &&
    node.y - node.box.top >= frame.y - frame.halfHeight &&
    node.y + node.box.bottom <= frame.y + frame.halfHeight;
  const inside3d = (frame: NonNullable<LayoutResult["frames"]>[number], node: LayoutResult["nodes"][number]) =>
    inside(frame, node) &&
    node.z! >= frame.z! - frame.halfDepth! &&
    node.z! <= frame.z! + frame.halfDepth!;
  const contains3d = (
    outer: NonNullable<LayoutResult["frames"]>[number],
    inner: NonNullable<LayoutResult["frames"]>[number],
  ) =>
    inner.x - inner.halfWidth >= outer.x - outer.halfWidth - 1e-8 &&
    inner.x + inner.halfWidth <= outer.x + outer.halfWidth + 1e-8 &&
    inner.y - inner.halfHeight >= outer.y - outer.halfHeight - 1e-8 &&
    inner.y + inner.halfHeight <= outer.y + outer.halfHeight + 1e-8 &&
    inner.z! - inner.halfDepth! >= outer.z! - outer.halfDepth! - 1e-8 &&
    inner.z! + inner.halfDepth! <= outer.z! + outer.halfDepth! + 1e-8;

  it("世代順の欠落セルは3D列と層へ分ける", () => {
    const block = (id: string): Block => ({
      id,
      people: [],
      children: [],
      columns: 0,
      width: 10,
      height: 10,
    });
    const cached = block("cached");
    const missing = ["missing_a", "missing_b", "missing_c", "missing_d"].map(block);
    const parent = { ...block("parent"), children: [cached, ...missing] };
    const cells = spatialCellsFor(
      parent,
      new Map([[cached.id, { index: 0, cell: { col: 0, row: 0, layer: 2 } }]]),
      true,
    );
    expect(missing.map((child) => cells.get(child))).toEqual([
      { col: 0, row: 0, layer: 3 },
      { col: 1, row: 0, layer: 3 },
      { col: 0, row: 0, layer: 4 },
      { col: 1, row: 0, layer: 4 },
    ]);
  });

  it("相関図と勢力図だけが対応する", () => {
    expect(layoutModes.filter((m) => m.spatial).map((m) => m.id)).toEqual(["network", "faction"]);
  });

  it.each(views.filter((view) => view.mode !== "faction"))(
    "%o: 人物の丸が重ならず、奥行きがあり、同じ時点なら同じ配置になる",
    (view) => {
    for (const time of times) {
      const { nodes } = spatial({ ...view, time }).layout;
      nodes.forEach((a, i) => {
        for (const b of nodes.slice(i + 1)) expect(apart(a, b)).toBeGreaterThan(2 * NODE_RADIUS);
      });
    }
    const first = spatial({ ...view, time: 3 }).layout;
    expect(new Set(first.nodes.map((n) => Math.round(n.z!))).size).toBeGreaterThan(1);
    expect(spatial({ ...view, time: 3 }, structuredClone(crowns)).layout).toEqual(first);
    },
  );

  it("2Dの結果には奥行きを含めない", () => {
    for (const view of views) expect(layout(view).layout.nodes.every((n) => !("z" in n))).toBe(true);
  });

  it("世代順の3Dは親子・夫婦の上下関係と3Dの枠内配置を保つ", () => {
    for (const dataset of [crowns, buildExample("ash-tower")]) {
      for (const time of createTimeScale(dataset.meta).points.map((point) => point.value)) {
        const options = { mode: "network", time, arrangement: "generations" as const };
        const { snapshot, layout: result } = spatial(options, dataset);
        const nodes = new Map(result.nodes.map((node) => [node.id, node]));
        const frames = new Map(result.frames!.map((frame) => [frame.groupId, frame]));
        const containers = containerTree(snapshot.groups, "nation");
        const homes = assignHomes(snapshot.groups, "nation", containers);

        for (const relation of snapshot.relations) {
          if (!nodes.has(relation.source) || !nodes.has(relation.target)) continue;
          if (relation.type === "child_of") {
            expect(nodes.get(relation.target)!.y, relation.id).toBeLessThan(nodes.get(relation.source)!.y);
          }
          if (relation.type === "spouse") {
            expect(nodes.get(relation.source)!.y, relation.id).toBe(nodes.get(relation.target)!.y);
          }
        }

        for (const node of result.nodes) {
          expect(node.z).toBeTypeOf("number");
          const currentHome = homes.get(node.id);
          const containing = currentHome ? frames.get(currentHome) : undefined;
          if (containing) expect(inside3d(containing, node), node.id).toBe(true);
        }

        for (const group of snapshot.groups) {
          const inner = frames.get(group.id);
          if (!inner) continue;
          for (const parent of group.parents) {
            const outer = frames.get(parent);
            if (!outer) continue;
            expect(contains3d(outer, inner), `${parent} contains ${group.id}`).toBe(true);
          }
        }

        for (const edge of result.edges.filter((candidate) => candidate.path)) {
          const source = nodes.get(edge.source)!;
          const target = nodes.get(edge.target)!;
          const first = edge.path![0]!;
          expect(edge.path!.every((point) => typeof point.z === "number"), edge.key).toBe(true);
          const sourceDistance = Math.hypot(first.x - source.x, first.y - source.y);
          const targetDistance = Math.hypot(first.x - target.x, first.y - target.y);
          expect(first.z).toBeCloseTo(sourceDistance <= targetDistance ? source.z! : target.z!);
        }
      }
    }
  });

  it("相関図の3D枠は人物と下位の枠をx/y/zすべてで囲む", () => {
    for (const dataset of [crowns, buildExample("ash-tower")]) {
      for (const time of createTimeScale(dataset.meta).points.map((point) => point.value)) {
        const { snapshot, layout: result } = spatial({ mode: "network", time, arrangement: "boxes" }, dataset);
        const frames = new Map(result.frames!.map((frame) => [frame.groupId, frame]));
        const homes = assignHomes(snapshot.groups, "nation", containerTree(snapshot.groups, "nation"));
        for (const node of result.nodes) {
          const home = homes.get(node.id);
          const frame = home ? frames.get(home) : undefined;
          if (frame) expect(inside3d(frame, node), node.id).toBe(true);
        }
        for (const group of snapshot.groups) {
          const inner = frames.get(group.id);
          if (!inner) continue;
          for (const parent of group.parents) {
            const outer = frames.get(parent);
            if (outer) expect(contains3d(outer, inner), `${parent} contains ${group.id}`).toBe(true);
          }
        }
      }
    }
  });

  it("親を変える下位グループでも箱と世代順の3D配置が全時点で崩れない", () => {
    const dataset = reparentingDataset();
    for (const time of createTimeScale(dataset.meta).points.map((point) => point.value)) {
      for (const arrangement of ["boxes", "generations"] as const) {
        const { snapshot, layout: result } = spatial({ mode: "network", time, arrangement }, dataset);
        const frames = new Map(result.frames!.map((frame) => [frame.groupId, frame]));
        const homes = assignHomes(snapshot.groups, "nation", containerTree(snapshot.groups, "nation"));
        for (const node of result.nodes) {
          const home = homes.get(node.id);
          const frame = home ? frames.get(home) : undefined;
          if (frame) expect(inside3d(frame, node), `${arrangement}/${time}/${node.id}`).toBe(true);
        }
        for (const group of snapshot.groups) {
          const inner = frames.get(group.id);
          if (!inner) continue;
          for (const parent of group.parents) {
            const outer = frames.get(parent);
            if (outer) expect(contains3d(outer, inner), `${arrangement}/${time}/${parent}/${group.id}`).toBe(true);
          }
        }
        if (arrangement === "generations" && time >= 3) {
          const wholeTree = containerTree(wholeGroups(dataset), "nation");
          const cachedChildren = new Set(
            [...wholeTree].filter(([, parent]) => parent === "parent_b").map(([id]) => id),
          );
          const uncachedByParentB = snapshot.groups
            .filter((group) => group.parents.includes("parent_b") && !cachedChildren.has(group.id))
            .map((group) => group.id)
            .sort();
          const changing = ["changing_a", "changing_b", "changing_c", "changing_d"];
          expect(uncachedByParentB, `generations/${time}/parent_b cache`).toEqual(changing);
        }
        if (arrangement === "generations") {
          const parent = frames.get("parent_b");
          for (const group of snapshot.groups.filter((candidate) => candidate.parents.includes("parent_b"))) {
            const child = frames.get(group.id);
            if (parent && child) {
              expect(contains3d(parent, child), `generations/${time}/parent_b/${group.id}`).toBe(true);
            }
          }
        }
        if (time >= 3) {
          const changing = ["changing_a", "changing_b", "changing_c", "changing_d"].map((id) => frames.get(id)!);
          for (const [index, a] of changing.entries()) {
            for (const b of changing.slice(index + 1)) {
              const intersects =
                Math.abs(a.x - b.x) < a.halfWidth + b.halfWidth - 1e-8 &&
                Math.abs(a.y - b.y) < a.halfHeight + b.halfHeight - 1e-8 &&
                Math.abs(a.z! - b.z!) < a.halfDepth! + b.halfDepth! - 1e-8;
              expect(intersects, `${arrangement}/${time}/${a.groupId}×${b.groupId}`).toBe(false);
            }
          }
        }
      }
    }
  });

  it.each(["boxes", "generations"] as const)("%s keeps a frame's depth stable when a name grows", (arrangement) => {
    const dataset = changingNameDataset();
    const times = createTimeScale(dataset.meta).points.map((point) => point.value);
    const results = times.map((time) => spatial({ mode: "network", time, arrangement }, dataset).layout);
    const alpha = results[0]!.frames!.find((frame) => frame.groupId === "alpha")!;
    const gamma = results[0]!.frames!.find((frame) => frame.groupId === "gamma")!;
    expect(Math.abs(alpha.z! - gamma.z!)).toBeGreaterThan(0);
    expect(new Set(results.map((result) => result.frames!.find((frame) => frame.groupId === "gamma")!.z)).size).toBe(1);
  });

  it.each(["boxes", "generations"] as const)("%sの非入れ子枠は全時点で交差しない", (arrangement) => {
    for (const dataset of [crowns, buildExample("ash-tower")]) {
      for (const time of createTimeScale(dataset.meta).points.map((point) => point.value)) {
        const { snapshot, layout: result } = spatial({ mode: "network", time, arrangement }, dataset);
        const parents = new Map(snapshot.groups.map((group) => [group.id, group.parents]));
        const contains = (outer: string, inner: string, seen = new Set<string>()): boolean => {
          if (seen.has(inner)) return false;
          seen.add(inner);
          return (parents.get(inner) ?? []).some((parent) => parent === outer || contains(outer, parent, seen));
        };
        const frames = result.frames!;
        frames.forEach((a, index) => {
          for (const b of frames.slice(index + 1)) {
            if (contains(a.groupId, b.groupId) || contains(b.groupId, a.groupId)) continue;
            const intersects =
              Math.abs(a.x - b.x) < a.halfWidth + b.halfWidth - 1e-8 &&
              Math.abs(a.y - b.y) < a.halfHeight + b.halfHeight - 1e-8 &&
              Math.abs(a.z! - b.z!) < a.halfDepth! + b.halfDepth! - 1e-8;
            expect(intersects, `${a.groupId}×${b.groupId} at ${time}`).toBe(false);
          }
        });
      }
    }
  });

  it.each(["boxes", "generations"] as const)("%sでは人が非祖先の3D枠に入らない", (arrangement) => {
    for (const dataset of [crowns, buildExample("ash-tower"), asymmetricNestedDataset()]) {
      for (const time of createTimeScale(dataset.meta).points.map((point) => point.value)) {
        const { snapshot, layout: result } = spatial({ mode: "network", time, arrangement }, dataset);
        const containers = containerTree(snapshot.groups, "nation");
        const homes = assignHomes(snapshot.groups, "nation", containers);
        for (const node of result.nodes) {
          const home = homes.get(node.id);
          if (!home) continue;
          const ancestors = new Set(home ? pathToTop(home, containers) : []);
          for (const frame of result.frames ?? []) {
            if (ancestors.has(frame.groupId)) continue;
            const inside =
              node.x >= frame.x - frame.halfWidth &&
              node.x <= frame.x + frame.halfWidth &&
              node.y >= frame.y - frame.halfHeight &&
              node.y <= frame.y + frame.halfHeight &&
              node.z! >= frame.z! - frame.halfDepth! &&
              node.z! <= frame.z! + frame.halfDepth!;
            expect(inside, `${arrangement}/${time}/${node.id}/${frame.groupId}`).toBe(false);
          }
        }
      }
    }
  });

  it("四角い枠は強く結ばれた上位グループを近くに置き、時点間でzを保つ", () => {
    const data = groupingDataset();
    data.relations = [
      { id: "ab1", type: "friend", source: "p0", target: "p2", strength: 10 },
      { id: "ab2", type: "friend", source: "p1", target: "p3", strength: 10 },
    ];
    const allTimes = createTimeScale(data.meta).points.map((point) => point.value);
    const results = allTimes.map((time) => spatial({ mode: "network", time, arrangement: "boxes" }, data).layout);
    const centers = new Map(results[0]!.frames!.map((frame) => [frame.groupId, frame]));
    const distance = (a: string, b: string) => apart(centers.get(a)!, centers.get(b)!);
    expect(distance("group_a", "group_b")).toBeLessThan(
      Math.min(...[..."cdefgh"].map((letter) => distance("group_a", `group_${letter}`))),
    );
    expect(new Set(results[0]!.frames!.map((frame) => frame.z)).size).toBeGreaterThan(1);
    for (const group of [..."abcdefgh"].map((letter) => `group_${letter}`)) {
      const visibleZ = results.flatMap((result) => result.frames!.filter((frame) => frame.groupId === group).map((frame) => frame.z));
      expect(new Set(visibleZ).size, group).toBe(1);
    }
  });

  it("放射状の3D見出しは単位ベクトルで、関係に応じた距離を持ち、子を親の球面内に置く", () => {
    const data = groupingDataset();
    data.groups[0]!.relations = [
      { type: "ally", target: "group_b" },
      { type: "hostile", target: "group_c" },
    ];
    data.relations = [{ id: "ab", type: "friend", source: "p0", target: "p2", strength: 10 }];
    const bonds = new Map([
      ["p0", new Map([["p2", 10]])],
      ["p2", new Map([["p0", 10]])],
    ]);
    const headings = groupHeadings3d(data, "nation", { bonds, central: new Map() });
    for (const heading of headings.values()) expect(Math.hypot(heading.x, heading.y, heading.z)).toBeCloseTo(1);
    const angle = (a: string, b: string) => {
      const x = headings.get(a)!;
      const y = headings.get(b)!;
      return Math.acos(x.x * y.x + x.y * y.y + x.z * y.z);
    };
    expect(angle("group_a", "group_b")).toBeLessThan(angle("group_a", "group_d"));
    expect(angle("group_a", "group_c")).toBeGreaterThan(angle("group_a", "group_d"));

    const nested = structuredClone(data);
    const group = (
      id: string,
      category: "nation" | "house" | "organization",
      parent: string | undefined,
      people: string[],
    ) => ({
      ...structuredClone(data.groups[0]!),
      id,
      category,
      belongs_to: parent ? [{ id: parent }] : [],
      members: people.map((person) => ({ id: person })),
      relations: [],
    });
    nested.groups = [
      group("top_a", "nation", undefined, ["p0"]),
      group("top_b", "nation", undefined, ["p3", "p4"]),
      group("top_c", "nation", undefined, ["p5", "p6"]),
      group("top_d", "nation", undefined, ["p7", "p8"]),
      group("top_e", "nation", undefined, ["p9", "p10"]),
      group("top_f", "nation", undefined, ["p11"]),
      group("top_g", "nation", undefined, ["p12"]),
      group("top_h", "nation", undefined, ["p13"]),
      group("sub_a", "house", "top_a", ["p1", "p2"]),
      group("deep_a", "organization", "sub_a", ["p1", "p2"]),
      group("deep_b", "organization", "deep_a", ["p1", "p2"]),
      group("deep_c", "organization", "deep_b", ["p1", "p2"]),
      group("deep_d", "organization", "deep_c", ["p1", "p2"]),
    ];
    const nestedHeadings = groupHeadings3d(nested, "nation", { bonds: new Map(), central: new Map() });
    const parent = nestedHeadings.get("top_a")!;
    const radius = Math.acos(1 - 2 * (4 / 22));
    for (const child of ["sub_a", "deep_a", "deep_b", "deep_c", "deep_d"]) {
      const heading = nestedHeadings.get(child)!;
      const childAngle = Math.acos(parent.x * heading.x + parent.y * heading.y + parent.z * heading.z);
      expect(childAngle).toBeLessThanOrEqual(radius + 1e-9);
    }
  });

  it("相関図の枠では、線がほかの人物の丸を避ける", () => {
    const { nodes, edges } = spatial({ mode: "network", time: 1 }).layout;
    const [adele, sophie, otto] = ["adele", "sophie", "otto"].map((id) => nodes.find((n) => n.id === id)!);
    const edge = edges.find((e) => [e.source, e.target].sort().join() === "adele,sophie")!;
    const points = edge.source === "adele" ? arcPoints(adele!, sophie!, edge.curve) : arcPoints(sophie!, adele!, edge.curve);
    for (const p of points) expect(Math.hypot(p.x - otto!.x, p.y - otto!.y)).toBeGreaterThan(NODE_RADIUS);
  });

  it("陣営の関係名は、線の途中にいる人物を避け、空いていれば中央に置く", () => {
    const [from, to] = [{ x: 0, y: 0 }, { x: 0, y: 200 }];
    const box = { halfWidth: 12, top: 6, bottom: 6 };
    const person = { key: "a", id: "a", lines: [], x: 0, y: 100, box: { halfWidth: 20, top: 20, bottom: 36 } };
    expect(clearSpot(from, to, [], box)).toBe(0.5);
    expect(clearSpot(from, to, [person], box)).toBe(0.35);
    const title = (y: number, half: number) => ({ x: 0, y, box: { halfWidth: 20, top: half, bottom: half } });
    expect(clearSpot(from, to, [person], box, { titles: [title(60, 8)] })).toBe(0.2);
    expect(clearSpot(from, to, [person], box, { titles: [title(100, 200)] })).toBe(0.35);
    const visible = ({ y }: { y: number }) => y >= 90;
    expect(clearSpot(from, to, [person], box, { visible })).toBe(0.8);
    expect(clearSpot(from, to, [title(100, 200)], box, { visible })).toBe(0.5);
    expect(clearSpot(from, to, [title(100, 200)], box, { visible: ({ y }) => y >= 150 })).toBe(0.8);
  });

  it("freeSpotは見えていて障害物と重ならない候補を中央に近い順に返す", () => {
    const [from, to] = [{ x: 0, y: 0 }, { x: 0, y: 200 }];
    const box = { halfWidth: 12, top: 6, bottom: 6 };
    const obstacle = { x: 0, y: 100, box: { halfWidth: 20, top: 20, bottom: 20 } };
    expect(freeSpot(from, to, [obstacle], box)).toBe(0.35);
    expect(freeSpot(from, to, [{ ...obstacle, box: { ...obstacle.box, top: 200, bottom: 200 } }], box)).toBeUndefined();
    expect(freeSpot(from, to, [], box, ({ y }) => y >= 130)).toBe(0.65);
  });

  it("freeSpotは指定した点列に沿って候補を評価できる", () => {
    const box = { halfWidth: 12, top: 6, bottom: 6 };
    const pointAt = (t: number) => ({ x: 0, y: 100 * t * (1 - t) });
    expect(
      freeSpot(
        { x: 0, y: 0 },
        { x: 0, y: 0 },
        [],
        box,
        ({ y }, t) => y > 24 && t === 0.5,
        pointAt,
      ),
    ).toBe(0.5);
  });

  it("線は2人の丸の外側を結び、同じ2人の間では重ならない", () => {
    const [a, b] = [{ x: 0, y: 0, z: 0 }, { x: 300, y: 0, z: 100 }];
    const [left, right] = [arcPoints(a, b, 13), arcPoints(a, b, -13)];
    expect(apart(left[0]!, a)).toBeGreaterThanOrEqual(NODE_RADIUS);
    expect(apart(left.at(-1)!, b)).toBeGreaterThanOrEqual(NODE_RADIUS);
    expect(apart(left[10]!, right[10]!)).toBeCloseTo(26);
    expect(arcPoints(a, { x: 0, y: 0, z: 200 }, 0).every((p) => Number.isFinite(p.x + p.y + p.z))).toBe(true);
  });
});

describe("3D: 1人を中央に置く配置", () => {
  const types = relationTypesFor(crowns.meta);
  const apart = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y, a.z! - b.z!);
  const around = (id: string, time = 5, mode = "network") =>
    egoLayout(layout({ mode, time, dimensions: 3 }).layout, id, types);

  it("直接の関係がある人だけを、中央の人から同じ距離に、重ならないように並べる", () => {
    for (const time of times) {
      const { layout: whole } = layout({ mode: "network", time, dimensions: 3 });
      for (const { id } of whole.nodes) {
        const others = new Set(
          [...whole.edges, ...(whole.egoEdges ?? [])]
            .filter((e) => e.source === id || e.target === id)
            .flatMap((e) => [e.source, e.target]),
        );
        others.delete(id);
        const ego = egoLayout(whole, id, types);
        if (others.size === 0) {
          expect(ego).toBeUndefined();
          continue;
        }
        const [center, ...rest] = ego!.nodes;
        expect(center).toMatchObject({ id, x: 0, y: 0, z: 0 });
        expect(new Set(rest.map((n) => n.id))).toEqual(others);
        for (const n of rest) expect(apart(center!, n)).toBeCloseTo(apart(center!, rest[0]!));
        rest.forEach((a, i) => rest.slice(i + 1).forEach((b) => expect(apart(a, b)).toBeGreaterThan(100)));
      }
    }
  });

  it("関係の分類ごとに固め、分類の名前をその近くに置く", () => {
    const { nodes, titles } = around("lukas")!;
    expect(titles.map((t) => t.category)).toEqual(["kinship", "romance", "social"]);
    const nearest = (id: string) => {
      const node = nodes.find((n) => n.id === id)!;
      return titles.toSorted((a, b) => apart(node, a) - apart(node, b))[0]!.category;
    };
    expect(nearest("sophie")).toBe("romance");
    expect(nearest("theodor")).toBe("social");
    // 敵対でもある実の父は、強い方の血縁に入る
    expect(nodes.findIndex((n) => n.id === "leopold")).toBeLessThan(nodes.findIndex((n) => n.id === "sophie"));
  });

  it("複数の関係がある人は、関係や作品で変えた強さに従って分類する", () => {
    const categoryOf = (dataset: Dataset) =>
      egoLayout(layout({ mode: "network", time: 5, dimensions: 3 }, dataset).layout, "lukas", types)!.titles.find((t) =>
        t.people.includes("leopold"),
      )!.category;
    expect(categoryOf(crowns)).toBe("kinship");
    const byRelation = structuredClone(crowns);
    const enmity = byRelation.relations.find(
      (r) => r.type === "hostile" && [r.source, r.target].sort().join() === "leopold,lukas",
    )!;
    enmity.strength = 10;
    expect(categoryOf(byRelation)).toBe("hostile");
    const byWork = structuredClone(crowns);
    byWork.meta.layout = { ...byWork.meta.layout, network: { relation_strength: { hostile: 10 } } };
    expect(categoryOf(byWork)).toBe("hostile");
  });

  it("世代順の選択画面では元の経路を引き継がない", () => {
    const whole = layout({ mode: "network", time: 5, dimensions: 3, arrangement: "generations" }).layout;
    const routed = whole.edges.find((edge) => edge.path)!;
    const ego = egoLayout(whole, routed.source, types)!;
    expect(ego.edges.some((edge) => edge.key === routed.key)).toBe(true);
    expect(ego.edges.every((edge) => edge.path === undefined)).toBe(true);
  });

  it("関係が多い人では、手前と奥にも輪を増やして近くに収める", () => {
    const node = (id: string) => ({ key: id, id, lines: [id], box: { halfWidth: 20, top: 20, bottom: 36 }, x: 0, y: 0, z: 0 });
    const ids = Array.from({ length: 80 }, (_, i) => `p${i}`);
    const kinds = ["child_of", "serves", "friend", "hostile"];
    const edges = ids.map((id, i) => ({ key: id, type: kinds[i % 4]!, source: id, target: "me", strength: 5, curve: 0 }));
    const { nodes } = egoLayout({ nodes: ["me", ...ids].map(node), edges, regions: [], groupEdges: [] }, "me", types)!;
    const [center, ...rest] = nodes;
    expect(rest).toHaveLength(80);
    expect(apart(center!, rest[0]!)).toBeLessThan(600);
    rest.forEach((a, i) => rest.slice(i + 1).forEach((b) => expect(apart(a, b)).toBeGreaterThan(75)));
  });
});
