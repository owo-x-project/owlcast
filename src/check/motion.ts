// owldex-impl: check.motions
// owldex-impl: check.no-waiting
import { problemAt } from "../model/parse.ts";
import { SCREEN_PARTS } from "../model/script.ts";
import type { Guide, Line, Problem, Scene } from "../model/types.ts";
import { type Event, nodesIn, optionsOf, targetsOf } from "../timeline/events.ts";
import { type CompiledScene, compileScene, type State, stateAt } from "../timeline/timeline.ts";

const SAME_LINES = 3;
const NOTE_ONLY_LINES = 4;
/** 始まりの直前の姿を見るために、戻す時間 */
const JUST = 1e-6;

/** 場面 1 つの、変わらない所と、途中で切れる動き。案ごとに求める */
export function motionProblems(
  guide: Guide,
  scene: Scene,
  seconds: (line: Line) => number,
): Problem[] {
  const options = optionsOf(guide);
  const compiled = options.map((option) => compileScene(guide, scene, option, seconds));
  const problems = compiled.flatMap((c, i) => [
    ...cutMotions(c),
    ...stillLines(c, scene.lines, guide.options?.[i]?.name),
  ]);
  // 案によって変わる所と変わらない所があるのはよい。どの案でも変わらない動きだけを問題にする
  for (const [i, { motion }] of compiled[0].events.entries()) {
    if (!compiled.some((c) => changes(guide, c, c.events[i]))) {
      problems.push(problemAt(motion, `${partOf(motion)} を書いていますが、図の姿が変わりません`));
    }
  }
  return problems;
}

const partOf = (motion: object) => Object.keys(motion)[0];

/** 話している文の番号を除いた姿。同じ姿なら、同じ文字になる */
function lookAt(scene: CompiledScene, t: number): { all: string; figure: string } {
  const { line: _, notes, ...figure } = stateAt(scene, t);
  const text = JSON.stringify(figure);
  return { all: text + JSON.stringify(notes), figure: text };
}

function stillLines(scene: CompiledScene, lines: Line[], option: string | undefined): Problem[] {
  const problems: Problem[] = [];
  const times = scene.events.flatMap(({ start, seconds }) => [start, start + seconds]);
  const suffix = option ? `（案：${option}）` : "";
  let before = { all: "", figure: "" };
  let same = 0;
  let sameFigure = 0;
  for (const [i, { start }] of scene.lines.entries()) {
    const end = (scene.lines[i + 1]?.start ?? scene.seconds + JUST) - JUST;
    const looks = [start, ...times.filter((t) => t > start && t < end), end]
      .map((t) => lookAt(scene, t));
    same = looks.every(({ all }) => all === before.all) ? same + 1 : 1;
    sameFigure = looks.every(({ figure }) => figure === before.figure) ? sameFigure + 1 : 1;
    before = looks.at(-1)!;
    if (same === SAME_LINES) {
      const message = `図の姿が同じまま、${SAME_LINES} 文続けて話しています${suffix}`;
      problems.push(problemAt(lines[i], message));
    } else if (sameFigure === NOTE_ONLY_LINES && same < SAME_LINES) {
      const message =
        `メモのほかに図が変わらないまま、${NOTE_ONLY_LINES} 文続けて話しています${suffix}`;
      problems.push(problemAt(lines[i], message));
    }
  }
  return problems;
}

/** 動きが指す名前が 1 つでも図にあれば、出ている */
function appears(scene: CompiledScene, { motion }: Event, state: State): boolean {
  const [, ids, has] = targetsOf(motion);
  const shown = [state.figure, ...state.board ? [state.board.figure] : []];
  return !ids.length || ids.some((id) => shown.some((key) => has(scene.figures[key], id)));
}

/** event があるときとないときの姿を比べる */
function changes(guide: Guide, scene: CompiledScene, event: Event): boolean {
  const { motion, start, seconds } = event;
  if ("pulse" in motion) return motion.pulse.some((id) => glows(guide, stateAt(scene, start), id));
  const without = { ...scene, events: scene.events.filter((other) => other !== event) };
  return [start, start + seconds].some((t) => lookAt(scene, t).all !== lookAt(without, t).all) ||
    // 途中で切れて姿が変わらないものは、切れる方だけを問題にする
    scene.events.some((other) => cuts(scene, event, other));
}

/** マークは、出ている図のノードに付いているときだけ見える */
function glows(guide: Guide, { figure }: State, id: string): boolean {
  if (SCREEN_PARTS.includes(id)) return true;
  const shown = guide.figures[figure];
  const [base] = figure.split(".");
  return [guide.reasons, guide.risks, guide["open-items"]]
    .flatMap((items) => Object.hasOwn(items, id) ? items[id].at ?? [] : [])
    .some((at) =>
      shown.type === "diagram" && shown.nodes.some((node) => at === `${base}.${node.id}`)
    );
}

function cutMotions(scene: CompiledScene): Problem[] {
  return scene.events.flatMap((event) => {
    const by = scene.events.find((other) => cuts(scene, event, other));
    if (!by) return [];
    const round = (seconds: number) => Number(seconds.toFixed(2));
    const message =
      `${partOf(event.motion)} が途中で切れます。${round(event.seconds)} 秒の動きですが、` +
      `${round(by.start - event.start)} 秒後に ${partOf(by.motion)} が始まります`;
    return [problemAt(event.motion, message)];
  });
}

/** next が、event の終わる前に始まって、その動きを止めるか */
function cuts(scene: CompiledScene, event: Event, next: Event): boolean {
  const order = scene.events.indexOf(next) - scene.events.indexOf(event);
  if (order <= 0 || next.start >= event.start + event.seconds - JUST) return false;
  const [a, b] = [event.motion, next.motion];
  const state = stateAt(scene, next.start);
  if (!appears(scene, event, stateAt(scene, event.start)) || !appears(scene, next, state)) {
    return false;
  }
  const part = partOf(a);
  if ("clear" in b) return CLEARED.includes(part);
  if ("show" in b) {
    const replaced = state.figure !== stateAt(scene, next.start - JUST).figure;
    return replaced ? !["note", "stamp"].includes(part) : ERASED_BY_SHOW.includes(part);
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
    ("stop" in motion ? motion.stop : "start" in motion ? motion.start : [])
      .flatMap((id) => nodesIn(figure, id));
  if (share(nodes(event), nodes(next))) return true;
  const at = ({ motion }: Event) =>
    "spawn" in motion ? motion.spawn.at : "remove" in motion ? motion.remove.at : undefined;
  return at(event) !== undefined && at(event) === at(next);
}

const CLEARED = ["highlight", "stop", "start", "spawn", "remove", "count", "note", "stamp"];
const ERASED_BY_SHOW = ["focus", "spotlight", "show"];
