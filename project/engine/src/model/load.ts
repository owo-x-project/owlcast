// owldex-impl: guide.text-data
// owldex-impl: guide.policy
// owldex-impl: guide.as-of
// owldex-impl: guide.independent
// owldex-impl: check.all-problems
import { existsSync, readdirSync, readFileSync } from "node:fs";
import type { Node } from "yaml";
import { assets } from "../assets.ts";
import { wrongNames } from "../check/names.ts";
import { type Event, expand, figureKey, figuresIn, inside, optionsOf } from "../timeline/events.ts";
import { annotations, evidence } from "./annotations.ts";
import { figure } from "./figure.ts";
import {
  filled,
  list,
  NAME,
  NAME_RULE,
  name,
  object,
  oneOf,
  type Parse,
  problemAt,
  record,
  Source,
  text,
  unreadable,
} from "./parse.ts";
import { motion, type Names, optionList, script, scriptOptions } from "./script.ts";
import type { Diagram, Figure, Guide, Item, Motion, Option, Problem, Scene } from "./types.ts";

const guideFile = (item: Parse<string>) =>
  object(
    {
      title: text,
      kind: oneOf("解説の種類", ["onboarding", "planning", "introduction", "change"]),
      audience: text,
      goal: text,
      "as-of": text,
      main: filled(list(item)),
    },
    {
      withhold: text,
      premises: list(text),
      options: optionList,
      "deep-dives": list(object({ group: text, items: list(item) })),
    },
  );

const IMAGES: Record<string, string> = {
  svg: "image/svg+xml",
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  webp: "image/webp",
};

/** 拡張子が ok に合うファイルを、名前の順に返す */
function filesIn(
  dir: string,
  ok: (extension: string) => boolean,
): { file: string; stem: string }[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .map((name) => ({ file: `${dir}/${name}`, stem: name.slice(0, name.lastIndexOf(".")) }))
    .filter(({ file }) => ok(extensionOf(file)))
    .sort((a, b) => (a.file < b.file ? -1 : 1));
}
const extensionOf = (file: string) => file.slice(file.lastIndexOf(".") + 1);
const isYaml = (extension: string) => extension === "yaml";
const imageType = (extension: string) => IMAGES[extension.toLowerCase()];

// owldex-impl: guide.generic-location
// owldex-impl: discussion.same-expression
/**
 * guide は、問題が 1 つもないときだけ返す。readable は、読めた所だけの解説で、検査に使う。
 * shared は、用語、読み方、アイコンのフォルダ。同じ名前があれば、後ろのものを使う
 */
export function loadGuide(
  guidesDir: string,
  guideName: string,
  shared = [`${guidesDir}/shared`],
): { guide: Guide | null; readable: Guide; problems: Problem[] } {
  const dir = `${guidesDir}/${guideName}`;
  const problems: Problem[] = [];
  if (!NAME.test(guideName)) {
    problems.push({ file: dir, line: 1, message: `解説の名前に${NAME_RULE}：${guideName}` });
  }
  const read = <T>(file: string, parse: Parse<T>) => new Source(file, problems).read(parse);
  /** 置かなくてよいファイル。names は、指せる名前。読めないファイルでは undefined */
  const optional = <T>(file: string, parse: Parse<Record<string, T>>) => {
    const before = problems.length;
    const values = existsSync(file) ? (read(file, parse) ?? {}) : {};
    return { values, names: problems.length === before ? Object.keys(values) : undefined };
  };

  const listed = new Set<string>();
  const policy = read(
    `${dir}/guide.yaml`,
    guideFile((node, source) => {
      const value = name(node, source);
      if (value === undefined) return;
      if (listed.has(value)) return source.problem(node, `目次に 2 度載せています：${value}`);
      listed.add(value);
      const script = `scripts/${value}.yaml`;
      return existsSync(`${dir}/${script}`)
        ? value
        : source.problem(node, `項目の台本が見つかりません：${script}`);
    }),
  );
  const options = policy && idsOf(policy.options ?? []);
  const scripts = filesIn(`${dir}/scripts`, isYaml).map((script) => ({
    ...script,
    own: ownOptions(script.file),
  }));
  /** 台本に書いた案。読めないものは undefined */
  const written = scripts.flatMap(({ own }) => (own === null ? [] : [own && idsOf(own)]));
  /** どこかの項目で使える案 */
  const anywhere =
    options && written.every((ids) => ids !== undefined)
      ? [...new Set([...options, ...written.flat()])]
      : undefined;

  const folders = shared.map((dir) =>
    filesIn(`${dir}/icons`, (extension) => !!imageType(extension)),
  );
  for (const icons of folders) {
    for (const [i, { file, stem }] of icons.entries()) {
      if (icons[i - 1]?.stem === stem) {
        problems.push({ file, line: 1, message: `同じ名前のアイコンが 2 つあります：${stem}` });
      }
    }
  }
  const icons = folders.flatMap((icons, i) => {
    const later = new Set(folders.slice(i + 1).flatMap((icons) => icons.map(({ stem }) => stem)));
    return icons.filter(({ stem }) => !later.has(stem));
  });
  const iconNames = [...Object.keys(assets.icons), ...icons.map(({ stem }) => stem)];
  const { figures, variants, missing } = readFigures(
    `${dir}/figures`,
    anywhere,
    iconNames,
    problems,
  );
  const bases = [...variants.keys()];
  const suffixes = [...new Set([...variants.values()].flat().filter((o) => o !== null))];
  // 方針を読めなくても、図のファイルの名前から案が分かる
  const known = policy ?? { options: suffixes.map((id) => ({ id, name: id })) };
  const at: Parse<string> = (node, source) => {
    const value = text(node, source);
    if (value === undefined) return;
    const [base, id, ...rest] = value.split(".");
    // 台本に案があると、図のない案があってもよいので、ある図だけで確かめる
    const shown =
      rest.length || !bases.includes(base)
        ? []
        : versions(figures, base, written.length ? variants.get(base)! : optionsOf(known));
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
  const sharedFile = (stem: string) => {
    const files = shared.map((dir) => optional(`${dir}/${stem}.yaml`, record(text)));
    return {
      values: Object.fromEntries(files.flatMap(({ values }) => Object.entries(values))),
      names: files.some(({ names }) => !names) ? undefined : files.flatMap(({ names }) => names!),
    };
  };
  const glossary = sharedFile("glossary");
  const readings = sharedFile("readings");

  const marks = [reasons, risks, openItems].map(({ names }) => names);
  const names: Names = {
    options: anywhere,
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
  const loops = runProblems(motions.values, motions.names);
  problems.push(...loops);
  names.motions = motions.names;

  const items: Guide["items"] = {};
  for (const { file, stem, own } of scripts) {
    const item = read(
      file,
      script({ ...names, options: own === null ? options : own && idsOf(own) }),
    );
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
    try {
      const bytes = readFileSync(file, "base64");
      guide.images[stem] = `data:${imageType(extensionOf(file))};base64,${bytes}`;
    } catch (error) {
      problems.push(unreadable(file, error));
    }
  }
  // 読めなかった台本は目次からも外し、読めなかった図や動きを使う場面は、姿を求められないので外す
  const readable = (names: string[]) => names.filter((name) => Object.hasOwn(items, name));
  guide.main = readable(guide.main);
  guide["deep-dives"] = guide["deep-dives"]?.map(({ group, items }) => ({
    group,
    items: readable(items),
  }));
  if (!policy && written.length) {
    // 台本だけの案が混ざると、案のない項目の図が見つからず、検査から外れる
    const plain = Object.values(items).filter((item) => !item.options);
    const shown = plain.flatMap(({ scenes }) => figuresIn(scenes, guide.motions));
    const ids = new Set(shown.flatMap((base) => variants.get(base)!));
    guide.options = [...ids].flatMap((id) => (id === null ? [] : { id, name: id }));
  }
  // 台本に案がなければ、どの場面にも出ない図も、読めない台本の図も、解説の案で確かめる
  if (!written.length) for (const base of bases) missing(base, options);
  for (const [stem, item] of Object.entries(items)) {
    // 方針を読めなければ、解説の案は分からない
    const usable = item.options || policy ? optionsOf(guide, item) : undefined;
    if (written.length) {
      for (const base of figuresIn(item.scenes, guide.motions)) missing(base, usable, stem);
    }
    item.scenes = item.scenes.filter((scene) => {
      const foreign = usable ? foreignRuns(guide, scene, usable) : [];
      problems.push(...foreign);
      return !foreign.length && readableScene(guide, item, scene);
    });
  }
  problems.push(...wrongNames(guide));
  return { guide: problems.length ? null : guide, readable: guide, problems };
}

const idsOf = (options: Option[]) => options.map(({ id }) => id);

/** 台本の案。書いていなければ null、読めなければ undefined。問題は、台本の全体を読むときに出す */
function ownOptions(file: string): Option[] | null | undefined {
  const problems: Problem[] = [];
  const own = new Source(file, problems).read(scriptOptions);
  if (!problems.length) return own;
  try {
    // 台本の全体が読めなくても、案を書いていないことは分かる
    return /options["']?\s*:/.test(readFileSync(file, "utf8")) ? undefined : null;
  } catch {
    return null;
  }
}

/**
 * 受け継ぐ図から先に読む。options は、図のファイルの名前に付けられる案。
 * variants は、案の名前を除いた図の名前から、ファイルのある案（案の名前の付いていないものは null）。
 * missing は、その図のない案を問題にする
 */
function readFigures(
  dir: string,
  options: string[] | undefined,
  icons: string[],
  problems: Problem[],
) {
  const files = new Map(filesIn(dir, isYaml).map(({ file, stem }) => [stem, file]));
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

  const variants = new Map<string, (string | null)[]>();
  for (const [stem, file] of files) {
    read(stem);
    const [base, option = null, ...rest] = stem.split(".");
    const problem = (message: string) => problems.push({ file, line: 1, message });
    if (!NAME.test(base) || rest.length) problem(`図の名前に${NAME_RULE}`);
    else if (option !== null && options && !options.includes(option)) {
      problem(`案が見つかりません：${option}`);
    }
    variants.set(base, [...(variants.get(base) ?? []), option]);
  }
  const said = new Set<string>();
  const missing = (base: string, options: (string | null)[] | undefined, item?: string) => {
    const found = variants.get(base)!;
    const lost = options?.filter((option) => !found.includes(option));
    if (found.includes(null) || !lost?.length) return;
    const message = lost.includes(null)
      ? `案のない項目で出す図がありません（${base}.yaml を置けば、どの項目でも使えます）：${item}`
      : `図のない案があります（${base}.yaml を置けば、どの案でも使えます）：${lost.join("、")}`;
    const file = files.get(`${base}.${found[0]}`)!;
    // 同じ案の項目が、同じ図を出すこともある
    if (!said.has(file + message)) problems.push({ file, line: 1, message });
    said.add(file + message);
  };
  const figures: Guide["figures"] = {};
  for (const [stem, value] of done) if (value) figures[stem] = value;
  return { figures, variants, missing };
}

/** options のどれかで出す図。読めていないものがあれば undefined */
function versions(
  figures: Guide["figures"],
  base: string,
  options: (string | null)[],
): Figure[] | undefined {
  const keys = options.map((option) => figureKey(figures, base, option));
  const shown = [...new Set(keys)].map((key) => figures[key]);
  return shown.includes(undefined as never) ? undefined : shown;
}

/** 図のノードと枠、spawn で使うアイコン */
export function usedIcons({
  figures,
  items,
  motions,
}: Pick<Guide, "figures" | "items" | "motions">): Set<string> {
  const written = Object.values(items).flatMap(({ scenes }) =>
    scenes.flatMap(({ lines }) => lines.flatMap(({ motion }) => motion)),
  );
  return new Set(
    [
      ...Object.values(figures).flatMap((f) =>
        f.type === "diagram" ? [...f.nodes, ...(f.frames ?? [])] : [],
      ),
      ...inside([...written, ...Object.values(motions).flat()]).flatMap((m) =>
        "spawn" in m ? [m.spawn] : [],
      ),
    ].flatMap(({ icon }) => icon ?? []),
  );
}

/** known は、指せる名前。読めない動きがあれば undefined で、見つかるかは確かめない */
function runProblems(motions: Guide["motions"], known: string[] | undefined): Problem[] {
  return Object.entries(motions).flatMap(([start, parts]) => {
    const reaches = (name: string, passed: string[]): boolean =>
      name === start ||
      (!passed.includes(name) &&
        inside(Object.hasOwn(motions, name) ? motions[name] : []).some(
          (m) => "run" in m && reaches(m.run, [...passed, name]),
        ));
    return inside(parts).flatMap((m) =>
      "run" in m && reaches(m.run, [])
        ? [problemAt(m, `run が輪になっています：${m.run}`)]
        : "run" in m && known && !known.includes(m.run)
          ? [problemAt(m, `名前を付けた動きが見つかりません：${m.run}`)]
          : [],
    );
  });
}

/** 使う項目にない案へ切り替える run。usable は、その項目の案 */
function foreignRuns(guide: Guide, { lines }: Scene, usable: (string | null)[]): Problem[] {
  return inside(lines.flatMap(({ motion }) => motion)).flatMap((m) => {
    if (!("run" in m)) return [];
    const chosen = optionsIn(expand([m], guide.motions, 0).events);
    return [...new Set(chosen)]
      .filter((option) => !usable.includes(option))
      .map((option) => problemAt(m, `この項目にない案です：${option}`));
  });
}

const optionsIn = (events: Event[]) =>
  events.flatMap(({ motion }) => ("option" in motion ? [motion.option] : []));

function readableScene(guide: Guide, item: Item, scene: Scene): boolean {
  const motions = scene.lines.flatMap(({ motion }) => motion);
  // 輪になった run があれば、guide.motions は空なので、必ず終わる
  const readable = (parts: Motion[]): boolean =>
    inside(parts).every(
      (m) =>
        !("run" in m) || (Object.hasOwn(guide.motions, m.run) && readable(guide.motions[m.run])),
    );
  if (!readable(motions)) return false;
  const { events } = expand(motions, guide.motions, 0);
  const options = [...optionsOf(guide, item), ...optionsIn(events)];
  return figuresIn([scene], guide.motions).every((name) => versions(guide.figures, name, options));
}
