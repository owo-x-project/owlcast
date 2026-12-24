import type { Icon } from "../assets.ts";
import type { Evidence, Guide, Item, Line, OpenItem, Scene } from "../model/types.ts";

/** HTML に入れるデータ。ここに書いた項目のほかは入れない。 */
export type Page = {
  /** 名前がぶつからないよう、解説ごとに分ける */
  guides: PageGuide[];
  icons: Record<string, Icon>;
  /** 項目の名前から、図の版を引く。壁打ちのページにだけある */
  live?: Record<string, string>;
};

/** 解説のデータから、ページに出さないものを除き、文に声の番号と長さを足したもの */
export type PageGuide = Pick<
  Guide,
  | "title"
  | "goal"
  | "as-of"
  | "premises"
  | "options"
  | "main"
  | "deep-dives"
  | "figures"
  | "motions"
  | "images"
  | "reasons"
  | "risks"
  | "faq"
  | "glossary"
> & {
  /** 目次にある項目だけ */
  items: Record<string, Omit<Item, "scenes"> & { scenes: PageScene[] }>;
  evidence: Record<string, Omit<Evidence, "source" | "supports">>;
  "open-items": Record<string, Omit<OpenItem, "source">>;
  marks: Mark[];
};

/** 図のノードに付ける印。at は「<図>.<ノード>」 */
export type Mark = { id: string; kind: "reason" | "risk" | "open-item"; at: string[] };

export type PageScene = Omit<Scene, "lines"> & { lines: PageLine[] };

/** clip は、ページの中の audio の番号（声がなければ -1）。seconds はその長さ */
export type PageLine = Line & { clip: number; seconds: number };
