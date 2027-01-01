import { computeLayout, type LayoutRequest, type LayoutResponse } from "../layout/engine.ts";
import type { Dataset } from "../schema/schema.ts";

export type WorkerInput =
  | { type: "dataset"; dataset: Dataset }
  | { type: "layout"; id: number; request: LayoutRequest };
export type WorkerOutput = { id: number } & ({ response: LayoutResponse } | { error: string });

let dataset: Dataset | undefined;

self.onmessage = ({ data }: MessageEvent<WorkerInput>) => {
  if (data.type === "dataset") {
    dataset = data.dataset;
    return;
  }
  let output: WorkerOutput;
  try {
    output = { id: data.id, response: computeLayout(dataset!, data.request) };
  } catch (cause) {
    output = { id: data.id, error: cause instanceof Error ? cause.message : String(cause) };
  }
  self.postMessage(output);
};
