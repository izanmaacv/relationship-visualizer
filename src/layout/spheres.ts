import type { Point } from "./types.ts";

/** 球面にほぼ均等に並んだ count 個の向き。 */
export function fibonacciSphere(count: number): Required<Point>[] {
  return Array.from({ length: count }, (_, i) => {
    const y = 1 - (2 * (i + 0.5)) / count;
    const angle = i * Math.PI * (3 - Math.sqrt(5));
    const ring = Math.sqrt(1 - y * y);
    return { x: ring * Math.cos(angle), y, z: ring * Math.sin(angle) };
  });
}
