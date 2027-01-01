import { computeLayout, layoutModes } from "../src/layout/engine.ts";
import type { Dataset } from "../src/schema/schema.ts";

const PEOPLE = 2000;
const RELATIONS = 5000;
const GROUPS = 60;

let seed = 1;
const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
const pick = (limit: number) => Math.floor(random() * limit);
const person = (i: number) => `p${String(i).padStart(4, "0")}`;

/** 親子（各世代200人）と、近い番号の人に偏ったその他の関係を持つ架空データ。 */
function generate(): Dataset {
  const relations: Dataset["relations"] = [];
  const add = (type: string, source: number, target: number, kind?: string) =>
    source !== target &&
    relations.push({ id: `r${relations.length}`, type, kind, source: person(source), target: person(target) });
  for (let i = 0; i < PEOPLE; i += 2) add("spouse", i, i + 1);
  for (let i = 200; i < PEOPLE; i += 2) {
    const father = (Math.floor(i / 200) - 1) * 200 + pick(100) * 2;
    add("child_of", i, father, "biological");
    add("child_of", i, father + 1, "biological");
  }
  while (relations.length < RELATIONS) {
    const a = pick(PEOPLE);
    add(["serves", "friend", "hostile"][pick(3)]!, a, (a + 1 + pick(150)) % PEOPLE);
  }
  return {
    meta: {
      schema_version: "1.0",
      id: "bench",
      title: { ja: "計測用" },
      default_lang: "ja",
      supported_langs: ["ja"],
      timeline_mode: "discrete",
      timeline: [{ id: "t1", order: 1, label: { ja: "1" } }],
    },
    characters: Array.from({ length: PEOPLE }, (_, i) => ({
      id: person(i),
      appear_at: "t1",
      states: [{ name: { ja: `人物${i}` }, status: "alive" as const }],
    })),
    relations,
    groups: Array.from({ length: GROUPS }, (_, g) => ({
      id: `g${g}`,
      category: "nation" as const,
      appear_at: "t1",
      color: "#888888",
      states: [{ name: { ja: `国${g}` } }],
      belongs_to: [],
      members: Array.from({ length: PEOPLE / GROUPS }, (_, i) => ({ id: person(g * Math.floor(PEOPLE / GROUPS) + i) })),
      relations: g > 0 ? [{ type: g % 2 ? ("ally" as const) : ("hostile" as const), target: `g${pick(g)}` }] : [],
    })),
  };
}

const dataset = generate();
console.log(`${dataset.characters.length}人・${dataset.relations.length}関係・${dataset.groups.length}グループ`);
for (const { id, dimensions } of layoutModes.flatMap(({ id, spatial }) => [
  { id, dimensions: 2 as const },
  ...(spatial ? [{ id, dimensions: 3 as const }] : []),
])) {
  const times = [1, 2, 3].map(() => {
    const start = performance.now();
    computeLayout(dataset, { mode: id, dimensions, time: 1, spoilerGuard: true, lang: "ja", focus: person(0), generations: "all" });
    return Math.round(performance.now() - start);
  });
  console.log(`${id} ${dimensions}D: 初回 ${times[0]}ms、2回目以降 ${times.slice(1).join("ms / ")}ms`);
}
