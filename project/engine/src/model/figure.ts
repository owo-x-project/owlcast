// owldex-impl: guide.free-layout
import { isMap, isScalar, isSeq, type Node } from "yaml";
import {
  above,
  distinct,
  filled,
  flag,
  list,
  name,
  number,
  numberWhere,
  object,
  oneOf,
  type Parse,
  problemAt,
  type Source,
  text,
} from "./parse.ts";
import type { Chart, Diagram, Figure, Table } from "./types.ts";

type Known = {
  icons: string[];
  /** 読めていなければ undefined */
  options: string[] | undefined;
  /** 受け継ぐ図。読めなければ undefined */
  base: (node: Node | null, source: Source) => Diagram | undefined;
};

const MAX_SERIES = 3;
/** 赤は、止まった姿に使う */
const FRAME_COLORS = ["black", "gray", "teal", "purple", "blue", "green", "orange"];

export const figure =
  (known: Known): Parse<Figure> =>
  (node, source) => {
    const type = isMap(node) ? node.get("type") : undefined;
    if (type === "table") return table(known.options)(node, source);
    if (type === "chart") return chart(node, source);
    return diagram(known)(node, source);
  };

const values = <T>(node: Node | null, key: string, id = "id"): T[] => {
  const items = isMap(node) ? node.get(key) : undefined;
  return isSeq(items)
    ? items.items.flatMap((item) => (isMap(item) ? [item.get(id) as T] : []))
    : [];
};

const label = object({ id: name, label: text });
const point = list(number, 2);

const diagram =
  ({ icons, base: findBase }: Known): Parse<Diagram> =>
  (node, source) => {
    const inherits = isMap(node) && node.has("extends");
    const base = inherits ? findBase(node.get("extends", true) as Node, source) : undefined;
    // 受け継ぐ図が読めなければ、名前は確かめない
    const known = (...keys: ("nodes" | "frames" | "lanes")[]) =>
      inherits && !base
        ? undefined
        : keys.flatMap((key) => [
            ...(base?.[key] ?? []).map(({ id }) => id),
            ...values<string>(node, key),
          ]);
    const end = oneOf("ノード", known("nodes"));
    const required = {
      size: list(above, 2),
      nodes: distinct(
        list(
          object(
            { id: name, at: point, label: text },
            {
              icon: oneOf("アイコン", icons),
              note: text,
              in: oneOf("枠か帯", known("frames", "lanes")),
              hidden: flag,
            },
          ),
        ),
      ),
    };
    const read = object(
      { type: oneOf("図の種類", ["diagram"]), ...(inherits ? {} : required) },
      {
        ...required,
        // 見つかるかは、上で受け継ぐ図を探すときに確かめる
        extends: (node) => (isScalar(node) ? `${node.value}` : ""),
        "node-width": above,
        "node-shape": oneOf("ノードの形", ["card", "icon"]),
        lanes: distinct(list(label)),
        frames: distinct(
          list(
            object(
              { id: name, box: list(number, 4), label: text },
              {
                in: oneOf("枠", known("frames")),
                color: oneOf("枠の色", FRAME_COLORS),
                dashed: flag,
                icon: oneOf("アイコン", icons),
              },
            ),
          ),
        ),
        lines: distinct(
          list(
            object(
              { id: name, from: end, to: end },
              {
                via: filled(list(point)),
                label: text,
                dashed: flag,
              },
            ),
          ),
        ),
      },
    )(node, source);
    // 受け継ぐ図が読めなければ、ノードや大きさが足りないので、この図も使えない
    if (!read || (inherits && !base)) return;

    const merged = {
      ...base,
      ...read,
      ...Object.fromEntries(
        (["lanes", "frames", "nodes", "lines"] as const).map((key) => [
          key,
          merge<{ id: string }>(base?.[key], read[key]),
        ]),
      ),
    } as Diagram;
    source.place(merged, node!);
    source.problems.push(...conflicts(merged));
    return merged;
  };

/** 位置を引けるよう、受け継いだものも写さずに並べる */
const merge = <T extends { id: string }>(base: T[] = [], own: T[] = []): T[] => [
  ...base.map((item) => own.find(({ id }) => id === item.id) ?? item),
  ...own.filter(({ id }) => !base.some((item) => item.id === id)),
];

function conflicts({ nodes, frames = [], lanes = [], lines = [] }: Diagram) {
  const holders = [...frames, ...lanes].map(({ id }) => id);
  const looped = frames.filter((frame) => {
    const passed = new Set<string>();
    let outer = frame.in;
    while (outer && outer !== frame.id && !passed.has(outer)) {
      passed.add(outer);
      outer = frames.find(({ id }) => id === outer)?.in;
    }
    return outer === frame.id;
  });
  return [
    ...frames
      .filter(({ color, dashed, icon }) => !color && (dashed || icon))
      .map((frame) =>
        problemAt(frame, `dashed と icon は、color のある枠にだけ書けます：${frame.id}`),
      ),
    ...looped.map((frame) => problemAt(frame, `枠の in が輪になっています：${frame.id}`)),
    // stop と start は、ノードも枠も名前で指す
    ...nodes
      .filter(({ id }) => holders.includes(id))
      .map((node) => problemAt(node, `枠か帯と同じ名前は付けられません：${node.id}`)),
    ...lines
      .filter(({ from, to, via }) => from === to && !via)
      .map((line) => problemAt(line, "from と to が同じ線には、通る点（via）を書いてください")),
  ];
}

/** 並びの数が、ほかの並び（列や系列）の数と合うこと */
const each =
  <T>(item: Parse<T>, count: number, what: string): Parse<T[]> =>
  (node, source) =>
    isSeq(node) && node.items.length !== count
      ? source.problem(node, `${what}の数に合わせて、${count} つ並べてください`)
      : list(item)(node, source);

const table =
  (options: string[] | undefined): Parse<Table> =>
  (node, source) => {
    const columns = values(node, "columns").length;
    return object({
      type: oneOf("図の種類", ["table"]),
      title: text,
      columns: filled(
        distinct(
          list(
            object(
              { id: name, label: text },
              {
                option: oneOf("案", options),
              },
            ),
          ),
        ),
      ),
      rows: filled(
        distinct(list(object({ id: name, label: text, cells: each(text, columns, "列") }))),
      ),
    })(node, source) as Table | undefined;
  };

const chart: Parse<Chart> = (node, source) => {
  const form = isMap(node) ? node.get("form") : undefined;
  const series = values(node, "series").length;
  // 棒は 0 から始めるので、負の値を描けない
  const value = form === "line" ? number : numberWhere("0 以上", (n) => n >= 0);
  const items = {
    form: oneOf("グラフの形", ["bar", "stacked", "line"]),
    type: oneOf("図の種類", ["chart"]),
    title: text,
    unit: text,
    items: filled(
      distinct(
        list(object({ id: name, label: text, values: each(value, Math.max(1, series), "系列") })),
      ),
    ),
  };
  const names: Parse<Chart["series"]> = (node, source) =>
    form === "bar"
      ? source.problem(
          node,
          "棒グラフ（bar）に series は書けません。積み上げるなら stacked にします",
        )
      : isSeq(node) && node.items.length > MAX_SERIES
        ? source.problem(node, `系列は ${MAX_SERIES} つまでです。残りは「ほか」にまとめてください`)
        : filled(distinct(list(label)))(node, source);
  return (
    form === "stacked" ? object({ ...items, series: names }) : object(items, { series: names })
  )(node, source) as Chart | undefined;
};
