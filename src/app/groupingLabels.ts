import { localize } from "../layout/box.ts";
import { groupBy, type DirectionBy, type GroupBy, type Meta } from "../schema/schema.ts";

const defaultNouns: Record<GroupBy, string> = {
  nation: "国家",
  house: "家門",
  faction: "派閥",
  organization: "組織",
};

export function groupingLabels(meta: Pick<Meta, "category_labels">) {
  return groupBy.options.map((id) => {
    const localized = meta.category_labels?.[id];
    const noun = localized === undefined ? defaultNouns[id] : localize(localized, "ja");
    return { id, label: `${noun}別` };
  });
}

export function autoGroupingLabel(groupings: ReturnType<typeof groupingLabels>, id: DirectionBy): string {
  const label = id === "none" ? "なし" : groupings.find((group) => group.id === id)?.label ?? id;
  return `作品の設定に合わせる（${label}）`;
}

export function effectiveGrouping<T extends string>(choice: T | "auto", resolved: T): T {
  return choice === "auto" ? resolved : choice;
}
