// owldex-impl: guide.text-data
// owldex-impl: guide.policy
// owldex-impl: guide.as-of
// owldex-impl: guide.independent
// owldex-impl: check.all-problems
import { existsSync } from "node:fs";
import type { Node } from "yaml";
import { assets } from "../assets.ts";
import {
  byStart,
  expand,
  figureKey,
  isBoard,
  itemsIn,
  nodesIn,
  optionsOf,
  type Part,
} from "../timeline/events.ts";
import { annotations, evidence } from "./annotations.ts";
import { figure } from "./figure.ts";
import {
  distinct,
  filled,
  list,
  NAME,
  name,
  NAME_RULE,
  object,
  oneOf,
  type Parse,
  problemAt,
  record,
  Source,
  text,
} from "./parse.ts";
import { motion, type Names, script } from "./script.ts";
import type { Diagram, Figure, Guide, Motion, Problem, Scene } from "./types.ts";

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

const IMAGES: Record<string, string> = {
  svg: "image/svg+xml",
  png: "image/png",
  jpg: "image/jpeg",
  webp: "image/webp",
};

/** 拡張子が extensions のどれかのファイルを、名前の順に返す */
function filesIn(dir: string, extensions: string[]): { file: string; stem: string }[] {
  if (!existsSync(dir)) return [];
  return [...Deno.readDirSync(dir)]
    .map(({ name }) => ({ file: `${dir}/${name}`, stem: name.slice(0, name.lastIndexOf(".")) }))
    .filter(({ file }) => extensions.includes(extensionOf(file)))
    .sort((a, b) => a.file < b.file ? -1 : 1);
}
const extensionOf = (file: string) => file.slice(file.lastIndexOf(".") + 1);

// owldex-impl: guide.generic-location
export function listGuides(guidesDir: string): string[] {
  if (!existsSync(guidesDir)) return [];
  return [...Deno.readDirSync(guidesDir)]
    .map((entry) => entry.name)
    .filter((name) => existsSync(`${guidesDir}/${name}/guide.yaml`))
    .sort();
}

/** guide は、問題が 1 つもないときだけ返す。readable は、読めた所だけの解説で、検査に使う */
export function loadGuide(
  guidesDir: string,
  guideName: string,
): { guide: Guide | null; readable: Guide; problems: Problem[] } {
  const dir = `${guidesDir}/${guideName}`;
  const problems: Problem[] = [];
  const read = <T>(file: string, parse: Parse<T>) => new Source(file, problems).read(parse);
  /** 置かなくてよいファイル。names は、指せる名前。読めないファイルでは undefined */
  const optional = <T>(file: string, parse: Parse<Record<string, T>>) => {
    const before = problems.length;
    const values = existsSync(file) ? read(file, parse) ?? {} : {};
    return { values, names: problems.length === before ? Object.keys(values) : undefined };
  };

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
  const options = policy && (policy.options ?? []).map(({ id }) => id);

  const icons = filesIn(`${guidesDir}/shared/icons`, Object.keys(IMAGES));
  for (const [i, { file, stem }] of icons.entries()) {
    if (icons[i - 1]?.stem === stem) {
      problems.push({ file, line: 1, message: `同じ名前のアイコンが 2 つあります：${stem}` });
    }
  }
  const iconNames = [...Object.keys(assets.icons), ...icons.map(({ stem }) => stem)];
  const { figures, bases, suffixes } = readFigures(
    `${dir}/figures`,
    options,
    iconNames,
    problems,
  );
  // 方針を読めなくても、図のファイルの名前から案が分かる
  const known = policy ?? { options: suffixes.map((id) => ({ id, name: id })) };
  const at: Parse<string> = (node, source) => {
    const value = text(node, source);
    if (value === undefined) return;
    const [base, id] = value.split(".");
    const shown = bases.includes(base) ? versions({ ...known, figures }, base) : [];
    return !shown || shown.some((f) => f.type === "diagram" && f.nodes.some((n) => n.id === id))
      ? value
      : source.problem(node, `マークを付ける「<図>.<ノード>」が見つかりません：${value}`);
  };
  const file = <T>(stem: string, parse: Parse<T>) =>
    optional(`${dir}/${stem}.yaml`, record(parse, name));
  const proofs = file("evidence", evidence);
  const parsers = annotations(proofs.names, at);
  const reasons = file("reasons", parsers.reason);
  const risks = file("risks", parsers.risk);
  const faq = file("faq", parsers.faq);
  const openItems = file("open-items", parsers.openItem);
  const glossary = optional(`${guidesDir}/shared/glossary.yaml`, record(text));
  const readings = optional(`${guidesDir}/shared/readings.yaml`, record(text));

  const marks = [reasons, risks, openItems].map(({ names }) => names);
  const names: Names = {
    options,
    figures: bases,
    icons: iconNames,
    motions: undefined,
    marks: marks.some((m) => !m) ? undefined : marks.flatMap((m) => m!),
    evidence: proofs.names,
    faq: faq.names,
    openItems: openItems.names,
    glossary: glossary.names,
  };
  // run は、同じファイルの後ろにある組み合わせも指せる
  const motions = file("motions", filled(list(motion(names))));
  const loops = runProblems(motions.values);
  problems.push(...loops);
  names.motions = motions.names;

  const items: Guide["items"] = {};
  for (const { file, stem } of filesIn(`${dir}/scripts`, ["yaml"])) {
    const item = read(file, script(names));
    if (item) items[stem] = item;
  }

  const guide: Guide = {
    title: "",
    kind: "",
    audience: "",
    goal: "",
    "as-of": "",
    main: [],
    ...known,
    items,
    figures,
    motions: loops.length ? {} : motions.values,
    evidence: proofs.values,
    reasons: reasons.values,
    risks: risks.values,
    faq: faq.values,
    "open-items": openItems.values,
    glossary: glossary.values,
    readings: readings.values,
    images: {},
  };
  const used = usedIcons(guide);
  for (const { file, stem } of icons.filter(({ stem }) => used.has(stem))) {
    const bytes = Deno.readFileSync(file);
    guide.images[stem] = `data:${IMAGES[extensionOf(file)]};base64,${bytes.toBase64()}`;
  }
  // 読めなかった図や動きを使う場面は、姿を求められない
  for (const item of Object.values(items)) {
    item.scenes = item.scenes.filter((scene) => readableScene(guide, scene));
  }
  problems.push(...nameProblems(guide));
  return { guide: problems.length ? null : guide, readable: guide, problems };
}

/** 受け継ぐ図から先に読む。bases は、案の名前を除いた図の名前 */
function readFigures(
  dir: string,
  options: string[] | undefined,
  icons: string[],
  problems: Problem[],
) {
  const files = new Map(filesIn(dir, ["yaml"]).map(({ file, stem }) => [stem, file]));
  const done = new Map<string, Figure | undefined>();
  const reading = new Set<string>();
  const read = (stem: string): Figure | undefined => {
    if (done.has(stem)) return done.get(stem);
    reading.add(stem);
    const base = (node: Node | null, source: Source): Diagram | undefined => {
      const value = oneOf("受け継ぐ図", files.keys())(node, source);
      if (value === undefined) return;
      if (reading.has(value)) return source.problem(node, `extends が輪になっています：${value}`);
      const figure = read(value);
      if (figure?.type === "diagram") return figure;
      if (figure) source.problem(node, `受け継げるのは箱と線の図だけです：${value}`);
    };
    const value = new Source(files.get(stem)!, problems).read(figure({ icons, options, base }));
    reading.delete(stem);
    done.set(stem, value);
    return value;
  };

  const optionsOfBase = new Map<string, (string | undefined)[]>();
  for (const [stem, file] of files) {
    read(stem);
    const [base, option, ...rest] = stem.split(".");
    const problem = (message: string) => problems.push({ file, line: 1, message });
    if (!NAME.test(base) || rest.length) problem(`図の名前に${NAME_RULE}`);
    else if (option !== undefined && options && !options.includes(option)) {
      problem(`案が見つかりません：${option}`);
    }
    optionsOfBase.set(base, [...optionsOfBase.get(base) ?? [], option]);
  }
  for (const [base, found] of optionsOfBase) {
    const missing = options?.filter((option) => !found.includes(option));
    if (!found.includes(undefined) && missing?.length) {
      const file = files.get(`${base}.${found[0]}`)!;
      problems.push({
        file,
        line: 1,
        message: `図のない案があります（${base}.yaml を置けば、どの案でも使えます）：${
          missing.join("、")
        }`,
      });
    }
  }
  const figures: Guide["figures"] = {};
  for (const [stem, value] of done) if (value) figures[stem] = value;
  const suffixes = new Set([...optionsOfBase.values()].flat().filter((o) => o !== undefined));
  return { figures, bases: [...optionsOfBase.keys()], suffixes: [...suffixes] };
}

type Known = Pick<Guide, "figures" | "options">;

/** 案ごとの図。読めていないものがあれば undefined */
function versions(guide: Known, base: string): Figure[] | undefined {
  const keys = optionsOf(guide).map((option) => figureKey(guide.figures, base, option));
  const figures = [...new Set(keys)].map((key) => guide.figures[key]);
  return figures.includes(undefined as never) ? undefined : figures;
}

/** 入れ子の中も含めた、すべての動き */
const inside = (motions: Motion[]): Motion[] =>
  motions.flatMap((m) =>
    "sequence" in m
      ? [m, ...inside(m.sequence)]
      : "together" in m
      ? [m, ...inside(m.together)]
      : [m]
  );

/** 図のノードと、spawn で使うアイコン */
export function usedIcons({ figures, items, motions }: Guide): Set<string> {
  const written = Object.values(items).flatMap(({ scenes }) =>
    scenes.flatMap(({ lines }) => lines.flatMap(({ motion }) => motion))
  );
  return new Set([
    ...Object.values(figures).flatMap((f) => f.type === "diagram" ? f.nodes : []),
    ...inside([...written, ...Object.values(motions).flat()])
      .flatMap((m) => "spawn" in m ? [m.spawn] : []),
  ].flatMap(({ icon }) => icon ?? []));
}

function runProblems(motions: Guide["motions"]): Problem[] {
  return Object.entries(motions).flatMap(([start, parts]) => {
    const reaches = (name: string, passed: string[]): boolean =>
      name === start ||
      !passed.includes(name) &&
        inside(motions[name] ?? []).some((m) => "run" in m && reaches(m.run, [...passed, name]));
    return inside(parts).flatMap((m) =>
      "run" in m && reaches(m.run, [])
        ? [problemAt(m, `run が輪になっています：${m.run}`)]
        : "run" in m && !Object.hasOwn(motions, m.run)
        ? [problemAt(m, `名前を付けた動きが見つかりません：${m.run}`)]
        : []
    );
  });
}

function readableScene(guide: Guide, scene: Scene): boolean {
  const motions = scene.lines.flatMap(({ motion }) => inside(motion));
  if (motions.some((m) => "run" in m && !guide.motions[m.run])) return false;
  const { events } = expand(motions, guide.motions, 0);
  const shown = events.flatMap(({ motion }) => "show" in motion ? [motion.show] : []);
  return [scene.figure, ...shown].every((name) => versions(guide, name));
}

/** 動きが指す名前が、その時に出ている図の、どれか 1 つの案にあること */
function nameProblems(guide: Guide): Problem[] {
  const found = new Map<string, Problem>();
  for (const scene of Object.values(guide.items).flatMap(({ scenes }) => scenes)) {
    let main = versions(guide, scene.figure)!;
    let board: Figure[] = [];
    for (const { motion: parts } of scene.lines) {
      for (const { motion } of expand(parts, guide.motions, 0).events.sort(byStart)) {
        if ("show" in motion) {
          const next = versions(guide, motion.show)!;
          const over = next.some(isBoard) && main.some((f) => !isBoard(f));
          if (over) board = next;
          else [main, board] = [next, []];
          continue;
        }
        const [what, ids, has] = targets(motion);
        for (const id of ids) {
          if ([...main, ...board].some((figure) => has(figure, id))) continue;
          const problem = problemAt(motion, `今の図に${what}が見つかりません：${id}`);
          found.set(JSON.stringify(problem), problem);
        }
      }
    }
  }
  return [...found.values()];
}

function targets(motion: Part): [string, string[], (figure: Figure, id: string) => boolean] {
  const node = (figure: Figure, id: string) =>
    figure.type === "diagram" && figure.nodes.some((n) => n.id === id);
  const line = (figure: Figure, id: string) =>
    figure.type === "diagram" && itemsIn(figure).includes(id);
  if ("focus" in motion) return ["ノード", motion.focus, node];
  if ("spotlight" in motion) return ["ノード", motion.spotlight, node];
  if ("spawn" in motion) return ["ノード", [motion.spawn.at], node];
  if ("remove" in motion) return ["ノード", [motion.remove.at], node];
  if ("count" in motion) return ["ノード", [motion.count.at], node];
  if ("flow" in motion) return ["線", motion.flow, line];
  if ("stop" in motion || "start" in motion) {
    const ids = "stop" in motion ? motion.stop : motion.start;
    return ["ノードか枠", ids, (figure, id) => nodesIn(figure, id).length > 0];
  }
  if ("highlight" in motion) {
    return [
      "線、表の行、グラフの項目",
      motion.highlight,
      (figure, id) => itemsIn(figure).includes(id),
    ];
  }
  return ["", [], () => true];
}
