// owldex-impl: viewer.open-items
import type { Guide, OpenItem, Scene } from "../model/types.ts";
import { expand, figureKey, isBoard, listedItems, optionsOf } from "./events.ts";

type Places = Pick<Guide, "main" | "deep-dives" | "options" | "figures" | "motions"> & {
  items: Record<string, { scenes: Scene[] }>;
  "open-items": Record<string, Pick<OpenItem, "at">>;
};

/**
 * node（「<図>.<ノード>」）に寄るか明るくする、または openItem を話す、最初の場面（「<項目>/<場面>」）。
 * 話す場面のない未決事項は、図の場所のノードで探す
 */
export function firstSceneFor(
  guide: Places,
  target: { node?: string; openItem?: string },
): string | null {
  // 目次の順は、本編が先
  const scenes = listedItems(guide).flatMap((item) =>
    guide.items[item].scenes.map((scene) => ({ name: `${item}/${scene.id}`, scene }))
  );
  const { node, openItem } = target;
  const talking = openItem !== undefined &&
    scenes.find(({ scene }) => scene.lines.some((line) => line["open-items"]?.includes(openItem)));
  if (talking) return talking.name;
  const nodes = node !== undefined
    ? [node]
    : openItem !== undefined
    ? guide["open-items"][openItem].at ?? []
    : [];
  return scenes.find(({ scene }) => {
    const seen = nodesSeen(guide, scene);
    return nodes.some((node) => seen.has(node));
  })?.name ?? null;
}

/** 場面が寄るか明るくする、すべてのノード */
function nodesSeen(guide: Places, scene: Scene): Set<string> {
  const { figures, motions } = guide;
  const board = (name: string) =>
    optionsOf(guide).some((option) => isBoard(figures[figureKey(figures, name, option)]));
  let figure = scene.figure;
  const seen = new Set<string>();
  for (const { motion } of scene.lines.flatMap((line) => expand(line.motion, motions, 0).events)) {
    // 比較表とグラフは、図の上に重なるだけで、図は替わらない
    if ("show" in motion && (board(figure) || !board(motion.show))) figure = motion.show;
    const ids = "focus" in motion ? motion.focus : "spotlight" in motion ? motion.spotlight : [];
    for (const id of ids) seen.add(`${figure}.${id}`);
  }
  return seen;
}
