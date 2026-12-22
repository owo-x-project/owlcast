// owldex-impl: guide.reusable-motions
// 再生、読み込み、検査が共有する。DOM と Deno の API を使わない。
import type { Figure, Guide, Motion } from "../model/types.ts";

type Group = { wait: number } | { run: string } | { sequence: Motion[] } | { together: Motion[] };
/** 図の姿を変える部品 */
export type Part = Exclude<Motion, Group>;
export type Event = { start: number; seconds: number; motion: Part };

export const FADE_SECONDS = 0.24;
export const FLOW_SECONDS = 1.3; // 線 1 本あたり
const SECONDS: Record<string, number> = { focus: 0.7, count: 1.6, pulse: 3, option: 0 };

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
    if ("run" in motion) return together(named[motion.run] ?? [], at);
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

/** 同時なら、図を替えるものと戻すものを先に当て、書いた順によらず同じ姿にする */
const first = ({ motion }: Event) => "show" in motion || "option" in motion || "clear" in motion;
export const byStart = (a: Event, b: Event) =>
  a.start - b.start || Number(first(b)) - Number(first(a));

// owldex-impl: guide.compare-options
/** 選べる案。案のない解説では、null だけ */
export const optionsOf = (guide: Pick<Guide, "options">): (string | null)[] =>
  guide.options?.length ? guide.options.map(({ id }) => id) : [null];

/** その案で出す図の、ファイルの名前 */
export const figureKey = (figures: Guide["figures"], name: string, option: string | null) =>
  option !== null && Object.hasOwn(figures, `${name}.${option}`) ? `${name}.${option}` : name;

/** 比較表とグラフは、箱と線の図の右に重ねて出せる */
export const isBoard = (figure: Figure | undefined) => !!figure && figure.type !== "diagram";

/** 枠か帯の中の、入れ子も含めたすべてのノードの名前。ノードの名前なら、それだけ */
export function nodesIn(figure: Figure, id: string): string[] {
  if (figure.type !== "diagram") return [];
  const holders = new Set([id]);
  // 枠は、書いた順によらず入れ子にできる
  for (let size = 0; size !== holders.size;) {
    size = holders.size;
    for (const f of figure.frames ?? []) if (f.in && holders.has(f.in)) holders.add(f.id);
  }
  return figure.nodes.filter((n) => n.id === id || (n.in && holders.has(n.in))).map((n) => n.id);
}

/** highlight で強調できる、線、表の行、グラフの項目 */
export const itemsIn = (
  figure: Figure,
): string[] => (figure.type === "diagram"
  ? (figure.lines ?? []).map(({ id }) => id)
  : figure.type === "table"
  ? figure.rows.map(({ id }) => id)
  : figure.items.map(({ id }) => id));
