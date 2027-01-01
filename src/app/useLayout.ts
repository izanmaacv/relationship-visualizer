import { useEffect, useRef, useState } from "react";
import type { LayoutRequest, LayoutResponse } from "../layout/engine.ts";
import type { Dataset } from "../schema/schema.ts";
import type { WorkerInput, WorkerOutput } from "./layout.worker.ts";

export interface LayoutView extends LayoutResponse {
  request: LayoutRequest;
}

/** 配置を Worker で計算する。計算中に条件が変わったら、最後の結果だけを使う。 */
export function useLayout(dataset: Dataset, request: LayoutRequest) {
  const worker = useRef<Worker>(undefined);
  const latest = useRef(0);
  const [view, setView] = useState<LayoutView>();
  const [error, setError] = useState<string>();

  useEffect(() => {
    const created = new Worker(new URL("./layout.worker.ts", import.meta.url), { type: "module" });
    worker.current = created;
    created.postMessage({ type: "dataset", dataset } satisfies WorkerInput);
    return () => created.terminate();
  }, [dataset]);

  const key = JSON.stringify(request);
  useEffect(() => {
    const id = ++latest.current;
    const current = worker.current!;
    const parsed = JSON.parse(key) as LayoutRequest;
    const onMessage = ({ data }: MessageEvent<WorkerOutput>) => {
      if (data.id !== id || id !== latest.current) return;
      if ("error" in data) setError(data.error);
      else {
        setError(undefined);
        setView({ ...data.response, request: parsed });
      }
    };
    current.addEventListener("message", onMessage);
    current.postMessage({ type: "layout", id, request: parsed } satisfies WorkerInput);
    return () => current.removeEventListener("message", onMessage);
  }, [dataset, key]);

  return { view, error };
}
