// owldex-impl: viewer.current-spot
import type { Icon } from "../assets.ts";
import type { Figure } from "../model/types.ts";
import { linePoints, nodeBox } from "../timeline/geometry.ts";
import type { State } from "../timeline/timeline.ts";

const ICON_SIZE = 40;
const PAD = 16;
const NOTES_HEIGHT = 80; // メモの高さ 64 と、図との間
const MAX_ZOOM = 1.4;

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

export const iconElement = (icon: Icon, attributes: Record<string, string | number>) =>
  svg(
    "svg",
    { class: "icon", viewBox: "0 0 24 24", "aria-hidden": "true", ...attributes },
    ...icon.map(([tag, attrs]) => svg(tag, attrs)),
  );

/** 図 1 枚を描く。姿が変わっても作り直さず、show で変わる所だけを動かす。 */
export class FigureView {
  readonly element: SVGElement;
  #camera: SVGElement;
  #veil = svg("rect", { class: "veil", x: -9999, y: -9999, width: 29999, height: 29999 });
  #lit = new Map<string, SVGElement>();
  #tokens = svg("g");

  constructor(figure: Figure, icons: Record<string, Icon>, titleText: string) {
    const card = (node: Figure["nodes"][number], className: string) => {
      const [x, y, w, h] = nodeBox(figure, node.id);
      // 補足がなければ、名前を札の真ん中の高さに置く
      const nameY = node.note ? y + 37 : y + 47;
      return svg(
        "g",
        { class: className },
        svg("rect", { x, y, width: w, height: h, rx: 8 }),
        iconElement(icons[node.icon], {
          x: x + 16,
          y: y + 20,
          width: ICON_SIZE,
          height: ICON_SIZE,
        }),
        svg("text", { class: "name", x: x + 72, y: nameY }, node.label),
        ...node.note ? [svg("text", { class: "node-note", x: x + 72, y: y + 62 }, node.note)] : [],
      );
    };
    const frames = figure.frames ?? [];
    const depth = (id: string | undefined): number =>
      id ? 1 + depth(frames.find((frame) => frame.id === id)?.in) : 0;

    for (const node of figure.nodes) this.#lit.set(node.id, card(node, "node lit"));
    this.#camera = svg(
      "g",
      {},
      ...frames.toSorted((a, b) => depth(a.in) - depth(b.in)).map(({ box, label, in: parent }) => {
        const [x, y, width, height] = box;
        const nested = depth(parent);
        return svg(
          "g",
          { class: `frame ${nested % 2 ? "white" : ""} ${nested ? "nested" : ""}` },
          svg("rect", { x, y, width, height, rx: 12 }),
          svg("text", { x: x + 20, y: y + 30 }, label),
        );
      }),
      ...(figure.lines ?? []).map(({ id }) => {
        const [[x1, y1], [x2, y2]] = linePoints(figure, id);
        // 線の太さが矢じりの先からはみ出さないよう、少し手前で止める
        const [endX, endY] = [x2 - 4 * Math.sign(x2 - x1), y2 - 4 * Math.sign(y2 - y1)];
        return svg("path", {
          class: "line",
          d: `M${x1} ${y1}L${endX} ${endY}`,
          "marker-end": "url(#arrow)",
        });
      }),
      ...figure.nodes.map((node) => card(node, "node")),
      this.#veil,
      // 暗くした面の上に、明るくした札を重ねて出す
      svg("g", { "aria-hidden": "true" }, ...this.#lit.values()),
      this.#tokens,
    );
    this.element = svg(
      "svg",
      { id: "map", role: "group", "aria-label": titleText },
      svg(
        "marker",
        {
          id: "arrow",
          viewBox: "0 0 10 10",
          refX: 9,
          refY: 5,
          markerWidth: 14,
          markerHeight: 14,
          markerUnits: "userSpaceOnUse",
          orient: "auto",
        },
        svg("path", { d: "M0 0L10 5L0 10Z" }),
      ),
      this.#camera,
    );
  }

  /** width と height は、図を置く所の大きさ */
  show(state: State, width: number, height: number, hasNotes: boolean) {
    const [x, y, w, h] = state.view;
    const free = [width - PAD * 2, height - PAD * 2 - (hasNotes ? NOTES_HEIGHT : 0)];
    const zoom = Math.max(0, Math.min(free[0] / w, free[1] / h, MAX_ZOOM));
    const left = PAD + (free[0] - w * zoom) / 2 - x * zoom;
    const top = PAD + (free[1] - h * zoom) / 2 - y * zoom;
    this.#camera.setAttribute("transform", `translate(${left} ${top}) scale(${zoom})`);
    this.#veil.setAttribute("opacity", `${state.veil}`);
    for (const [id, card] of this.#lit) card.setAttribute("opacity", `${state.lit[id] ?? 0}`);
    this.#tokens.replaceChildren(
      ...state.tokens.map(([cx, cy]) => svg("circle", { class: "token", cx, cy, r: 11 })),
    );
  }
}
