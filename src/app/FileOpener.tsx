import { useEffect, useEffectEvent, useRef, useState } from "react";
import { createPortal } from "react-dom";

const hasFiles = (event: DragEvent) => event.dataTransfer?.types.includes("Files") ?? false;

/** ボタンか、画面へのドラッグ＆ドロップで、手元のファイルを1つ選ぶ。 */
export function FileOpener({ onOpen }: { onOpen(file: File): void }) {
  const input = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const open = useEffectEvent((file: File | undefined) => file && onOpen(file));

  useEffect(() => {
    const abort = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const on = (type: "dragover" | "drop", listener: (event: DragEvent) => void) =>
      addEventListener(type, listener, { signal: abort.signal });
    on("dragover", (event) => {
      if (!hasFiles(event)) return;
      event.preventDefault();
      setDragging(true);
      // Escなどの中断では dragleave が来ないことがあるので、dragover が途切れたら消す
      clearTimeout(timer);
      timer = setTimeout(() => setDragging(false), 600);
    });
    on("drop", (event) => {
      if (!hasFiles(event)) return;
      event.preventDefault();
      setDragging(false);
      open(event.dataTransfer?.files[0]);
    });
    return () => {
      abort.abort();
      clearTimeout(timer);
    };
  }, []);

  return (
    <>
      <button onClick={() => input.current?.click()}>手元の dataset.json を開く</button>
      <input
        ref={input}
        type="file"
        accept=".json,application/json"
        hidden
        onChange={(e) => {
          const file = e.target.files?.[0];
          // 直したファイルを続けて選び直せるように空に戻す
          e.target.value = "";
          if (file) onOpen(file);
        }}
      />
      {dragging && createPortal(<div className="drop">ここに dataset.json を置くと開きます</div>, document.body)}
    </>
  );
}
