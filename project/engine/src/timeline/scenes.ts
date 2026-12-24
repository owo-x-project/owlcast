// owldex-impl: viewer.open-items
import type { Guide, Item, Line, OpenItem, Scene } from "../model/types.ts";
import { listedItems, optionsOf } from "./events.ts";
import { compileScene, layers } from "./timeline.ts";

/** seconds は、文の長さ */
type TimedScene = Omit<Scene, "lines"> & { lines: (Line & { seconds: number })[] };
type Places = Pick<Guide, "main" | "deep-dives" | "options" | "figures" | "motions"> & {
  items: Record<string, Pick<Item, "options"> & { scenes: TimedScene[] }>;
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
    guide.items[item].scenes.map((scene) => ({ name: `${item}/${scene.id}`, item, scene })),
  );
  const { node, openItem } = target;
  const talking =
    openItem !== undefined &&
    scenes.find(({ scene }) => scene.lines.some((line) => line["open-items"]?.includes(openItem)));
  if (talking) return talking.name;
  const nodes =
    node !== undefined
      ? [node]
      : openItem !== undefined
        ? (guide["open-items"][openItem].at ?? [])
        : [];
  return (
    scenes.find(({ item, scene }) => {
      const seen = nodesSeen(guide, guide.items[item], scene);
      return nodes.some((node) => seen.has(node));
    })?.name ?? null
  );
}

/** 場面が、どれかの案で寄るか明るくする、すべてのノード */
function nodesSeen(guide: Places, item: Pick<Item, "options">, scene: TimedScene): Set<string> {
  // 前の文の動きが、次の文に食い込むことがあるので、時刻の順に見る
  const { events } = compileScene(guide, scene, null, ({ seconds }) => seconds);
  return new Set(
    optionsOf(guide, item).flatMap((option) => {
      const names = [scene.figure];
      return events.flatMap(({ motion }) => {
        if ("show" in motion) names.push(motion.show);
        const ids =
          "focus" in motion ? motion.focus : "spotlight" in motion ? motion.spotlight : [];
        const [figure] = layers(guide.figures, names, option)[0].split(".");
        return ids.map((id) => `${figure}.${id}`);
      });
    }),
  );
}
