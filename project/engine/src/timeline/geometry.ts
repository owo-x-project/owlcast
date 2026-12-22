import type { Chart, Diagram, DiagramLine } from "../model/types.ts";

export type Point = [number, number];
/** 左、上、幅、高さ */
export type Box = [number, number, number, number];

const NODE_HEIGHT = 80;
const NODE_WIDTH = 240;
export const LANE_HEIGHT = 160;
export const LANE_LABEL_WIDTH = 160;

export function nodeBox(figure: Diagram, id: string): Box {
  const [x, y] = figure.nodes.find((node) => node.id === id)!.at;
  return [x, y, figure["node-width"] ?? NODE_WIDTH, NODE_HEIGHT];
}

/** 線の通る点。札の縁の真ん中から、via を通って、縁の真ん中まで。 */
export function linePoints(figure: Diagram, id: string): Point[] {
  const { from, to, via = [] } = figure.lines!.find((line) => line.id === id)!;
  const [start, end] = [nodeBox(figure, from), nodeBox(figure, to)];
  const middle = ([x, y, w, h]: Box): Point => [x + w / 2, y + h / 2];
  /** next に近い、横か縦の離れている向きの縁 */
  const edge = (box: Box, next: Point): Point => {
    const [x, y] = middle(box);
    const [dx, dy] = [next[0] - x, next[1] - y];
    return Math.abs(dx) >= Math.abs(dy)
      ? [x + Math.sign(dx) * box[2] / 2, y]
      : [x, y + Math.sign(dy) * box[3] / 2];
  };
  const points = via as Point[];
  return [
    edge(start, points[0] ?? middle(end)),
    ...points,
    edge(end, points.at(-1) ?? middle(start)),
  ];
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
      return [a[0] + (b[0] - a[0]) * left / length, a[1] + (b[1] - a[1]) * left / length];
    }
    left -= length;
  }
  return points.at(-1)!;
}

/** 全角 1 文字分を 1 とした幅。書体で変わるので、広めに見積もる */
export const textWidth = (text: string): number =>
  [...text].reduce(
    (sum, c) => sum + (/[A-Z]/.test(c) ? .75 : /[\x20-\x7e｡-ﾟ]/.test(c) ? .6 : 1),
    0,
  );

const LINE_LABEL_SIZE = 16;

/** 線のラベルの場所。いちばん長い区間の、横なら上、縦なら右に 8 離す */
export function lineLabelBox(figure: Diagram, line: DiagramLine): Box {
  const [[x1, y1], [x2, y2]] = segments(linePoints(figure, line.id))
    .reduce((longest, part) => lengthOf(part) > lengthOf(longest) ? part : longest);
  const [width, height] = [textWidth(line.label ?? "") * LINE_LABEL_SIZE, LINE_LABEL_SIZE + 4];
  const [x, y] = [(x1 + x2) / 2, (y1 + y2) / 2];
  return y1 === y2 ? [x - width / 2, y - 8 - height, width, height] : [
    x + 8,
    y - height / 2,
    width,
    height,
  ];
}

/** ノードを囲み、外側に余白を付けた範囲。ノードがなければ図の全体。 */
export function around(figure: Diagram, ids: string[]): Box {
  const boxes = figure.nodes.filter(({ id }) => ids.includes(id)).map(({ id }) =>
    nodeBox(figure, id)
  );
  if (!boxes.length) return [0, 0, figure.size[0], figure.size[1]];
  const left = Math.min(...boxes.map(([x]) => x)) - 60;
  const top = Math.min(...boxes.map(([, y]) => y)) - 80;
  const right = Math.max(...boxes.map(([x, , w]) => x + w)) + 60;
  const bottom = Math.max(...boxes.map(([, y, , h]) => y + h)) + 80;
  return [left, top, right - left, bottom - top];
}

/**
 * グラフの値を、いちばん下を 0、いちばん上を 1 とした割合にする。積み上げは、それぞれの厚み。
 * 目盛り（low から high）は 0 を必ず含む
 */
export function chartShape({ form, items }: Chart) {
  const ends = items.flatMap(({ values }) =>
    form === "stacked" ? [values.reduce((sum, v) => sum + v, 0)] : values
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
