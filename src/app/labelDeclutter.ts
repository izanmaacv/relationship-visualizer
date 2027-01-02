export interface LabelBox {
  id: string;
  x: number;
  y: number;
  halfWidth: number;
  top: number;
  bottom: number;
  priority: number | RegionLabelPriority;
  alternatives?: readonly {
    x: number;
    y: number;
    halfWidth?: number;
    top?: number;
    bottom?: number;
  }[];
}

export type RegionLabelPriority = readonly [selected: number, frontDistance: number, count: number];

export function regionLabelPriority({
  selected,
  frontDistance,
  count,
}: {
  selected: boolean;
  frontDistance: number;
  count: number;
}): RegionLabelPriority {
  return [selected ? 1 : 0, frontDistance, count];
}

interface Rectangle {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

const PADDING = 4;

function rectangle(box: Pick<LabelBox, "x" | "y" | "halfWidth" | "top" | "bottom">): Rectangle {
  return {
    left: box.x - box.halfWidth - PADDING,
    right: box.x + box.halfWidth + PADDING,
    top: box.y - box.top - PADDING,
    bottom: box.y + box.bottom + PADDING,
  };
}

function overlaps(a: Rectangle, b: Rectangle): boolean {
  return a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
}

function comparePriority(a: LabelBox["priority"], b: LabelBox["priority"]): number {
  if (typeof a === "number") {
    return typeof b === "number" ? b - a : 1;
  }
  if (typeof b === "number") return -1;
  return b[0] - a[0] || a[1] - b[1] || b[2] - a[2];
}

export function pickLabels(
  boxes: readonly LabelBox[],
  bounds: { halfWidth: number; halfHeight: number },
  fixed: readonly Omit<LabelBox, "id" | "priority">[] = [],
): Map<string, number> {
  const occupied = fixed.map(rectangle);
  const kept = new Map<string, number>();
  const sorted = [...boxes].sort(
    (a, b) => comparePriority(a.priority, b.priority) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
  );

  for (const box of sorted) {
    const positions = [
      { x: box.x, y: box.y },
      ...(box.alternatives ?? []),
    ];
    for (const [index, position] of positions.entries()) {
      const halfWidth = position.halfWidth ?? box.halfWidth;
      const top = position.top ?? box.top;
      const bottom = position.bottom ?? box.bottom;
      if (
        position.x - halfWidth < -bounds.halfWidth ||
        position.x + halfWidth > bounds.halfWidth ||
        position.y - top < -bounds.halfHeight ||
        position.y + bottom > bounds.halfHeight
      ) {
        continue;
      }
      const area = rectangle({
        x: position.x,
        y: position.y,
        halfWidth,
        top,
        bottom,
      });
      if (occupied.some((other) => overlaps(area, other))) continue;
      kept.set(box.id, index);
      occupied.push(area);
      break;
    }
  }

  return kept;
}

export interface GroupRelationNameEdge {
  source: string;
  target: string;
  derived?: unknown;
}

export function groupRelationNames<T extends GroupRelationNameEdge>(
  edges: readonly T[],
  selectedGroup?: string,
): T[] {
  return edges.filter(({ source, target, derived }) =>
    selectedGroup ? source === selectedGroup || target === selectedGroup : !derived,
  );
}
