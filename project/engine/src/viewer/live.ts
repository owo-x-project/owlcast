// owldex-impl: discussion.no-interruption
// owldex-impl: discussion.keep-place
// owldex-impl: discussion.stop
// 壁打ちのページを読み込み直すときに、どこを、どう出すかを決める。DOM を使わない。

/** 読み込み直す間だけ、Saved を置く sessionStorage の名前 */
export const SAVED = "owlcast";

/** 図は、項目の名前で表す */
export type Saved = {
  item: string;
  scene: string;
  time: number;
  /** 場面の終わりまで再生して止まっているか */
  ended: boolean;
  /** 台詞が替えた案を見せているか */
  switched: boolean;
  own: { zoom: number; x: number; y: number };
  all: boolean;
  rate: number;
  options: Record<string, string>;
  seen: string[];
  cards: string[];
  /** 開いたことのある図と、そのときの版。今出している図も入れる */
  opened: Record<string, string>;
};

/** 目次でいちばん前の、まだ開いていないか、版の変わった図 */
export function nextFigure(
  items: Record<string, string>,
  order: string[],
  opened: Saved["opened"],
): string | null {
  return order.find((item) => opened[item] !== items[item]) ?? null;
}

/** 開いたページで、どこを、どう出すか。kept は、時刻、位置、大きさも当て直す */
export function resume(
  items: Record<string, string>,
  order: string[],
  saved: Saved | null,
): { item: string; at: "kept" | "start"; play: boolean; opened: Saved["opened"]; seen: string[] } {
  const last = order[order.length - 1];
  if (!saved) return { item: last, at: "start", play: false, opened: { ...items }, seen: [] };

  // 差し替えた図と、目次からなくなった図は、開いたことも見終わったこともないものに戻す
  const same = order.filter((item) => saved.opened[item] === items[item]);
  const show = (item: string, at: "kept" | "start", play: boolean) => ({
    item,
    at,
    play,
    opened: Object.fromEntries([...same, item].map((id) => [id, items[id]])),
    seen: saved.seen.filter((id) => same.includes(id)),
  });
  // 待つページは見ていた図を持たないので、目次にあるかより先に調べる
  const next = saved.ended && nextFigure(items, order, saved.opened);
  if (next) return show(next, "start", true);
  if (!order.includes(saved.item)) return show(last, "start", false);
  return show(saved.item, same.includes(saved.item) ? "kept" : "start", false);
}

/** dragging は、図をつかんで動かしている間か。読み込み直すと、つかんでいるものを失う */
type Now = { playing: boolean; card: boolean; hidden: boolean; dragging: boolean };

export function mayReload(now: Now): boolean {
  return !now.playing && !now.card && !now.hidden && !now.dragging;
}

/** 版を聞いた後にすること。play は、頭から再生する図。next は nextFigure の答え */
export function afterAsking(
  now: Now,
  changed: boolean,
  ended: boolean,
  next: string | null,
): { reload: boolean; play: string | null } {
  const may = mayReload(now);
  return { reload: may && changed, play: may && !changed && ended ? next : null };
}

/** サーバーの版が、開いているページの版 from と違うか。答えがないか、page.html が消えていれば、違わないとみなす */
export async function versionChanged(
  from: string,
  ask = () => fetch("/version"),
): Promise<boolean> {
  try {
    const reply = await ask();
    const version = reply.ok && (await reply.text());
    return !!version && version !== from;
  } catch {
    return false;
  }
}

/** 置いたものを読む。読めないか、形が違えば、置いたものがないとして扱う */
export function readSaved(text: string | null): Saved | null {
  try {
    const saved = JSON.parse(text ?? "null");
    const { item, scene, time, ended, switched, own, all, rate, options, seen, cards, opened } =
      saved;
    const right =
      every("string", [item, scene]) &&
      every("number", [time, rate, own.zoom, own.x, own.y]) &&
      every("boolean", [ended, switched, all]) &&
      [seen, cards].every((list) => Array.isArray(list) && every("string", list)) &&
      [options, opened].every(
        (names) =>
          typeof names === "object" &&
          !Array.isArray(names) &&
          every("string", Object.values(names)),
      );
    return right ? saved : null;
  } catch {
    return null;
  }
}

const every = (type: string, values: unknown[]) => values.every((value) => typeof value === type);
