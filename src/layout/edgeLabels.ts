import { overlap, textWidth } from "./box.ts";
import type { Box, Point } from "./types.ts";

type Placed = Point & { box: Box };

export interface LabelLine {
  key: string;
  /** 空なら、ほかの文字に避けられるだけの線になる */
  text: string;
  points: Point[];
  /** 先に文字を置いてみる部分。空きがなければ線の全体から探す */
  labelOn?: Point[];
  /** 同じ値の線は重なって引かれるので、互いに避けない */
  bundle?: string;
  strength?: number;
}

export interface EdgeLabel extends Point {
  key: string;
  text: string;
}

const CELL = 40;
const STEP = 5;
const GAP = 2;
/** 線のうち、文字で隠してよい割合 */
const MAX_COVER = 0.6;
const SPOTS = [0.5, 0.4, 0.6, 0.3, 0.7, 0.2, 0.8];

/** 人物・名前・ほかの線・ほかの文字のどれとも重ならない線にだけ、関係名を置く。強い関係を先に置く。 */
export function createEdgeLabeler(lines: LabelLine[], obstacles: Placed[]): (fontSize: number) => EdgeLabel[] {
  const traced = lines
    .map((line) => ({ ...line, dots: trace(line.points), spots: [...(line.labelOn ? spotsOn(line.labelOn) : []), ...spotsOn(line.points)] }))
    .sort((a, b) => (b.strength ?? 0) - (a.strength ?? 0) || (a.key < b.key ? -1 : 1));
  const boxes = new Grid<Placed>();
  for (const box of obstacles) boxes.add(box, box);
  const dots = new Grid<{ line: LabelLine; at: Point }>();
  for (const line of traced) for (const at of line.dots) dots.add({ ...at, box: { halfWidth: 0, top: 0, bottom: 0 } }, { line, at });

  return (fontSize) => {
    const labels = new Grid<Placed>();
    return traced.flatMap((line) => {
      if (!line.text) return [];
      const box = { halfWidth: textWidth(line.text, fontSize) / 2 + GAP, top: fontSize / 2 + GAP, bottom: fontSize / 2 + GAP };
      const free = line.spots.find((spot) => {
        const label = { ...spot, box };
        const inside = (p: Point) => Math.abs(p.x - spot.x) < box.halfWidth && Math.abs(p.y - spot.y) < box.top;
        const apart = (other: LabelLine) => other !== line && (line.bundle === undefined || other.bundle !== line.bundle);
        return (
          !boxes.some(label, (o) => overlap(o, label) !== undefined) &&
          !labels.some(label, (o) => overlap(o, label) !== undefined) &&
          line.dots.filter(inside).length <= MAX_COVER * line.dots.length &&
          !dots.some(label, (dot) => apart(dot.line) && inside(dot.at))
        );
      });
      if (!free) return [];
      const label = { x: free.x, y: free.y, box };
      labels.add(label, label);
      return [{ key: line.key, text: line.text, x: free.x, y: free.y }];
    });
  };
}

function spotsOn(points: Point[]): Point[] {
  const dots = trace(points);
  return SPOTS.map((t) => dots[Math.round(t * (dots.length - 1))]!);
}

/** 折れ線の上に、ほぼ等間隔の点を打つ。 */
function trace(points: Point[]): Point[] {
  const dots = [points[0]!];
  points.slice(1).forEach((to, i) => {
    const from = points[i]!;
    const count = Math.max(1, Math.ceil(Math.hypot(to.x - from.x, to.y - from.y) / STEP));
    for (let k = 1; k <= count; k++) {
      dots.push({ x: from.x + ((to.x - from.x) * k) / count, y: from.y + ((to.y - from.y) * k) / count });
    }
  });
  return dots;
}

class Grid<T> {
  private readonly cells = new Map<number, T[]>();

  add(area: Placed, item: T) {
    visitCells(area, (key) => {
      const list = this.cells.get(key);
      if (list) list.push(item);
      else this.cells.set(key, [item]);
      return false;
    });
  }

  some(area: Placed, test: (item: T) => boolean): boolean {
    return visitCells(area, (key) => this.cells.get(key)?.some(test) ?? false);
  }
}

/** 範囲にかかるマスを順に調べ、`visit` が true を返したら止める。 */
function visitCells({ x, y, box }: Placed, visit: (key: number) => boolean): boolean {
  for (let cx = Math.floor((x - box.halfWidth) / CELL); cx <= (x + box.halfWidth) / CELL; cx++) {
    for (let cy = Math.floor((y - box.top) / CELL); cy <= (y + box.bottom) / CELL; cy++) {
      if (visit(cx * 1_000_003 + cy)) return true;
    }
  }
  return false;
}
