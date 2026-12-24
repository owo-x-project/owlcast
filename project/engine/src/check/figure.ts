// owldex-impl: check.figures
// owldex-impl: check.how-to-fix
import { fileOf, problemAt } from "../model/parse.ts";
import type { Diagram, Problem } from "../model/types.ts";
import {
  type Box,
  FRAME_SIZE,
  frameLabelBox,
  isBare,
  LANE_HEIGHT,
  LANE_LABEL_WIDTH,
  lineLabelBox,
  linePoints,
  NAME_SIZE,
  NOTE_SIZE,
  nodeBox,
  nodeParts,
  type Point,
  segments,
  textWidth,
} from "../timeline/geometry.ts";

const GRID = 20;
/** 幅が 20 の倍数の札は、縁の真ん中が 10 の倍数になる */
const VIA_GRID = 10;
/** 枠の縁と、中のものの間。これより狭いと、縁の線とくっついて見える */
const FRAME_GAP = 20;

const GRID_FIX = "いちばん近い倍数に直し、同じ行と列のノードもそろえる";
const SLANTED_FIX = "via: [[<to の真ん中の横>, <from の真ん中の縦>]] を足して曲げる";
const CROSSED_FIX = "間のノードを別の行に移すか、via を 2 点書いて行の間を通す";
const SHORTER_FIX = "名前を短くして残りを台本で話す";
const NODE_TEXT_FIX = `${SHORTER_FIX}か、node-width を広げる`;
const FRAME_GAP_FIX = `枠の box を広げるか、中のものを動かして、${FRAME_GAP} 以上空ける`;
const FRAME_TEXT_FIX = `${SHORTER_FIX}か、枠の box の幅を広げる`;

/** 図に置いたもの。owner は、直す所を示す元の値 */
type Placed = { box: Box; name: string; owner: object };

/** 図 1 枚の、重なり、交差、はみ出し、狭い余白、目盛りからのずれ */
export function figureProblems(figure: Diagram): Problem[] {
  const { nodes, frames = [], lanes = [], lines = [], size } = figure;
  const problems: Problem[] = [];
  const report = (owner: object, message: string, fix?: string) =>
    problems.push(problemAt(owner, message, fix));

  const width = figure["node-width"];
  const cards: Placed[] = nodes.map((node) => ({
    box: nodeBox(figure, node.id),
    name: node.label,
    owner: node,
  }));
  const laneBoxes: Placed[] = lanes.map((lane, i) => ({
    box: [0, i * LANE_HEIGHT, size[0], LANE_HEIGHT],
    name: lane.label,
    owner: lane,
  }));
  const frameBoxes: Placed[] = frames.map((frame) => ({
    box: frame.box as Box,
    name: frame.label,
    owner: frame,
  }));
  const lineLabels: Placed[] = lines
    .filter(({ label }) => label)
    .map((line) => ({
      box: lineLabelBox(figure, line),
      name: line.label!,
      owner: line,
    }));
  const labels: Placed[] = [
    ...frames.map(
      (frame): Placed => ({
        box: frameLabelBox(frame),
        name: frame.label,
        owner: frame,
      }),
    ),
    ...laneBoxes.map(
      (lane): Placed => ({
        ...lane,
        box: [0, lane.box[1], LANE_LABEL_WIDTH, LANE_HEIGHT],
      }),
    ),
    ...lineLabels,
  ];

  // 目盛り
  const onGrid = (owner: object, values: number[], grid = GRID) => {
    const off = values.filter((value) => value % grid);
    if (off.length) report(owner, `${grid} の倍数で書いてください：${off.join("、")}`, GRID_FIX);
  };
  if (width !== undefined) onGrid(figure, [width]);
  for (const node of nodes) onGrid(node, node.at);
  for (const frame of frames) onGrid(frame, frame.box);
  for (const line of lines) onGrid(line, line.via?.flat() ?? [], VIA_GRID);

  // 重なり
  const placed = [...cards, ...labels];
  for (const [i, a] of placed.entries()) {
    for (const b of placed.slice(i + 1)) {
      if (overlaps(a.box, b.box)) {
        // 受け継いだ図では、この図のファイルに書いた方を示す
        const owner = fileOf(b.owner) === fileOf(figure) ? b.owner : a.owner;
        report(owner, `「${a.name}」と「${b.name}」が重なっています`);
      }
    }
  }

  // 線
  const inWay = [
    ...cards.flatMap((card, i) =>
      nodeParts(figure, nodes[i].id).map((box): Placed => ({ ...card, box })),
    ),
    ...labels,
  ];
  const routes = lines.map((line) => ({ line, parts: segments(linePoints(figure, line.id)) }));
  for (const [i, { line, parts }] of routes.entries()) {
    if (parts.some(([a, b]) => a[0] !== b[0] && a[1] !== b[1])) {
      report(line, `線が斜めになっています。縦と横だけで結んでください：${line.id}`, SLANTED_FIX);
      continue;
    }
    const crossed = inWay.filter(({ box }) => parts.some((part) => overlaps(boxOf(part), box)));
    for (const name of new Set(crossed.map(({ name }) => name))) {
      report(line, `線 ${line.id} が「${name}」を横切っています`, CROSSED_FIX);
    }
    for (const other of routes.slice(0, i)) {
      const ends = [other.line.from, other.line.to];
      if (ends.includes(line.from) || ends.includes(line.to)) continue;
      if (parts.some((a) => other.parts.some((b) => touches(a, b)))) {
        report(line, `線 ${other.line.id} と線 ${line.id} が交差しています`);
      }
    }
  }

  // はみ出し
  const whole: Box = [0, 0, size[0], size[1]];
  for (const { box, name, owner } of [...cards, ...frameBoxes, ...laneBoxes, ...lineLabels]) {
    if (!contains(whole, box)) report(owner, `「${name}」が図からはみ出しています`);
  }
  for (const line of lines) {
    if (line.via?.some(([x, y]) => !contains(whole, [x, y, 0, 0]))) {
      report(line, `線 ${line.id} が図からはみ出しています`);
    }
  }
  const holders = new Map(
    [...frames, ...lanes].map((h, i) => [h.id, [...frameBoxes, ...laneBoxes][i]]),
  );
  for (const [i, item] of [...nodes, ...frames].entries()) {
    const holder = item.in === undefined ? undefined : holders.get(item.in);
    const { box, name, owner } = [...cards, ...frameBoxes][i];
    if (holder && !contains(holder.box, box)) {
      report(owner, `「${name}」が「${holder.name}」からはみ出しています`);
    } else if (
      holder &&
      frameBoxes.includes(holder) &&
      // アイコンの形のノードには縁の線がないので、枠とくっついて見えない
      !(i < nodes.length && isBare(figure, nodes[i])) &&
      !contains(inner(holder.box), box)
    ) {
      report(
        owner,
        `「${name}」と、枠「${holder.name}」の縁の間が ${FRAME_GAP} 未満です`,
        FRAME_GAP_FIX,
      );
    }
  }

  // 文字
  const fits = (owner: object, text: string, size: number, room: number, fix: string) => {
    if (textWidth(text) * size > room) {
      report(
        owner,
        `文字が幅に収まりません（およそ全角 ${Math.floor(room / size)} 文字まで）：${text}`,
        fix,
      );
    }
  };
  for (const [i, node] of nodes.entries()) {
    const room = cards[i].box[2] - (isBare(figure, node) ? 0 : node.icon ? 72 + 16 : 16 + 16);
    fits(node, node.label, NAME_SIZE, room, NODE_TEXT_FIX);
    fits(node, node.note ?? "", NOTE_SIZE, room, NODE_TEXT_FIX);
  }
  for (const frame of frames) {
    const beside = frame.color ? (frame.icon ? 44 : 12) + 8 : 40;
    fits(frame, frame.label, FRAME_SIZE, frame.box[2] - beside, FRAME_TEXT_FIX);
  }
  for (const lane of lanes) {
    fits(lane, lane.label, FRAME_SIZE, LANE_LABEL_WIDTH - 16, SHORTER_FIX);
  }
  return problems;
}

const overlaps = ([x, y, w, h]: Box, [x2, y2, w2, h2]: Box) =>
  x < x2 + w2 && x2 < x + w && y < y2 + h2 && y2 < y + h;

const contains = ([x, y, w, h]: Box, [x2, y2, w2, h2]: Box) =>
  x <= x2 && y <= y2 && x2 + w2 <= x + w && y2 + h2 <= y + h;

const inner = ([x, y, w, h]: Box): Box => [
  x + FRAME_GAP,
  y + FRAME_GAP,
  w - FRAME_GAP * 2,
  h - FRAME_GAP * 2,
];

const boxOf = ([a, b]: [Point, Point]): Box => [
  Math.min(a[0], b[0]),
  Math.min(a[1], b[1]),
  Math.abs(a[0] - b[0]),
  Math.abs(a[1] - b[1]),
];

/** 縁が触れただけでも、交わったとみなす */
function touches(a: [Point, Point], b: [Point, Point]): boolean {
  const [[x, y, w, h], [x2, y2, w2, h2]] = [boxOf(a), boxOf(b)];
  return x <= x2 + w2 && x2 <= x + w && y <= y2 + h2 && y2 <= y + h;
}
