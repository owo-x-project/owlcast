// owldex-impl: viewer.annotations
// owldex-impl: viewer.open-items
// owldex-impl: viewer.premises
import { firstSceneFor } from "../timeline/scenes.ts";
import { html } from "./board.ts";
import { CARD_SPACE, type FigureInput, iconElement } from "./figure.ts";
import type { Mark, Page, PageGuide } from "./page.ts";
import type { Card, Player } from "./player.ts";

const KINDS: Record<Card["kind"], { icon: string; name: string }> = {
  term: { icon: "book-open", name: "用語" },
  faq: { icon: "circle-question-mark", name: "質問" },
  evidence: { icon: "link", name: "根拠" },
  reason: { icon: "lightbulb", name: "理由" },
  risk: { icon: "triangle-exclamation-point", name: "リスク" },
  "open-item": { icon: "circle-dashed", name: "未決事項" },
  "open-items": { icon: "circle-dashed", name: "未決事項" },
  premises: { icon: "target", name: "目的と前提" },
};
const WHEN = [
  { when: "blocking", label: "決めないと進めない" },
  { when: "later", label: "後で決める" },
];
const SLIDE_SECONDS = 0.24;

/** 解説ごとの、開いたことのあるマーク。別の解説を見て戻っても残るよう、Cards の外に持つ */
const opened = new WeakMap<PageGuide, Set<string>>();
export function openedMarks(guide: PageGuide): Set<string> {
  const marks = opened.get(guide) ?? new Set();
  opened.set(guide, marks);
  return marks;
}
const keyOf = ({ kind, id }: { kind: string; id: string }) => `${kind} ${id}`;

/** 図の右上に重ねるカード。同時に開くのは 1 つだけ */
export class Cards {
  #root: HTMLElement;
  #guide: PageGuide;
  #icons: Page["icons"];
  #player: Player;
  #element: HTMLElement | null = null;
  /** 閉じたときに、フォーカスを戻す所 */
  #opener: Element | null = null;
  #opened: Set<string>;
  /** 最後に開いたカード。閉じる途中も、図の映し方を変えないよう残す */
  #last: Card | null = null;
  #shown = 0;
  #frame = 0;

  constructor(root: HTMLElement, guide: PageGuide, icons: Page["icons"], player: Player) {
    this.#root = root;
    this.#guide = guide;
    this.#icons = icons;
    this.#player = player;
    this.#opened = openedMarks(guide);
  }

  /** 図の右に重ねている幅。開く途中と閉じる途中は、少しずつ変わる */
  get width(): number {
    return CARD_SPACE * this.#shown;
  }

  get isOpen(): boolean {
    return this.#element !== null;
  }

  open(card: Card) {
    const before = this.#element;
    if (!before) this.#player.hold();
    // カードの中から別のカードに替えたときは、始めに開いた所へ戻す
    if (!before?.contains(document.activeElement)) this.#opener = document.activeElement;
    if ("id" in card) this.#opened.add(keyOf(card));
    this.#last = card;
    this.#element = this.#draw(card);
    if (before) before.replaceWith(this.#element);
    else this.#root.append(this.#element);
    this.#element.focus({ preventScroll: true });
    this.#slide(1);
  }

  /** 開いていたら閉じて true を返す */
  close(): boolean {
    if (!this.#element) return false;
    this.#element.remove();
    this.#element = null;
    (this.#opener as HTMLElement | null)?.focus({ preventScroll: true });
    this.#slide(0);
    this.#player.release();
    return true;
  }

  /** 解説が替わるときに呼ぶ */
  remove() {
    this.close();
    cancelAnimationFrame(this.#frame);
    this.#shown = 0;
  }

  /** 図のマークとノードを押したときの動き。figure は、図のファイルの名前 */
  input(figure: string): FigureInput {
    const [base] = figure.split(".");
    return {
      title: (mark) => `${KINDS[mark.kind].name}：${this.#markTitle(mark)}`,
      openMark: ({ kind, id }) => this.open({ kind, id }),
      opened: (mark) => this.#opened.has(keyOf(mark)),
      showing: (mark) => !!this.#last && "id" in this.#last && keyOf(this.#last) === keyOf(mark),
      nodeAction: (node) => {
        const scene = firstSceneFor(this.#guide, { node: `${base}.${node}` });
        return scene === null ? null : () => this.#goTo(scene);
      },
      draw: () => this.#player.draw(),
    };
  }

  #goTo(scene: string) {
    this.#player.openScene(scene);
    this.close();
  }

  /** 図を映す幅を、カードに合わせて少しずつ変える */
  #slide(to: number) {
    cancelAnimationFrame(this.#frame);
    const [from, start] = [this.#shown, performance.now()];
    const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const step = () => {
      const p = calm ? 1 : Math.min(1, (performance.now() - start) / 1000 / SLIDE_SECONDS);
      this.#shown = p === 1 ? to : from + (to - from) * (1 - (1 - p) ** 3);
      if (p < 1) this.#frame = requestAnimationFrame(step);
      this.#player.draw();
    };
    step();
  }

  #markTitle({ kind, id }: Mark) {
    const { reasons, risks } = this.#guide;
    const items = { reason: reasons, risk: risks, "open-item": this.#guide["open-items"] };
    return items[kind][id].title;
  }

  #draw(card: Card) {
    const { icon, name } = KINDS[card.kind];
    const close = html("button", "", iconElement(this.#icons.x, {}));
    close.ariaLabel = "閉じる";
    close.onclick = () => this.close();
    const [title, ...body] = this.#content(card);
    const element = html(
      "section",
      "card",
      html("header", "", iconElement(this.#icons[icon], {}), html("span", "", name), close),
      html("h2", "", title),
      ...body,
    );
    element.role = "dialog";
    element.ariaLabel = `${name}：${title}`;
    element.tabIndex = -1;
    return element;
  }

  /** 題と、その下に置くもの */
  #content(card: Card): [string, ...HTMLElement[]] {
    const guide = this.#guide;
    switch (card.kind) {
      case "term":
        return [card.id, html("p", "", guide.glossary[card.id])];
      case "faq": {
        const { question, answer, evidence } = guide.faq[card.id];
        return [question, html("p", "", answer), ...this.#evidence(evidence)];
      }
      case "reason": {
        const { title, criteria, rejected, evidence } = guide.reasons[card.id];
        return [
          title,
          ...facts(["決め手", criteria]),
          ...section(
            "採らなかった案",
            rejected?.map(({ name, why }) => html("li", "", html("b", "", name), why)),
          ),
          ...this.#evidence(evidence),
        ];
      }
      case "risk": {
        const { title, text, evidence } = guide.risks[card.id];
        return [title, html("p", "", text), ...this.#evidence(evidence)];
      }
      case "open-item": {
        const item = guide["open-items"][card.id];
        return [
          item.title,
          ...facts(
            ["決める時期", WHEN.find(({ when }) => when === item.when)!.label],
            ["候補", item.candidates?.join("、")],
            ["影響する所", item.affects],
            ["決める期限", item["decide-by"]],
          ),
        ];
      }
      case "evidence":
        return ["この場面の根拠", ...this.#sources(card.ids)];
      case "open-items":
        return [
          "決まっていないこと",
          ...WHEN.flatMap(({ when, label }) =>
            section(
              label,
              Object.entries(guide["open-items"])
                .filter(([, item]) => item.when === when)
                .map(([id, { title }]) => html("li", "", this.#openItem(id, title))),
            ),
          ),
        ];
      case "premises":
        return [
          guide.title,
          ...facts(["目的", guide.goal]),
          ...section(
            "前提",
            guide.premises?.map((premise) => html("li", "", premise)),
          ),
          ...facts(["中身を確かめた日", guide["as-of"]]),
        ];
    }
  }

  #openItem(id: string, title: string) {
    const button = html("button", "", title);
    button.onclick = () => {
      const scene = firstSceneFor(this.#guide, { openItem: id });
      if (scene === null) this.open({ kind: "open-item", id });
      else this.#goTo(scene);
    };
    return button;
  }

  #evidence = (ids: string[] = []) =>
    ids.length ? [html("h3", "", "根拠"), ...this.#sources(ids)] : [];

  #sources(ids: string[]) {
    return ids.map((id) => {
      const { title, url, place, checked, file, lines, commit } = this.#guide.evidence[id];
      const link = url && html("a", "", url);
      if (link) Object.assign(link, { href: url, target: "_blank", rel: "noopener noreferrer" });
      return html(
        "article",
        "",
        html("b", "", title),
        ...facts(
          ["リンク", link],
          ["場所", place],
          ["ファイル", file],
          ["行", lines],
          ["時点", commit],
          ["確かめた日", checked],
        ),
      );
    });
  }
}

/** 値のあるものだけを、名前と並べる */
function facts(...pairs: [string, Node | string | undefined][]) {
  const rows = pairs.flatMap(([name, value]) =>
    value ? [html("dt", "", name), html("dd", "", value)] : [],
  );
  return rows.length ? [html("dl", "", ...rows)] : [];
}

const section = (title: string, items: HTMLElement[] = []) =>
  items.length ? [html("h3", "", title), html("ul", "", ...items)] : [];
