// owldex-impl: guide.text-data
// owldex-impl: guide.policy
// owldex-impl: guide.free-layout
// owldex-impl: guide.as-of
// owldex-impl: check.all-problems
import { existsSync } from "node:fs";
import { assets } from "../assets.ts";
import { isMap, isSeq, type Node, type YAMLMap } from "yaml";
import {
  distinct,
  entries,
  filled,
  list,
  NAME,
  name,
  NAME_RULE,
  number,
  object,
  oneOf,
  oneOrMore,
  type Parse,
  record,
  Source,
  speech,
  text,
} from "./parse.ts";
import type { Figure, Guide, Line, Motion, Problem, Scene, Speaker } from "./types.ts";

const guideFile = (item: Parse<string>) =>
  object({
    title: text,
    kind: oneOf("解説の種類", ["onboarding", "planning", "introduction"]),
    audience: text,
    goal: text,
    "as-of": text,
    main: filled(distinct(list(item))),
  }, {
    withhold: text,
    premises: list(text),
    options: distinct(list(object({ id: name, name: text }))),
    "deep-dives": list(object({ group: text, items: list(item) })),
  });

/** 枠とノードの名前を先に集め、in、from、to がそれを指しているかを確かめる */
const figure: Parse<Figure> = (node, source) => {
  const frame = oneOf("枠", ids(node, "frames"));
  const end = oneOf("ノード", ids(node, "nodes"));
  rejectLoops(node, source);
  return object({
    type: oneOf("図の種類", ["diagram"]),
    size: list(number, 2),
    nodes: distinct(list(object({
      id: name,
      at: list(number, 2),
      icon: oneOf("アイコン", Object.keys(assets.icons)),
      label: text,
    }, { note: text, in: frame }))),
  }, {
    "node-width": number,
    frames: distinct(
      list(object({ id: name, box: list(number, 4), label: text }, { in: frame })),
    ),
    lines: distinct(list(object({ id: name, from: end, to: end }))),
  })(node, source);
};

function maps(node: Node | null, key: string): YAMLMap[] {
  const items = isMap(node) ? node.get(key) : undefined;
  return isSeq(items) ? items.items.filter((item) => isMap(item)) : [];
}

const ids = (node: Node | null, key: string) => maps(node, key).map((item) => `${item.get("id")}`);

/** 枠の in をたどって自分に戻ると、入れ子の深さが決まらない */
function rejectLoops(node: Node | null, source: Source) {
  const frames = maps(node, "frames");
  const parent = (id: unknown) => frames.find((frame) => frame.get("id") === id)?.get("in");
  for (const frame of frames) {
    const id = frame.get("id");
    const passed = new Set();
    let outer = frame.get("in");
    while (outer !== undefined && outer !== id && !passed.has(outer)) {
      passed.add(outer);
      outer = parent(outer);
    }
    if (outer !== undefined && outer === id) {
      source.problem(frame, `枠の in が輪になっています：${id}`);
    }
  }
}

const motion = (figure: Figure | undefined): Parse<Motion> => (node, source) => {
  const nodes = list(oneOf("ノード", figure?.nodes.map((n) => n.id)));
  const lines = filled(oneOrMore(oneOf("線", figure && (figure.lines ?? []).map((l) => l.id))));
  const parts = {
    focus: nodes,
    spotlight: nodes,
    flow: lines,
    note: object({ title: text }, { text }),
  };
  if (isMap(node) && node.items.length !== 1) {
    return source.problem(node, "動きは、- の 1 つに部品を 1 つだけ書いてください");
  }
  return object({}, parts)(node, source) as Motion | undefined;
};

const SPEAKERS = ["metan", "zundamon"];

const line = (figure: Figure | undefined): Parse<Line> => (node, source) => {
  const shape = { metan: speech, zundamon: speech, motion: list(motion(figure)) };
  const keys = isMap(node) ? entries(node).map(([key]) => key) : [];
  const speakers = keys.filter((key) => SPEAKERS.includes(key));
  // 知らないキーがあれば、話す人の書き間違いと見て、そちらだけを問題にする
  if (isMap(node) && speakers.length !== 1 && keys.every((key) => Object.hasOwn(shape, key))) {
    source.problem(node, "話す人（metan か zundamon）を、文ごとに 1 人書いてください");
  }
  const values = object({}, shape)(node, source);
  if (!values || speakers.length !== 1) return;
  const speaker = speakers[0] as Speaker;
  return { speaker, text: values[speaker]!, motion: values.motion ?? [] };
};

/** figures には、読めた図だけが入っている */
const scene = (figures: Guide["figures"], names: string[]): Parse<Scene> => (node, source) => {
  const shown = names.find((name) => isMap(node) && name === node.get("figure"));
  return object({
    id: name,
    figure: oneOf("図", names),
    lines: filled(list(line(figures[shown ?? ""]))),
  })(node, source);
};

function yamlNames(dir: string): string[] {
  if (!existsSync(dir)) return [];
  return [...Deno.readDirSync(dir)]
    .filter((entry) => entry.name.endsWith(".yaml"))
    .map((entry) => entry.name.slice(0, -".yaml".length))
    .sort();
}

// owldex-impl: guide.generic-location
export function listGuides(guidesDir: string): string[] {
  if (!existsSync(guidesDir)) return [];
  return [...Deno.readDirSync(guidesDir)]
    .map((entry) => entry.name)
    .filter((name) => existsSync(`${guidesDir}/${name}/guide.yaml`))
    .sort();
}

export function loadGuide(
  guidesDir: string,
  guideName: string,
): { guide: Guide | null; problems: Problem[] } {
  const dir = `${guidesDir}/${guideName}`;
  const problems: Problem[] = [];
  const read = <T>(file: string, parse: Parse<T>) => new Source(file, problems).read(parse);

  const policy = read(
    `${dir}/guide.yaml`,
    guideFile((node, source) => {
      const value = name(node, source);
      const script = `scripts/${value}.yaml`;
      return value === undefined || existsSync(`${dir}/${script}`)
        ? value
        : source.problem(node, `項目の台本が見つかりません：${script}`);
    }),
  );

  const figures: Guide["figures"] = {};
  const figureNames = yamlNames(`${dir}/figures`);
  for (const stem of figureNames) {
    const file = `${dir}/figures/${stem}.yaml`;
    if (!NAME.test(stem)) problems.push({ file, line: 1, message: `図の名前に${NAME_RULE}` });
    const value = read(file, figure);
    if (value) figures[stem] = value;
  }

  const items: Guide["items"] = {};
  for (const item of yamlNames(`${dir}/scripts`)) {
    const script = read(
      `${dir}/scripts/${item}.yaml`,
      object({ title: text, scenes: filled(distinct(list(scene(figures, figureNames)))) }),
    );
    if (script) items[item] = script;
  }

  const readingsFile = `${guidesDir}/shared/readings.yaml`;
  const readings = existsSync(readingsFile) ? read(readingsFile, record(text)) : {};

  if (!policy || !readings || problems.length) return { guide: null, problems };
  return { guide: { ...policy, items, figures, readings }, problems };
}
