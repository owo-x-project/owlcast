export type Problem = { file: string; line: number; message: string };

export type Speaker = "metan" | "zundamon";

export type Motion =
  | { focus: string[] }
  | { spotlight: string[] }
  | { flow: string[] }
  | { note: { title: string; text?: string } };

export type Line = { speaker: Speaker; text: string; motion: Motion[] };

export type Scene = { id: string; figure: string; lines: Line[] };

export type Item = { title: string; scenes: Scene[] };

export type Figure = {
  size: number[];
  "node-width"?: number;
  frames?: { id: string; box: number[]; label: string; in?: string }[];
  nodes: { id: string; at: number[]; icon: string; label: string; note?: string; in?: string }[];
  lines?: { id: string; from: string; to: string }[];
};

export type Guide = {
  title: string;
  kind: string;
  audience: string;
  goal: string;
  withhold?: string;
  "as-of": string;
  premises?: string[];
  options?: { id: string; name: string }[];
  main: string[];
  "deep-dives"?: { group: string; items: string[] }[];
  /** 項目の名前から、台本 */
  items: Record<string, Item>;
  figures: Record<string, Figure>;
  /** 字幕の書き方から、読み上げの読み方 */
  readings: Record<string, string>;
};
