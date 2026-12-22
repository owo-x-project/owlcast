// owldex-impl: viewer.current-spot
import type { Icon } from "../assets.ts";
import type { Diagram, DiagramNode } from "../model/types.ts";
import {
  LANE_HEIGHT,
  LANE_LABEL_WIDTH,
  lineLabelBox,
  linePoints,
  nodeBox,
  type Point,
  textWidth,
} from "../timeline/geometry.ts";
import type { State } from "../timeline/timeline.ts";
import type { Mark } from "./page.ts";

const PAD = 16;
const NOTE_ROW = 72; // メモの高さ 64 と、間の 8
const MAX_ZOOM = 1.4;
export const BOARD_WIDTH = 0.45;

export function svg(
  tag: string,
  attributes: Record<string, string | number> = {},
  ...children: (Node | string)[]
): SVGElement {
  const element = document.createElementNS("http://www.w3.org/2000/svg", tag);
  for (const [key, value] of Object.entries(attributes)) element.setAttribute(key, `${value}`);
  element.append(...children);
  return element;
}

/** icon は、Lucide の形か、共有のアイコンの data URI */
export const iconElement = (icon: Icon | string, attributes: Record<string, string | number>) =>
  typeof icon === "string"
    // 画像の中のスクリプトや外への読み込みが動かないよう、SVG も画像として置く
    ? svg("image", { href: icon, ...attributes })
    : svg(
      "svg",
      { class: "icon", viewBox: "0 0 24 24", "aria-hidden": "true", ...attributes },
      ...icon.map(([tag, attrs]) => svg(tag, attrs)),
    );

const MARKS = {
  reason: { label: "理由", width: 48, order: 2 },
  risk: { label: "!", width: 30, order: 1 },
  "open-item": { label: "未決", width: 48, order: 0 },
};

/** 右端から、未決、リスク、理由の順に並べる */
function markElement({ kind }: Mark, x: number, y: number) {
  const { label, width } = MARKS[kind];
  const ring = { class: "ring", x: x - 6, y: y - 6, width: width + 12, height: 40, rx: 20 };
  return svg(
    "g",
    { class: `mark ${kind}` },
    kind === "risk"
      ? svg("path", { d: `M${x + 15} ${y}L${x + 30} ${y + 28}H${x}Z` })
      : svg("rect", { x, y, width, height: 28, rx: 14 }),
    svg("text", { x: x + width / 2, y: y + (kind === "risk" ? 24 : 20) }, label),
    svg("rect", ring),
  );
}

type Layer = "base" | "running" | "lit" | "stopped" | "over" | "marks";

/** 図 1 枚を描く。姿が変わっても作り直さず、show で変わる所だけを動かす。 */
export class FigureView {
  readonly element: SVGElement;
  #figure: Diagram;
  #icons: Record<string, Icon | string>;
  #camera: SVGElement;
  #veil = svg("rect", { class: "veil", x: -9999, y: -9999, width: 29999, height: 29999 });
  /** ノードの名前から、姿ごとの札 */
  #cards = new Map<string, Record<Layer, SVGElement>>();
  #lines = new Map<string, { base: SVGElement; on: SVGElement }>();
  #rings: { id: string; ring: Element }[] = [];
  #tokens = svg("g");

  /** marks は、この図のノードに付くもの。at はノードの名前にしておく */
  constructor(
    figure: Diagram,
    icons: Record<string, Icon | string>,
    marks: Mark[],
    titleText: string,
  ) {
    this.#figure = figure;
    this.#icons = icons;
    const layer = (name: Layer) =>
      svg("g", {}, ...[...this.#cards.values()].map((cards) => cards[name]));
    for (const node of figure.nodes) {
      this.#cards.set(node.id, {
        base: this.#card(node, "node"),
        running: this.#card(node, "node running"),
        lit: this.#card(node, "node lit"),
        stopped: this.#card(node, "node stopped"),
        over: svg("g"),
        marks: this.#marks(node, marks),
      });
    }
    for (const line of figure.lines ?? []) {
      const { id, label } = line;
      const d = arrowPath(linePoints(figure, id));
      const base = svg("g", {}, svg("path", { class: "line", d, "marker-end": "url(#arrow)" }));
      if (label) {
        const [x, y, , height] = lineLabelBox(figure, line);
        base.append(svg("text", { class: "line-label", x, y: y + height - 4 }, label));
      }
      const on = svg("path", { class: "line on", d, "marker-end": "url(#arrow-on)" });
      this.#lines.set(id, { base, on });
    }

    this.#camera = svg(
      "g",
      {},
      ...lanes(figure),
      ...frames(figure),
      ...[...this.#lines.values()].map(({ base }) => base),
      layer("base"),
      layer("running"),
      this.#veil,
      // 暗くした面の上に重ねて出すもの
      svg(
        "g",
        { "aria-hidden": "true" },
        ...[...this.#lines.values()].map(({ on }) => on),
        layer("lit"),
        layer("stopped"),
      ),
      layer("over"),
      layer("marks"),
      this.#tokens,
    );
    this.element = svg(
      "svg",
      { id: "map", role: "group", "aria-label": titleText },
      arrow("arrow", 14),
      arrow("arrow-on", 18),
      this.#camera,
    );
  }

  #card(node: DiagramNode, className: string) {
    const [x, y, w, h] = nodeBox(this.#figure, node.id);
    // 補足がなければ、名前を札の真ん中の高さに置く
    const nameY = node.note ? y + 37 : y + 47;
    const textX = node.icon ? x + 72 : x + w / 2;
    return svg(
      "g",
      { class: `${className} ${node.icon ? "" : "box"}` },
      svg("rect", { x, y, width: w, height: h, rx: 8 }),
      ...node.icon
        ? [iconElement(this.#icons[node.icon], { x: x + 16, y: y + 20, width: 40, height: 40 })]
        : [],
      svg("text", { class: "name", x: textX, y: nameY }, node.label),
      ...node.note ? [svg("text", { class: "node-note", x: textX, y: y + 62 }, node.note)] : [],
    );
  }

  #marks(node: DiagramNode, marks: Mark[]) {
    const [x, y, w] = nodeBox(this.#figure, node.id);
    let right = x + w - 8;
    const own = marks.filter(({ at }) => at.includes(node.id))
      .sort((a, b) => MARKS[a.kind].order - MARKS[b.kind].order);
    return svg(
      "g",
      {},
      ...own.map((mark) => {
        const element = markElement(mark, right - MARKS[mark.kind].width, y - 14);
        right -= MARKS[mark.kind].width + 4;
        this.#rings.push({ id: mark.id, ring: element.querySelector(".ring")! });
        return element;
      }),
    );
  }

  /** width と height は図を置く所の大きさ。board は、右に重ねたものの現れ具合 */
  show(state: State, width: number, height: number, hasNotes: boolean) {
    const [x, y, w, h] = state.view;
    const board = state.board?.shown ?? 0;
    const notes = hasNotes ? 8 + NOTE_ROW * (1 + board) : 0; // 表があるときは 2 段まで積む
    const free = [width * (1 - BOARD_WIDTH * board) - PAD * 2, height - PAD * 2 - notes];
    const zoom = Math.max(0, Math.min(free[0] / w, free[1] / h, MAX_ZOOM));
    const left = PAD + (free[0] - w * zoom) / 2 - x * zoom;
    const top = PAD + (free[1] - h * zoom) / 2 - y * zoom;
    this.#camera.setAttribute("transform", `translate(${left} ${top}) scale(${zoom})`);

    const opacity = (element: Element, amount: number) =>
      element.setAttribute("opacity", `${amount}`);
    const seen = (id: string) => 1 - (state.hidden[id] ?? 0);
    opacity(this.#veil, state.veil);
    for (const [id, cards] of this.#cards) {
      opacity(cards.base, seen(id));
      opacity(cards.running, state.running[id] ?? 0);
      opacity(cards.lit, (state.lit[id] ?? 0) * seen(id));
      opacity(cards.stopped, state.stopped[id] ?? 0);
      opacity(cards.over, seen(id));
      opacity(cards.marks, seen(id));
      cards.over.replaceChildren(...this.#badges(state, id), ...this.#spawned(state, id));
    }
    for (const { id, from, to } of this.#figure.lines ?? []) {
      const { base, on } = this.#lines.get(id)!;
      const shown = Math.min(seen(from), seen(to));
      opacity(base, shown);
      opacity(on, (state.highlights[id] ?? 0) * shown);
    }
    for (const { id, ring } of this.#rings) opacity(ring, state.pulses[id] ?? 0);
    this.#tokens.replaceChildren(...state.tokens.map(({ at: [cx, cy], key }) =>
      svg(
        "g",
        { class: "token" },
        svg("circle", { cx, cy, r: key ? 16 : 11 }),
        ...key
          ? [iconElement(this.#icons["key-round"], { x: cx - 9, y: cy - 9, width: 18, height: 18 })]
          : [],
      )
    ));
  }

  /** 上の縁の左に、状態、数の順で並べる */
  #badges(state: State, id: string) {
    const [x, y] = nodeBox(this.#figure, id);
    let left = x + 8;
    const badge = (kind: string, text: string, amount: number, width: number) => {
      const element = svg(
        "g",
        { class: `badge ${kind}`, opacity: amount },
        svg("rect", { x: left, y: y - 14, width, height: 28, rx: 4 }),
        svg("text", { x: left + width / 2, y: y + 6 }, text),
      );
      left += width + 4;
      return element;
    };
    const { stopped, running, counts } = state;
    return [
      ...id in stopped ? [badge("stopped", "停止", stopped[id], 56)] : [],
      // 入れ替わる途中では、後から出る方だけを見せる
      ...id in running && !(id in stopped) ? [badge("running", "稼働", running[id], 56)] : [],
      ...id in counts ? [badge("count", counts[id], 1, textWidth(counts[id]) * 18 + 16)] : [],
    ];
  }

  /** 下の縁の左に並べる。入りきらない分は、最後に数で出す */
  #spawned(state: State, id: string) {
    if (!state.spawned[id]) return [];
    const [x, y, w, h] = nodeBox(this.#figure, id);
    const { count, icon = this.#figure.nodes.find((n) => n.id === id)!.icon ?? "box" } =
      state.spawned[id];
    const room = Math.floor((w - 16 + 4) / 28);
    const total = Math.ceil(count);
    const drawn = total > room ? room - 1 : total;
    const place = (i: number) => ({ x: x + 8 + i * 28, y: y + h - 6 });
    const parts = Array.from({ length: drawn }, (_, i) => {
      const { x, y } = place(i);
      return svg(
        "g",
        { class: "spawned", opacity: Math.min(1, count - i) },
        svg("rect", { x, y, width: 24, height: 24, rx: 4 }),
        iconElement(this.#icons[icon], { x: x + 4, y: y + 4, width: 16, height: 16 }),
      );
    });
    if (total === drawn) return parts;
    const { x: restX, y: restY } = place(drawn);
    const text = svg("text", { x: restX, y: restY + 18 }, `+${total - drawn}`);
    return [...parts, svg("g", { class: "spawned" }, text)];
  }
}

const arrow = (id: string, size: number) =>
  svg(
    "marker",
    {
      id,
      viewBox: "0 0 10 10",
      refX: 9,
      refY: 5,
      markerWidth: size,
      markerHeight: size,
      markerUnits: "userSpaceOnUse",
      orient: "auto",
    },
    svg("path", { d: "M0 0L10 5L0 10Z" }),
  );

/** 線の太さが矢じりの先からはみ出さないよう、少し手前で止める */
function arrowPath(points: Point[]): string {
  const [[x1, y1], [x2, y2]] = points.slice(-2);
  const end = [x2 - 4 * Math.sign(x2 - x1), y2 - 4 * Math.sign(y2 - y1)];
  return `M${[...points.slice(0, -1), end].map((p) => p.join(" ")).join("L")}`;
}

function lanes({ lanes = [], size }: Diagram) {
  return lanes.map(({ label }, i) => {
    const y = i * LANE_HEIGHT;
    const [width, height] = [LANE_LABEL_WIDTH, LANE_HEIGHT];
    return svg(
      "g",
      { class: `lane ${i % 2 ? "white" : ""}` },
      svg("rect", { x: 0, y, width: size[0], height }),
      svg("rect", { class: "head", x: 0, y: y + 4, width, height: height - 8, rx: 8 }),
      svg("text", { x: width / 2, y: y + 87 }, label),
    );
  });
}

function frames({ frames = [] }: Diagram) {
  const depth = (id: string | undefined): number =>
    id ? 1 + depth(frames.find((frame) => frame.id === id)?.in) : 0;
  return frames.toSorted((a, b) => depth(a.in) - depth(b.in)).map((frame) => {
    const [x, y, width, height] = frame.box;
    const nested = depth(frame.in);
    return svg(
      "g",
      { class: `frame ${nested % 2 ? "white" : ""} ${nested ? "nested" : ""}` },
      svg("rect", { x, y, width, height, rx: 12 }),
      svg("text", { x: x + 20, y: y + 30 }, frame.label),
    );
  });
}
