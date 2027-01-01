import { describe, expect, it } from "vitest";
import { autoGroupingLabel, effectiveGrouping, groupingLabels } from "../src/app/groupingLabels.ts";
import { directionByAt, groupByAt, layoutSettings } from "../src/layout/settings.ts";
import { createTimeScale } from "../src/time/timeScale.ts";
import { buildExample } from "./helpers.ts";

describe("時点に応じた分け方", () => {
  const data = buildExample("ash-tower");
  data.meta.layout = {
    network: {
      direction_by: "nation",
      direction_by_changes: [{ from: "vol3", direction_by: "none" }, { from: "vol5", direction_by: "house" }],
    },
    faction: {
      group_by: "nation",
      group_by_changes: [{ from: "vol3", group_by: "house" }, { from: "vol5", group_by: "faction" }],
    },
  };
  const scale = createTimeScale(data.meta);
  const settings = layoutSettings(data.meta);
  const at = (id: string) => scale.start(id)!;

  it("uses the base grouping before changes and the latest change at and after its start", () => {
    expect(groupByAt(settings, scale, at("vol2"))).toBe("nation");
    expect(groupByAt(settings, scale, at("vol3"))).toBe("house");
    expect(groupByAt(settings, scale, at("vol4"))).toBe("house");
    expect(groupByAt(settings, scale, at("vol5"))).toBe("faction");
    expect(groupByAt(settings, scale, at("vol5") + 1)).toBe("faction");
    expect(directionByAt(settings, scale, at("vol2"))).toBe("nation");
    expect(directionByAt(settings, scale, at("vol3"))).toBe("none");
    expect(directionByAt(settings, scale, at("vol4"))).toBe("none");
    expect(directionByAt(settings, scale, at("vol5"))).toBe("house");
    expect(directionByAt(settings, scale, at("vol5") + 1)).toBe("house");
  });

  it("uses base settings for auto when a work has no grouping changes", () => {
    const base = buildExample("ash-tower");
    base.meta.layout = { faction: { group_by: "house" } };
    const baseScale = createTimeScale(base.meta);
    const baseSettings = layoutSettings(base.meta);
    const resolved = groupByAt(baseSettings, baseScale, baseScale.points[0]!.value);
    expect(resolved).toBe(baseSettings.faction.groupBy);
    expect(autoGroupingLabel(groupingLabels(base.meta), resolved)).toBe("作品の設定に合わせる（家門別）");
  });

  it("auto follows the resolved grouping while a specific selection stays fixed", () => {
    const resolved = groupByAt(settings, scale, at("vol3"));
    expect(effectiveGrouping("auto", resolved)).toBe("house");
    expect(effectiveGrouping("organization", resolved)).toBe("organization");
  });

  it("labels automatic groupings and the no-group choice", () => {
    const labels = groupingLabels({ category_labels: { house: { ja: "寮" } } });
    expect(autoGroupingLabel(labels, "house")).toBe("作品の設定に合わせる（寮別）");
    expect(autoGroupingLabel(labels, "none")).toBe("作品の設定に合わせる（なし）");
  });
});
