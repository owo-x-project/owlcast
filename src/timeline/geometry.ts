import type { Figure } from "../model/types.ts";

export type Point = [number, number];
/** 左、上、幅、高さ */
export type Box = [number, number, number, number];

const NODE_HEIGHT = 80;
const NODE_WIDTH = 240;

export function nodeBox(figure: Figure, id: string): Box {
  const [x, y] = figure.nodes.find((node) => node.id === id)!.at;
  return [x, y, figure["node-width"] ?? NODE_WIDTH, NODE_HEIGHT];
}

/** 線の始まりと終わり。札の縁の真ん中どうしを、横か縦の離れている向きに結ぶ。 */
export function linePoints(figure: Figure, id: string): [Point, Point] {
  const { from, to } = figure.lines!.find((line) => line.id === id)!;
  const [x, y, w, h] = nodeBox(figure, from);
  const [x2, y2] = nodeBox(figure, to);
  const [dx, dy] = [Math.sign(x2 - x), Math.sign(y2 - y)];
  const [sideX, sideY] = Math.abs(x2 - x) >= Math.abs(y2 - y) ? [dx, 0] : [0, dy];
  const edge = (left: number, top: number, side: number): Point => [
    left + w / 2 + sideX * side * w / 2,
    top + h / 2 + sideY * side * h / 2,
  ];
  return [edge(x, y, 1), edge(x2, y2, -1)];
}

/** ノードを囲み、外側に余白を付けた範囲。ノードがなければ図の全体。 */
export function around(figure: Figure, ids: string[]): Box {
  if (!ids.length) return [0, 0, figure.size[0], figure.size[1]];
  const boxes = ids.map((id) => nodeBox(figure, id));
  const left = Math.min(...boxes.map(([x]) => x)) - 60;
  const top = Math.min(...boxes.map(([, y]) => y)) - 80;
  const right = Math.max(...boxes.map(([x, , w]) => x + w)) + 60;
  const bottom = Math.max(...boxes.map(([, y, , h]) => y + h)) + 80;
  return [left, top, right - left, bottom - top];
}
