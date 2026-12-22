// owldex-impl: viewer.reduced-motion
import type { Event } from "./events.ts";
import { along, linePoints } from "./geometry.ts";
import { type CompiledScene, type State, stateAt } from "./timeline.ts";

/** ページに描く姿 */
export type Look = State & {
  /** 図を映す範囲を決める動きの、始まった数と、最後の 1 つの進み具合（0 から 1） */
  moved: { count: number; passed: number };
};

const moves = ({ motion }: Event) => "focus" in motion || "show" in motion;
const AT_ONCE = 1e-9;

/** 時刻 t の姿。reduced なら、動きを減らす設定の人に向けた姿にする。時刻と長さは変えない */
export function lookAt(scene: CompiledScene, t: number, reduced: boolean): Look {
  // 長さを 0 にすると進み具合が 0/0 になるので、始まりの直前に、ごく短い時間で終わらせる
  const events = !reduced
    ? scene.events
    : scene.events.map((event) =>
      moves(event) || "count" in event.motion
        ? { ...event, start: event.start - AT_ONCE, seconds: AT_ONCE }
        : event
    );
  const past = events.filter((event) => moves(event) && event.start <= t);
  const last = past.at(-1);
  const passed = last ? Math.min(1, (t - last.start) / last.seconds) : 1;
  const state = stateAt({ ...scene, events }, t);
  return {
    ...state,
    ...reduced && calm(scene, state, t),
    moved: { count: past.length, passed: passed > 1 - 1e-6 ? 1 : passed },
  };
}

/** 流れる印は、通る線の強調にする。光らせる輪は、出したままにする */
function calm(scene: CompiledScene, state: State, t: number): Partial<State> {
  const figure = scene.figures[state.figure];
  const highlights = { ...state.highlights };
  const tokens: State["tokens"] = [];
  for (const { start, seconds, motion } of scene.events) {
    if (figure.type !== "diagram" || !("flow" in motion)) continue;
    if (t < start || t >= start + seconds) continue;
    const { flow, reverse, token } = motion;
    const route = flow.filter((id) => figure.lines?.some((line) => line.id === id));
    for (const id of route) highlights[id] = 1;
    const end = reverse ? route[0] : route.at(-1);
    if (token === "key" && end) {
      tokens.push({ at: along(linePoints(figure, end), reverse ? 0 : 1), key: true });
    }
  }
  const pulses = Object.fromEntries(Object.keys(state.pulses).map((id) => [id, 1]));
  return { highlights, tokens, pulses };
}
