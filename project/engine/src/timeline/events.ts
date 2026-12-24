// owldex-impl: guide.reusable-motions
// 再生、読み込み、検査が共有する。DOM と Node.js の API を使わない。
import type { Figure, Guide, Item, Motion, Option, PlacedScene, Scene } from "../model/types.ts";

type Group = { wait: number } | { run: string } | { sequence: Motion[] } | { together: Motion[] };
/** 図の姿を変える部品 */
export type Part = Exclude<Motion, Group>;
export type Event = { start: number; seconds: number; motion: Part };

export const FADE_SECONDS = 0.24;
export const FLOW_SECONDS = 1.3; // 線 1 本あたり
const SECONDS: Record<string, number> = { focus: 0.7, count: 1.6, pulse: 3, option: 0 };

/** 入れ子の中も含めた、すべての動き */
export const inside = (motions: Motion[]): Motion[] =>
  motions.flatMap((m) =>
    "sequence" in m
      ? [m, ...inside(m.sequence)]
      : "together" in m
        ? [m, ...inside(m.together)]
        : [m],
  );

/** 入れ子と名前を付けた組み合わせを開き、始まりの順に並べる。end は、すべて終わる時刻 */
export function expand(
  motions: Motion[],
  named: Record<string, Motion[]>,
  start: number,
): { events: Event[]; end: number } {
  const events: Event[] = [];
  const together = (parts: Motion[], at: number) =>
    Math.max(at, ...parts.map((part) => place(part, at)));
  const place = (motion: Motion, at: number): number => {
    if ("wait" in motion) return at + motion.wait;
    if ("run" in motion) {
      return together(Object.hasOwn(named, motion.run) ? named[motion.run] : [], at);
    }
    if ("together" in motion) return together(motion.together, at);
    if ("sequence" in motion) return motion.sequence.reduce((end, part) => place(part, end), at);
    const seconds = secondsOf(motion);
    events.push({ start: at, seconds, motion });
    return at + seconds;
  };
  const end = together(motions, start);
  return { events: events.sort(byStart), end };
}

function secondsOf(motion: Part): number {
  if ("seconds" in motion && motion.seconds !== undefined) return motion.seconds;
  if ("flow" in motion) return motion.flow.length * FLOW_SECONDS;
  return SECONDS[Object.keys(motion).find((key) => key in SECONDS) ?? ""] ?? FADE_SECONDS;
}

/** 同時なら、この順に先に当て、書いた順によらず同じ姿にする。案は、図を替える前に決めておく */
const FIRST = ["clear", "option", "show"];
const rank = ({ motion }: Event) => {
  const i = FIRST.findIndex((part) => part in motion);
  return i < 0 ? FIRST.length : i;
};
export const byStart = (a: Event, b: Event) => a.start - b.start || rank(a) - rank(b);

// owldex-impl: guide.compare-options
/** 項目で見比べる案。項目に案があれば、解説の案の代わりに使う */
export const choicesOf = (guide: Pick<Guide, "options">, item?: Pick<Item, "options">): Option[] =>
  item?.options ?? guide.options ?? [];

/** 選べる案の名前。案がなければ、null だけ */
export const optionsOf = (
  guide: Pick<Guide, "options">,
  item?: Pick<Item, "options">,
): (string | null)[] => {
  const choices = choicesOf(guide, item);
  return choices.length ? choices.map(({ id }) => id) : [null];
};

/** その案で出す図の、ファイルの名前 */
export const figureKey = (figures: Guide["figures"], name: string, option: string | null) =>
  option !== null && Object.hasOwn(figures, `${name}.${option}`) ? `${name}.${option}` : name;

/** 場面に出る図の名前（案の名前を除いたもの）。run の中の show も含む */
export const figuresIn = (
  scenes: Pick<Scene, "figure" | "lines">[],
  named: Guide["motions"],
): string[] =>
  scenes.flatMap(({ figure, lines }) => {
    const motions = lines.flatMap(({ motion }) => motion);
    const { events } = expand(motions, named, 0);
    return [figure, ...events.flatMap(({ motion }) => ("show" in motion ? [motion.show] : []))];
  });

/** 目次にない項目も含めた、すべての場面 */
export const placedScenes = ({ items }: Pick<Guide, "items">): PlacedScene[] =>
  Object.values(items).flatMap((item) => item.scenes.map((scene) => ({ item, scene })));

/** 図の名前（案の名前を除いたもの）から、どれかの案で出す図の、ファイルの名前 */
export const shownFigures = (
  guide: Pick<Guide, "figures" | "options">,
  names: string[],
  item?: Pick<Item, "options">,
) =>
  new Set(
    names.flatMap((name) =>
      optionsOf(guide, item).map((option) => figureKey(guide.figures, name, option)),
    ),
  );

/** 比較表とグラフは、箱と線の図の右に重ねて出せる */
export const isBoard = (figure: Figure | undefined) => !!figure && figure.type !== "diagram";

/** 枠か帯の中の、入れ子も含めたすべてのノードの名前。ノードの名前なら、それだけ */
export function nodesIn(figure: Figure, id: string): string[] {
  if (figure.type !== "diagram") return [];
  const holders = new Set([id]);
  // 枠は、書いた順によらず入れ子にできる
  for (let size = 0; size !== holders.size; ) {
    size = holders.size;
    for (const f of figure.frames ?? []) if (f.in && holders.has(f.in)) holders.add(f.id);
  }
  return figure.nodes.filter((n) => n.id === id || (n.in && holders.has(n.in))).map((n) => n.id);
}

/** highlight で強調できる、線、表の行、グラフの項目 */
export const itemsIn = (figure: Figure): string[] =>
  figure.type === "diagram"
    ? (figure.lines ?? []).map(({ id }) => id)
    : figure.type === "table"
      ? figure.rows.map(({ id }) => id)
      : figure.items.map(({ id }) => id);

/** 止まった、動いている、正常に終わった姿にするノードと枠。ほかの動きなら undefined */
export const statusOf = (motion: Part): string[] | undefined =>
  "stop" in motion
    ? motion.stop
    : "start" in motion
      ? motion.start
      : "finish" in motion
        ? motion.finish
        : undefined;

/** 図の中の名前を指す部品の、指すものの呼び方、名前、その図にあるか */
export function targetsOf(
  motion: Part,
): [string, string[], (figure: Figure, id: string) => boolean] {
  const node = (figure: Figure, id: string) =>
    figure.type === "diagram" && figure.nodes.some((n) => n.id === id);
  const line = (figure: Figure, id: string) =>
    figure.type === "diagram" && itemsIn(figure).includes(id);
  if ("focus" in motion) return ["ノード", motion.focus, node];
  if ("spotlight" in motion) return ["ノード", motion.spotlight, node];
  if ("spawn" in motion) return ["ノード", [motion.spawn.at], node];
  if ("remove" in motion) return ["ノード", [motion.remove.at], node];
  if ("count" in motion) return ["ノード", [motion.count.at], node];
  if ("flow" in motion) return ["線", motion.flow, line];
  const status = statusOf(motion);
  if (status) return ["ノードか枠", status, (figure, id) => nodesIn(figure, id).length > 0];
  if ("highlight" in motion) {
    return [
      "線、表の行、グラフの項目",
      motion.highlight,
      (figure, id) => itemsIn(figure).includes(id),
    ];
  }
  return ["", [], () => true];
}

/** 目次にある項目。本編、深掘りの順 */
export const listedItems = (guide: Pick<Guide, "main" | "deep-dives">): string[] => [
  ...new Set([...guide.main, ...(guide["deep-dives"]?.flatMap(({ items }) => items) ?? [])]),
];
