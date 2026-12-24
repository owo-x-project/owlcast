import type { Chart, Diagram, DiagramLine, DiagramNode } from "../model/types.ts";

export type Point = [number, number];
/** 左、上、幅、高さ */
export type Box = [number, number, number, number];

const NODE_HEIGHT = 80;
const NODE_WIDTH = 240;
const ICON_NODE_HEIGHT = 120;
/** アイコンの形のノードの、真ん中から、線の付くアイコンの縁まで */
const ICON_REACH = 34;
export const NAME_SIZE = 20;
export const NOTE_SIZE = 16;
export const FRAME_SIZE = 18;
export const LANE_HEIGHT = 160;
export const LANE_LABEL_WIDTH = 160;

const nodeOf = (figure: Diagram, id: string) => figure.nodes.find((node) => node.id === id)!;

/** 札でなく、アイコンの下に名前を置く形か */
export const isBare = (figure: Diagram, node: DiagramNode) =>
  figure["node-shape"] === "icon" && node.icon !== undefined;

export function nodeBox(figure: Diagram, id: string): Box {
  const node = nodeOf(figure, id);
  const [x, y] = node.at;
  const height = isBare(figure, node) ? ICON_NODE_HEIGHT : NODE_HEIGHT;
  return [x, y, figure["node-width"] ?? NODE_WIDTH, height];
}

/** ノードの中の、線がよける所。アイコンの形では、アイコンと文字だけ */
export function nodeParts(figure: Diagram, id: string): Box[] {
  const [box, node] = [nodeBox(figure, id), nodeOf(figure, id)];
  if (!isBare(figure, node)) return [box];
  const [x, y, w] = box;
  const middle = x + w / 2;
  const text = Math.max(textWidth(node.label) * NAME_SIZE, textWidth(node.note ?? "") * NOTE_SIZE);
  return [
    [middle - ICON_REACH, y + 6, ICON_REACH * 2, 64],
    [middle - text / 2, y + 70, text, node.note ? 46 : 24],
  ];
}

/** 色のある枠は、左上の角にアイコンと名前を詰めて置く */
export function frameLabelBox(frame: NonNullable<Diagram["frames"]>[number]): Box {
  const {
    box: [x, y],
    label,
    color,
    icon,
  } = frame;
  const width = textWidth(label) * FRAME_SIZE;
  return color ? [x, y, (icon ? 44 : 12) + width, 32] : [x + 20, y + 14, width, FRAME_SIZE + 2];
}

/** 線の通る点。札かアイコンの縁の真ん中から、via を通って、縁の真ん中まで。 */
export function linePoints(figure: Diagram, id: string): Point[] {
  const { from, to, via = [] } = figure.lines!.find((line) => line.id === id)!;
  // 札とアイコンの形は、真ん中の高さが同じ
  const middle = (id: string): Point => {
    const [x, y, w] = nodeBox(figure, id);
    return [x + w / 2, y + NODE_HEIGHT / 2];
  };
  /** next に近い、横か縦の離れている向きの縁 */
  const edge = (id: string, next: Point): Point => {
    const [x, y] = middle(id);
    const [dx, dy] = [next[0] - x, next[1] - y];
    const parts = nodeParts(figure, id);
    const [[left, top, width]] = parts;
    const [, lastTop, , lastHeight] = parts.at(-1)!;
    if (Math.abs(dx) >= Math.abs(dy)) return [dx < 0 ? left : dx ? left + width : x, y];
    return [x, dy < 0 ? top : lastTop + lastHeight + (parts.length > 1 ? 2 : 0)];
  };
  const points = via as Point[];
  return [edge(from, points[0] ?? middle(to)), ...points, edge(to, points.at(-1) ?? middle(from))];
}

export const segments = (points: Point[]): [Point, Point][] =>
  points.slice(1).map((point, i) => [points[i], point]);

const lengthOf = ([a, b]: [Point, Point]) => Math.hypot(b[0] - a[0], b[1] - a[1]);

/** 折れ線の上の、長さの割合 p（0 から 1）の点 */
export function along(points: Point[], p: number): Point {
  const parts = segments(points);
  let left = p * parts.reduce((sum, part) => sum + lengthOf(part), 0);
  for (const part of parts) {
    const length = lengthOf(part);
    if (left <= length && length > 0) {
      const [a, b] = part;
      return [a[0] + ((b[0] - a[0]) * left) / length, a[1] + ((b[1] - a[1]) * left) / length];
    }
    left -= length;
  }
  return points.at(-1)!;
}

/** 全角 1 文字分を 1 とした幅。書体で変わるので、広めに見積もる */
export const textWidth = (text: string): number =>
  [...text].reduce(
    (sum, c) => sum + (/[A-Z]/.test(c) ? 0.75 : /[\x20-\x7e｡-ﾟ]/.test(c) ? 0.6 : 1),
    0,
  );

const LINE_LABEL_SIZE = 16;

/** 線のラベルの場所。いちばん長い区間の、横なら上、縦なら右に 8 離す */
export function lineLabelBox(figure: Diagram, line: DiagramLine): Box {
  const [[x1, y1], [x2, y2]] = segments(linePoints(figure, line.id)).reduce((longest, part) =>
    lengthOf(part) > lengthOf(longest) ? part : longest,
  );
  const [width, height] = [textWidth(line.label ?? "") * LINE_LABEL_SIZE, LINE_LABEL_SIZE + 4];
  const [x, y] = [(x1 + x2) / 2, (y1 + y2) / 2];
  return y1 === y2
    ? [x - width / 2, y - 8 - height, width, height]
    : [x + 8, y - height / 2, width, height];
}

/** ノードを囲み、外側に余白を付けた範囲。ノードがなければ図の全体。 */
export function around(figure: Diagram, ids: string[]): Box {
  const boxes = figure.nodes
    .filter(({ id }) => ids.includes(id))
    .map(({ id }) => nodeBox(figure, id));
  if (!boxes.length) return [0, 0, figure.size[0], figure.size[1]];
  const left = Math.min(...boxes.map(([x]) => x)) - 60;
  const top = Math.min(...boxes.map(([, y]) => y)) - 80;
  const right = Math.max(...boxes.map(([x, , w]) => x + w)) + 60;
  const bottom = Math.max(...boxes.map(([, y, , h]) => y + h)) + 80;
  return [left, top, right - left, bottom - top];
}

export const PAD = 16;
const NOTE_ROW = 72; // メモの高さ 64 と、間の 8
const MAX_ZOOM = 1.4;
/** 図の右に重ねる比較表とグラフの幅の、図を置く所の幅に対する割合 */
export const BOARD_WIDTH = 0.45;

/** 図の映し方。[拡大率, 左, 上] */
export type Placing = [zoom: number, left: number, top: number];

/** 範囲の全体を、映せる幅と高さの真ん中に置く */
export function fit([x, y, w, h]: Box, [width, height]: Point): Placing {
  const zoom = Math.min(width / w, height / h, MAX_ZOOM);
  return [zoom, PAD + (width - w * zoom) / 2 - x * zoom, PAD + (height - h * zoom) / 2 - y * zoom];
}

/**
 * right だけ右を空けたときに、図を映せる幅と高さ。
 * stacked は、メモを 2 段に積む割合。表かカードがあるときは、2 段まで積む
 */
export const roomFor = (
  width: number,
  height: number,
  hasNotes: boolean,
  right: number,
  stacked: number,
): Point => [
  Math.max(0, width - right - PAD * 2),
  Math.max(0, height - PAD * 2 - (hasNotes ? 8 + NOTE_ROW * (1 + stacked) : 0)),
];

/**
 * グラフの値を、いちばん下を 0、いちばん上を 1 とした割合にする。積み上げは、それぞれの厚み。
 * 目盛り（low から high）は 0 を必ず含む
 */
export function chartShape({ form, items }: Chart) {
  const ends = items.flatMap(({ values }) =>
    form === "stacked" ? [values.reduce((sum, v) => sum + v, 0)] : values,
  );
  const low = Math.min(0, ...ends);
  const range = Math.max(0, ...ends) - low || 1; // すべて 0 なら、割れない
  const at = (value: number) => (value - (form === "stacked" ? 0 : low)) / range;
  return { values: items.map(({ values }) => values.map(at)), low, high: low + range };
}

/** 折れ線の左右の端。左は、縦の目盛りの数がいちばん長いものも入る幅を空ける */
export function lineChartArea(chart: Chart, width: number) {
  const { low, high } = chartShape(chart);
  const marks = ticks(low, high);
  const longest = Math.max(...marks.map((value) => textWidth(formatNumber(value)) * 15));
  return { left: Math.max(64, longest + 16), right: width - 40, marks };
}

export const formatNumber = (value: number) => value.toLocaleString("ja-JP");

/** 3 つほどに分ける、きりのよい目盛り */
function ticks(low: number, high: number): number[] {
  const rough = (high - low) / 3;
  const unit = 10 ** Math.floor(Math.log10(rough));
  const steps = [1, 2, 5, 10].map((n) => n * unit);
  const best = steps.findIndex((n) => n >= rough);
  const marks = (step: number) => {
    const first = Math.ceil(low / step);
    return Array.from(
      { length: Math.floor(high / step) - first + 1 },
      (_, i) => (first + i) * step,
    );
  };
  const found = marks(steps[best]);
  // 0 をまたぐと、上にも下にも届かず、0 だけになることがある
  return found.length > 1 ? found : marks(steps[best - 1]);
}
