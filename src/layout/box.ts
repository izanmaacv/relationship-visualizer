import type { Localized } from "../schema/schema.ts";
import type { Box, LayoutNode, Point } from "./types.ts";

export const NODE_RADIUS = 18;
export const TITLE_FONT_SIZE = 18;
export const FONT_SIZE = 12;
export const LINE_HEIGHT = 14;
const LABEL_GAP = 4;
const MAX_LINE_WIDTH = 88;

export function localize(text: Localized, lang: string): string {
  return text[lang] ?? Object.values(text)[0] ?? "";
}

export function textWidth(text: string, fontSize = FONT_SIZE): number {
  let width = 0;
  for (const char of text) width += char.codePointAt(0)! < 0x250 ? fontSize * 0.6 : fontSize;
  return width;
}

/** 長い名前を「・」や空白の後で折り返す。 */
export function wrapName(name: string): string[] {
  const lines: string[] = [];
  for (const part of name.split(/(?<=[・＝\s])/)) {
    const last = lines.at(-1);
    if (last !== undefined && textWidth(last + part) <= MAX_LINE_WIDTH) {
      lines[lines.length - 1] = last + part;
    } else {
      lines.push(part);
    }
  }
  return lines.map((line) => line.trim());
}

export function boxFor(lines: string[]): Box {
  return {
    halfWidth: Math.max(NODE_RADIUS, ...lines.map((line) => textWidth(line) / 2)) + 2,
    top: NODE_RADIUS + 2,
    bottom: NODE_RADIUS + LABEL_GAP + lines.length * LINE_HEIGHT,
  };
}

export function createNode(id: string, name: Localized, lang: string, at: Point): LayoutNode {
  const lines = wrapName(localize(name, lang));
  return { key: id, id, lines, box: boxFor(lines), ...at };
}

type Boxed = Point & { box: Box };

export function overlap(a: Boxed, b: Boxed, gap = 0): { x: number; y: number } | undefined {
  const x = a.box.halfWidth + b.box.halfWidth + gap - Math.abs(a.x - b.x);
  const y = Math.min(a.y + a.box.bottom, b.y + b.box.bottom) - Math.max(a.y - a.box.top, b.y - b.box.top) + gap;
  return x > 0 && y > 0 ? { x, y } : undefined;
}

const PASSES_PER_SCALE = 60;

/** 重なりがなくなるまで、少ない移動で済む向きに押し離す。収まらなければ全体を広げる。 */
export function separateBoxes(nodes: Boxed[], gap = 6): void {
  if (nodes.length < 2) return;
  const cell = 2 * Math.max(...nodes.map((n) => Math.max(n.box.halfWidth, n.box.top, n.box.bottom))) + gap;
  for (;;) {
    for (let pass = 0; pass < PASSES_PER_SCALE; pass++) {
      if (!pushApart(nodes, cell, gap)) return;
    }
    for (const node of nodes) {
      node.x *= 1.1;
      node.y *= 1.1;
    }
  }
}

function pushApart(nodes: Boxed[], cell: number, gap: number): boolean {
  const grid = new Map<string, number[]>();
  const cellOf = (n: Point) => [Math.floor(n.x / cell), Math.floor(n.y / cell)] as const;
  nodes.forEach((node, i) => {
    const key = cellOf(node).join();
    const list = grid.get(key);
    if (list) list.push(i);
    else grid.set(key, [i]);
  });

  let moved = false;
  nodes.forEach((a, i) => {
    const [cx, cy] = cellOf(a);
    for (let dx = -1; dx <= 1; dx++) {
      for (let dy = -1; dy <= 1; dy++) {
        for (const j of grid.get(`${cx + dx},${cy + dy}`) ?? []) {
          if (j <= i) continue;
          const b = nodes[j]!;
          const depth = overlap(a, b, gap);
          if (!depth) continue;
          moved = true;
          const axis = depth.x < depth.y ? "x" : "y";
          const push = (depth[axis] / 2 + 0.01) * (a[axis] <= b[axis] ? 1 : -1);
          a[axis] -= push;
          b[axis] += push;
        }
      }
    }
  });
  return moved;
}
