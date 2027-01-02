import { memo, useEffect, useMemo, useRef, useState, type PointerEvent } from "react";
import { FONT_SIZE, LINE_HEIGHT, localize, NODE_RADIUS, TITLE_FONT_SIZE } from "../layout/box.ts";
import { curveBetween } from "../layout/route.ts";
import type { LayoutEdge, LayoutNode, LayoutRegion, LayoutResult, Point } from "../layout/types.ts";
import type { RelationType } from "../schema/relationTypes.ts";
import { EdgeLabels, labelSize } from "./EdgeLabels.tsx";
import { clickSlop, follow, unitsPerPixel, type Frame, type Size } from "./gesture.ts";
import { hideGroups } from "./groupFilter.ts";
import {
  ANIMATION_MS,
  arrowEnd,
  badgeColors,
  dashFor,
  edgeColor,
  edgeLabel,
  groupEdgeStyle,
  groupRelations,
  haloGroups,
  parentKinds,
} from "./style.ts";
import type { LayoutView } from "./useLayout.ts";

const MARGIN = 50;

export interface DiagramProps {
  view: LayoutView;
  types: Record<string, RelationType>;
  selected?: string;
  selectedGroup?: string;
  showDerived?: boolean;
  /** オフにしたグループ。位置は変えずに隠す */
  off: ReadonlySet<string>;
  onSelect(id: string | undefined): void;
  onSelectGroup(id: string | undefined): void;
}

export function Diagram({ view, types, selected, selectedGroup, showDerived = true, off, onSelect, onSelectGroup }: DiagramProps) {
  const { request } = view;
  const layout = useMemo(() => hideGroups(view, off), [view, off]);
  const { nodes: placed, frame, progress, setFrame } = useAnimatedLayout(view.layout);
  const svg = useRef<SVGSVGElement>(null);
  const pressed = useRef(new Map<number, Point>());
  const moved = useRef(false);
  const [screen, setScreen] = useState<Size>();
  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => setScreen(entry!.contentRect));
    observer.observe(svg.current!);
    return () => observer.disconnect();
  }, []);

  const dims = request.mode !== "tree" && layout.nodes.some((n) => n.id === selected);

  const zoom = (factor: number) =>
    setFrame((frame) => ({
      x: frame.x + (frame.width * (1 - factor)) / 2,
      y: frame.y + (frame.height * (1 - factor)) / 2,
      width: frame.width * factor,
      height: frame.height * factor,
    }));
  const startMoving = () => {
    moved.current = true;
    for (const id of pressed.current.keys()) svg.current!.setPointerCapture(id);
  };
  const onPointerDown = (event: PointerEvent) => {
    const points = pressed.current;
    if (event.isPrimary) {
      points.clear();
      moved.current = false;
    }
    if (points.size === 2) return;
    points.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (points.size === 2) startMoving();
  };
  const onPointerMove = (event: PointerEvent) => {
    const points = pressed.current;
    const last = points.get(event.pointerId);
    if (!last) return;
    const next = { x: event.clientX, y: event.clientY };
    if (!moved.current) {
      if (Math.hypot(next.x - last.x, next.y - last.y) < clickSlop(event)) return;
      startMoving();
    }
    const before = [...points.values()];
    points.set(event.pointerId, next);
    const after = [...points.values()];
    const screen = svg.current!.getBoundingClientRect();
    setFrame((frame) => follow(frame, screen, before, after));
  };
  const onPointerUp = (event: PointerEvent) => {
    if (!pressed.current.delete(event.pointerId)) return;
    if (!moved.current && !(event.target as Element).closest(".person, .region")) {
      onSelect(undefined);
      onSelectGroup(undefined);
    }
  };

  return (
    <div className="diagram">
      <svg
        ref={svg}
        viewBox={`${frame.x} ${frame.y} ${frame.width} ${frame.height}`}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={(e) => pressed.current.delete(e.pointerId)}
        onWheel={(e) => zoom(e.deltaY > 0 ? 1.12 : 1 / 1.12)}
      >
        <Drawing {...{ view, types, selected, selectedGroup, showDerived, onSelect, onSelectGroup, layout, placed, progress }} />
        {screen && progress === 1 && !dims && request.mode !== "faction" && (
          <EdgeLabels {...{ view, layout, types }} fontSize={labelSize(unitsPerPixel(frame, screen))} />
        )}
      </svg>
      <div className="zoom">
        <button onClick={() => zoom(1.25)} aria-label="縮小">
          −
        </button>
        <button onClick={() => zoom(1 / 1.25)} aria-label="拡大">
          ＋
        </button>
        {dims && <button onClick={() => onSelect(undefined)}>選択を外す</button>}
        <button onClick={() => setFrame(() => fit(layout))}>全体</button>
      </div>
    </div>
  );
}

interface DrawingProps extends Omit<DiagramProps, "off"> {
  layout: LayoutResult;
  placed: LayoutNode[];
  progress: number;
}

/** 図の中身。移動や拡大では中身が変わらないので、描き直さない。 */
const Drawing = memo(function Drawing({
  view,
  types,
  selected,
  selectedGroup,
  showDerived,
  onSelect,
  onSelectGroup,
  layout,
  placed,
  progress,
}: DrawingProps) {
  const { snapshot, request } = view;
  const { lang } = request;
  const shown = new Set(layout.nodes.map((n) => n.key));
  const nodes = placed.filter((n) => shown.has(n.key));
  const byKey = new Map(nodes.map((n) => [n.key, n]));
  const people = new Map(snapshot.characters.map((c) => [c.id, c]));
  const groups = new Map(snapshot.groups.map((g) => [g.id, g]));
  const axis = new Set(layout.axis);
  const badges = useMemo(() => badgeColors(view), [view]);

  const active = nodes.some((n) => n.id === selected) ? selected : undefined;
  const personOf = (key: string) => byKey.get(key)?.id;
  const touches = (e: LayoutEdge) => personOf(e.source) === active || personOf(e.target) === active;
  const related = new Set(
    active ? layout.edges.filter(touches).flatMap((e) => [personOf(e.source), personOf(e.target)]) : [],
  );
  const dims = active !== undefined && request.mode !== "tree";
  const edges = request.mode === "faction" ? [] : layout.edges;

  return (
    <>
      <defs>
        {[
          ...new Set([
            ...Object.values(types).map((t) => t.color),
            ...Object.values(parentKinds).map((kind) => kind.color),
            groupRelations.subject_of!.color,
          ]),
        ].map((color) => (
          <marker
            key={color}
            id={`arrow-${color.slice(1)}`}
            viewBox="0 0 10 10"
            refX="9"
            refY="5"
            markerWidth="9"
            markerHeight="9"
            markerUnits="userSpaceOnUse"
            orient="auto-start-reverse"
          >
            <path d="M0 0L10 5L0 10z" fill={color} />
          </marker>
        ))}
      </defs>

      {layout.frames?.map((f) => (
        <g key={f.groupId} opacity={progress}>
          <rect
            className={f.depth === 0 ? "frame top" : "frame"}
            x={f.x - f.halfWidth}
            y={f.y - f.halfHeight}
            width={2 * f.halfWidth}
            height={2 * f.halfHeight}
            rx={10}
            fill={groups.get(f.groupId)!.color}
            stroke={groups.get(f.groupId)!.color}
          />
        </g>
      ))}
      {layout.regions.map((r) => {
        const group = groups.get(r.groupId);
        const color = group?.color ?? "#94a3b8";
        const label = group ? localize(group.name, lang) : lang === "ja" ? "所属なし" : "Unassigned";
        const selectedRegion = r.groupId === selectedGroup;
        return (
          <circle
            key={r.groupId}
            className={`region${selectedRegion ? " selected" : ""}`}
            cx={r.x}
            cy={r.y}
            r={r.radius}
            fill={color}
            stroke={color}
            opacity={progress}
            role="button"
            tabIndex={0}
            aria-label={`${label} ${r.count} ${lang === "ja" ? "人" : "people"}`}
            onClick={() => onSelectGroup(r.groupId)}
            onKeyDown={(event) => event.key === "Enter" && onSelectGroup(r.groupId)}
          />
        );
      })}
      <GroupEdges
        layout={layout}
        lang={lang}
        opacity={progress}
        selectedGroup={selectedGroup}
        showDerived={showDerived ?? true}
      />

      {haloGroups(edges).map((group) => (
        <g key={group.map((edge) => edge.key).join("|")}>
          {group
            .filter((edge) => edge.path && edge.type !== "spouse")
            .map((edge) => {
              const type = types[edge.type]!;
              const highlighted = active !== undefined && touches(edge);
              const width = highlighted ? 3 : 1.8;
              const lineWidth = type.line === "double" ? width + 2.4 : width;
              return (
                <path
                  key={`halo-${edge.key}`}
                  d={polyline(edge.path!).d}
                  fill="none"
                  stroke="#f8fafc"
                  strokeWidth={lineWidth + 4}
                  strokeLinecap="butt"
                  strokeLinejoin="miter"
                  opacity={dims && !highlighted ? 0.12 : progress}
                />
              );
            })}
          {group.map((edge) => {
            const [source, target] = [byKey.get(edge.source)!, byKey.get(edge.target)!];
            const type = types[edge.type]!;
            const color = edgeColor(edge, type);
            const line = edge.path ? polyline(edge.path) : curve(source, target, edge.curve);
            const highlighted = active !== undefined && touches(edge);
            return (
              <g key={edge.key} opacity={dims && !highlighted ? 0.12 : edge.path ? progress : 1}>
                <Line
                  d={line.d}
                  color={color}
                  width={highlighted ? 3 : 1.8}
                  dash={dashFor(type.line, edge.type, edge.kind)}
                  double={type.line === "double"}
                  arrow={edge.path ? undefined : arrowEnd(type)}
                />
                {highlighted && !edge.path && (
                  <text className="edge-label" x={line.middle.x} y={line.middle.y} fill={color}>
                    {localize(edgeLabel(edge, type), lang)}
                  </text>
                )}
              </g>
            );
          })}
        </g>
      ))}

      {layout.regions.map((r) => {
        const group = groups.get(r.groupId);
        const hasChildren = layout.regions.some((child) => groups.get(child.groupId)?.parents.includes(r.groupId));
        const titleY = hasChildren ? r.y - r.radius + 18 : r.y - 7;
        return (
          <text
            key={r.groupId}
            className={`${r.depth === 0 ? "region-title top" : "region-title"}${r.groupId === selectedGroup ? " selected" : ""}`}
            x={r.x}
            y={titleY}
            fill={group?.color ?? "#64748b"}
            opacity={progress}
          >
            <tspan x={r.x}>{group ? localize(group.name, lang) : lang === "ja" ? "所属なし" : "Unassigned"}</tspan>
            <tspan x={r.x} dy="16">
              {r.count} {lang === "ja" ? "人" : r.count === 1 ? "person" : "people"}
            </tspan>
          </text>
        );
      })}

      {layout.frames?.map((f) => (
        <text
          key={f.groupId}
          className="frame-title"
          x={f.x - f.halfWidth + 12}
          y={f.y - f.halfHeight + 20}
          fill={groups.get(f.groupId)!.color}
          opacity={progress}
        >
          {localize(groups.get(f.groupId)!.name, lang)}
        </text>
      ))}

      {layout.directions?.map((d) => (
        <text
          key={d.groupId}
          className="direction-title"
          x={d.x}
          y={d.y}
          fontSize={TITLE_FONT_SIZE}
          fill={groups.get(d.groupId)!.color}
          opacity={progress}
        >
          {localize(groups.get(d.groupId)!.name, lang)}
        </text>
      ))}

      {nodes.map((node) => {
        const person = people.get(node.id)!;
        const colors = badges.get(node.id) ?? [];
        const classes = [
          "person",
          person.status,
          node.id === active && "selected",
          dims && !related.has(node.id) && node.id !== active && "dimmed",
        ];
        return (
          <g
            key={node.key}
            className={classes.filter(Boolean).join(" ")}
            transform={`translate(${node.x} ${node.y})`}
            role="button"
            tabIndex={0}
            aria-label={localize(person.name, lang)}
            onClick={() => onSelect(node.id)}
            onKeyDown={(e) => e.key === "Enter" && onSelect(node.id)}
          >
            <title>{[person.title, person.summary].flatMap((t) => (t ? [localize(t, lang)] : [])).join("\n")}</title>
            <circle r={NODE_RADIUS} stroke={colors[0] ?? "#94a3b8"} />
            {axis.has(node.id) && <circle className="axis" r={NODE_RADIUS + 6} stroke={colors[0] ?? "#94a3b8"} />}
            <text className="initial" y={5}>
              {[...localize(person.name, lang)][0]}
            </text>
            {colors.slice(0, 5).map((color, i) => {
              const angle = -Math.PI / 2 + (i * Math.PI) / 5;
              return (
                <circle
                  key={i}
                  className="badge"
                  cx={NODE_RADIUS * Math.cos(angle)}
                  cy={NODE_RADIUS * Math.sin(angle)}
                  r={4.5}
                  fill={color}
                />
              );
            })}
            {node.duplicate && (
              <text className="duplicate" x={-NODE_RADIUS} y={-NODE_RADIUS + 6}>
                ＝
              </text>
            )}
            {node.lines.map((text, i) => (
              <text key={i} className="name" fontSize={FONT_SIZE} y={NODE_RADIUS + (i + 1) * LINE_HEIGHT}>
                {text}
              </text>
            ))}
          </g>
        );
      })}
    </>
  );
});

function Line(props: { d: string; color: string; width: number; dash?: string; double?: boolean; arrow?: "start" | "end" }) {
  const { d, color, width, dash, double, arrow } = props;
  return (
    <>
      <path
        d={d}
        fill="none"
        stroke={color}
        strokeWidth={double ? width + 2.4 : width}
        strokeDasharray={dash}
        markerStart={arrow === "start" ? `url(#arrow-${color.slice(1)})` : undefined}
        markerEnd={arrow === "end" ? `url(#arrow-${color.slice(1)})` : undefined}
      />
      {double && <path d={d} fill="none" stroke="#fff" strokeWidth={width * 0.7} />}
    </>
  );
}

function GroupEdges({
  layout,
  lang,
  opacity,
  selectedGroup,
  showDerived,
}: {
  layout: LayoutResult;
  lang: string;
  opacity: number;
  selectedGroup?: string;
  showDerived: boolean;
}) {
  const regions = new Map(layout.regions.map((r) => [r.groupId, r]));
  return layout.groupEdges.filter((edge) => showDerived || !edge.derived).map((edge) => {
    const [a, b] = [regions.get(edge.source), regions.get(edge.target)];
    if (!a || !b) return null;
    const distance = Math.hypot(b.x - a.x, b.y - a.y);
    if (distance <= Math.max(a.radius, b.radius)) return null;
    const on = (r: LayoutRegion, sign: number) => ({
      x: r.x + (sign * r.radius * (b.x - a.x)) / distance,
      y: r.y + (sign * r.radius * (b.y - a.y)) / distance,
    });
    const [from, to] = [on(a, 1), on(b, -1)];
    const style = groupEdgeStyle(edge);
    const text = localize(style.label, lang);
    const line = groupLine(from, to, edge.curve ?? 0);
    const highlighted = edge.source === selectedGroup || edge.target === selectedGroup;
    return (
      <g key={edge.key} opacity={opacity * style.opacity * (selectedGroup && !highlighted ? 0.12 : 1)}>
        <Line
          d={line.d}
          color={style.color}
          width={style.width}
          dash={style.dash}
          double={!edge.derived && groupRelations[edge.type]?.line === "double"}
          arrow={edge.type === "subject_of" ? "end" : undefined}
        />
        <text className="edge-label" x={line.middle.x} y={line.middle.y} fill={style.color}>
          {text}
        </text>
      </g>
    );
  });
}

function groupLine(from: Point, to: Point, curve: number) {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const distance = Math.hypot(dx, dy) || 1;
  const control = {
    x: (from.x + to.x) / 2 - (dy / distance) * curve * 2,
    y: (from.y + to.y) / 2 + (dx / distance) * curve * 2,
  };
  return {
    d: `M${from.x} ${from.y}Q${control.x} ${control.y} ${to.x} ${to.y}`,
    middle: {
      x: (from.x + 2 * control.x + to.x) / 4,
      y: (from.y + 2 * control.y + to.y) / 4,
    },
  };
}

function polyline(points: Point[]) {
  return { d: points.map((p, i) => `${i ? "L" : "M"}${p.x} ${p.y}`).join(""), middle: points[0]! };
}

function curve(a: Point, b: Point, bend: number) {
  const { start, control, end } = curveBetween(a, b, bend);
  return {
    d: `M${start.x} ${start.y}Q${control.x} ${control.y} ${end.x} ${end.y}`,
    middle: { x: (start.x + 2 * control.x + end.x) / 4, y: (start.y + 2 * control.y + end.y) / 4 },
  };
}

export function fit({ nodes, edges, regions, frames = [], directions = [] }: LayoutResult): Frame {
  const boxes = [
    ...nodes,
    ...directions,
    ...frames.map((f) => ({ x: f.x, y: f.y, box: { halfWidth: f.halfWidth, top: f.halfHeight, bottom: f.halfHeight } })),
  ];
  const pathPoints = edges.flatMap(({ path }) => path ?? []);
  const left = [
    ...boxes.map((n) => n.x - n.box.halfWidth),
    ...regions.map((r) => r.x - r.radius),
    ...pathPoints.map(({ x }) => x),
  ];
  const right = [
    ...boxes.map((n) => n.x + n.box.halfWidth),
    ...regions.map((r) => r.x + r.radius),
    ...pathPoints.map(({ x }) => x),
  ];
  const top = [
    ...boxes.map((n) => n.y - n.box.top),
    ...regions.map((r) => r.y - r.radius),
    ...pathPoints.map(({ y }) => y),
  ];
  const bottom = [
    ...boxes.map((n) => n.y + n.box.bottom),
    ...regions.map((r) => r.y + r.radius),
    ...pathPoints.map(({ y }) => y),
  ];
  if (left.length === 0) return { x: -200, y: -200, width: 400, height: 400 };
  const [x, y] = [Math.min(...left) - MARGIN, Math.min(...top) - MARGIN];
  const [width, height] = [Math.max(...right) + MARGIN - x, Math.max(...bottom) + MARGIN - y];
  const grow = Math.max(1, 520 / Math.max(width, height));
  return {
    x: x - (width * (grow - 1)) / 2,
    y: y - (height * (grow - 1)) / 2,
    width: width * grow,
    height: height * grow,
  };
}

/** 前の位置から新しい位置へ動かす。新しく現れた人は最初から目的の位置に置く。 */
function useAnimatedLayout(layout: LayoutResult) {
  const [state, setState] = useState(() => ({ nodes: layout.nodes, frame: fit(layout), progress: 1, layout }));
  const current = useRef(state);
  useEffect(() => {
    current.current = state;
  });

  useEffect(() => {
    if (current.current.layout === layout) return;
    const from = current.current;
    const before = new Map(from.nodes.map((n) => [n.key, n]));
    const target = fit(layout);
    const duration = matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : ANIMATION_MS;
    const began = performance.now();
    let handle = 0;
    const step = (now: number) => {
      const t = duration === 0 ? 1 : Math.min(1, Math.max(0, now - began) / duration);
      const ease = 1 - (1 - t) ** 3;
      const mix = (a: number, b: number) => a + (b - a) * ease;
      setState({
        layout,
        progress: ease,
        nodes: layout.nodes.map((n): LayoutNode => {
          const old = before.get(n.key);
          return old ? { ...n, x: mix(old.x, n.x), y: mix(old.y, n.y) } : n;
        }),
        frame: {
          x: mix(from.frame.x, target.x),
          y: mix(from.frame.y, target.y),
          width: mix(from.frame.width, target.width),
          height: mix(from.frame.height, target.height),
        },
      });
      if (t < 1) handle = requestAnimationFrame(step);
    };
    step(began);
    return () => cancelAnimationFrame(handle);
  }, [layout]);

  const ready = state.layout === layout;
  return {
    nodes: ready ? state.nodes : layout.nodes,
    frame: state.frame,
    progress: ready ? state.progress : 0,
    setFrame: (change: (frame: Frame) => Frame) => setState((s) => ({ ...s, frame: change(s.frame) })),
  };
}
