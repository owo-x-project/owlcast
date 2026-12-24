// owldex-impl: viewer.current-spot
// owldex-impl: viewer.boards
// owldex-impl: voice.natural-pause
// 再生と検査が共有する。DOM と Node.js の API を使わない。
import type { Guide, Line } from "../model/types.ts";
import {
  byStart,
  type Event,
  expand,
  FADE_SECONDS,
  figureKey,
  isBoard,
  itemsIn,
  nodesIn,
} from "./events.ts";
import { along, around, type Box, linePoints, type Point } from "./geometry.ts";

const LINE_GAP = 0.32;
export const SCENE_GAP = 0.5;

const MAX_NOTES = 4;
const PULSES = 3;

export type CompiledScene = {
  figures: Guide["figures"];
  figure: string;
  option: string | null;
  lines: { start: number; seconds: number }[];
  /** 始まりの順 */
  events: Event[];
  /** 最後の文と動きが終わるまでの長さ。次の場面との間は含まない */
  seconds: number;
};

/** 名前から引く値は、効いているものだけを持つ。濃さは 0 より大きく 1 まで */
export type State = {
  /** 話している文の番号。文と文の間は、前の文のまま */
  line: number;
  /** 見せている案 */
  option: string | null;
  /** 出している図の、ファイルの名前 */
  figure: string;
  /** 図の右に重ねた比較表かグラフ。shown は現れ具合 */
  board: { figure: string; shown: number } | null;
  /** 映す範囲（図の座標） */
  view: Box;
  /** 図を暗くする濃さ。0 から 1 */
  veil: number;
  /** 明るくするノード */
  lit: Record<string, number>;
  /** 強調する線、表の行、グラフの項目 */
  highlights: Record<string, number>;
  /** 線の上を流れる印。key は鍵の形 */
  tokens: { at: Point; key: boolean }[];
  stopped: Record<string, number>;
  running: Record<string, number>;
  /** 処理を終えて、正常に片付いた姿 */
  finished: Record<string, number>;
  /** まだ出していないノードの、隠し具合 */
  hidden: Record<string, number>;
  /** ノードに一時的に増えた部品。count は、増減の途中では小数になる */
  spawned: Record<string, { count: number; icon?: string }>;
  /** ノードに付ける、数え上げた数と単位 */
  counts: Record<string, string>;
  /** stamp は、結果のスタンプ。shown は現れ具合 */
  notes: { title: string; text?: string; stamp: boolean; shown: number }[];
  /** 光らせるマークと画面の部品の、輪の濃さ */
  pulses: Record<string, number>;
};

export function compileScene<L extends Line>(
  guide: Pick<Guide, "figures" | "motions">,
  scene: { figure: string; lines: L[] },
  option: string | null,
  seconds: (line: L) => number,
): CompiledScene {
  const lines: CompiledScene["lines"] = [];
  const events: Event[] = [];
  let start = 0;
  let end = 0;
  for (const line of scene.lines) {
    const length = seconds(line);
    const motions = expand(line.motion, guide.motions, start);
    lines.push({ start, seconds: length });
    events.push(...motions.events);
    end = Math.max(end, start + length, motions.end);
    start += length + LINE_GAP;
  }
  const { figures } = guide;
  return {
    figures,
    figure: scene.figure,
    option,
    lines,
    events: events.sort(byStart),
    seconds: end,
  };
}

/** メモかスタンプを出す場面では、消えている間も、図の下にその場所を空ける */
export const hasNotes = ({ events }: CompiledScene) =>
  events.some(({ motion }) => "note" in motion || "stamp" in motion);

export function stateAt(scene: CompiledScene, t: number): State {
  const past = scene.events.filter(({ start }) => start <= t);
  const { option, figure: key, since, board } = shownAt(scene, past, t);
  const figure = scene.figures[key];
  const diagram = figure.type === "diagram" ? figure : null;
  const nodes = diagram?.nodes.map(({ id }) => id) ?? [];
  const boards = [figure, ...(board ? [scene.figures[board.figure]] : [])];
  const marked = boards.flatMap(itemsIn);

  /** 動きから値の変化を取り出して重ねる。関係のない動きでは undefined を返す */
  const follow = <T extends number[]>(
    from: T,
    ease: Ease,
    change: (motion: Event["motion"], last: T) => T | undefined,
  ) => {
    let last = from;
    const changes = past.flatMap(({ start, seconds, motion }) => {
      const value = change(motion, last);
      if (!value) return [];
      last = value;
      return [{ start, seconds, value }];
    });
    return settle(changes, t, from, since, ease);
  };
  const amounts = (
    ids: string[],
    change: (motion: Event["motion"], id: string, last: number) => number | undefined,
    from = 0,
  ) =>
    byName(
      ids
        .map((id) => {
          const [amount] = follow([from], easeOut, (motion, [last]) => {
            const value = change(motion, id, last);
            return value === undefined ? undefined : [value];
          });
          return [id, amount] as const;
        })
        .filter(([, amount]) => amount > 0),
    );
  /** names が返した名前だけを 1 にする */
  const named = (ids: string[], names: (motion: Event["motion"]) => string[] | undefined) =>
    amounts(ids, (motion, id) => {
      const on = names(motion);
      return on && Number(on.includes(id));
    });
  /** stop、start、finish は、枠の中のノードも指す */
  const touches = (names: string[], id: string) =>
    !!diagram && names.some((name) => nodesIn(diagram, name).includes(id));
  const status = (motion: Event["motion"], id: string) =>
    "stop" in motion && touches(motion.stop, id)
      ? "stopped"
      : "start" in motion && touches(motion.start, id)
        ? "running"
        : "finish" in motion && touches(motion.finish, id)
          ? "finished"
          : "clear" in motion
            ? "clear"
            : undefined;

  const spotlight = (motion: Event["motion"]) =>
    "spotlight" in motion ? motion.spotlight : "show" in motion ? [] : undefined;
  const hidden = amounts(
    diagram?.nodes.filter((node) => node.hidden).map(({ id }) => id) ?? [],
    (motion, id) => {
      const now = status(motion, id);
      return now === "running" ? 0 : now === "clear" ? 1 : undefined;
    },
    1,
  );
  const visible = nodes.filter((id) => (hidden[id] ?? 0) < 1);
  const settled = (kind: "stopped" | "running" | "finished") =>
    amounts(visible, (motion, id) => {
      const now = status(motion, id);
      return now && Number(now === kind);
    });
  const spawned = amounts(nodes, (motion, id, last) =>
    "spawn" in motion && motion.spawn.at === id
      ? last + motion.spawn.count
      : "remove" in motion && motion.remove.at === id
        ? Math.max(0, last - (motion.remove.count ?? last))
        : "clear" in motion
          ? 0
          : undefined,
  );
  const sinceClear = past.slice(past.findLastIndex(({ motion }) => "clear" in motion) + 1);
  const progress = ({ start, seconds }: Event) => clamp((t - start) / seconds);

  return {
    line: Math.max(
      0,
      scene.lines.findLastIndex(({ start }) => start <= t),
    ),
    option,
    figure: key,
    board,
    view: diagram
      ? follow(around(diagram, []), move, (motion) =>
          "focus" in motion
            ? around(diagram, motion.focus)
            : "show" in motion
              ? around(diagram, [])
              : undefined,
        )
      : [0, 0, 0, 0],
    veil: follow([0], easeOut, (motion) => {
      const on = spotlight(motion);
      return on && [Number(on.some((id) => nodes.includes(id)))];
    })[0],
    lit: named(nodes, spotlight),
    highlights: named([...new Set(marked)], (motion) =>
      "highlight" in motion ? motion.highlight : "clear" in motion ? [] : undefined,
    ),
    tokens: past.flatMap((event) => {
      const { motion } = event;
      if (!diagram || !("flow" in motion) || t >= event.start + event.seconds) return [];
      const route = motion.reverse ? motion.flow.toReversed() : motion.flow;
      const passed = progress(event) * route.length;
      const id = route[Math.floor(passed)];
      if (!diagram.lines?.some((line) => line.id === id)) return [];
      const p = passed % 1;
      const at = along(linePoints(diagram, id), motion.reverse ? 1 - p : p);
      return [{ at, key: motion.token === "key" }];
    }),
    stopped: settled("stopped"),
    running: settled("running"),
    finished: settled("finished"),
    hidden,
    spawned: byName(
      Object.entries(spawned).map(([id, count]) => {
        const last = past.findLast(({ motion }) => "spawn" in motion && motion.spawn.at === id);
        const icon = last && "spawn" in last.motion ? last.motion.spawn.icon : undefined;
        return [id, { count, ...(icon && { icon }) }];
      }),
    ),
    counts: byName(
      sinceClear.flatMap((event) => {
        if (!("count" in event.motion) || !nodes.includes(event.motion.count.at)) return [];
        const { at, to, unit = "" } = event.motion.count;
        const digits = `${to}`.split(".")[1]?.length ?? 0;
        return [[at, `${(to * progress(event)).toFixed(digits)}${unit}`]];
      }),
    ),
    notes: sinceClear
      .flatMap((event) => {
        const { motion } = event;
        const shown = event.start === 0 ? 1 : easeOut(progress(event));
        if ("note" in motion) return [{ ...motion.note, stamp: false, shown }];
        return "stamp" in motion ? [{ title: motion.stamp, stamp: true, shown }] : [];
      })
      .slice(-MAX_NOTES),
    pulses: byName(
      past.flatMap((event) =>
        "pulse" in event.motion && t < event.start + event.seconds
          ? event.motion.pulse.map((id) => [id, 1 - ((progress(event) * PULSES) % 1)])
          : [],
      ),
    ),
  };
}

/** constructor のような名前を、書いていないのに引けることのない表 */
const byName = <T>(entries: Iterable<readonly [string, T]>): Record<string, T> =>
  Object.assign(Object.create(null), Object.fromEntries(entries));

/** その案で出す図と、あれば右に重ねる表かグラフ。names は、場面の始まりから順に出したもの */
export function layers(
  figures: Guide["figures"],
  names: string[],
  option: string | null,
): string[] {
  const [first, ...rest] = names.map((name) => figureKey(figures, name, option));
  let figure = first;
  let board: string | undefined;
  for (const key of rest) {
    if (isBoard(figures[key]) && !isBoard(figures[figure])) board = key;
    else [figure, board] = [key, undefined];
  }
  return board === undefined ? [figure] : [figure, board];
}

/** t のときの案と図。since は、図がこの絵に替わった時刻 */
function shownAt(scene: CompiledScene, past: Event[], t: number) {
  const { figures } = scene;
  let { option } = scene;
  const names = [scene.figure];
  let since = 0;
  let board: { figure: string; since: number; closed?: number } | null = null;
  let [figure] = layers(figures, names, option);
  for (const { start, motion } of past) {
    if ("option" in motion) option = motion.option;
    else if ("show" in motion) names.push(motion.show);
    else continue;
    // 表と図が案で入れ替わる名前もあるので、重ねるかどうかは、案を替えるたびに決め直す
    const [under, over] = layers(figures, names, option);
    if (over) {
      // 続けて重ねるときは、出したまま中身だけを替える
      const open: number = board && board.closed === undefined ? board.since : start;
      board = { figure: over, since: open };
    } else if (board && board.closed === undefined) board.closed = start;
    if (under === figure) continue;
    figure = under;
    since = start;
    if (board?.closed !== undefined) board = null;
  }
  const fade = (from: number) => easeOut(clamp((t - from) / FADE_SECONDS));
  const shown = !board
    ? 0
    : (board.since === 0 ? 1 : fade(board.since)) -
      (board.closed === undefined ? 0 : fade(board.closed));
  return {
    option,
    figure,
    since,
    board:
      board && (shown > 0 || board.closed === undefined) ? { figure: board.figure, shown } : null,
  };
}

type Ease = (p: number) => number;

/**
 * 値の変化を順に重ねて、t のときの値を求める。変わり終わる前に次の変化が来たら、途中の値から移る。
 * since（場面の始まりか、図が替わった時刻）までの変化は移り変わりを付けない。止まっていても 1 文目の
 * 姿が見え、別の図の範囲から動いて見えることもない。
 */
function settle<T extends number[]>(
  changes: { start: number; seconds: number; value: T }[],
  t: number,
  from: T,
  since: number,
  ease: Ease,
): T {
  return changes.reduce((value, change, i) => {
    if (change.start <= since) return change.value;
    const until = Math.min(t, changes[i + 1]?.start ?? t);
    return mix(value, change.value, ease(clamp((until - change.start) / change.seconds)));
  }, from);
}
const clamp = (p: number) => Math.min(1, Math.max(0, p));

const mix = <T extends number[]>(a: T, b: T, p: number) =>
  a.map((n, i) => (p === 1 ? b[i] : n + (b[i] - n) * p)) as T;

/** CSS の cubic-bezier と同じ変わり方 */
function bezier(x1: number, y1: number, x2: number, y2: number) {
  const at = (a: number, b: number, s: number) =>
    3 * a * s * (1 - s) ** 2 + 3 * b * s ** 2 * (1 - s) + s ** 3;
  return (x: number) => {
    if (x <= 0 || x >= 1) return clamp(x);
    let [low, high] = [0, 1];
    for (let i = 0; i < 24; i++) {
      const middle = (low + high) / 2;
      if (at(x1, x2, middle) < x) low = middle;
      else high = middle;
    }
    return at(y1, y2, high);
  };
}

const move = bezier(0.22, 1, 0.36, 1);
const easeOut = bezier(0, 0, 0.58, 1);
