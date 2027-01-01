import type { Point } from "../layout/types.ts";

export interface Size {
  width: number;
  height: number;
}

export type Frame = Point & Size;

/** 押したまま動いても、選択と見なす距離（px）。指は押すだけでも少し動く */
export const clickSlop = (event: { pointerType: string }) => (event.pointerType === "mouse" ? 4 : 10);

/** 画面の1pxにあたる、図の中の長さ。図は縦横比を保ったまま、画面の中央に収まる。 */
export const unitsPerPixel = (frame: Size, screen: Size) => Math.max(frame.width / screen.width, frame.height / screen.height);

/** 押している指（またはマウス）が動いたとき、指の下にある所が指についてくるように表示範囲を変える。 */
export function follow(frame: Frame, screen: Frame, before: Point[], after: Point[]): Frame {
  const [from, to] = [grip(before), grip(after)];
  const factor = from.spread > 0 && to.spread > 0 ? from.spread / to.spread : 1;
  const units = unitsPerPixel(frame, screen);
  const [width, height] = [frame.width * factor, frame.height * factor];
  const along = (start: number, size: number, newSize: number, screenMiddle: number, a: number, b: number) =>
    start + size / 2 + (a - screenMiddle) * units - (b - screenMiddle) * units * factor - newSize / 2;
  return {
    x: along(frame.x, frame.width, width, screen.x + screen.width / 2, from.x, to.x),
    y: along(frame.y, frame.height, height, screen.y + screen.height / 2, from.y, to.y),
    width,
    height,
  };
}

/** 指の中央と、指の間の距離。1本なら距離は0。 */
function grip(points: Point[]) {
  const [a, b = a] = points as [Point, Point?];
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, spread: Math.hypot(a.x - b.x, a.y - b.y) };
}
