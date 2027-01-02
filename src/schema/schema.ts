import { z } from "zod";

const id = z.string().regex(/^[a-z0-9_]+$/, "半角英小文字・数字・_ だけを使えます");
const time = z.string().min(1);
const localized = z
  .record(z.string(), z.string())
  .refine((v) => Object.keys(v).length > 0, "少なくとも1言語が必要です");
const localizedList = z.record(z.string(), z.array(z.string()));
const color = z.string().regex(/^#[0-9a-fA-F]{6}$/, "#rrggbb の形で書いてください");
const strength = z.number().min(0).max(10);

const period = {
  from: time.optional(),
  to: time.optional(),
  reveal_at: time.optional(),
  end_reveal_at: time.optional(),
  believed_until: time.optional(),
};

const externalLink = z.strictObject({
  label: localized,
  url: z.record(z.string(), z.string().regex(/^https?:\/\//, "http:// か https:// だけを使えます")),
});

export const characterStatus = z.enum(["alive", "dead", "missing", "left", "unknown"]);

const characterState = z.strictObject({
  from: time.optional(),
  reveal_at: time.optional(),
  importance: z.enum(["main", "minor"]).optional(),
  name: localized.optional(),
  aliases: localizedList.optional(),
  title: localized.optional(),
  rank: z.string().optional(),
  status: characterStatus.optional(),
  summary: localized.optional(),
  external_links: z.array(externalLink).optional(),
});

const relation = z.strictObject({
  type: z.string(),
  target: id,
  kind: z.string().optional(),
  label: localized.optional(),
  strength: strength.optional(),
  ...period,
});

export const characterSchema = z.strictObject({
  id,
  appear_at: time,
  importance: z.enum(["main", "minor"]).optional(),
  birth: z
    .strictObject({ at: time.optional(), order: z.number().optional(), reveal_at: time.optional() })
    .optional(),
  states: z.array(characterState).min(1),
  relations: z.array(relation),
});

export const groupCategory = z.enum(["nation", "house", "faction", "organization", "other"]);

const groupState = z.strictObject({
  from: time.optional(),
  reveal_at: time.optional(),
  name: localized.optional(),
  summary: localized.optional(),
  status: z.enum(["active", "dissolved"]).optional(),
  external_links: z.array(externalLink).optional(),
});

export const groupSchema = z.strictObject({
  id,
  category: groupCategory,
  appear_at: time,
  color,
  states: z.array(groupState).min(1),
  belongs_to: z.array(z.strictObject({ id, ...period })),
  members: z.array(
    z.strictObject({ id, role: localized.optional(), primary: z.boolean().optional(), ...period }),
  ),
  relations: z.array(
    z.strictObject({
      type: z.enum(["ally", "hostile", "at_war", "subject_of"]),
      target: id,
      label: localized.optional(),
      ...period,
    }),
  ),
});

export const relationCategory = z.enum([
  "kinship",
  "romance",
  "political",
  "social",
  "hostile",
  "other",
]);

const customRelationType = z.strictObject({
  id: z.string().regex(/^x_[a-z0-9_]+$/, "x_ で始めてください"),
  label: localized,
  inverse_label: localized.optional(),
  category: relationCategory,
  directed: z.boolean(),
  upper: z.enum(["source", "target"]).optional(),
  style: z.strictObject({
    color,
    line: z.enum(["solid", "dashed", "dotted", "double"]),
  }),
  strength,
});

export const groupBy = z.enum(["nation", "house", "faction", "organization"]);
export const arrangement = z.enum(["boxes", "radial", "generations"]);
export const directionBy = z.enum([...groupBy.options, "none"]);

const layout = z.strictObject({
  characters: z.enum(["all", "main"]).optional(),
  network: z
    .strictObject({
      relation_strength: z.record(z.string(), strength).optional(),
      same_group_pull: strength.optional(),
      center_pull: strength.optional(),
      arrangement: arrangement.optional(),
      lineage: z.array(z.string()).optional(),
      axis: z.array(id).optional(),
      direction_by: directionBy.optional(),
      direction_by_changes: z.array(z.strictObject({ from: time, direction_by: directionBy })).optional(),
      direction_pull: strength.optional(),
    })
    .optional(),
  tree: z
    .strictObject({
      centers: z.array(id).min(1).optional(),
      generations: z.union([z.number().int().min(1), z.literal("all")]).optional(),
      primary_parent: z.enum(["adoptive", "biological"]).optional(),
    })
    .optional(),
  faction: z
    .strictObject({
      group_by: groupBy.optional(),
      group_by_changes: z.array(z.strictObject({ from: time, group_by: groupBy })).optional(),
      ally_distance: z.number().positive().optional(),
      hostile_distance: z.number().positive().optional(),
    })
    .optional(),
});

const metaBase = {
  schema_version: z.string().regex(/^\d+\.\d+$/),
  id: z.string().regex(/^[a-z0-9_-]+$/),
  title: localized,
  default_lang: z.string(),
  supported_langs: z.array(z.string()).min(1),
  ranks: z.array(z.strictObject({ id, order: z.number(), label: localized })).optional(),
  custom_relation_types: z.array(customRelationType).optional(),
  category_labels: z
    .strictObject({
      nation: localized.optional(),
      house: localized.optional(),
      faction: localized.optional(),
      organization: localized.optional(),
    })
    .optional(),
  layout: layout.optional(),
};

const calendar = z.union([
  z.strictObject({ id, base: z.literal(true), label: localized }),
  z.strictObject({ id, offset: z.number().int(), label: localized }),
  z.strictObject({ id, eras: z.array(z.strictObject({ from: time, label: localized })).min(1) }),
]);

export const metaSchema = z.discriminatedUnion("timeline_mode", [
  z.strictObject({
    ...metaBase,
    timeline_mode: z.literal("discrete"),
    timeline: z.array(z.strictObject({ id, order: z.number(), label: localized })).min(1),
  }),
  z.strictObject({
    ...metaBase,
    timeline_mode: z.literal("continuous"),
    timeline: z.strictObject({ start: time, end: time, step: z.literal("year") }),
    calendars: z.array(calendar).optional(),
  }),
]);

const builtRelation = z.strictObject({ ...relation.shape, id: z.string(), source: id });

export const datasetSchema = z.strictObject({
  meta: metaSchema,
  characters: z.array(characterSchema.omit({ relations: true })),
  relations: z.array(builtRelation),
  groups: z.array(groupSchema),
});

export type Localized = z.infer<typeof localized>;
export type Meta = z.infer<typeof metaSchema>;
export type LayoutOverrides = z.infer<typeof layout>;
export type Character = z.infer<typeof characterSchema>;
export type Group = z.infer<typeof groupSchema>;
export type Dataset = z.infer<typeof datasetSchema>;
export type DatasetRelation = Dataset["relations"][number];
export type RelationCategory = z.infer<typeof relationCategory>;
export type GroupBy = z.infer<typeof groupBy>;
export type Arrangement = z.infer<typeof arrangement>;
export type DirectionBy = z.infer<typeof directionBy>;
export type Period = Pick<
  DatasetRelation,
  "from" | "to" | "reveal_at" | "end_reveal_at" | "believed_until"
>;
