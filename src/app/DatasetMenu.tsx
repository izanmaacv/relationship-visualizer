import { useEffect, useRef, useState } from "react";
import type { HistoryEntry } from "../data/history.ts";
import { FileOpener } from "./FileOpener.tsx";

interface DatasetMenuProps {
  currentTitle: string;
  currentKey?: string;
  history: HistoryEntry[];
  onSelect(entry: HistoryEntry): void;
  onRemove(entry: HistoryEntry): void;
  onOpenUrl(data: string): boolean;
  onOpenFile(file: File): void;
}

export function DatasetMenu({
  currentTitle,
  currentKey,
  history,
  onSelect,
  onRemove,
  onOpenUrl,
  onOpenFile,
}: DatasetMenuProps) {
  const [open, setOpen] = useState(false);
  const [data, setData] = useState("");
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      if (event.target instanceof Node && !root.current?.contains(event.target)) setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      setOpen(false);
      trigger.current?.focus();
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  const close = () => {
    setOpen(false);
    trigger.current?.focus();
  };

  return (
    <div className="dataset-menu" ref={root}>
      <button
        ref={trigger}
        className="dataset-menu-trigger"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls="dataset-menu-popover"
        onClick={() => setOpen((value) => !value)}
      >
        {currentTitle}
      </button>
      <section
        id="dataset-menu-popover"
        className="dataset-menu-popover"
        role="dialog"
        aria-label="データセット"
        hidden={!open}
      >
          <h2>データセット</h2>
          {history.length > 0 ? (
            <ul className="dataset-history">
              {history.map((entry) => {
                const current = entry.key === currentKey;
                const source = entry.kind === "file" ? "手元のファイル" : (entry.data ?? entry.url ?? "");
                return (
                  <li className="dataset-history-row" key={entry.key}>
                    <button
                      className="dataset-history-entry"
                      aria-current={current ? "true" : undefined}
                      onClick={() => {
                        onSelect(entry);
                        close();
                      }}
                    >
                      <span className="dataset-history-title">
                        {entry.title}（{entry.people}人）
                        {current && <strong>・表示中</strong>}
                      </span>
                      <small className="dataset-history-source">{source}</small>
                    </button>
                    <button
                      className="dataset-history-remove"
                      aria-label={`${entry.title}を履歴から消す`}
                      onClick={() => {
                        onRemove(entry);
                        if (current) close();
                      }}
                    >
                      ×
                    </button>
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="dataset-menu-empty">履歴はありません。</p>
          )}
          <form
            className="dataset-open-form"
            onSubmit={(event) => {
              event.preventDefault();
              if (onOpenUrl(data)) {
                setData("");
                close();
              }
            }}
          >
            <label htmlFor="dataset-source">GitHubの所有者/リポジトリ、またはURL</label>
            <div className="dataset-open-controls">
              <input id="dataset-source" value={data} onChange={(event) => setData(event.target.value)} />
              <button type="submit">開く</button>
            </div>
          </form>
          <div className="dataset-file-opener">
            <FileOpener
              onOpen={(file) => {
                onOpenFile(file);
                close();
              }}
            />
          </div>
          <p className="dataset-menu-local-note">手元のファイルはこのブラウザの中だけに保存し、どこにも送りません。</p>
      </section>
    </div>
  );
}
