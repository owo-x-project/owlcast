import type { Icon } from "../assets.ts";
import type { Guide, Line, Scene } from "../model/types.ts";

/** HTML に入れるデータ。ここに書いた項目のほかは入れない。 */
export type Page = {
  figures: Guide["figures"];
  /** 続けて流す場面 */
  scenes: (Omit<Scene, "lines"> & { lines: PageLine[] })[];
  icons: Record<string, Icon>;
};

/** clip は、ページの中の audio の番号。seconds はその長さ */
export type PageLine = Line & { clip: number; seconds: number };
