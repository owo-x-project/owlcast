// owldex-impl: viewer.boards
import type { Chart, Table } from "../model/types.ts";
import { chartShape, formatNumber as format, lineChartArea } from "../timeline/geometry.ts";
import type { State } from "../timeline/timeline.ts";
import { own, svg } from "./figure.ts";

export function html<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className = "",
  ...children: (Node | string)[]
): HTMLElementTagNameMap[K] {
  const element = document.createElement(tag);
  if (className) element.className = className;
  element.append(...children);
  return element;
}

const color = (series: number) => `var(--series-${series + 1})`;

/** 比較表かグラフ 1 つを描く。show で、強調する所と、選んでいる案の列だけを変える */
export class BoardView {
  readonly element: HTMLElement;
  /** 行や項目の名前から、強調の濃さ（--on）を渡す要素 */
  #items = new Map<string, HTMLElement | SVGElement>();
  #columns: { option?: string; head: HTMLElement }[] = [];

  #alone: boolean;

  /** alone は、図に重ねずに単独で出すとき */
  constructor(figure: Table | Chart, alone: boolean) {
    this.#alone = alone;
    this.element = html(
      "section",
      alone ? "board alone" : "board",
      html("h2", "", figure.title),
      figure.type === "table"
        ? this.#table(figure)
        : figure.form === "line"
        ? this.#lineChart(figure, alone ? 880 : 440)
        : this.#bars(figure),
      ...figure.type === "chart" && (figure.series?.length ?? 0) > 1 ? [legend(figure)] : [],
    );
  }

  /** hasNotes なら、単独の表の下に、メモの場所を空ける。card は、右に重ねたカードの幅 */
  show(state: State, shown: number, hasNotes = false, card = 0) {
    this.element.classList.toggle("noted", hasNotes);
    // 図の上の表は、表の中身だけを話しているときに、カードの左へ寄せる。ほかのときは、図の方を見せる
    const talked = [...this.#items.keys()].some((id) => own(state.highlights, id));
    const aside = !this.#alone && talked && !Object.keys(state.lit).length ? card : 0;
    this.element.classList.toggle("aside", aside > 0);
    this.element.style.right = this.#alone ? `${card}px` : aside ? `${16 + aside}px` : "";
    this.element.style.opacity = `${shown}`;
    this.element.style.translate = `0 ${(1 - shown) * 8}px`;
    for (const [id, item] of this.#items) {
      const on = own(state.highlights, id) ?? 0;
      item.style.setProperty("--on", `${on}`);
      item.classList.toggle("on", on > 0.5);
    }
    for (const { option, head } of this.#columns) {
      head.classList.toggle("on", option !== undefined && option === state.option);
    }
  }

  #table({ columns, rows }: Table) {
    this.#columns = columns.map(({ label, option }) => {
      const head = html("th", "", label);
      head.scope = "col";
      return { option, head };
    });
    const body = rows.map(({ id, label, cells }) => {
      const head = html("th", "", label);
      head.scope = "row";
      const row = html("tr", "", head, ...cells.map((cell) => html("td", "", cell)));
      this.#items.set(id, row);
      return row;
    });
    return html(
      "table",
      "",
      html("thead", "", html("tr", "", html("td"), ...this.#columns.map(({ head }) => head))),
      html("tbody", "", ...body),
    );
  }

  #bars(chart: Chart) {
    const { values } = chartShape(chart);
    return html(
      "div",
      "bar-rows",
      ...chart.items.map((item, i) => {
        const bars = values[i].flatMap((width, series) => {
          if (!width) return [];
          const bar = html("i");
          bar.style.width = `${width * 100}%`;
          bar.style.background = color(series);
          return [bar];
        });
        const total = item.values.reduce((sum, value) => sum + value, 0);
        const row = html(
          "div",
          "bar-row",
          html("span", "", item.label),
          html("span", "bars", ...bars),
          html("span", "", `${format(total)} ${chart.unit}`),
        );
        this.#items.set(item.id, row);
        return row;
      }),
    );
  }

  #lineChart(chart: Chart, width: number) {
    const [height, top, bottom] = [300, 32, 40];
    const { left, right, marks } = lineChartArea(chart, width);
    const { values, low, high } = chartShape(chart);
    const { items } = chart;
    const y = (p: number) => height - bottom - p * (height - top - bottom);
    // 1 つだけなら真ん中に置く
    const x = (i: number) =>
      left + (right - left) * (items.length > 1 ? i / (items.length - 1) : 0.5);
    const grid = marks.flatMap((value) => {
      const at = y((value - low) / (high - low));
      return [
        svg("path", { class: "grid", d: `M${left} ${at}H${right}` }),
        svg("text", { x: left - 12, y: at + 5, "text-anchor": "end" }, format(value)),
      ];
    });
    const lines = values[0].map((_, series) =>
      svg("polyline", {
        points: values.map((v, i) => `${x(i)},${y(v[series])}`).join(" "),
        style: `stroke:${color(series)}`,
      })
    );
    /** 値の文字を置く所。隣の点へ向かう線の、ない側に置く */
    const place = (i: number, series: number) => {
      const [cx, here] = [x(i), values[i][series]];
      const cy = y(here);
      const above = (neighbor: number) => (values[neighbor]?.[series] ?? 0) > here;
      const [first, last] = [i === 0, i > 0 && i === items.length - 1];
      if (!last && !above(i + 1)) return { x: cx + 12, y: cy - 12, "text-anchor": "start" };
      if (!first && !above(i - 1)) {
        return { x: cx - (last ? 0 : 12), y: cy - 12, "text-anchor": "end" };
      }
      // 左右とも上へ向かう。下に項目の名前があって置けなければ、上に置き、文字の縁取りで線を隠す
      const down = cy + 28 < height - 28 ? 24 : -12;
      return { x: cx, y: cy + down, "text-anchor": first ? "start" : last ? "end" : "middle" };
    };
    const points = items.map((item, i) => {
      const group = svg(
        "g",
        { class: "point" },
        svg("text", { x: x(i), y: height - 12, "text-anchor": "middle" }, item.label),
        ...item.values.flatMap((value, series) => {
          const [cx, cy] = [x(i), y(values[i][series])];
          return [
            svg("circle", { cx, cy, r: 4, style: `fill:${color(series)}` }),
            svg("circle", { class: "now", cx, cy, r: 7 }),
            svg(
              "text",
              { class: "value", ...place(i, series) },
              `${format(value)} ${chart.unit}`,
            ),
          ];
        }),
      );
      this.#items.set(item.id, group);
      return group;
    });
    return svg(
      "svg",
      { class: "line-chart", viewBox: `0 0 ${width} ${height}`, role: "group" },
      svg("text", { x: left - 12, y: 14, "text-anchor": "end" }, chart.unit),
      ...grid,
      ...lines,
      ...points,
    );
  }
}

const legend = ({ series = [] }: Chart) =>
  html(
    "div",
    "legend",
    ...series.map(({ label }, i) => {
      const sample = html("i");
      sample.style.background = color(i);
      return html("span", "", sample, label);
    }),
  );
