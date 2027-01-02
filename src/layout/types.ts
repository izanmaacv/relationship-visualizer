import type { Arrangement, Dataset, DirectionBy, GroupBy, Localized } from "../schema/schema.ts";
import type { Snapshot } from "../time/snapshot.ts";
import type { LayoutSettings } from "./settings.ts";

export interface Point {
  x: number;
  y: number;
  /** 手前を正とする奥行き。3Dのときだけ持つ */
  z?: number;
}

/** 人物の丸と名前を囲む長方形。基準点は丸の中心。 */
export interface Box {
  halfWidth: number;
  top: number;
  bottom: number;
}

export interface LayoutNode extends Point {
  /** 同じ人物を2か所に出すことがあるため、人物IDとは別に持つ */
  key: string;
  id: string;
  lines: string[];
  box: Box;
  /** 同じ人物がほかの場所にも出ている */
  duplicate?: true;
}

export interface LayoutEdge {
  key: string;
  type: string;
  kind?: string;
  label?: Localized;
  /** LayoutNode の key */
  source: string;
  target: string;
  /** 関係の強さ（0〜10） */
  strength?: number;
  /** 直線からのずれ。同じ2人の間に複数の線があるときに使う */
  curve: number;
  /** 指定があれば、この点を順に結ぶ */
  path?: Point[];
}

export interface LayoutRegion extends Point {
  groupId: string;
  radius: number;
  depth: number;
  count: number;
  own: number;
  unassigned?: true;
}

/** 相関図の四角い枠 */
export interface LayoutFrame extends Point {
  groupId: string;
  halfWidth: number;
  halfHeight: number;
  halfDepth?: number;
  depth: number;
}

export interface DirectionTitle extends Point {
  groupId: string;
  box: Box;
}

export interface GroupEdge {
  key: string;
  type: string;
  label?: Localized;
  source: string;
  target: string;
  curve?: number;
  derived?: {
    kind: "cooperation" | "family" | "hostility";
    count: number;
  };
}

export const UNASSIGNED_GROUP_ID = "*unassigned";

export interface LayoutResult {
  nodes: LayoutNode[];
  edges: LayoutEdge[];
  egoEdges?: LayoutEdge[];
  regions: LayoutRegion[];
  groupEdges: GroupEdge[];
  /** 相関図の中央に置いた軸の人物 */
  axis?: string[];
  /** 相関図で、陣営を囲む枠 */
  frames?: LayoutFrame[];
  /** 相関図で、グループの方向を示す名前の位置 */
  directions?: DirectionTitle[];
  /** 家系図の中心人物 */
  focus?: string;
  /** 上下関係を保てず、線を引けなかった親子の数 */
  omittedEdges?: number;
}

export interface ViewOptions {
  lang: string;
  focus?: string;
  generations?: number | "all";
  treeScope?: "all" | "focus";
  groupBy?: GroupBy;
  directionBy?: DirectionBy;
  arrangement?: Arrangement;
  /** 省略なら2 */
  dimensions?: 2 | 3;
}

export interface LayoutContext {
  dataset: Dataset;
  snapshot: Snapshot;
  settings: LayoutSettings;
  time: number;
  spoilerGuard: boolean;
  view: ViewOptions;
}

export interface LayoutMode {
  id: string;
  label: Localized;
  /** 3Dでも表示できる */
  spatial?: true;
  arrange(context: LayoutContext): LayoutResult;
}
