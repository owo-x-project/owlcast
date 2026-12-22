// owldex-impl: viewer.current-spot
// owldex-impl: voice.natural-pause
// 再生と検査が共有する。DOM と Deno の API を使わない。
import type { Figure, Guide, Line, Motion } from "../model/types.ts";
import { around, type Box, linePoints, type Point } from "./geometry.ts";

const LINE_GAP = 0.32;
export const SCENE_GAP = 0.5;

const MOVE_SECONDS = 0.7;
const FADE_SECONDS = 0.24;
const FLOW_SECONDS = 1.3; // 線 1 本あたり
const MAX_NOTES = 4;

export type CompiledScene = {
  figure: Figure;
  lines: { start: number; seconds: number }[];
  motions: { start: number; motion: Motion }[];
  /** 最後の文と動きが終わるまでの長さ。次の場面との間は含まない */
  seconds: number;
};

export type State = {
  /** 話している文の番号。文と文の間は、前の文のまま */
  line: number;
  /** 映す範囲（図の座標） */
  view: Box;
  /** 図を暗くする濃さ。0 から 1 */
  veil: number;
  /** 明るくするノードの名前と、明るさ。0 より大きく 1 まで */
  lit: Record<string, number>;
  /** 線の上を流れる印の位置 */
  tokens: Point[];
  /** shown は現れ具合。0 から 1 */
  notes: { title: string; text?: string; shown: number }[];
};

function duration(motion: Motion): number {
  if ("flow" in motion) return motion.flow.length * FLOW_SECONDS;
  return "focus" in motion ? MOVE_SECONDS : FADE_SECONDS;
}

export function compileScene<L extends Line>(
  guide: Pick<Guide, "figures">,
  scene: { figure: string; lines: L[] },
  _option: string | null,
  seconds: (line: L) => number,
): CompiledScene {
  const lines: CompiledScene["lines"] = [];
  const motions: CompiledScene["motions"] = [];
  let start = 0;
  let end = 0;
  for (const line of scene.lines) {
    const length = seconds(line);
    lines.push({ start, seconds: length });
    motions.push(...line.motion.map((motion) => ({ start, motion })));
    end = Math.max(end, start + length, ...line.motion.map((m) => start + duration(m)));
    start += length + LINE_GAP;
  }
  return { figure: guide.figures[scene.figure], lines, motions, seconds: end };
}

export function stateAt(scene: CompiledScene, t: number): State {
  const { figure } = scene;
  const past = scene.motions.filter(({ start }) => start <= t);
  const spotlights = past.flatMap(({ start, motion }) =>
    "spotlight" in motion ? [{ start, nodes: motion.spotlight }] : []
  );
  const fade = (on: (nodes: string[]) => boolean) =>
    settle(spotlights.map(({ start, nodes }) => ({ start, value: [on(nodes) ? 1 : 0] })), t, {
      from: [0],
      seconds: FADE_SECONDS,
      ease: easeOut,
    })[0];
  const lit = [...new Set(spotlights.flatMap(({ nodes }) => nodes))]
    .map((id) => [id, fade((nodes) => nodes.includes(id))] as const)
    .filter(([, amount]) => amount > 0);

  return {
    line: Math.max(0, scene.lines.findLastIndex(({ start }) => start <= t)),
    view: settle(
      past.flatMap(({ start, motion }) =>
        "focus" in motion ? [{ start, value: around(figure, motion.focus) }] : []
      ),
      t,
      { from: around(figure, []), seconds: MOVE_SECONDS, ease: move },
    ),
    veil: fade((nodes) => nodes.length > 0),
    lit: Object.fromEntries(lit),
    tokens: past.flatMap(({ start, motion }) => {
      if (!("flow" in motion)) return [];
      const passed = (t - start) / FLOW_SECONDS;
      if (passed >= motion.flow.length) return [];
      const [a, b] = linePoints(figure, motion.flow[Math.floor(passed)]);
      return [mix(a, b, passed % 1)];
    }),
    notes: past.flatMap(({ start, motion }) =>
      "note" in motion
        ? [{ ...motion.note, shown: start === 0 ? 1 : easeOut(clamp((t - start) / FADE_SECONDS)) }]
        : []
    ).slice(-MAX_NOTES),
  };
}

/**
 * 値の変化を順に重ねて、t のときの値を求める。変わり終わる前に次の変化が来たら、途中の値から移る。
 * 場面の始まりの変化は移り変わりを付けず、止まっていても 1 文目の姿が見えるようにする。
 */
function settle<T extends number[]>(
  changes: { start: number; value: T }[],
  t: number,
  { from, seconds, ease }: { from: T; seconds: number; ease: (p: number) => number },
): T {
  return changes.reduce((value, change, i) => {
    if (change.start === 0) return change.value;
    const until = Math.min(t, changes[i + 1]?.start ?? t);
    return mix(value, change.value, ease(clamp((until - change.start) / seconds)));
  }, from);
}

const clamp = (p: number) => Math.min(1, Math.max(0, p));

const mix = <T extends number[]>(a: T, b: T, p: number) =>
  a.map((n, i) => p === 1 ? b[i] : n + (b[i] - n) * p) as T;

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

const move = bezier(.22, 1, .36, 1);
const easeOut = bezier(0, 0, .58, 1);
