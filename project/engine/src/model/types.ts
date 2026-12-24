export type Problem = {
  file: string;
  line: number;
  message: string;
  /** 直し方 */
  fix?: string;
};

export type Speaker = "metan" | "zundamon";

type Timed<T> = T & {
  /** 等倍での長さ（秒）。なければ部品ごとの既定の長さ */
  seconds?: number;
};

export type Motion =
  | Timed<{ focus: string[] }>
  | Timed<{ spotlight: string[] }>
  | Timed<{ highlight: string[] }>
  | Timed<{ flow: string[]; reverse?: boolean; token?: string }>
  | Timed<{ stop: string[] }>
  | Timed<{ start: string[] }>
  | Timed<{ finish: string[] }>
  | Timed<{ spawn: { at: string; count: number; icon?: string } }>
  | Timed<{ remove: { at: string; count?: number } }>
  | Timed<{ count: { at: string; to: number; unit?: string } }>
  | Timed<{ note: { title: string; text?: string } }>
  | Timed<{ stamp: string }>
  | Timed<{ pulse: string[] }>
  | { option: string }
  | { show: string }
  | { clear: true }
  | { wait: number }
  | { run: string }
  | { sequence: Motion[] }
  | { together: Motion[] };

export type Line = {
  speaker: Speaker;
  text: string;
  motion: Motion[];
  /** phrase は、文の中の語句 */
  terms?: { phrase: string; term: string }[];
  faq?: string;
  basis?: string;
  "open-items"?: string[];
};

export type Scene = { id: string; figure: string; lines: Line[]; evidence?: string[] };

/** 見比べる案。name は、画面に出す名前 */
export type Option = { id: string; name: string };

export type Item = {
  title: string;
  /** あれば、この項目では、解説の案の代わりに使う */
  options?: Option[];
  scenes: Scene[];
};

/** 場面と、それを持つ項目 */
export type PlacedScene = { item: Item; scene: Scene };

export type DiagramNode = {
  id: string;
  at: number[];
  label: string;
  /** なければ、文字だけの箱 */
  icon?: string;
  note?: string;
  in?: string;
  hidden?: boolean;
};

export type DiagramLine = {
  id: string;
  from: string;
  to: string;
  via?: number[][];
  label?: string;
  dashed?: boolean;
};

export type Diagram = {
  type: "diagram";
  /** 受け継いだ図の、ファイルの名前 */
  extends?: string;
  size: number[];
  "node-width"?: number;
  "node-shape"?: string;
  lanes?: { id: string; label: string }[];
  frames?: {
    id: string;
    box: number[];
    label: string;
    in?: string;
    color?: string;
    dashed?: boolean;
    icon?: string;
  }[];
  nodes: DiagramNode[];
  lines?: DiagramLine[];
};

export type Table = {
  type: "table";
  title: string;
  /** option は、その列が表す案 */
  columns: { id: string; label: string; option?: string }[];
  rows: { id: string; label: string; cells: string[] }[];
};

export type Chart = {
  type: "chart";
  title: string;
  form: "bar" | "stacked" | "line";
  unit: string;
  series?: { id: string; label: string }[];
  items: { id: string; label: string; values: number[] }[];
};

export type Figure = Diagram | Table | Chart;

export type Evidence = {
  title: string;
  source: string;
  supports: string;
  checked: string;
  url?: string;
  place?: string;
  commit?: string;
  file?: string;
  lines?: string;
};

export type Reason = {
  title: string;
  criteria: string;
  rejected?: { name: string; why: string }[];
  evidence?: string[];
  at: string[];
};

export type Risk = { title: string; text: string; evidence?: string[]; at: string[] };

export type Faq = { question: string; answer: string; evidence?: string[] };

export type OpenItem = {
  title: string;
  when: string;
  candidates?: string[];
  affects?: string;
  "decide-by"?: string;
  at?: string[];
  source?: string;
};

export type Guide = {
  title: string;
  kind: string;
  audience: string;
  goal: string;
  withhold?: string;
  "as-of": string;
  premises?: string[];
  options?: Option[];
  main: string[];
  "deep-dives"?: { group: string; items: string[] }[];
  /** 項目の名前から、台本 */
  items: Record<string, Item>;
  /** ファイルの名前（<図> か <図>.<案>）から、図 */
  figures: Record<string, Figure>;
  motions: Record<string, Motion[]>;
  evidence: Record<string, Evidence>;
  reasons: Record<string, Reason>;
  risks: Record<string, Risk>;
  faq: Record<string, Faq>;
  "open-items": Record<string, OpenItem>;
  glossary: Record<string, string>;
  /** 字幕の書き方から、読み上げの読み方 */
  readings: Record<string, string>;
  /** 図で使う、共有のアイコンの画像。名前から、data URI */
  images: Record<string, string>;
};
