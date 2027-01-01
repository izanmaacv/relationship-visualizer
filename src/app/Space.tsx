import { useEffect, useEffectEvent, useRef, useState } from "react";
import type { DiagramProps } from "./Diagram.tsx";
import { localize } from "../layout/box.ts";
import { shownPeople } from "./groupFilter.ts";
import { SpaceScene } from "./scene.ts";

export default function Space({
  view,
  types,
  selected,
  selectedGroup,
  showDerived = true,
  off,
  onSelect,
  onSelectGroup,
}: DiagramProps) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const scene = useRef<SpaceScene>(undefined);
  const [failed, setFailed] = useState(false);
  const select = useEffectEvent(onSelect);
  const selectGroup = useEffectEvent(onSelectGroup);

  useEffect(() => {
    try {
      scene.current = new SpaceScene(canvas.current!, (id) => select(id), (id) => selectGroup(id));
    } catch {
      setFailed(true);
    }
    return () => {
      scene.current?.dispose();
      scene.current = undefined;
    };
  }, []);

  useEffect(
    () => scene.current?.update({ view, types, selected, selectedGroup, showDerived, off }),
    [view, types, selected, selectedGroup, showDerived, off],
  );

  const { lang } = view.request;
  const shown = shownPeople(view.snapshot, off);
  const people = view.snapshot.characters
    .filter((c) => shown.has(c.id))
    .map((c) => ({ id: c.id, name: localize(c.name, lang) }))
    .sort((a, b) => a.name.localeCompare(b.name, lang));

  if (failed) return <p className="notice diagram">この環境では3Dを表示できません。2Dに切り替えてください。</p>;
  return (
    <div className="diagram">
      <canvas
        ref={canvas}
        role="img"
        aria-label={view.request.mode === "faction" ? "勢力図の3D表示" : "人物の関係の3D表示"}
      />
      <div className="zoom">
        <button onClick={() => scene.current?.zoom(1.25)} aria-label="縮小">
          −
        </button>
        <button onClick={() => scene.current?.zoom(1 / 1.25)} aria-label="拡大">
          ＋
        </button>
        {view.request.mode === "network" && (
          <>
            <select aria-label="人物" value={selected ?? ""} onChange={(e) => onSelect(e.target.value || undefined)}>
              <option value="">人物を選ぶ</option>
              {people.map(({ id, name }) => (
                <option key={id} value={id}>
                  {name}
                </option>
              ))}
            </select>
            {selected !== undefined && <button onClick={() => onSelect(undefined)}>選択を外す</button>}
          </>
        )}
        {view.request.mode === "faction" && selectedGroup && (
          <button onClick={() => onSelectGroup(undefined)}>選択を外す</button>
        )}
        <button onClick={() => scene.current?.front()}>正面</button>
        <button onClick={() => scene.current?.fit()}>全体</button>
      </div>
    </div>
  );
}
