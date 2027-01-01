import type { Localized, Meta, RelationCategory } from "./schema.ts";

export interface RelationType {
  /** 書いた側から見た相手の呼び方 */
  label: Localized;
  /** 相手側から見た、書いた側の呼び方 */
  inverseLabel?: Localized;
  category: RelationCategory;
  directed: boolean;
  /** 矢印を書いた側（source）に向ける。上の立場から下の立場へ（親→子、主君→家臣など）向けるため。 */
  arrowAtSource?: boolean;
  color: string;
  line: "solid" | "dashed" | "dotted" | "double";
  strength: number;
  kinds?: readonly string[];
  kindRequired?: boolean;
}

export const coreRelationTypes: Record<string, RelationType> = {
  child_of: {
    label: { ja: "親", en: "Parent" },
    inverseLabel: { ja: "子", en: "Child" },
    category: "kinship",
    directed: true,
    arrowAtSource: true,
    color: "#0f766e",
    line: "solid",
    strength: 8,
    kinds: ["biological", "adoptive", "foster", "step"],
    kindRequired: true,
  },
  sibling: {
    label: { ja: "兄弟姉妹", en: "Sibling" },
    category: "kinship",
    directed: false,
    color: "#14b8a6",
    line: "solid",
    strength: 7,
    kinds: ["blood", "half", "adoptive", "sworn"],
  },
  spouse: {
    label: { ja: "夫婦", en: "Spouse" },
    category: "romance",
    directed: false,
    color: "#db2777",
    line: "solid",
    strength: 9,
  },
  engaged: {
    label: { ja: "婚約", en: "Engaged" },
    category: "romance",
    directed: false,
    color: "#ec4899",
    line: "dashed",
    strength: 7,
  },
  lover: {
    label: { ja: "恋人", en: "Lover" },
    category: "romance",
    directed: false,
    color: "#f472b6",
    line: "solid",
    strength: 7,
  },
  loves: {
    label: { ja: "想い人", en: "Loves" },
    inverseLabel: { ja: "想われている", en: "Loved by" },
    category: "romance",
    directed: true,
    color: "#fb7185",
    line: "solid",
    strength: 3,
  },
  serves: {
    label: { ja: "主君", en: "Lord" },
    inverseLabel: { ja: "家臣", en: "Vassal" },
    category: "political",
    directed: true,
    arrowAtSource: true,
    color: "#2563eb",
    line: "solid",
    strength: 6,
  },
  succeeds: {
    label: { ja: "継承", en: "Succession" },
    inverseLabel: { ja: "後継者", en: "Successor" },
    category: "political",
    directed: true,
    arrowAtSource: true,
    color: "#7c3aed",
    line: "solid",
    strength: 5,
  },
  ally: {
    label: { ja: "同盟", en: "Ally" },
    category: "political",
    directed: false,
    color: "#0284c7",
    line: "dashed",
    strength: 5,
  },
  disciple_of: {
    label: { ja: "師匠", en: "Teacher" },
    inverseLabel: { ja: "弟子", en: "Disciple" },
    category: "social",
    directed: true,
    arrowAtSource: true,
    color: "#ca8a04",
    line: "solid",
    strength: 5,
  },
  friend: {
    label: { ja: "友人", en: "Friend" },
    category: "social",
    directed: false,
    color: "#65a30d",
    line: "solid",
    strength: 5,
  },
  hostile: {
    label: { ja: "敵対", en: "Hostile" },
    category: "hostile",
    directed: false,
    color: "#dc2626",
    line: "double",
    strength: 1,
  },
  same_person: {
    label: { ja: "同一人物", en: "Same person" },
    category: "other",
    directed: false,
    color: "#475569",
    line: "dotted",
    strength: 9,
  },
};

export function relationTypesFor(meta: Meta): Record<string, RelationType> {
  // 「constructor」などの名前が、定義済みの関係として見つからないようにする
  const types: Record<string, RelationType> = Object.assign(Object.create(null), coreRelationTypes);
  for (const custom of meta.custom_relation_types ?? []) {
    types[custom.id] = {
      label: custom.label,
      inverseLabel: custom.inverse_label,
      category: custom.category,
      directed: custom.directed,
      arrowAtSource: custom.upper === "target",
      color: custom.style.color,
      line: custom.style.line,
      strength: custom.strength,
    };
  }
  return types;
}

export function upperEndpoint(meta: Meta, type: string): "source" | "target" {
  const custom = meta.custom_relation_types?.find((relation) => relation.id === type);
  if (custom) return custom.upper ?? "source";
  return coreRelationTypes[type]?.arrowAtSource ? "target" : "source";
}
