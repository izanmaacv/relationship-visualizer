export interface LabelBox {
  id: string;
  x: number;
  y: number;
  halfWidth: number;
  top: number;
  bottom: number;
  priority: number;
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

export function pickLabels(
  boxes: readonly LabelBox[],
  bounds: { halfWidth: number; halfHeight: number },
  fixed: readonly Omit<LabelBox, "id" | "priority">[] = [],
): Set<string> {
  const occupied = fixed.map(rectangle);
  const kept = new Set<string>();
  const sorted = [...boxes].sort(
    (a, b) => b.priority - a.priority || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
  );

  for (const box of sorted) {
    if (
      box.x - box.halfWidth < -bounds.halfWidth ||
      box.x + box.halfWidth > bounds.halfWidth ||
      box.y - box.top < -bounds.halfHeight ||
      box.y + box.bottom > bounds.halfHeight
    ) {
      continue;
    }
    const area = rectangle(box);
    if (occupied.some((other) => overlaps(area, other))) continue;
    kept.add(box.id);
    occupied.push(area);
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
