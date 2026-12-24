// owldex-impl: check.in-view
import { problemAt } from "../model/parse.ts";
import type { Diagram, Guide, Line, PlacedScene, Problem } from "../model/types.ts";
import { choicesOf, optionsOf } from "../timeline/events.ts";
import {
  BOARD_WIDTH,
  fit,
  NAME_SIZE,
  nodeBox,
  PAD,
  type Placing,
  roomFor,
} from "../timeline/geometry.ts";
import { type CompiledScene, compileScene, hasNotes, stateAt } from "../timeline/timeline.ts";
import { mergeOptions } from "./motion.ts";

// 幅 1280、高さ 720 の画面に、目次と上の段も出したときの、図を置く所の大きさ
const WIDTH = 968;
const HEIGHT = 480;
const LEAST_NAME = 10;

const OUTSIDE_FIX =
  "focus に、文に出る部品をすべて書く。文字が小さくなりすぎるなら、文を分けて、部品を 2 つか 3 つずつ話す";
const SMALL_FIX =
  "focus で、話す部品 2 つか 3 つに寄る。文に出る部品が多いなら文を分け、表を重ねているなら、表を出す文と部品を話す文を分ける";

/** 文を話し終えたときに、画面の外にある部品と、小さすぎる名前。場面と案ごとに求める */
export function viewProblems(
  guide: Guide,
  scenes: PlacedScene[],
  seconds: (line: Line) => number,
): Problem[] {
  return scenes.flatMap(({ item, scene }) =>
    mergeOptions(
      choicesOf(guide, item),
      optionsOf(guide, item).map((option) => {
        const compiled = compileScene(guide, scene, option, seconds);
        return scene.lines.flatMap((line, i) => lineProblems(compiled, line, i));
      }),
    ),
  );
}

function lineProblems(scene: CompiledScene, line: Line, index: number): Problem[] {
  const { start, seconds } = scene.lines[index];
  const state = stateAt(scene, start + seconds);
  const figure = scene.figures[state.figure];
  if (figure.type !== "diagram") return [];
  const board = state.board?.shown ?? 0;
  const right = WIDTH * BOARD_WIDTH * board;
  const placing = fit(state.view, roomFor(WIDTH, HEIGHT, hasNotes(scene), right, board));
  // 重ねた表とグラフの後ろも、見えない
  const seen = board ? WIDTH - right - PAD : WIDTH;
  const labels = figure.nodes.map(({ label }) => label);
  return figure.nodes
    .filter(({ id }) => (state.hidden[id] ?? 0) < 1)
    .flatMap(({ id, icon, label }) => {
      const lit = state.lit[id] > 0;
      const size = NAME_SIZE * placing[0];
      return [
        ...((lit || (icon && says(line.text, label, labels))) &&
        !contains(figure, id, placing, seen)
          ? [problemAt(line, `話している部品が画面の外にあります：${label}`, OUTSIDE_FIX)]
          : []),
        ...(lit && index > 0 && size < LEAST_NAME
          ? [
              problemAt(
                line,
                // 四捨五入すると、9.96px が 10px になる
                `話している部品の名前が小さすぎます（およそ ${Math.floor(size * 10) / 10}px）：${label}`,
                SMALL_FIX,
              ),
            ]
          : []),
      ];
    });
}

/** 名前が文に出るか。「受付票」の中の「受付」のように、ほかの長い名前の一部としてだけ出るものは数えない */
function says(text: string, label: string, labels: string[]): boolean {
  const longer = labels.filter((other) => other !== label && other.includes(label));
  return longer.reduce((rest, other) => rest.replaceAll(other, "\n"), text).includes(label);
}

/** ノードの全体が、画面の左から width までに映っているか */
function contains(figure: Diagram, id: string, [zoom, left, top]: Placing, width: number): boolean {
  const [x, y, w, h] = nodeBox(figure, id);
  return (
    left + x * zoom >= 0 &&
    top + y * zoom >= 0 &&
    left + (x + w) * zoom <= width &&
    top + (y + h) * zoom <= HEIGHT
  );
}
