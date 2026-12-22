import type { Icon } from "../assets.ts";
import type { Guide, Line, Scene } from "../model/types.ts";

/** HTML に入れるデータ。ここに書いた項目のほかは入れない。 */
export type Page = {
  /** 名前がぶつからないよう、解説ごとに分ける */
  guides: PageGuide[];
  /** 続けて流す場面。guide は guides の番号 */
  scenes: { guide: number; id: string; figure: Scene["figure"]; lines: PageLine[] }[];
  icons: Record<string, Icon>;
};

export type PageGuide = Pick<Guide, "figures" | "motions" | "images" | "options"> & {
  marks: Mark[];
};

/** 図のノードに付ける印。at は「<図>.<ノード>」 */
export type Mark = { id: string; kind: "reason" | "risk" | "open-item"; at: string[] };

/** clip は、ページの中の audio の番号（声がなければ -1）。seconds はその長さ */
export type PageLine = Pick<Line, "speaker" | "text" | "motion"> & {
  clip: number;
  seconds: number;
};
