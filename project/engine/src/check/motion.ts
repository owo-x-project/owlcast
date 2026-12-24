// owldex-impl: check.motions
// owldex-impl: check.no-waiting
import { fileOf, problemAt } from "../model/parse.ts";
import { SCREEN_PARTS } from "../model/script.ts";
import type { Guide, Line, Option, PlacedScene, Problem, Scene } from "../model/types.ts";
import {
  choicesOf,
  type Event,
  itemsIn,
  nodesIn,
  optionsOf,
  statusOf,
  targetsOf,
} from "../timeline/events.ts";
import { type CompiledScene, compileScene, type State, stateAt } from "../timeline/timeline.ts";
import { missingNames } from "./names.ts";

const SAME_LINES = 3;
const NOTE_ONLY_LINES = 4;
/** 始まりの直前の姿を見るために、戻す時間 */
const JUST = 1e-6;

/** 変わらない所と、途中で切れる動き。場面と案ごとに求める */
export function motionProblems(
  guide: Guide,
  scenes: PlacedScene[],
  seconds: (line: Line) => number,
): Problem[] {
  const problems: Problem[] = [];
  const events = new Map<Event["motion"], boolean>();
  for (const placed of scenes) {
    const { item, scene } = placed;
    const still: Problem[][] = [];
    // 見つからない名前があれば、そちらだけを問題にする
    const missing = new Set(missingNames(guide, placed, seconds).map(({ motion }) => motion));
    for (const option of optionsOf(guide, item)) {
      const compiled = compileScene(guide, scene, option, seconds);
      problems.push(...cutMotions(guide, compiled, scene));
      still.push(stillLines(compiled, scene.lines));
      for (const event of compiled.events) {
        const { motion } = event;
        events.set(
          motion,
          events.get(motion) || missing.has(motion) || changes(guide, compiled, event),
        );
      }
    }
    problems.push(...mergeOptions(choicesOf(guide, item), still));
  }
  // 案や、名前を付けた動きを使う所によって、変わったり変わらなかったりするのはよい
  for (const [motion, changed] of events) {
    if (!changed) {
      problems.push(problemAt(motion, `${partOf(motion)} を書いていますが、図の姿が変わりません`));
    }
  }
  return problems;
}

/** 秒の数と、文字の大きさだけが違う問題は、同じ問題とみなす */
export const keyOf = (problem: Problem) =>
  JSON.stringify(problem).replace(/[\d.]+ 秒|およそ [\d.]+px/g, "");

/** 案ごとの問題を合わせる。どの案にもある問題は 1 つにし、一部の案だけの問題には、案の名前を付ける */
export function mergeOptions(choices: Option[], found: Problem[][]): Problem[] {
  const same = (a: Problem) => (b: Problem) => keyOf(a) === keyOf(b);
  return found.flatMap((problems, i) =>
    problems.flatMap((problem) => {
      if (found.every((others) => others.some(same(problem)))) return i ? [] : [problem];
      return [{ ...problem, message: `${problem.message}（案：${choices[i].name}）` }];
    }),
  );
}

const partOf = (motion: object) => Object.keys(motion)[0];

/** 話している文の番号を除いた姿。同じ姿なら、同じ文字になる */
function lookAt(scene: CompiledScene, t: number): { all: string; figure: string } {
  const { line: _, notes, ...figure } = stateAt(scene, t);
  const text = JSON.stringify(figure);
  return { all: text + JSON.stringify(notes), figure: text };
}

function stillLines(scene: CompiledScene, lines: Line[]): Problem[] {
  const problems: Problem[] = [];
  const times = scene.events.flatMap(({ start, seconds }) => [start, start + seconds]);
  let before = { all: "", figure: "" };
  let same = 0;
  let sameFigure = 0;
  for (const [i, { start }] of scene.lines.entries()) {
    const end = (scene.lines[i + 1]?.start ?? scene.seconds + JUST) - JUST;
    const looks = [start, ...times.filter((t) => t > start && t < end), end].map((t) =>
      lookAt(scene, t),
    );
    same = looks.every(({ all }) => all === before.all) ? same + 1 : 1;
    sameFigure = looks.every(({ figure }) => figure === before.figure) ? sameFigure + 1 : 1;
    before = looks.at(-1)!;
    if (same === SAME_LINES) {
      const message = `図の姿が同じまま、${SAME_LINES} 文続けて話しています`;
      problems.push(problemAt(lines[i], message));
    } else if (sameFigure === NOTE_ONLY_LINES && same < SAME_LINES) {
      const message = `メモのほかに図が変わらないまま、${NOTE_ONLY_LINES} 文続けて話しています`;
      problems.push(problemAt(lines[i], message));
    }
  }
  return problems;
}

/** 動きが指す名前が 1 つでも図にあれば、出ている */
function appears(scene: CompiledScene, { motion }: Event, state: State): boolean {
  const [, ids, has] = targetsOf(motion);
  const shown = [state.figure, ...(state.board ? [state.board.figure] : [])];
  return !ids.length || ids.some((id) => shown.some((key) => has(scene.figures[key], id)));
}

/**
 * 隠したままのノードと、それにつながる線は見えない。
 * 線や表の行はノードと同じ名前にできるので、motion（なければマーク）が指す方だけを見る
 */
function isSeen(
  { figures }: CompiledScene,
  { figure, board, hidden }: State,
  id: string,
  motion?: Event["motion"],
) {
  const item = !!motion && ("highlight" in motion || "flow" in motion);
  if (item && board && itemsIn(figures[board.figure]).includes(id)) return true;
  const shown = figures[figure];
  if (shown.type !== "diagram") return true;
  const line = item ? shown.lines?.find((line) => line.id === id) : undefined;
  const nodes = line ? [line.from, line.to] : nodesIn(shown, id);
  return nodes.length > 0 && (line ? nodes.every(isOut) : nodes.some(isOut));
  function isOut(node: string) {
    return (hidden[node] ?? 0) < 1;
  }
}

/** event があるときとないときの姿を比べる */
function changes(guide: Guide, scene: CompiledScene, event: Event): boolean {
  const { motion, start, seconds } = event;
  const end = start + seconds;
  if ("pulse" in motion) {
    return motion.pulse.some((id) =>
      [start, end].some((t) => glows(guide, scene, stateAt(scene, t), id)),
    );
  }
  const [, ids] = targetsOf(motion);
  // 先に寄っておいて、後から出すこともある
  const later = scene.events
    .filter((other) => other.start >= start)
    .map((other) => other.start + other.seconds);
  const seen =
    !ids.length ||
    [start, end, ...later].some((t) => {
      const state = stateAt(scene, t);
      return ids.some((id) => isSeen(scene, state, id, motion));
    });
  if (!seen) return false;
  const without = { ...scene, events: scene.events.filter((other) => other !== event) };
  return (
    [start, end].some((t) => lookAt(scene, t).all !== lookAt(without, t).all) ||
    // 途中で切れて姿が変わらないものは、切れる方だけを問題にする
    scene.events.some((other) => cuts(guide, scene, event, other))
  );
}

/** マークは、出ている図の、出ているノードに付いているときだけ見える。画面の部品は、中身があるときだけ出る */
function glows(guide: Guide, scene: CompiledScene, state: State, id: string): boolean {
  if (id === "options") return scene.option !== null;
  if (id === "open-items") return Object.keys(guide["open-items"]).length > 0;
  if (SCREEN_PARTS.includes(id)) return true;
  const shown = guide.figures[state.figure];
  const [base] = state.figure.split(".");
  return [guide.reasons, guide.risks, guide["open-items"]]
    .flatMap((items) => (Object.hasOwn(items, id) ? (items[id].at ?? []) : []))
    .some(
      (at) =>
        shown.type === "diagram" &&
        shown.nodes.some((node) => at === `${base}.${node.id}` && isSeen(scene, state, node.id)),
    );
}

function cutMotions(guide: Guide, scene: CompiledScene, { id, lines }: Scene): Problem[] {
  return scene.events.flatMap((event) => {
    const by = scene.events.find((other) => cuts(guide, scene, event, other));
    if (!by) return [];
    const round = (seconds: number) => Number(seconds.toFixed(2));
    // 名前を付けた動きは、使った所が分からないと直せない
    const named = fileOf(event.motion) !== fileOf(lines[0]);
    const message =
      `${partOf(event.motion)} が途中で切れます。${round(event.seconds)} 秒の動きですが、` +
      `${round(by.start - event.start)} 秒後に ${partOf(by.motion)} が始まります` +
      (named ? `（場面：${id}）` : "");
    return [problemAt(event.motion, message)];
  });
}

/** next が、event の終わる前に始まって、その動きを止めるか */
function cuts(guide: Guide, scene: CompiledScene, event: Event, next: Event): boolean {
  const order = scene.events.indexOf(next) - scene.events.indexOf(event);
  if (order <= 0 || next.start >= event.start + event.seconds - JUST) return false;
  const [a, b] = [event.motion, next.motion];
  // 図を替えるのと同時に消すと、替わった図は、始めから消し終えた姿で出る
  if ("clear" in a && next.start === event.start) return false;
  const state = stateAt(scene, next.start);
  if (!appears(scene, event, stateAt(scene, event.start)) || !appears(scene, next, state)) {
    return false;
  }
  const part = partOf(a);
  if ("clear" in b) return CLEARED.includes(part);
  if ("show" in b || "option" in b) {
    const replaced = state.figure !== stateAt(scene, next.start - JUST).figure;
    if (!replaced) return "show" in b && ERASED_BY_SHOW.includes(part);
    if ("note" in a || "stamp" in a) return false;
    if ("pulse" in a) return !a.pulse.some((id) => glows(guide, scene, state, id));
    // 案を替えても同じ名前があれば、続きから進む
    if ("option" in b && "flow" in a) return !a.flow.every((id) => isSeen(scene, state, id, a));
    if ("option" in b && "count" in a) return !isSeen(scene, state, a.count.at);
    return true;
  }
  const share = (x: string[], y: string[]) => x.some((id) => y.includes(id));
  if ("focus" in a) return "focus" in b;
  if ("spotlight" in a) return "spotlight" in b;
  if ("highlight" in a) return "highlight" in b;
  if ("flow" in a) return "flow" in b && share(a.flow, b.flow);
  if ("pulse" in a) return "pulse" in b && share(a.pulse, b.pulse);
  if ("count" in a) return "count" in b && a.count.at === b.count.at;
  const figure = scene.figures[state.figure];
  const nodes = ({ motion }: Event) =>
    (statusOf(motion) ?? []).flatMap((id) => nodesIn(figure, id));
  if (share(nodes(event), nodes(next))) return true;
  const at = ({ motion }: Event) =>
    "spawn" in motion ? motion.spawn.at : "remove" in motion ? motion.remove.at : undefined;
  return at(event) !== undefined && at(event) === at(next);
}

const CLEARED = [
  "highlight",
  "stop",
  "start",
  "finish",
  "spawn",
  "remove",
  "count",
  "note",
  "stamp",
];
const ERASED_BY_SHOW = ["focus", "spotlight", "show"];
