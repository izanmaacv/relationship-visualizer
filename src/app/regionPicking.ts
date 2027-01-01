export interface RegionHit {
  groupId: string;
  depth: number;
  radius: number;
}

export function pickRegion(hits: readonly RegionHit[]): string | undefined {
  return [...hits]
    .sort((a, b) => b.depth - a.depth || a.radius - b.radius)[0]?.groupId;
}
