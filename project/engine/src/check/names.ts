// owldex-impl: check.data
import { problemAt } from "../model/parse.ts";
import type { Guide, Line, PlacedScene, Problem } from "../model/types.ts";
import { optionsOf, type Part, placedScenes, targetsOf } from "../timeline/events.ts";
import { compileScene, layers } from "../timeline/timeline.ts";
import { estimateSeconds, PACES } from "./estimate.ts";

type Seconds = (line: Line) => number;
/** name は、見つからない名前と、その呼び方 */
type Missing = { motion: Part; name: string };

/** 動きが指す名前のうち、その時に出ている図の、どの案にもないもの */
export function missingNames(
  guide: Guide,
  { item, scene }: PlacedScene,
  seconds: Seconds,
): Missing[] {
  const figures = [scene.figure];
  return compileScene(guide, scene, null, seconds).events.flatMap(({ motion }) => {
    if ("show" in motion) figures.push(motion.show);
    const [what, ids, has] = targetsOf(motion);
    if (!ids.length) return [];
    const shown = optionsOf(guide, item).flatMap((option) =>
      layers(guide.figures, figures, option),
    );
    return ids
      .filter((id) => !shown.some((key) => has(guide.figures[key], id)))
      .map((id) => ({ motion, name: `今の図に${what}が見つかりません：${id}` }));
  });
}

/** 長さごとに見つからない名前を、どの長さでも見つからないものと、長さによるものに分ける */
function compare(guide: Guide, scene: PlacedScene, lengths: Seconds[]) {
  const found = lengths.map(
    (seconds) =>
      new Map(
        missingNames(guide, scene, seconds).map(({ motion, name }) => {
          const problem = problemAt(motion, name);
          return [JSON.stringify(problem), problem];
        }),
      ),
  );
  const all = [...new Map(found.flatMap((names) => [...names]))];
  const isAlways = ([key]: [string, Problem]) => found.every((names) => names.has(key));
  return { always: all.filter(isAlways), some: all.filter((entry) => !isAlways(entry)) };
}

/** 声の長さが決まる前に、書き間違いだと分かる名前。どの長さで話しても見つからない */
export function wrongNames(guide: Guide): Problem[] {
  const lengths = PACES.map((pace) => (line: Line) => estimateSeconds(guide, line) * pace);
  const scenes = placedScenes(guide);
  return [...new Map(scenes.flatMap((scene) => compare(guide, scene, lengths).always)).values()];
}

/** wrongNames のほかに、lengths のどれかで話すと見つからない名前 */
export function lateNames(guide: Guide, scenes: PlacedScene[], lengths: Seconds[]): Problem[] {
  const wrong = new Set(wrongNames(guide).map((problem) => JSON.stringify(problem)));
  return scenes.flatMap((scene) => {
    const { always, some } = compare(guide, scene, lengths);
    return [
      ...always.filter(([key]) => !wrong.has(key)).map(([, problem]) => problem),
      ...some
        .filter(([key]) => !wrong.has(key))
        .map(([, p]) => ({ ...p, message: `声の長さによっては、${p.message}` })),
    ];
  });
}
