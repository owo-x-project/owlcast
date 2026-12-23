// owldex-impl: viewer.current-spot
import type { Icon } from "../assets.ts";
import type { Diagram, DiagramNode } from "../model/types.ts";
import {
  type Box,
  frameLabelBox,
  isBare,
  LANE_HEIGHT,
  LANE_LABEL_WIDTH,
  lineLabelBox,
  linePoints,
  nodeBox,
  type Point,
  textWidth,
} from "../timeline/geometry.ts";
import type { Look } from "../timeline/look.ts";
import type { State } from "../timeline/timeline.ts";
import type { Mark } from "./page.ts";

const PAD = 16;
const NOTE_ROW = 72; // メモの高さ 64 と、間の 8
const MAX_ZOOM = 1.4;
const SPOKEN_MARGIN = 20; // 札の縁に付く、マーク、数、増えた部品が入る幅
const BOARD_WIDTH = 0.45;
/** カードの幅 440 と、右の 16 */
export const CARD_SPACE = 456;

/** 図を押したときの動きと、押せるものの見せ方 */
export type FigureInput = {
  /** マークの読み上げに使う名前 */
  title(mark: Mark): string;
  openMark(mark: Mark): void;
  /** 開いたことがあるか */
  opened(mark: Mark): boolean;
  /** 重ねたカードに、中身を出しているか */
  showing(mark: Mark): boolean;
  /** ノードを押したときの動き。なければ null で、押せないようにする */
  nodeAction(id: string): (() => void) | null;
  /** 止まっている間も、動かした図を描き直す */
  draw(): void;
};

/** 名前から値を引く。constructor のように、すべてのオブジェクトにある名前でも取り違えない */
export const own = <T>(values: Record<string, T>, id: string): T | undefined =>
  Object.hasOwn(values, id) ? values[id] : undefined;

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
    ? // 画像の中のスクリプトや外への読み込みが動かないよう、SVG も画像として置く
      svg("image", { href: icon, ...attributes })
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

type Layer = "base" | "running" | "lit" | "stopped" | "hit" | "over" | "marks";

/** 押せるようにする。Enter とスペースでも押せる */
function pressable(element: SVGElement, label: string, press: () => void) {
  for (const [key, value] of [
    ["role", "button"],
    ["tabindex", "0"],
    ["aria-label", label],
  ]) {
    element.setAttribute(key, value);
  }
  element.addEventListener("click", press);
  element.addEventListener("keydown", (event) => {
    if (event.key !== "Enter" && event.key !== " ") return;
    event.preventDefault();
    // スペースが、再生と停止の操作にもならないようにする
    event.stopPropagation();
    if (!event.repeat) press();
  });
  return element;
}

const DRAG_START = 5; // これより短い動きは、押しただけとみなす
const [MIN_OWN_ZOOM, MAX_OWN_ZOOM] = [0.5, 4];
/** ホイールの拡大が、残りの約 6 割を進む秒。目盛りのあるマウスでも、段にならないようにする */
const ZOOM_SECONDS = 0.05;
/** Chrome がピンチで送る deltaY は、倍率の対数の 100 倍 */
const PINCH = 0.01;
/** Ctrl を押したままのホイールも、ピンチとして届く。1 回で動きすぎないようにする */
const MAX_PINCH = 25;

/** これより間の空いたホイールは、別の操作とみなす */
const WHEEL_GAP = 200;

/** 寄りをまたいで続くホイールを見分ける。効かせると、台本の映し方に戻る動きを打ち消してしまう */
export class Wheeling {
  #last = -Infinity;
  #stale = false;

  /** 寄りが始まった。間が空くまで、続きのホイールを効かせない */
  cut() {
    this.#stale = true;
  }

  /** ミリ秒の時刻 now に届いたホイールを、効かせるか */
  takes(now: number): boolean {
    if (now - this.#last > WHEEL_GAP) this.#stale = false;
    this.#last = now;
    return !this.#stale;
  }
}

/** 図 1 枚を描く。姿が変わっても作り直さず、show で変わる所だけを動かす。 */
export class FigureView {
  readonly element: SVGElement;
  #figure: Diagram;
  #icons: Record<string, Icon | string>;
  #camera: SVGElement;
  /** ノードの名前から、姿ごとの札 */
  #cards = new Map<string, Record<Layer, SVGElement>>();
  #lines = new Map<string, { base: SVGElement; on: SVGElement }>();
  #marked: { mark: Mark; element: Element; ring: Element }[] = [];
  #tokens = svg("g");
  #input: FigureInput;
  /** 見る人がドラッグとホイールで動かした分。台本の映し方に重ねる */
  #own = { zoom: 1, x: 0, y: 0 };
  /** 次の寄りが始まり、台本の映し方に戻しているか */
  #returning = false;
  #moved: Look["moved"] = { count: 0, passed: 1 };
  /** ホイールで向かっている倍率と、動かさない所。向かっていなければ null */
  #zooming: { to: number; x: number; y: number } | null = null;
  #wheeling = new Wheeling();

  /** marks は、この図のノードに付くもの。at はノードの名前にしておく */
  constructor(
    figure: Diagram,
    icons: Record<string, Icon | string>,
    marks: Mark[],
    titleText: string,
    input: FigureInput,
  ) {
    this.#figure = figure;
    this.#icons = icons;
    this.#input = input;
    const layer = (name: Layer) =>
      svg("g", {}, ...[...this.#cards.values()].map((cards) => cards[name]));
    for (const node of figure.nodes) {
      this.#cards.set(node.id, {
        base: this.#card(node, "node"),
        running: this.#card(node, "node running"),
        lit: this.#card(node, "node lit"),
        stopped: this.#card(node, "node stopped"),
        hit: this.#hit(node),
        over: svg("g", { class: "over" }),
        marks: this.#marks(node, marks),
      });
    }
    for (const line of figure.lines ?? []) {
      const { id, label, dashed } = line;
      const look = dashed ? "line dashed" : "line";
      const d = arrowPath(linePoints(figure, id));
      const base = svg("g", {}, svg("path", { class: look, d, "marker-end": "url(#arrow)" }));
      if (label) {
        const [x, y, , height] = lineLabelBox(figure, line);
        base.append(svg("text", { class: "line-label", x, y: y + height - 4 }, label));
      }
      const on = svg("path", { class: `${look} on`, d, "marker-end": "url(#arrow-on)" });
      this.#lines.set(id, { base, on });
    }

    const drawn = [...this.#lines.values()];
    const bases = drawn.map(({ base }) => base);
    const highlights = drawn.map(({ on }) => on);
    // アイコンの形では、線がアイコンまで届くので、後ろに出す面で矢じりを隠さないよう、線を上に重ねる
    const above = figure["node-shape"] === "icon";
    this.#camera = svg(
      "g",
      {},
      ...lanes(figure),
      ...frames(figure, icons),
      ...(above ? [] : bases),
      layer("base"),
      layer("running"),
      // 色を引いた札と線に重ねて出すもの
      svg(
        "g",
        { "aria-hidden": "true" },
        ...(above ? [] : highlights),
        layer("lit"),
        layer("stopped"),
      ),
      ...(above ? [...bases, svg("g", { "aria-hidden": "true" }, ...highlights)] : []),
      // マークより下で押せるようにする
      layer("hit"),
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
    this.#listen();
  }

  #hit(node: DiagramNode) {
    const press = this.#input.nodeAction(node.id);
    if (!press) return svg("g");
    const [x, y, width, height] = nodeBox(this.#figure, node.id);
    const area = svg("rect", { class: "hit", x, y, width, height, rx: 8 });
    return pressable(area, `${node.label}を話している場面へ`, press);
  }

  /** ドラッグで動かし、ホイールで拡大と縮小をする */
  #listen() {
    const map = this.element;
    let from: { x: number; y: number } | null = null;
    let dragging = false;
    map.addEventListener("pointerdown", ({ button, clientX, clientY }) => {
      if (button !== 0) return;
      dragging = false;
      from = { x: clientX, y: clientY };
    });
    map.addEventListener("pointermove", ({ clientX, clientY, buttons, pointerId }) => {
      if (!(buttons & 1)) from = null; // 図の外で離していた
      if (!from) return;
      const [dx, dy] = [clientX - from.x, clientY - from.y];
      if (!dragging) {
        if (Math.hypot(dx, dy) < DRAG_START) return;
        dragging = true;
        // 押したときに捕まえると、マークとノードのクリックが届かなくなる
        map.setPointerCapture(pointerId);
        map.classList.add("dragging");
      }
      from = { x: clientX, y: clientY };
      const { zoom, x, y } = this.#ownNow();
      this.#moveTo({ zoom, x: x + dx, y: y + dy });
    });
    const drop = () => {
      from = null;
      map.classList.remove("dragging");
    };
    map.addEventListener("pointerup", drop);
    map.addEventListener("pointercancel", drop);
    // ドラッグで離した所を、押したことにしない。キーボードなどからのクリックは detail が 0
    map.addEventListener(
      "click",
      (event) => {
        if (dragging && event.detail) event.stopPropagation();
      },
      { capture: true },
    );
    map.addEventListener(
      "wheel",
      (event) => {
        event.preventDefault();
        if (!this.#wheeling.takes(performance.now())) return;
        const lines = event.deltaMode === WheelEvent.DOM_DELTA_LINE ? 16 : 1;
        const amount = event.ctrlKey
          ? Math.min(MAX_PINCH, Math.max(-MAX_PINCH, event.deltaY)) * PINCH
          : event.deltaY * lines * 0.0015;
        const wanted = (this.#zooming?.to ?? this.#ownNow().zoom) * Math.exp(-amount);
        const { left, top } = map.getBoundingClientRect();
        const waiting = this.#zooming !== null;
        this.#zooming = {
          to: Math.min(MAX_OWN_ZOOM, Math.max(MIN_OWN_ZOOM, wanted)),
          x: event.clientX - left,
          y: event.clientY - top,
        };
        if (!waiting) this.#zoom();
      },
      { passive: false },
    );
  }

  /** ホイールで決めた倍率へ、指している所を動かさずに、少しずつ近づける */
  #zoom() {
    const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
    let before = performance.now();
    const step = () => {
      if (!this.#zooming) return; // 次の寄りが始まった
      const { to, x: px, y: py } = this.#zooming;
      const now = performance.now();
      const { zoom, x, y } = this.#ownNow();
      const left = calm ? 0 : Math.exp(-(now - before) / 1000 / ZOOM_SECONDS);
      before = now;
      const near = to * (zoom / to) ** left;
      const next = Math.abs(near / to - 1) < 0.001 ? to : near;
      if (next === to) this.#zooming = null;
      const ratio = next / zoom;
      this.#moveTo({ zoom: next, x: px - (px - x) * ratio, y: py - (py - y) * ratio });
      if (this.#zooming) requestAnimationFrame(step);
    };
    if (calm) step();
    else requestAnimationFrame(step);
  }

  #moveTo(own: { zoom: number; x: number; y: number }) {
    this.#own = own;
    this.#returning = false;
    this.#input.draw();
  }

  /** 今、台本の映し方に重ねている分 */
  #ownNow() {
    if (!this.#returning) return this.#own;
    // 図の寄りの cubic-bezier(.22, 1, .36, 1) と、ほぼ同じ変わり方
    const left = (1 - this.#moved.passed) ** 5;
    const { zoom, x, y } = this.#own;
    return { zoom: zoom ** left, x: x * left, y: y * left };
  }

  #card(node: DiagramNode, className: string) {
    const [x, y, w, h] = nodeBox(this.#figure, node.id);
    if (isBare(this.#figure, node)) {
      const middle = x + w / 2;
      return svg(
        "g",
        { class: `${className} bare` },
        svg("rect", { x, y, width: w, height: h, rx: 8 }),
        iconElement(this.#icons[node.icon!], { x: middle - 26, y: y + 14, width: 52, height: 52 }),
        svg("text", { class: "name", x: middle, y: y + 88 }, node.label),
        ...(node.note
          ? [svg("text", { class: "node-note", x: middle, y: y + 109 }, node.note)]
          : []),
      );
    }
    // 補足がなければ、名前を札の真ん中の高さに置く
    const nameY = node.note ? y + 37 : y + 47;
    const textX = node.icon ? x + 72 : x + w / 2;
    return svg(
      "g",
      { class: `${className} ${node.icon ? "" : "box"}` },
      svg("rect", { x, y, width: w, height: h, rx: 8 }),
      ...(node.icon
        ? [iconElement(this.#icons[node.icon], { x: x + 16, y: y + 20, width: 40, height: 40 })]
        : []),
      svg("text", { class: "name", x: textX, y: nameY }, node.label),
      ...(node.note ? [svg("text", { class: "node-note", x: textX, y: y + 62 }, node.note)] : []),
    );
  }

  #marks(node: DiagramNode, marks: Mark[]) {
    const [x, y, w] = nodeBox(this.#figure, node.id);
    let right = x + w - 8;
    const own = marks
      .filter(({ at }) => at.includes(node.id))
      .sort((a, b) => MARKS[a.kind].order - MARKS[b.kind].order);
    return svg(
      "g",
      {},
      ...own.map((mark) => {
        const element = markElement(mark, right - MARKS[mark.kind].width, y - 14);
        right -= MARKS[mark.kind].width + 4;
        this.#marked.push({ mark, element, ring: element.querySelector(".ring")! });
        return pressable(element, this.#input.title(mark), () => this.#input.openMark(mark));
      }),
    );
  }

  /** width と height は図を置く所の大きさ、card は右に重ねたカードの幅 */
  show(state: Look, width: number, height: number, hasNotes: boolean, card: number) {
    const board = state.board?.shown ?? 0;
    /** right だけ右を空けたときに、図を映せる幅と高さ。表かカードがあるときは、メモを 2 段まで積む */
    const room = (right: number, stacked: number): Point => [
      Math.max(0, width - right - PAD * 2),
      Math.max(0, height - PAD * 2 - (hasNotes ? 8 + NOTE_ROW * (1 + stacked) : 0)),
    ];
    const plain = fit(state.view, room(width * BOARD_WIDTH * board, board));
    const beside = room(Math.max(width * BOARD_WIDTH * board, CARD_SPACE), 1);
    const spoken = card && this.#spoken(state);
    const moved = spoken ? keep(spoken, plain, beside) : fit(state.view, beside);
    // カードが開く途中と閉じる途中は、間の映し方にする
    const [zoom, left, top] = plain.map((n, i) => n + ((moved[i] - n) * card) / CARD_SPACE);
    if (state.moved.count !== this.#moved.count) {
      this.#own = this.#ownNow();
      this.#returning = true;
      this.#zooming = null;
      this.#wheeling.cut();
    }
    this.#moved = state.moved;
    const seenBy = this.#ownNow();
    const [ownLeft, ownTop] = [seenBy.x + left * seenBy.zoom, seenBy.y + top * seenBy.zoom];
    this.#camera.setAttribute(
      "transform",
      `translate(${ownLeft} ${ownTop}) scale(${zoom * seenBy.zoom})`,
    );

    const opacity = (element: Element, amount: number) =>
      element.setAttribute("opacity", `${amount}`);
    const seen = (id: string) => 1 - (own(state.hidden, id) ?? 0);
    this.element.style.setProperty("--away", `${state.veil}`);
    for (const [id, cards] of this.#cards) {
      opacity(cards.base, seen(id));
      opacity(cards.running, own(state.running, id) ?? 0);
      opacity(cards.lit, (own(state.lit, id) ?? 0) * seen(id));
      opacity(cards.stopped, own(state.stopped, id) ?? 0);
      opacity(cards.over, seen(id));
      opacity(cards.marks, seen(id));
      // 見えないものは、押せず、Tab でも止まらないようにする
      for (const part of [cards.hit, cards.marks]) {
        part.setAttribute("visibility", seen(id) > 0 ? "visible" : "hidden");
      }
      cards.over.replaceChildren(...this.#badges(state, id), ...this.#spawned(state, id));
    }
    for (const { id, from, to } of this.#figure.lines ?? []) {
      const { base, on } = this.#lines.get(id)!;
      const shown = Math.min(seen(from), seen(to));
      opacity(base, shown);
      opacity(on, (own(state.highlights, id) ?? 0) * shown);
    }
    for (const { mark, element, ring } of this.#marked) {
      opacity(ring, own(state.pulses, mark.id) ?? 0);
      element.classList.toggle("opened", this.#input.opened(mark));
    }
    this.#tokens.replaceChildren(
      ...state.tokens.map(({ at: [cx, cy], key }) =>
        svg(
          "g",
          { class: "token" },
          svg("circle", { cx, cy, r: key ? 16 : 11 }),
          ...(key
            ? [
                iconElement(this.#icons["key-round"], {
                  x: cx - 9,
                  y: cy - 9,
                  width: 18,
                  height: 18,
                }),
              ]
            : []),
        ),
      ),
    );
  }

  /** 話している所と、カードを開いたマークの札を囲む範囲。どちらもなければ null */
  #spoken(state: Look): Box | null {
    const nodes = this.#figure.nodes
      .map(({ id }) => id)
      .filter(
        (id) =>
          own(state.lit, id) ||
          this.#marked.some(({ mark }) => mark.at.includes(id) && this.#input.showing(mark)),
      );
    const lines = (this.#figure.lines ?? []).filter(({ id }) => own(state.highlights, id));
    const points = [
      ...nodes.flatMap((id): Point[] => {
        const [x, y, w, h] = nodeBox(this.#figure, id);
        return [
          [x, y],
          [x + w, y + h],
        ];
      }),
      ...lines.flatMap(({ id }) => linePoints(this.#figure, id)),
      ...state.tokens.map(({ at }) => at),
    ];
    if (!points.length) return null;
    const [xs, ys] = [points.map(([x]) => x), points.map(([, y]) => y)];
    const [x, y] = [Math.min(...xs) - SPOKEN_MARGIN, Math.min(...ys) - SPOKEN_MARGIN];
    return [x, y, Math.max(...xs) + SPOKEN_MARGIN - x, Math.max(...ys) + SPOKEN_MARGIN - y];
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
    const stopped = own(state.stopped, id);
    const running = own(state.running, id);
    const count = own(state.counts, id);
    return [
      ...(stopped ? [badge("stopped", "停止", stopped, 56)] : []),
      // 入れ替わる途中では、後から出る方だけを見せる
      ...(running && !stopped ? [badge("running", "稼働", running, 56)] : []),
      ...(count ? [badge("count", count, 1, textWidth(count) * 18 + 16)] : []),
    ];
  }

  /** 下の縁の左に並べる。入りきらない分は、最後に数で出す */
  #spawned(state: State, id: string) {
    const spawned = own(state.spawned, id);
    if (!spawned) return [];
    const [x, y, w, h] = nodeBox(this.#figure, id);
    const { count, icon = this.#figure.nodes.find((n) => n.id === id)!.icon ?? "box" } = spawned;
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

/** 図の映し方。[拡大率, 左, 上] */
type Placing = [number, number, number];

/** 範囲の全体を、映せる幅と高さの真ん中に置く */
function fit([x, y, w, h]: Box, [width, height]: Point): Placing {
  const zoom = Math.min(width / w, height / h, MAX_ZOOM);
  return [zoom, PAD + (width - w * zoom) / 2 - x * zoom, PAD + (height - h * zoom) / 2 - y * zoom];
}

/** 範囲が映せる所に入るまで、大きさを変えずにずらす。入らないときだけ縮める */
function keep([x, y, w, h]: Box, [before, left, top]: Placing, [width, height]: Point): Placing {
  const zoom = Math.min(before, width / w, height / h);
  const slide = (from: number, start: number, size: number, room: number) => {
    const wanted = from + (start + size / 2) * before - (size * zoom) / 2;
    return Math.max(PAD, Math.min(wanted, PAD + room - size * zoom)) - start * zoom;
  };
  return [zoom, slide(left, x, w, width), slide(top, y, h, height)];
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

function frames({ frames = [] }: Diagram, icons: Record<string, Icon | string>) {
  const depth = (id: string | undefined): number =>
    id ? 1 + depth(frames.find((frame) => frame.id === id)?.in) : 0;
  return frames
    .toSorted((a, b) => depth(a.in) - depth(b.in))
    .map((frame) => {
      const [x, y, width, height] = frame.box;
      const nested = depth(frame.in);
      if (frame.color) {
        const { color, dashed, icon, id, label } = frame;
        // 中に枠のある枠まで塗ると、地の色が重なって濁る
        const tint = !dashed && !frames.some((inner) => inner.in === id);
        const [, , labelWidth] = frameLabelBox({ ...frame, label: "" });
        return svg(
          "g",
          { class: `frame zone ${color} ${dashed ? "dashed" : ""} ${tint ? "tint" : ""}` },
          svg("rect", { x, y, width, height }),
          ...(icon ? [iconElement(icons[icon], { x, y, width: 32, height: 32 })] : []),
          svg("text", { x: x + labelWidth, y: y + 23 }, label),
        );
      }
      return svg(
        "g",
        { class: `frame ${nested % 2 ? "white" : ""} ${nested ? "nested" : ""}` },
        svg("rect", { x, y, width, height, rx: 12 }),
        svg("text", { x: x + 20, y: y + 30 }, frame.label),
      );
    });
}
