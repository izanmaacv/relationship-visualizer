import { CanvasTexture, Sprite, SpriteMaterial, SRGBColorSpace } from "three";
import { FONT_SIZE, LINE_HEIGHT, NODE_RADIUS, textWidth } from "../layout/box.ts";
import type { LayoutNode } from "../layout/types.ts";

const FONT = 'system-ui, "Hiragino Sans", "Noto Sans JP", sans-serif';
const HALO = "#f8fafc";
const PADDING = 10;

export interface PersonLook {
  initial: string;
  colors: string[];
  status?: string;
  axis: boolean;
  selected: boolean;
}

/** 幅 width、高さ height の絵を貼った、常に正面を向く板。(anchorX, anchorY) が置いた点に重なる。 */
function board(
  [width, height, anchorX, anchorY]: [number, number, number, number],
  resolution: number,
  draw: (pen: CanvasRenderingContext2D) => void,
): Sprite {
  const canvas = document.createElement("canvas");
  canvas.width = Math.ceil(width * resolution);
  canvas.height = Math.ceil(height * resolution);
  const pen = canvas.getContext("2d")!;
  pen.scale(resolution, resolution);
  pen.translate(anchorX, anchorY);
  pen.textAlign = "center";
  pen.lineJoin = "round";
  draw(pen);
  const map = new CanvasTexture(canvas);
  map.colorSpace = SRGBColorSpace;
  map.anisotropy = 4;
  const sprite = new Sprite(new SpriteMaterial({ map, transparent: true, alphaTest: 0.05 }));
  sprite.userData = { width, height };
  sprite.center.set(anchorX / width, 1 - anchorY / height);
  return sprite;
}

function write(pen: CanvasRenderingContext2D, text: string, y: number, color: string) {
  pen.strokeStyle = HALO;
  pen.lineWidth = 4;
  pen.strokeText(text, 0, y);
  pen.fillStyle = color;
  pen.fillText(text, 0, y);
}

function disc(pen: CanvasRenderingContext2D, x: number, y: number, radius: number) {
  pen.beginPath();
  pen.arc(x, y, radius, 0, 2 * Math.PI);
}

const AXIS_RADIUS = NODE_RADIUS + 6;
const BADGE_RADIUS = 4.5;

function badgeSpots(colors: string[]) {
  return colors.slice(0, 5).map((color, i) => {
    const angle = -Math.PI / 2 + (i * Math.PI) / 5;
    return { color, x: NODE_RADIUS * Math.cos(angle), y: NODE_RADIUS * Math.sin(angle) };
  });
}

/** 人物の絵の中の位置（丸の中心が原点）が、丸・軸の輪・所属の印・名前の上にあるか。余白は含めない。 */
export function onPerson(
  { box }: Pick<LayoutNode, "box">,
  look: Pick<PersonLook, "axis" | "colors">,
  x: number,
  y: number,
): boolean {
  if (Math.hypot(x, y) <= (look.axis ? AXIS_RADIUS + 1 : NODE_RADIUS + 2)) return true;
  if (badgeSpots(look.colors).some((b) => Math.hypot(x - b.x, y - b.y) <= BADGE_RADIUS + 1)) return true;
  return Math.abs(x) <= box.halfWidth && y > NODE_RADIUS && y <= box.bottom;
}

/** 2Dと同じ見た目の人物。 */
export function personSprite({ box, lines }: LayoutNode, look: PersonLook, resolution: number): Sprite {
  const halfWidth = box.halfWidth + PADDING;
  const top = box.top + PADDING;
  return board([2 * halfWidth, top + box.bottom + PADDING, halfWidth, top], resolution, (pen) => {
    const color = look.colors[0] ?? "#94a3b8";
    disc(pen, 0, 0, NODE_RADIUS);
    pen.fillStyle = look.selected ? "#fef08a" : look.status === "dead" ? "#cbd5e1" : "#fff";
    pen.fill();
    pen.strokeStyle = color;
    pen.lineWidth = look.selected ? 4 : 2.5;
    if (look.status === "missing") pen.setLineDash([4, 3]);
    pen.stroke();
    pen.setLineDash([]);
    if (look.axis) {
      disc(pen, 0, 0, AXIS_RADIUS);
      pen.lineWidth = 1.5;
      pen.stroke();
    }
    pen.font = `600 14px ${FONT}`;
    pen.fillStyle = "#1e293b";
    pen.fillText(look.initial, 0, 5);
    for (const { color: badge, x, y } of badgeSpots(look.colors)) {
      disc(pen, x, y, BADGE_RADIUS);
      pen.fillStyle = badge;
      pen.fill();
      pen.strokeStyle = "#fff";
      pen.lineWidth = 1.5;
      pen.stroke();
    }
    pen.font = `${FONT_SIZE}px ${FONT}`;
    lines.forEach((line, i) => write(pen, line, NODE_RADIUS + (i + 1) * LINE_HEIGHT, "#1e293b"));
  });
}

/** 囲みや線の名前。人物や線に隠れないよう、常に手前へ描く。 */
export function labelSprite(text: string, color: string, size: number): Sprite {
  const halfWidth = textWidth(text, size) / 2 + PADDING;
  const sprite = board([2 * halfWidth, size * 2, halfWidth, size], 3, (pen) => {
    pen.font = `600 ${size}px ${FONT}`;
    write(pen, text, size * 0.36, color);
  });
  sprite.material.depthTest = false;
  sprite.renderOrder = 2;
  return sprite;
}
