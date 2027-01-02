import type { Dataset } from "../schema/schema.ts";
import { createSnapshot, type Snapshot } from "../time/snapshot.ts";
import { factionMode } from "./modes/faction.ts";
import { networkMode } from "./modes/network.ts";
import { treeMode } from "./modes/tree.ts";
import { layoutSettings } from "./settings.ts";
import type { LayoutMode, LayoutResult, ViewOptions } from "./types.ts";

export const layoutModes: LayoutMode[] = [networkMode, treeMode, factionMode];

export interface LayoutRequest extends ViewOptions {
  mode: string;
  time: number;
  spoilerGuard: boolean;
  characters?: "all" | "main";
}

export interface LayoutResponse {
  snapshot: Snapshot;
  layout: LayoutResult;
}

export function computeLayout(dataset: Dataset, request: LayoutRequest): LayoutResponse {
  const mode = layoutModes.find((m) => m.id === request.mode);
  if (!mode) throw new Error(`未対応の表示モードです: ${request.mode}`);
  const snapshot = createSnapshot(dataset, request);
  const settings = layoutSettings(dataset.meta);
  return {
    snapshot,
    layout: mode.arrange({
      dataset,
      snapshot,
      settings,
      time: request.time,
      spoilerGuard: request.spoilerGuard,
      view: request,
    }),
  };
}
