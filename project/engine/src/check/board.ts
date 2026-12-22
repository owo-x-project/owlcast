// owldex-impl: check.boards
import { problemAt } from "../model/parse.ts";
import type { Chart, Guide, Line, Problem, Scene, Table } from "../model/types.ts";
import { isBoard, optionsOf } from "../timeline/events.ts";
import { lineChartArea, textWidth } from "../timeline/geometry.ts";
import { compileScene, stateAt } from "../timeline/timeline.ts";

// 幅 1280、高さ 720 の画面に、目次と上の段も出したときの、表の中身の大きさ
const OVER = { width: 369, height: 397 };
const ALONE = { width: 880, height: 400 };
const NOTES = 80;
const TITLE = 44;
const TEXT = 14;
const TEXT_LINE = 20;

/** 出し方ごとの、画面に入りきらない表とグラフ */
export function boardProblems(
  guide: Guide,
  scenes: Scene[],
  seconds: (line: Line) => number,
): Problem[] {
  return scenes.flatMap((scene) =>
    optionsOf(guide).flatMap((option) => {
      const compiled = compileScene(guide, scene, option, seconds);
      const hasNotes = compiled.events.some(({ motion }) => "note" in motion || "stamp" in motion);
      const times = compiled.events
        .filter(({ motion }) => "show" in motion || "option" in motion)
        .map(({ start }) => start);
      return [0, ...times].flatMap((time) => {
        const { figure, board } = stateAt(compiled, time);
        const below = guide.figures[figure];
        const over = board && guide.figures[board.figure];
        return [
          ...isBoard(below)
            ? fits(below as Table | Chart, {
              ...ALONE,
              height: ALONE.height - (hasNotes ? NOTES : 0),
            })
            : [],
          ...over && isBoard(over) ? fits(over as Table | Chart, OVER) : [],
        ];
      });
    })
  );
}

function fits(figure: Table | Chart, { width, height }: typeof OVER): Problem[] {
  const room = height - TITLE;
  if (figure.type === "chart" && figure.form === "line") {
    const { left, right } = lineChartArea(figure, width === OVER.width ? 440 : 880);
    const step = (right - left) / Math.max(1, figure.items.length - 1);
    const crowded = figure.items.some(({ label }, i) =>
      i > 0 && (textWidth(label) + textWidth(figure.items[i - 1].label)) / 2 * 15 + 8 > step
    );
    return crowded
      ? [problemAt(figure, "横の名前が隣と重なります。項目を減らすか、名前を短くしてください")]
      : [];
  }
  const rows = figure.type === "table" ? tableRows(figure, width) : barRows(figure);
  return rows > room
    ? [problemAt(figure, "画面に入りきりません。行か列を減らすか、文字を短くしてください")]
    : [];
}

/** 1 文字も入らない幅なら、どんなに高くしても収まらない */
const linesOf = (text: string, width: number) =>
  width < TEXT ? Infinity : Math.ceil(textWidth(text) * TEXT / width);

function tableRows({ columns, rows }: Table, width: number): number {
  const padding = 24;
  const head = width * 0.28;
  const cell = (width - head) / columns.length - padding;
  const tall = (lines: number[]) => Math.max(1, ...lines) * TEXT_LINE + padding + 1;
  return tall(columns.map(({ label }) => linesOf(label, cell))) +
    rows.reduce(
      (sum, { label, cells }) =>
        sum + tall([linesOf(label, head - padding), ...cells.map((text) => linesOf(text, cell))]),
      0,
    );
}

function barRows({ items, series = [] }: Chart): number {
  const legend = series.length > 1 ? 28 : 0;
  return items.reduce(
    (sum, { label }) => sum + Math.max(28, linesOf(label, 104) * TEXT_LINE) + 32,
    legend,
  );
}
