declare module "d3-force-3d" {
  export interface SimNode {
    index?: number;
    x: number;
    y: number;
    vx?: number;
    vy?: number;
    z?: number;
    vz?: number;
  }
  export type Force = (alpha: number) => void;
  type Accessor<T> = number | ((item: T, index: number) => number);

  export interface Simulation<N extends SimNode> {
    stop(): this;
    tick(iterations?: number): this;
    alpha(value: number): this;
    alphaDecay(value: number): this;
    force(name: string, force: Force | null): this;
    nodes(): N[];
  }
  interface LinkForce<L> extends Force {
    distance(value: Accessor<L>): this;
    strength(value: Accessor<L>): this;
  }
  interface ManyBodyForce<N> extends Force {
    strength(value: Accessor<N>): this;
    distanceMax(value: number): this;
  }
  interface AxisForce<N> extends Force {
    strength(value: Accessor<N>): this;
  }
  interface CollideForce extends Force {
    iterations(value: number): this;
  }

  export function forceSimulation<N extends SimNode>(nodes: N[], dimensions?: 1 | 2 | 3): Simulation<N>;
  export function forceLink<L>(links: L[]): LinkForce<L>;
  export function forceManyBody<N = SimNode>(): ManyBodyForce<N>;
  export function forceX<N = SimNode>(x?: number): AxisForce<N>;
  export function forceY<N = SimNode>(y?: number): AxisForce<N>;
  export function forceZ<N = SimNode>(z?: number): AxisForce<N>;
  export function forceCollide<N = SimNode>(radius: Accessor<N>): CollideForce;
}
