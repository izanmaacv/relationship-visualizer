import {
  BoxGeometry,
  Color,
  ConeGeometry,
  DoubleSide,
  EdgesGeometry,
  Group,
  InstancedMesh,
  LineBasicMaterial,
  LineSegments,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  PerspectiveCamera,
  Quaternion,
  Raycaster,
  Scene,
  ShaderMaterial,
  SphereGeometry,
  Sprite,
  Vector2,
  Vector3,
  WebGLRenderer,
  type Material,
  type Object3D,
} from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { LineMaterial } from "three/addons/lines/LineMaterial.js";
import { LineSegments2 } from "three/addons/lines/LineSegments2.js";
import { LineSegmentsGeometry } from "three/addons/lines/LineSegmentsGeometry.js";
import { localize, textWidth } from "../layout/box.ts";
import { egoLayout, type EgoLayout } from "../layout/ego.ts";
import { arcPoints, clearSpot, freeSpot } from "../layout/route.ts";
import type { Box, LayoutEdge, LayoutNode, LayoutRegion, LayoutResult, Point } from "../layout/types.ts";
import type { DiagramProps } from "./Diagram.tsx";
import { hideGroups } from "./groupFilter.ts";
import { groupRelationNames, pickLabels, regionLabelPriority, type LabelBox } from "./labelDeclutter.ts";
import { pickRegion } from "./regionPicking.ts";
import { labelSprite, onPerson, personSprite, type PersonLook } from "./sprites.ts";
import { edgeColor } from "./style.ts";
import { clickSlop } from "./gesture.ts";
import {
  ANIMATION_MS,
  arrowEnd,
  badgeColors,
  categories,
  dashFor,
  edgeLabel,
  groupEdgeStyle,
} from "./style.ts";

const FIELD_OF_VIEW = 30;
/** 遠くの人物や名前は、この倍率までは大きくして読めるようにする */
const MAX_ENLARGE = 1.6;
const MAX_EDGE_LABELS = 30;
const FRONT = new Vector3(0, 0, 1);
const OBLIQUE = new Vector3(-0.5, 0.42, 1).normalize();
/** 選んだ人を中央に置くときの向き。輪がほぼ正面を向く */
const FACING = new Vector3(-0.22, 0.16, 1).normalize();
const FIT_MARGIN = 1.06;
const DIMMED = 0.1;
/** これより人数が多いときは、人物の絵を粗くしてメモリを抑える */
const DETAILED_PEOPLE = 300;
function pathMidpoint(points: Required<Point>[]): Required<Point> {
  const lengths = [0];
  for (let i = 1; i < points.length; i++) {
    const previous = points[i - 1]!;
    const current = points[i]!;
    lengths.push(
      lengths[i - 1]! +
        Math.hypot(current.x - previous.x, current.y - previous.y, current.z - previous.z),
    );
  }
  const halfway = lengths.at(-1)! / 2;
  for (let i = 1; i < points.length; i++) {
    if (lengths[i]! < halfway) continue;
    const before = points[i - 1]!;
    const after = points[i]!;
    const segment = lengths[i]! - lengths[i - 1]!;
    const along = segment === 0 ? 0 : (halfway - lengths[i - 1]!) / segment;
    return {
      x: before.x + (after.x - before.x) * along,
      y: before.y + (after.y - before.y) * along,
      z: before.z + (after.z - before.z) * along,
    };
  }
  return points.at(-1)!;
}

function groupEdgePath(a: LayoutRegion, b: LayoutRegion, curve: number) {
  const from = toVector(a);
  const to = toVector(b);
  const direction = to.clone().sub(from).normalize();
  const axis = Math.abs(direction.z) < 0.85 ? new Vector3(0, 0, 1) : new Vector3(0, 1, 0);
  const perpendicular = new Vector3().crossVectors(direction, axis).normalize();
  const start = from.clone().addScaledVector(direction, a.radius);
  const end = to.clone().addScaledVector(direction, -b.radius);
  const control = start.clone().add(end).multiplyScalar(0.5).addScaledVector(perpendicular, curve * 2);
  const points = Array.from({ length: 17 }, (_, index) => {
    const t = index / 16;
    const inverse = 1 - t;
    const point = start
      .clone()
      .multiplyScalar(inverse * inverse)
      .addScaledVector(control, 2 * inverse * t)
      .addScaledVector(end, t * t);
    return { x: point.x, y: -point.y, z: point.z };
  });
  const middle = start
    .clone()
    .multiplyScalar(0.25)
    .addScaledVector(control, 0.5)
    .addScaledVector(end, 0.25);
  return { points, start, end, middle };
}

/** 線の見た目。同じ見た目の線は1つにまとめて描く。 */
interface Stroke {
  points: Required<Point>[];
  color: string;
  width: number;
  dash?: string;
  opacity: number;
  arrow: "start" | "end" | undefined;
}

interface EdgeLabelCandidate {
  key: string;
  text: string;
  color: string;
  start: Vector3;
  end: Vector3;
  box: Box;
  requireLength: boolean;
  polyline?: LabelPolyline;
}

interface LabelPolyline {
  points: Vector3[];
  cumulative: number[];
  length: number;
}

type Content = Omit<DiagramProps, "onSelect" | "onSelectGroup">;

interface Viewpoint {
  target: Vector3;
  position: Vector3;
}

/** 表示中の人がいる分類の名前だけを残す。 */
const shownTitles = ({ titles }: EgoLayout, { nodes }: LayoutResult) => {
  const shown = new Set(nodes.map((n) => n.id));
  return titles.filter((t) => t.people.some((id) => shown.has(id)));
};
const directionOf = ({ target, position }: Viewpoint) => position.clone().sub(target).normalize();
const toVector = ({ x, y, z = 0 }: Point) => new Vector3(x, -y, z);

function labelSegment(
  points: Required<Point>[],
  path: boolean,
  childPath = false,
): Required<Point>[] | undefined {
  if (points.length < 2) return undefined;
  if (!path) {
    const start = Math.round((points.length - 1) * 0.3);
    const end = Math.round((points.length - 1) * 0.7);
    return points.slice(start, end + 1);
  }
  if (childPath) return [points.at(-2)!, points.at(-1)!];
  let longest = 0;
  let segment: [Required<Point>, Required<Point>] = [points[0]!, points[1]!];
  for (let i = 1; i < points.length; i++) {
    const from = points[i - 1]!;
    const to = points[i]!;
    const length = Math.hypot(to.x - from.x, to.y - from.y, to.z - from.z);
    if (length <= longest) continue;
    longest = length;
    segment = [from, to];
  }
  return segment;
}

function measurePolyline(points: Vector3[]): LabelPolyline {
  const cumulative = [0];
  for (let i = 1; i < points.length; i++) {
    cumulative.push(cumulative[i - 1]! + points[i - 1]!.distanceTo(points[i]!));
  }
  return { points, cumulative, length: cumulative.at(-1)! };
}

function pointOnPolyline(polyline: LabelPolyline, t: number): Vector3 {
  if (polyline.length === 0) return polyline.points[0]!.clone();
  const distance = polyline.length * t;
  let index = 1;
  while (index < polyline.cumulative.length - 1 && polyline.cumulative[index]! < distance) index++;
  const start = polyline.cumulative[index - 1]!;
  const segmentLength = polyline.cumulative[index]! - start;
  const along = segmentLength === 0 ? 0 : (distance - start) / segmentLength;
  return polyline.points[index - 1]!.clone().lerp(polyline.points[index]!, along);
}

/** 相関図・勢力図の3D描画。変化があったときだけ描き直す。 */
export class SpaceScene {
  private readonly renderer: WebGLRenderer;
  private readonly scene = new Scene();
  private readonly camera = new PerspectiveCamera(FIELD_OF_VIEW, 1, 1, 100_000);
  private readonly controls: OrbitControls;
  private readonly people = new Group();
  private readonly lines = new Group();
  private readonly surroundings = new Group();
  private readonly materials = new Materials();
  private readonly sprites = new Map<string, { look: string; sprite: Sprite }>();
  private regionMeshes: Mesh[] = [];
  private readonly resizes: ResizeObserver;
  private readonly abort = new AbortController();
  private content?: Content;
  private layout?: LayoutResult;
  /** 選んだ人を中央に置いているときだけ持つ */
  private ego?: EgoLayout & { id: string };
  /** 選ぶ前の視点。選択を外したときに戻す */
  private home?: Viewpoint & { layout: LayoutResult; untouched: boolean };
  /** 動いている途中の視点の行き先 */
  private goal?: Viewpoint;
  private nodes: LayoutNode[] = [];
  /** 陣営同士の関係名。見る向きに合わせて、線の上の空いた所へ動かす */
  private relationNames: {
    id: string;
    priority: number;
    label: Sprite;
    start: Vector3;
    end: Vector3;
    box: Box;
  }[] = [];
  private regionLabels: { region: LayoutRegion; title: Sprite; count: Sprite }[] = [];
  /** 相関図・家系図の関係名。画面内の空きと視点に合わせて毎フレーム置き直す */
  private edgeLabelCandidates: EdgeLabelCandidate[] = [];
  private edgeLabelSprites = new Map<string, Sprite>();
  private frame = 0;
  private animation = 0;
  /** 利用者が視点を動かしたら、大きさが変わっても合わせ直さない */
  private untouched = true;

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly onSelect: (id: string | undefined) => void,
    private readonly onSelectGroup: (id: string | undefined) => void,
  ) {
    this.renderer = new WebGLRenderer({ canvas, antialias: true, alpha: true });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    this.controls = new OrbitControls(this.camera, canvas);
    this.controls.zoomToCursor = true;
    this.controls.addEventListener("change", () => this.draw());
    this.controls.addEventListener("start", () => {
      if (this.animation) this.settle();
      this.untouched = false;
    });
    this.scene.add(this.surroundings, this.lines, this.people);
    this.resizes = new ResizeObserver(() => this.resize());
    this.resizes.observe(canvas.parentElement!);
    this.listen();
  }

  dispose() {
    this.abort.abort();
    this.resizes.disconnect();
    cancelAnimationFrame(this.frame);
    cancelAnimationFrame(this.animation);
    this.controls.dispose();
    for (const group of [this.people, this.lines, this.surroundings]) clear(group);
    this.edgeLabelSprites.clear();
    this.regionLabels = [];
    this.relationNames = [];
    this.materials.dispose();
    this.renderer.dispose();
  }

  update(content: Content) {
    const [before, wasEgo] = [this.content, this.ego];
    const { view, selected } = content;
    const from = new Map([...view.layout.nodes, ...this.nodes].map((n) => [n.key, n]));
    this.content = content;
    this.arrange();
    const { ego } = this;

    if (!before) {
      this.settle();
      this.look(ego ? FACING : OBLIQUE);
    } else if (ego && !wasEgo) {
      const { target, position } = this.goal ?? { target: this.controls.target, position: this.camera.position };
      this.home = {
        target: target.clone(),
        position: position.clone(),
        layout: before.view.layout,
        untouched: this.untouched,
      };
      this.move(from, this.viewFrom(FACING));
      this.untouched = true;
    } else if (wasEgo && !ego) {
      const { home } = this;
      this.home = undefined;
      const known = home?.layout === view.layout;
      const direction = home ? directionOf(home) : OBLIQUE;
      this.move(from, known ? home : this.viewFrom(direction));
      this.untouched = known ? home.untouched : true;
    } else if (before.view.layout === view.layout && selected === before.selected) {
      // タグで隠した人を戻したときは、画面の外に残らないよう視点だけを合わせる
      const more = this.layout!.nodes.length > this.nodes.length;
      if (more && this.untouched) this.move(from, this.viewFrom(this.direction()));
      else this.settle();
    } else if (ego) {
      const follow = this.untouched || selected !== wasEgo!.id;
      this.move(from, follow ? this.viewFrom(this.direction()) : undefined);
      this.untouched = follow;
    } else if (before.view.layout === view.layout) {
      this.settle();
    } else if (before.view.request.mode !== view.request.mode) {
      this.settle();
      this.look(this.direction());
    } else {
      this.move(from, this.untouched ? this.viewFrom(this.direction()) : undefined);
    }
  }

  /** 選んだ人の周りに表示できる人がいれば中央に置き、いなければ元の配置のままにする。 */
  private arrange() {
    const { view, selected, types, off } = this.content!;
    this.ego = undefined;
    this.layout = hideGroups(view, off);
    if (view.request.mode !== "network") return;
    // 隠した人の席も空けておき、タグを切り替えても残る人が動かないようにする
    const ego = selected === undefined ? undefined : egoLayout(view.layout, selected, types);
    if (!ego) return;
    const around = hideGroups({ ...view, layout: { nodes: ego.nodes, edges: ego.edges, regions: [], groupEdges: [] } }, off);
    if (around.nodes.length < 2) return;
    this.layout = around;
    this.ego = { ...ego, titles: shownTitles(ego, around), id: selected! };
  }

  zoom(factor: number) {
    this.untouched = false;
    const offset = this.camera.position.clone().sub(this.controls.target).multiplyScalar(factor);
    this.camera.position.copy(this.controls.target).add(offset);
    this.controls.update();
    this.draw();
  }

  fit() {
    this.look(this.direction());
  }

  front() {
    this.look(FRONT);
  }

  private direction() {
    return directionOf({ target: this.controls.target, position: this.camera.position });
  }

  /** direction の側から、表示中のすべてが収まる距離で見る。 */
  private look(direction: Vector3) {
    if (this.animation) this.settle();
    this.untouched = true;
    this.lookFrom(this.viewFrom(direction));
  }

  private lookFrom({ target, position }: Viewpoint) {
    this.goal = undefined;
    this.controls.target.copy(target);
    this.camera.position.copy(position);
    this.controls.update();
    this.draw();
  }

  private viewFrom(direction: Vector3): Viewpoint {
    const { nodes, regions, frames = [], directions = [] } = this.layout!;
    const balls = [
      ...nodes.map((n) => ({ at: toVector(n), radius: Math.max(n.box.halfWidth, n.box.bottom) })),
      ...directions.map((d) => ({ at: toVector(d), radius: d.box.halfWidth })),
      ...(this.ego?.titles ?? []).map((t) => ({ at: toVector(t), radius: 50 })),
      ...regions.map((r) => ({ at: toVector(r), radius: r.radius + 20 })),
      ...frames.flatMap((f) =>
        [-1, 1].flatMap((sx) =>
          [-1, 1].flatMap((sy) =>
            [-1, 1].map((sz) => ({
              at: toVector({ x: f.x + sx * f.halfWidth, y: f.y + sy * f.halfHeight, z: (f.z ?? 0) + sz * (f.halfDepth ?? 0) }),
              radius: 12,
            })),
          ),
        ),
      ),
    ];
    if (balls.length === 0) balls.push({ at: new Vector3(), radius: 200 });
    const right = new Vector3().crossVectors(new Vector3(0, 1, 0), direction).normalize();
    const up = new Vector3().crossVectors(direction, right);
    const middleOf = (axis: Vector3) => {
      const ends = balls.flatMap(({ at, radius }) => [at.dot(axis) - radius, at.dot(axis) + radius]);
      return (Math.min(...ends) + Math.max(...ends)) / 2;
    };
    const target = new Vector3()
      .addScaledVector(right, middleOf(right))
      .addScaledVector(up, middleOf(up))
      .addScaledVector(direction, middleOf(direction));
    const vertical = Math.tan((FIELD_OF_VIEW * Math.PI) / 360);
    const horizontal = vertical * this.camera.aspect;
    const distance = Math.max(
      ...balls.map(({ at, radius }) => {
        const offset = at.clone().sub(target);
        const [x, y] = [Math.abs(offset.dot(right)) + radius, Math.abs(offset.dot(up)) + radius];
        return offset.dot(direction) + FIT_MARGIN * Math.max(x / horizontal, y / vertical);
      }),
      300,
    );
    return { target, position: target.clone().addScaledVector(direction, distance) };
  }

  /** 前の位置から新しい位置へ動かす。goal があれば視点も動かす。 */
  private move(from: Map<string, LayoutNode>, goal?: Viewpoint) {
    const [target, position] = [this.controls.target.clone(), this.camera.position.clone()];
    this.goal = goal;
    const duration = matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : ANIMATION_MS;
    const began = performance.now();
    cancelAnimationFrame(this.animation);
    this.drawSurroundings();
    const step = (now: number) => {
      const t = duration === 0 ? 1 : Math.min(1, Math.max(0, now - began) / duration);
      const ease = 1 - (1 - t) ** 3;
      const mix = (a = 0, b = 0) => a + (b - a) * ease;
      this.nodes = this.layout!.nodes.map((n) => {
        const old = from.get(n.key);
        return old ? { ...n, x: mix(old.x, n.x), y: mix(old.y, n.y), z: mix(old.z, n.z) } : n;
      });
      this.drawPeople();
      this.drawLines();
      if (goal) {
        this.controls.target.lerpVectors(target, goal.target, ease);
        this.camera.position.lerpVectors(position, goal.position, ease);
        this.controls.update();
      }
      this.draw();
      this.animation = t < 1 ? requestAnimationFrame(step) : 0;
      if (t === 1) this.goal = undefined;
    };
    step(began);
  }

  private settle() {
    if (!this.layout) return;
    cancelAnimationFrame(this.animation);
    this.animation = 0;
    this.nodes = this.layout.nodes;
    this.drawSurroundings();
    this.drawPeople();
    this.drawLines();
    if (this.goal) this.lookFrom(this.goal);
    else this.draw();
  }

  private draw() {
    cancelAnimationFrame(this.frame);
    this.frame = requestAnimationFrame(() => this.render());
  }

  private render() {
    const pixelsPerUnit = this.canvas.clientHeight / (2 * Math.tan((FIELD_OF_VIEW * Math.PI) / 360));
    this.placeRelationNames(pixelsPerUnit);
    for (const group of [this.people, this.lines, this.surroundings]) {
      for (const child of group.children) {
        if (!(child instanceof Sprite)) continue;
        const enlarge = this.camera.position.distanceTo(child.position) / pixelsPerUnit;
        const { width, height } = child.userData as { width: number; height: number };
        child.scale.set(width, height, 1).multiplyScalar(Math.min(MAX_ENLARGE, Math.max(1, enlarge)));
      }
    }
    this.renderer.render(this.scene, this.camera);
  }

  private placeRelationNames(pixelsPerUnit: number) {
    this.camera.updateMatrixWorld();
    const onScreen = (at: Vector3, box: Box) => {
      const seen = at.clone().applyMatrix4(this.camera.matrixWorldInverse);
      const depth = -seen.z;
      const scale = pixelsPerUnit / depth;
      const size = scale * Math.min(MAX_ENLARGE, Math.max(1, this.camera.position.distanceTo(at) / pixelsPerUnit));
      return {
        x: seen.x * scale,
        y: -seen.y * scale,
        depth,
        box: { halfWidth: box.halfWidth * size, top: box.top * size, bottom: box.bottom * size },
      };
    };
    const { clientWidth, clientHeight } = this.canvas;
    const bounds = { halfWidth: clientWidth / 2, halfHeight: clientHeight / 2 };
    const onCanvas = ({ x, y, box }: Point & { box: Box }) =>
      x + box.halfWidth >= -clientWidth / 2 &&
      x - box.halfWidth <= clientWidth / 2 &&
      y + box.bottom >= -clientHeight / 2 &&
      y - box.top <= clientHeight / 2;
    const projectSprite = (sprite: Sprite, position = sprite.position) => {
      const { width, height } = sprite.userData as { width: number; height: number };
      const projected = onScreen(position, {
        halfWidth: width / 2,
        top: height / 4,
        bottom: height / 4,
      });
      projected.x += (0.5 - sprite.center.x) * projected.box.halfWidth * 2;
      return projected;
    };
    const scaleAt = (position: Vector3) =>
      Math.min(MAX_ENLARGE, Math.max(1, this.camera.position.distanceTo(position) / pixelsPerUnit));
    const regionAnchors = new Map<string, { title: Vector3; count: Vector3 }[]>();
    const regionBoxes: LabelBox[] = this.regionLabels.flatMap(({ region, title, count }) => {
      const titleHeight = (title.userData as { height: number }).height;
      const anchors = [
        toVector({ ...region, y: region.y - region.radius + 12 }),
        toVector(region),
        toVector({ ...region, y: region.y + region.radius - 12 }),
      ];
      const candidates = anchors.map((titlePosition) => {
        const countPosition = titlePosition.clone();
        countPosition.y -= titleHeight * scaleAt(titlePosition) + 4;
        const titleAt = projectSprite(title, titlePosition);
        const countAt = projectSprite(count, countPosition);
        if (titleAt.depth <= 0 || countAt.depth <= 0) {
          return { title: titlePosition, count: countPosition };
        }
        const left = Math.min(titleAt.x - titleAt.box.halfWidth, countAt.x - countAt.box.halfWidth);
        const right = Math.max(titleAt.x + titleAt.box.halfWidth, countAt.x + countAt.box.halfWidth);
        const top = Math.min(titleAt.y - titleAt.box.top, countAt.y - countAt.box.top);
        const bottom = Math.max(titleAt.y + titleAt.box.bottom, countAt.y + countAt.box.bottom);
        const y = (top + bottom) / 2;
        return {
          title: titlePosition,
          count: countPosition,
          box: {
            x: (left + right) / 2,
            y,
            halfWidth: (right - left) / 2,
            top: y - top,
            bottom: bottom - y,
          },
        };
      });
      regionAnchors.set(region.groupId, candidates);
      const primary = candidates[0]?.box;
      const placeholder = primary ?? candidates.find(({ box }) => box)?.box;
      if (!placeholder) return [];
      return [
        {
          id: region.groupId,
          x: primary?.x ?? Infinity,
          y: primary?.y ?? Infinity,
          halfWidth: placeholder.halfWidth,
          top: placeholder.top,
          bottom: placeholder.bottom,
          priority: regionLabelPriority({
            selected: region.groupId === this.content?.selectedGroup,
            frontDistance: this.camera.position.distanceTo(toVector(region)) - region.radius,
            count: region.count,
          }),
          alternatives: candidates.slice(1).map(({ box }) =>
            box
              ? {
                  x: box.x,
                  y: box.y,
                  halfWidth: box.halfWidth,
                  top: box.top,
                  bottom: box.bottom,
                }
              : { x: Infinity, y: Infinity },
          ),
        },
      ];
    });
    const keptRegionLabels = pickLabels(regionBoxes, bounds);
    for (const { region, title, count } of this.regionLabels) {
      const index = keptRegionLabels.get(region.groupId);
      const anchor = index === undefined ? undefined : regionAnchors.get(region.groupId)?.[index];
      title.visible = count.visible = anchor !== undefined;
      if (anchor) {
        title.position.copy(anchor.title);
        count.position.copy(anchor.count);
      }
    }
    const fixed = regionBoxes.flatMap((regionBox) => {
      const index = keptRegionLabels.get(regionBox.id);
      if (index === undefined) return [];
      const position =
        index === 0 ? regionBox : regionBox.alternatives?.[index - 1];
      return position
        ? [
            {
              x: position.x,
              y: position.y,
              halfWidth: position.halfWidth ?? regionBox.halfWidth,
              top: position.top ?? regionBox.top,
              bottom: position.bottom ?? regionBox.bottom,
            },
          ]
        : [];
    });
    const people = this.nodes
      .map((n) => onScreen(toVector(n), n.box))
      .filter((person) => person.depth > 0 && onCanvas(person));
    const titles = this.surroundings.children
      .filter((child): child is Sprite => child instanceof Sprite && child.visible)
      .map((sprite) => projectSprite(sprite))
      .filter((title) => title.depth > 0 && onCanvas(title));
    const visible = ({ x, y, box }: Point & { box: Box }) =>
      Math.abs(x) + box.halfWidth <= clientWidth / 2 &&
      y - box.top >= -clientHeight / 2 &&
      y + box.bottom <= clientHeight / 2;
    for (const { label } of this.relationNames) label.visible = false;
    const positionedNames = new Set<string>();
    for (const { id, label, start, end, box } of this.relationNames) {
      const [from, to] = [onScreen(start, box), onScreen(end, box)];
      if (from.depth <= 0 || to.depth <= 0) continue;
      const larger = from.depth < to.depth ? from.box : to.box;
      const spot = clearSpot(from, to, people, larger, { titles, visible });
      // 画面上の割合を、遠近を考えて空間での割合に直す
      const along = (spot * from.depth) / (to.depth + spot * (from.depth - to.depth));
      label.position.lerpVectors(start, end, along);
      positionedNames.add(id);
    }
    const relationBoxes: LabelBox[] = this.relationNames.flatMap(({ id, priority, label, box }) => {
      if (!positionedNames.has(id)) return [];
      const at = onScreen(label.position, box);
      return at.depth > 0 && onCanvas(at)
        ? [
            {
              id,
              priority,
              x: at.x,
              y: at.y,
              halfWidth: at.box.halfWidth,
              top: at.box.top,
              bottom: at.box.bottom,
            },
          ]
        : [];
    });
    const keptRelationNames = pickLabels(relationBoxes, bounds, fixed);
    for (const { id, label } of this.relationNames) label.visible = keptRelationNames.has(id);
    const placed: { x: number; y: number; box: Box }[] = this.relationNames.flatMap(({ label, box }) => {
      if (!label.visible) return [];
      const at = onScreen(label.position, box);
      return at.depth > 0 && onCanvas(at) ? [{ x: at.x, y: at.y, box: at.box }] : [];
    });
    const obstacles = [...people, ...titles, ...placed];
    for (const label of this.edgeLabelSprites.values()) label.visible = false;
    let shown = 0;
    for (const { key, text, color, start, end, box, requireLength, polyline } of this.edgeLabelCandidates) {
      if (shown >= MAX_EDGE_LABELS) break;
      const projected = polyline
        ? polyline.points.map((point) => onScreen(point, box))
        : [onScreen(start, box), onScreen(end, box)];
      const from = projected[0]!;
      const to = projected.at(-1)!;
      if (from.depth <= 0 || to.depth <= 0) continue;
      const length = projected.slice(1).reduce(
        (sum, point, i) => sum + Math.hypot(point.x - projected[i]!.x, point.y - projected[i]!.y),
        0,
      );
      const largest = {
        halfWidth: Math.max(...projected.map((point) => point.box.halfWidth)),
        top: Math.max(...projected.map((point) => point.box.top)),
        bottom: Math.max(...projected.map((point) => point.box.bottom)),
      };
      const minX = Math.min(...projected.map(({ x }) => x)) - largest.halfWidth;
      const maxX = Math.max(...projected.map(({ x }) => x)) + largest.halfWidth;
      const minY = Math.min(...projected.map(({ y }) => y)) - largest.top;
      const maxY = Math.max(...projected.map(({ y }) => y)) + largest.bottom;
      const nearby = obstacles.filter(
        (obstacle) =>
          obstacle.x + obstacle.box.halfWidth >= minX &&
          obstacle.x - obstacle.box.halfWidth <= maxX &&
          obstacle.y + obstacle.box.bottom >= minY &&
          obstacle.y - obstacle.box.top <= maxY,
      );
      const pointAt = polyline
        ? (t: number) => {
            const point = onScreen(pointOnPolyline(polyline, t), box);
            return { x: point.x, y: point.y };
          }
        : undefined;
      const eligible = (candidate: Point & { box: Box }, t: number) => {
        if (length === 0 || !visible(candidate)) return false;
        const along = (t * from.depth) / (to.depth + t * (from.depth - to.depth));
        const position = polyline ? pointOnPolyline(polyline, t) : start.clone().lerp(end, along);
        const at = onScreen(position, box);
        return (
          this.camera.position.distanceTo(position) / pixelsPerUnit <= MAX_ENLARGE &&
          at.depth > 0 &&
          visible(at) &&
          (!requireLength || length >= at.box.halfWidth * 2 + 16)
        );
      };
      const spot = freeSpot(from, to, nearby, largest, eligible, pointAt);
      if (spot === undefined) continue;
      // 画面上の割合を、遠近を考えて空間での割合に直す
      const along = (spot * from.depth) / (to.depth + spot * (from.depth - to.depth));
      const position = polyline ? pointOnPolyline(polyline, spot) : start.clone().lerp(end, along);
      const at = onScreen(position, box);
      let sprite = this.edgeLabelSprites.get(key);
      if (!sprite) {
        sprite = labelSprite(text, color, 12);
        this.edgeLabelSprites.set(key, sprite);
        this.lines.add(sprite);
      }
      sprite.position.copy(position);
      sprite.visible = true;
      obstacles.push({ x: at.x, y: at.y, box: at.box });
      shown++;
    }
  }

  private resize() {
    const { clientWidth: width, clientHeight: height } = this.canvas.parentElement!;
    if (width === 0 || height === 0) return;
    this.renderer.setSize(width, height, false);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    if (this.untouched && this.content) {
      if (this.animation && this.goal) Object.assign(this.goal, this.viewFrom(directionOf(this.goal)));
      else this.look(this.direction());
    }
    this.render();
  }

  private focus() {
    const { selected } = this.content!;
    const active = this.nodes.some((n) => n.id === selected) ? selected : undefined;
    const idOf = new Map(this.nodes.map((n) => [n.key, n.id]));
    const touching = new Set(
      this.layout!.edges.filter((e) => active && [e.source, e.target].some((key) => idOf.get(key) === active)),
    );
    const related = new Set([...touching].flatMap((e) => [idOf.get(e.source), idOf.get(e.target)]));
    return { active, touching, related };
  }

  private drawPeople() {
    const { view } = this.content!;
    const { lang } = view.request;
    const { active, related } = this.focus();
    const people = new Map(view.snapshot.characters.map((c) => [c.id, c]));
    const badges = badgeColors(this.ego ? { ...view, layout: { ...view.layout, regions: [] } } : view);
    const axis = new Set(view.layout.axis);
    const resolution = view.layout.nodes.length > DETAILED_PEOPLE ? 1.5 : 3;
    const shown = new Set<string>();
    for (const node of this.nodes) {
      const person = people.get(node.id)!;
      const style = {
        initial: [...localize(person.name, lang)][0] ?? "",
        colors: badges.get(node.id) ?? [],
        status: person.status,
        axis: axis.has(node.id),
        selected: node.id === active,
      };
      const look = JSON.stringify([style, node.lines, resolution]);
      let known = this.sprites.get(node.key);
      if (known?.look !== look) {
        if (known) discard(known.sprite);
        known = { look, sprite: personSprite(node, style, resolution) };
        Object.assign(known.sprite.userData, { id: node.id, key: node.key, style });
        this.sprites.set(node.key, known);
        this.people.add(known.sprite);
      }
      const dimmed = active !== undefined && !related.has(node.id) && node.id !== active;
      known.sprite.position.copy(toVector(node));
      known.sprite.material.opacity = dimmed ? 0.25 : 1;
      known.sprite.material.depthWrite = !dimmed;
      shown.add(node.key);
    }
    for (const [key, { sprite }] of this.sprites) {
      if (shown.has(key)) continue;
      discard(sprite);
      this.sprites.delete(key);
    }
  }

  private drawLines() {
    clear(this.lines);
    this.relationNames = [];
    this.edgeLabelCandidates = [];
    this.edgeLabelSprites.clear();
    const { view, types } = this.content!;
    const { lang, mode } = view.request;
    const { active, touching } = this.focus();
    const byKey = new Map(this.nodes.map((n) => [n.key, n]));
    const strokes: Stroke[] = [];
    const drawnEdges: { edge: LayoutEdge; points: Required<Point>[] }[] = [];
    for (const edge of this.layout!.edges) {
      const highlighted = touching.has(edge);
      if (mode === "faction" && !highlighted) continue;
      const type = types[edge.type]!;
      const path = this.ego ? undefined : edge.path;
      const points = path
        ? path.map((point) => ({ ...point, z: point.z ?? 0 }))
        : arcPoints(byKey.get(edge.source)!, byKey.get(edge.target)!, edge.curve, this.ego && highlighted ? 0 : undefined);
      strokes.push({
        points,
        color: edgeColor(edge, type),
        width: (highlighted ? 3 : 1.8) + (type.line === "double" ? 2 : 0),
        dash: dashFor(type.line, edge.type, edge.kind),
        opacity: active !== undefined && !highlighted ? DIMMED : 1,
        arrow: path ? undefined : arrowEnd(type),
      });
      drawnEdges.push({ edge, points });
      if (highlighted) {
        const label = labelSprite(localize(edgeLabel(edge, type), lang), edgeColor(edge, type), 12);
        label.position.copy(toVector(path ? pathMidpoint(points) : points[Math.floor(points.length / 2)]!));
        this.lines.add(label);
      }
    }
    if (active === undefined && mode !== "faction") {
      const named = new Set<string>();
      for (const { edge, points } of [...drawnEdges].sort(
        (a, b) => (b.edge.strength ?? 0) - (a.edge.strength ?? 0),
      )) {
        const type = types[edge.type]!;
        const text = localize(edgeLabel(edge, type), lang);
        if (edge.type === "child_of" && edge.path) {
          const name = `${edge.source}|${text}`;
          if (named.has(name)) continue;
          named.add(name);
        }
        const childPath = edge.type === "child_of" && edge.path !== undefined;
        const segment = labelSegment(points, edge.path !== undefined, childPath);
        if (!segment) continue;
        const route = segment.map(toVector);
        const polyline = edge.path === undefined ? measurePolyline(route) : undefined;
        this.edgeLabelCandidates.push({
          key: edge.key,
          text,
          color: edgeColor(edge, type),
          start: route[0]!,
          end: route.at(-1)!,
          box: { halfWidth: textWidth(text, 12) / 2 + 10, top: 12, bottom: 12 },
          requireLength: !childPath,
          polyline,
        });
      }
    }
    strokes.push(...this.groupStrokes(lang));
    for (const group of Map.groupBy(strokes, (s) => [s.width, s.dash, s.opacity].join("|")).values()) {
      this.lines.add(strokeLines(group, this.materials), ...strokeArrows(group, this.materials));
    }
  }

  /** 囲みの表面同士を結ぶ、陣営の関係の線。 */
  private groupStrokes(lang: string): Stroke[] {
    const regions = new Map(this.layout!.regions.map((r) => [r.groupId, r]));
    const { selectedGroup, showDerived = true } = this.content!;
    const edges = this.layout!.groupEdges.filter((edge) => showDerived || !edge.derived);
    const namedEdges = groupRelationNames(edges, selectedGroup);
    const namedKeys = new Set(namedEdges.map(({ key }) => key));
    const strength = (edge: (typeof edges)[number]) =>
      edge.derived?.count ?? groupEdgeStyle(edge).width;
    const maxStrength = namedEdges.reduce((maximum, edge) => Math.max(maximum, strength(edge)), 0);
    return edges.flatMap((edge) => {
      const [a, b] = [regions.get(edge.source), regions.get(edge.target)];
      if (!a || !b) return [];
      const from = toVector(a);
      const to = toVector(b);
      const distance = from.distanceTo(to);
      if (distance <= Math.max(a.radius, b.radius)) return [];
      const style = groupEdgeStyle(edge);
      const path = groupEdgePath(a, b, edge.curve ?? 0);
      if (namedKeys.has(edge.key)) {
        const text = localize(style.label, lang);
        const label = labelSprite(text, style.color, 16);
        const box = { halfWidth: textWidth(text, 16) / 2, top: 8, bottom: 8 };
        label.position.copy(path.middle);
        this.lines.add(label);
        this.relationNames.push({
          id: edge.key,
          priority: edge.derived
            ? maxStrength + edge.derived.count
            : 2 * maxStrength + style.width,
          label,
          start: path.start,
          end: path.end,
          box,
        });
      }
      const highlighted = edge.source === selectedGroup || edge.target === selectedGroup;
      return [
        {
          points: path.points,
          color: style.color,
          width: style.width,
          dash: style.dash,
          opacity: style.opacity * (selectedGroup && !highlighted ? DIMMED : 1),
          arrow: edge.type === "subject_of" ? "end" : undefined,
        },
      ];
    });
  }

  private drawSurroundings() {
    clear(this.surroundings);
    this.regionMeshes = [];
    this.regionLabels = [];
    const { view } = this.content!;
    const { regions, frames = [], directions = [] } = this.layout!;
    const groups = new Map(view.snapshot.groups.map((g) => [g.id, g]));
    const title = (id: string, at: Point, size: number) => {
      const group = groups.get(id);
      const name = group
        ? localize(group.name, view.request.lang)
        : view.request.lang === "ja"
          ? "所属なし"
          : "Unassigned";
      const sprite = labelSprite(name, group?.color ?? "#64748b", size);
      sprite.position.copy(toVector(at));
      this.surroundings.add(sprite);
      return sprite;
    };
    for (const region of regions) {
      const group = groups.get(region.groupId);
      const sphere = ball(region.radius, group?.color ?? "#94a3b8", toVector(region), this.materials);
      sphere.userData.groupId = region.groupId;
      sphere.userData.depth = region.depth;
      sphere.userData.radius = region.radius;
      this.regionMeshes.push(sphere);
      this.surroundings.add(sphere);
      const labelAt = { ...region, y: region.y - region.radius + 12 };
      const regionTitle = title(region.groupId, labelAt, region.depth === 0 ? 18 : 13);
      const countLabel = labelSprite(
        `${region.count} ${view.request.lang === "ja" ? "人" : region.count === 1 ? "person" : "people"}`,
        group?.color ?? "#64748b",
        region.depth === 0 ? 13 : 11,
      );
      countLabel.position.copy(toVector(labelAt));
      this.surroundings.add(countLabel);
      this.regionLabels.push({ region, title: regionTitle, count: countLabel });
    }
    for (const frame of frames) {
      const { x, y, z = 0, halfWidth, halfHeight, halfDepth = 1, depth } = frame;
      const { color } = groups.get(frame.groupId)!;
      const size: [number, number, number] = [2 * halfWidth, 2 * halfHeight, 2 * halfDepth];
      this.surroundings.add(...crate(size, color, toVector(frame), depth === 0, this.materials));
      const label = title(
        frame.groupId,
        { x: x - halfWidth, y: y - halfHeight - (depth === 0 ? 14 : -12), z: z - halfDepth },
        depth === 0 ? 20 : 15,
      );
      label.center.x = 0.08;
    }
    for (const direction of directions) title(direction.groupId, direction, 18);
    for (const at of this.ego?.titles ?? []) {
      const { label, color } = categories[at.category];
      const sprite = labelSprite(localize(label, view.request.lang), color, 20);
      sprite.position.copy(toVector(at));
      this.surroundings.add(sprite);
    }
  }

  private listen() {
    const { canvas } = this;
    const { signal } = this.abort;
    let pressed: { x: number; y: number } | undefined;
    canvas.addEventListener(
      "pointerdown",
      // 2本目の指が触れたら拡大や移動なので、選択とは見なさない
      (e) => (pressed = e.isPrimary ? { x: e.clientX, y: e.clientY } : undefined),
      { signal },
    );
    canvas.addEventListener(
      "pointerup",
      (e) => {
        const still = pressed && Math.hypot(e.clientX - pressed.x, e.clientY - pressed.y) < clickSlop(e);
        pressed = undefined;
        if (!still || e.button !== 0) return;
        if (this.content?.view.request.mode === "faction") this.onSelectGroup(this.groupAt(e));
        else this.onSelect(this.personAt(e));
      },
      { signal },
    );
    canvas.addEventListener(
      "pointermove",
      (e) => {
        if (e.buttons !== 0) return;
        const target =
          this.content?.view.request.mode === "faction" ? this.groupAt(e) : this.personAt(e);
        canvas.style.cursor = target ? "pointer" : "grab";
      },
      { signal },
    );
  }

  private personAt(event: PointerEvent): string | undefined {
    const rect = this.canvas.getBoundingClientRect();
    const at = new Vector2(
      ((event.clientX - rect.left) / rect.width) * 2 - 1,
      1 - ((event.clientY - rect.top) / rect.height) * 2,
    );
    const ray = new Raycaster();
    ray.setFromCamera(at, this.camera);
    const byKey = new Map(this.nodes.map((n) => [n.key, n]));
    const hits = ray.intersectObjects(this.people.children, false).filter(({ object, uv }) => {
      const { center, userData } = object as Sprite;
      const node = byKey.get(userData.key as string);
      const [x, y] = [(uv!.x - center.x) * userData.width, (center.y - uv!.y) * userData.height];
      return node && onPerson(node, userData.style as PersonLook, x, y);
    });
    const solid = hits.find((h) => (h.object as Sprite).material.opacity === 1) ?? hits[0];
    return solid?.object.userData.id as string | undefined;
  }

  private groupAt(event: PointerEvent): string | undefined {
    if (this.regionMeshes.length === 0) return undefined;
    const rect = this.canvas.getBoundingClientRect();
    const at = new Vector2(
      ((event.clientX - rect.left) / rect.width) * 2 - 1,
      1 - ((event.clientY - rect.top) / rect.height) * 2,
    );
    const ray = new Raycaster();
    ray.setFromCamera(at, this.camera);
    return pickRegion(
      ray.intersectObjects(this.regionMeshes, false).map(({ object }) => ({
        groupId: object.userData.groupId as string,
        depth: object.userData.depth as number,
        radius: object.userData.radius as number,
      })),
    );
  }
}

/** 同じ見た目の素材を使い回す。破棄すると描画プログラムの作り直しで画面が止まるため、場面を閉じるまで残す。 */
class Materials {
  private readonly made = new Map<string, Material>();

  get<T extends Material>(key: string, make: () => T): T {
    const known = this.made.get(key) as T | undefined;
    if (known) return known;
    const material = make();
    this.made.set(key, material);
    return material;
  }

  dispose() {
    for (const material of this.made.values()) material.dispose();
    this.made.clear();
  }
}

function strokeLines(strokes: Stroke[], materials: Materials): LineSegments2 {
  const positions: number[] = [];
  const colors: number[] = [];
  for (const { points, color } of strokes) {
    const { r, g, b } = new Color(color);
    points.slice(1).forEach((to, i) => {
      const from = points[i]!;
      positions.push(from.x, -from.y, from.z, to.x, -to.y, to.z);
      colors.push(r, g, b, r, g, b);
    });
  }
  const geometry = new LineSegmentsGeometry().setPositions(positions).setColors(colors);
  const { width, dash, opacity } = strokes[0]!;
  const [dashSize, gapSize] = (dash ?? "").split(" ").map(Number);
  const material = materials.get(
    `line ${width} ${dash} ${opacity}`,
    () =>
      new LineMaterial({
        linewidth: width,
        vertexColors: true,
        transparent: opacity < 1,
        opacity,
        depthWrite: opacity === 1,
        ...(dash && { dashed: true, dashSize, gapSize }),
      }),
  );
  const lines = new LineSegments2(geometry, material);
  if (dash) lines.computeLineDistances();
  return lines;
}

function strokeArrows(strokes: Stroke[], materials: Materials): InstancedMesh[] {
  const directed = strokes.filter((s) => s.arrow !== undefined);
  if (directed.length === 0) return [];
  const { opacity } = strokes[0]!;
  const material = materials.get(`arrow ${opacity}`, () => new MeshBasicMaterial({ transparent: opacity < 1, opacity }));
  const mesh = new InstancedMesh(new ConeGeometry(4.5, 12, 12), material, directed.length);
  directed.forEach(({ points, color, arrow }, i) => {
    const ends = arrow === "start" ? points.slice(0, 2).reverse() : points.slice(-2);
    const [before, tip] = ends.map(toVector) as [Vector3, Vector3];
    const heading = tip.clone().sub(before).normalize();
    const turn = new Quaternion().setFromUnitVectors(new Vector3(0, 1, 0), heading);
    mesh.setMatrixAt(i, new Matrix4().compose(tip.addScaledVector(heading, -4), turn, new Vector3(1, 1, 1)));
    mesh.setColorAt(i, new Color(color));
  });
  return [mesh];
}

/** ふちだけが濃く見える半透明の球。 */
function ball(radius: number, color: string, at: Vector3, materials: Materials): Mesh {
  const material = materials.get(`ball ${color}`, () => new ShaderMaterial({
    uniforms: { color: { value: new Color(color) } },
    vertexShader: `
      varying float facing;
      void main() {
        vec4 seen = modelViewMatrix * vec4(position, 1.0);
        facing = abs(dot(normalize(normalMatrix * normal), normalize(-seen.xyz)));
        gl_Position = projectionMatrix * seen;
      }`,
    fragmentShader: `
      uniform vec3 color;
      varying float facing;
      void main() {
        gl_FragColor = vec4(color, 0.05 + 0.5 * pow(1.0 - facing, 4.0));
        #include <colorspace_fragment>
      }`,
    transparent: true,
    depthWrite: false,
  }));
  const mesh = new Mesh(new SphereGeometry(radius, 64, 40), material);
  mesh.position.copy(at);
  mesh.renderOrder = -1;
  return mesh;
}

function crate(
  size: [number, number, number],
  color: string,
  at: Vector3,
  outer: boolean,
  materials: Materials,
): Object3D[] {
  const box = new BoxGeometry(...size);
  const fill = new Mesh(
    box,
    materials.get(
      `crate ${color} ${outer}`,
      () =>
        new MeshBasicMaterial({ color, transparent: true, opacity: outer ? 0.03 : 0.05, side: DoubleSide, depthWrite: false }),
    ),
  );
  const rim = new LineSegments(
    new EdgesGeometry(box),
    materials.get(
      `rim ${color} ${outer}`,
      () => new LineBasicMaterial({ color, transparent: true, opacity: outer ? 0.9 : 0.5, depthWrite: false }),
    ),
  );
  for (const part of [fill, rim]) {
    part.position.copy(at);
    part.renderOrder = -1;
  }
  return [fill, rim];
}

function discard(object: Object3D) {
  object.removeFromParent();
  if (object instanceof Sprite) {
    object.material.map?.dispose();
    object.material.dispose();
  } else {
    (object as Mesh).geometry.dispose();
    if (object instanceof InstancedMesh) object.dispose();
  }
}

function clear(group: Group) {
  for (const child of [...group.children]) discard(child);
}
