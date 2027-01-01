import { expect, it } from "vitest";
import { groupingLabels } from "../src/app/groupingLabels.ts";

const defaults = [
  { id: "nation", label: "国家別" },
  { id: "house", label: "家門別" },
  { id: "faction", label: "派閥別" },
  { id: "organization", label: "組織別" },
];

it("分類名を指定しない場合は既定のラベルを使う", () => {
  expect(groupingLabels({})).toEqual(defaults);
  expect(groupingLabels({ category_labels: {} })).toEqual(defaults);
});

it("指定した分類名だけを変える", () => {
  expect(groupingLabels({ category_labels: { house: { ja: "寮" } } })).toEqual(
    defaults.map((g) => g.id === "house" ? { ...g, label: "寮別" } : g),
  );
});
