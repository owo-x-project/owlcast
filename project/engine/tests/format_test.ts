// owldex-test: authoring.guided-steps
// スキルの format.md と figures.md が、コードと食い違わないことを確かめる
import assert from "node:assert/strict";
import { dirname } from "node:path";
import { parse } from "yaml";
import { assets } from "../src/assets.ts";
import { checkGuide } from "../src/check/check.ts";
import { estimateSeconds, PACES } from "../src/check/estimate.ts";
import { KINDS, mismatch } from "../src/check/evidence.ts";
import { loadGuide } from "../src/model/load.ts";
import { SCREEN_PARTS } from "../src/model/script.ts";
import type { Problem } from "../src/model/types.ts";
import { expand, type Part, targetsOf } from "../src/timeline/events.ts";
import { GUIDES } from "./guides.ts";

const REFERENCES = "../../plugin/owlcast/skills/guide/references";
const FORMAT = Deno.readTextFileSync(`${REFERENCES}/format.md`);
const FIGURES = Deno.readTextFileSync(`${REFERENCES}/figures.md`);

/** 見出しの下の、最初の表の行。見出しも表も、なければ落とす */
function tableUnder(text: string, heading: string): string[][] {
  const section = text.split(/^#+ /m).find((part) => part.split("\n")[0] === heading);
  assert.ok(section, `見出しがありません：${heading}`);
  const table = section.split("\n\n").find((part) => part.startsWith("|"));
  assert.ok(table, `表がありません：${heading}`);
  return table.trim().split("\n").slice(2)
    .map((row) => row.split("|").slice(1, -1).map((cell) => cell.trim()));
}
/** 「`a`、`b`」の、a と b */
const codes = (text: string) => [...text.matchAll(/`([^`\n]+)`/g)].map(([, code]) => code);

// ---- 型

type TsType =
  | { kind: "typeLiteral"; value: { properties: Property[] } }
  | { kind: "array"; value: TsType }
  | { kind: "union"; value: TsType[] }
  | { kind: "typeRef"; value: { typeName: string; typeParams?: TsType[] } }
  | { kind: "keyword" | "literal" };
type Property = { name: string; optional?: boolean; tsType: TsType };

const typeFile = new URL("../src/model/types.ts", import.meta.url).href;
const doc = JSON.parse(
  new TextDecoder().decode(
    new Deno.Command(Deno.execPath(), { args: ["doc", "--json", typeFile] }).outputSync().stdout,
  ),
);
const TYPES = new Map<string, TsType>(
  doc.nodes[typeFile].symbols.map((
    { name, declarations: [{ def }] }: {
      name: string;
      declarations: { def: { tsType: TsType } }[];
    },
  ) => [name, def.tsType]),
);

/** 型に書いてある項目と、省けるか。名前の付いた型の中は、その型の表で見る */
function keysOf(type: TsType, prefix = ""): [string, boolean][] {
  if (type.kind !== "typeLiteral") return [];
  return type.value.properties.flatMap(({ name, optional = false, tsType }) => {
    const path = prefix + name;
    return [
      [path, optional],
      ...tsType.kind === "array" ? keysOf(tsType.value, `${path}[].`) : keysOf(tsType, `${path}.`),
    ] as [string, boolean][];
  });
}

/** 見出しと、その表が示す型 */
const TABLES: Record<string, string> = {
  "`guide.yaml`": "Guide",
  "`scripts/<項目>.yaml`": "Item",
  "場面（`scenes`）": "Scene",
  "文（`lines`）": "Line",
  "箱と線の図（`type: diagram`）": "Diagram",
  "ノード（`nodes`）": "DiagramNode",
  "線（`lines`）": "DiagramLine",
  "比較表（`type: table`）": "Table",
  "グラフ（`type: chart`）": "Chart",
  "`evidence.yaml`": "Evidence",
  "`reasons.yaml`": "Reason",
  "`risks.yaml`": "Risk",
  "`faq.yaml`": "Faq",
  "`open-items.yaml`": "OpenItem",
};

/** YAML に書く形と、読んだ後の型が違う所 */
function written(name: string): Map<string, boolean> {
  const type = TYPES.get(name)!;
  const keys = new Map(keysOf(type));
  if (name === "Guide" && type.kind === "typeLiteral") {
    // 名前から引くものは、別のファイルから読む
    for (const { name, tsType } of type.value.properties) {
      if (tsType.kind === "typeRef" && tsType.value.typeName === "Record") keys.delete(name);
    }
  }
  if (name === "Line") {
    keys.delete("speaker");
    keys.delete("text");
    for (const key of ["metan", "zundamon", "motion"]) keys.set(key, true);
  }
  return keys;
}

const sorted = <T>(items: Iterable<T>) => [...items].sort();

Deno.test("項目の表は、型にある項目と、省けるかどうかまで同じ", () => {
  for (const [heading, name] of Object.entries(TABLES)) {
    const rows = tableUnder(FORMAT, heading)
      .map(([key, need]) => [codes(key)[0], !need.startsWith("必須")]);
    assert.deepEqual(sorted(rows), sorted(written(name)), heading);
  }
  const others = ["Problem", "Speaker", "Timed", "Motion", "Figure"];
  assert.deepEqual(sorted([...Object.values(TABLES), ...others]), sorted(TYPES.keys()));
});

Deno.test("決まった言葉から選ぶ項目は、コードにある言葉をすべて示す", () => {
  const words = ["annotations", "figure", "load", "script"].flatMap((file) => {
    const code = Deno.readTextFileSync(`src/model/${file}.ts`);
    return [...code.matchAll(/oneOf\(\s*"[^"]+",\s*\[([^\]]+)\]/g)]
      .flatMap(([, list]) => [...list.matchAll(/"([^"]+)"/g)].map(([, word]) => word));
  });
  assert.ok(words.length > 15, words.join());
  const known = codes(FORMAT);
  assert.deepEqual([...words, ...SCREEN_PARTS].filter((word) => !known.includes(word)), []);
});

Deno.test("根拠の組み合わせの表は、検査と同じ", () => {
  const rows = tableUnder(FORMAT, "根拠の種類と、裏付けられること");
  for (const [supports, sources, notInIntroduction] of rows) {
    const [name] = codes(supports);
    const usable = (kind: string) =>
      KINDS.filter((source) => !mismatch({ title: "", checked: "", source, supports: name }, kind));
    assert.deepEqual(sorted(codes(sources)), sorted(usable("planning")), name);
    const lost = usable("planning").filter((source) => !usable("introduction").includes(source));
    assert.deepEqual(sorted(codes(notInIntroduction)), sorted(lost), name);
  }
  assert.equal(rows.length, 5);
});

Deno.test("動きの部品の表は、型、既定の秒数、指せる名前と同じ", () => {
  const rows = tableUnder(FORMAT, "部品の書き方").map((
    [part, example, optional, seconds, names],
  ) => ({ part: codes(part)[0], motion: parse(codes(example)[0]), optional, seconds, names }));
  const union = TYPES.get("Motion")!;
  assert.ok(union.kind === "union");
  const types = union.value.map((type) => {
    const timed = type.kind === "typeRef" && type.value.typeName === "Timed";
    const keys = keysOf(timed ? type.value.typeParams![0] : type);
    return { part: keys[0][0], timed, keys };
  });
  assert.deepEqual(sorted(rows.map(({ part }) => part)), sorted(types.map(({ part }) => part)));
  for (const { part, motion, optional, seconds, names } of rows) {
    const { timed, keys } = types.find((type) => type.part === part)!;
    // 書き方の例は、書けるキーをすべて使う
    const used = Object.entries(motion).flatMap(([key, value]) => [
      key,
      ...value && typeof value === "object" && !Array.isArray(value)
        ? Object.keys(value).map((inner) => `${key}.${inner}`)
        : [],
    ]);
    assert.deepEqual(sorted(used), sorted(keys.map(([key]) => key)), part);
    assert.deepEqual(sorted(codes(optional)), sorted(keys.flatMap(([k, o]) => o ? [k] : [])), part);
    assert.equal(seconds !== "書けない", timed, part);
    if (timed) {
      const [event] = expand([motion], {}, 0).events;
      const one = event.seconds / ("flow" in motion ? motion.flow.length : 1);
      assert.equal(parseFloat(seconds), one, part);
    }
    const [what] = "wait run sequence together".includes(part) ? [""] : targetsOf(motion as Part);
    if (what) assert.equal(names, what, part);
  }
});

Deno.test("コマンドと引数は、使い方に出るものをすべて示す", () => {
  const [, usage] = Deno.readTextFileSync("src/main.ts").match(/const USAGE = `([^`]*)`/)!;
  const section = FORMAT.slice(FORMAT.indexOf("\n## コマンド"));
  const commands = [...usage.matchAll(/owlcast ([a-z]+)/g)].map(([, command]) => command);
  assert.ok(commands.length >= 4);
  assert.deepEqual(commands.filter((command) => !section.includes(`owlcast ${command} `)), []);
  const flags = [...usage.matchAll(/(?<=[ [])--?[a-z][a-z-]*/g)].map(([flag]) => flag);
  assert.deepEqual(flags.filter((flag) => !section.includes(flag)), []);
});

// ---- 例

/** 1 行目に「# <パス>」のある YAML の例 */
const examplesIn = (text: string) =>
  [...text.matchAll(/^```yaml\n# (\S+\.yaml)[^\n]*\n([^]*?)^```$/gm)]
    .map(([, file, yaml]) => ({ file, yaml }));
const blocks = (text: string) => [...text.matchAll(/^```yaml$/gm)].length;

/** ファイルを一時の場所に置いて読み、check と同じように確かめる */
function problemsOf(files: { file: string; yaml: string }[], name: string): Problem[] {
  const dir = Deno.makeTempDirSync();
  try {
    for (const { file, yaml } of files) {
      Deno.mkdirSync(dirname(`${dir}/${file}`), { recursive: true });
      Deno.writeTextFileSync(`${dir}/${file}`, yaml);
    }
    const { guide, problems } = loadGuide(`${dir}/docs/guides`, name);
    if (!guide) return problems.map((p) => ({ ...p, file: p.file.slice(dir.length + 1) }));
    const lengths = PACES.map((pace) => (line: Parameters<typeof estimateSeconds>[1]) =>
      estimateSeconds(guide, line) * pace
    );
    return checkGuide(guide, ...lengths);
  } finally {
    Deno.removeSync(dir, { recursive: true });
  }
}

const EXAMPLE = "order-flow";
const examples = examplesIn(FORMAT);
const root = `docs/guides/${EXAMPLE}`;

Deno.test("例の YAML は、合わせると 1 つの解説になり、検査を通る", () => {
  assert.equal(examples.length, blocks(FORMAT), "1 行目にパスのない例があります");
  assert.equal(new Set(examples.map(({ file }) => file)).size, examples.length);
  assert.deepEqual(problemsOf(examples, EXAMPLE), []);
});

Deno.test("例の YAML は、表にある項目をすべて使う", () => {
  const used = new Set<string>();
  const collect = (value: unknown) => {
    if (typeof value !== "object" || !value) return;
    if (!Array.isArray(value)) Object.keys(value).forEach((key) => used.add(key));
    Object.values(value).forEach(collect);
  };
  for (const { yaml } of examples) collect(parse(yaml));
  const keys = Object.values(TABLES).flatMap((name) => [...written(name).keys()]);
  assert.deepEqual(keys.filter((key) => !used.has(key.split(".").at(-1)!)), []);
});

/** 例の解説に、文ごとの YAML を並べた項目を足す */
const withLines = (lines: string[]) => [
  ...examples.map(({ file, yaml }) => ({
    file,
    yaml: file === `${root}/guide.yaml` ? yaml.replace(/^main: \[/m, "main: [extra, ") : yaml,
  })),
  {
    file: `${root}/scripts/extra.yaml`,
    yaml: `title: 足した項目\nscenes:\n  - id: extra\n    figure: overview\n    lines:\n` +
      lines.map((line) => `      - ${line}\n`).join(""),
  },
];

Deno.test("部品の書き方の例は、どれも読める", () => {
  const lines = tableUnder(FORMAT, "部品の書き方").map(([part, example]) => {
    const motion = JSON.stringify(parse(codes(example)[0]));
    const wrapped = codes(part)[0] === "wait" ? `{sequence: [${motion}]}` : motion;
    return `{metan: 受付が注文を受けるわ。, motion: [${wrapped}]}`;
  });
  // 姿が変わるかは並べ方で決まるので、読めるかだけを見る
  const unread = problemsOf(withLines(lines), EXAMPLE)
    .filter(({ message }) => /ません：|書い|知らない|書け/.test(message))
    .filter(({ message }) => !message.includes("図の姿が変わりません"));
  assert.deepEqual(unread, []);
});

Deno.test("文字の長さの上限は、検査と同じ", () => {
  const line: Record<string, (text: string) => string> = {
    字幕: (text) => `{metan: ${text}}`,
    メモの題: (text) => `{metan: 受けるわ。, motion: [{note: {title: ${text}}}]}`,
    メモの行: (text) => `{metan: 受けるわ。, motion: [{note: {title: 題, text: ${text}}}]}`,
    スタンプ: (text) => `{metan: 受けるわ。, motion: [{stamp: ${text}}]}`,
  };
  const rows = tableUnder(FORMAT, "文字の長さ");
  assert.deepEqual(sorted(rows.map(([what]) => what)), sorted(Object.keys(line)));
  for (const [what, most] of rows) {
    const count = (length: number) =>
      problemsOf(withLines([line[what]("あ".repeat(length))]), EXAMPLE).length;
    assert.deepEqual([count(Number(most)), count(Number(most) + 1)], [0, 1], what);
  }
});

Deno.test("図の変わらない文を続けられる数は、検査と同じ", () => {
  const rows = tableUnder(FORMAT, "図の変わらない文");
  const still = [
    () => "{metan: 受けるわ。}",
    (i: number) => `{metan: 受けるわ。, motion: [{note: {title: メモ ${i}}}]}`,
  ];
  assert.equal(rows.length, still.length);
  for (const [row, [what, most]] of rows.entries()) {
    const count = (length: number) =>
      problemsOf(
        withLines([
          "{metan: 受けるわ。, motion: [{spotlight: reception}]}",
          ...Array.from({ length }, (_, i) => still[row](i)),
        ]),
        EXAMPLE,
      ).filter(({ message }) => message.includes("続けて話しています")).length;
    assert.equal(count(Number(most)), 0, what);
    assert.ok(count(Number(most) + 1) > 0, what);
  }
});

Deno.test("画面に入る表の行と棒の数は、検査と同じ", () => {
  const table = (length: number) =>
    "type: table\ntitle: 表\ncolumns: [{id: a, label: 案}, {id: b, label: 案}]\nrows:\n" +
    Array.from({ length }, (_, i) => `  - {id: r${i}, label: 行, cells: [はい, いいえ]}\n`).join(
      "",
    );
  const bars = (length: number) =>
    "type: chart\ntitle: 棒\nform: bar\nunit: 件\nitems:\n" +
    Array.from({ length }, (_, i) => `  - {id: r${i}, label: 棒, values: [1]}\n`).join("");
  const line: Record<string, string> = {
    単独: "{metan: 受けるわ。, motion: [{show: board}]}",
    "単独で、メモも出す場面": "{metan: 受けるわ。, motion: [{show: board}, {note: {title: メモ}}]}",
    箱と線の図に重ねる: "{metan: 受けるわ。, motion: [{show: board}]}",
  };
  const rows = tableUnder(FORMAT, "表とグラフの大きさ");
  assert.deepEqual(rows.map(([how]) => how), Object.keys(line));
  for (const [how, ...most] of rows) {
    for (const [i, make] of [table, bars].entries()) {
      const count = (length: number) =>
        problemsOf([
          ...withLines([line[how]]).map(({ file, yaml }) => ({
            file,
            yaml: file.endsWith("extra.yaml") && how.startsWith("単独")
              ? yaml.replace("figure: overview", "figure: board").replace(
                "{show: board}",
                "{highlight: r0}",
              )
              : yaml,
          })),
          { file: `${root}/figures/board.yaml`, yaml: make(length) },
        ], EXAMPLE).filter(({ message }) => message.startsWith("画面に入りきりません")).length;
      assert.deepEqual([count(Number(most[i])), count(Number(most[i]) + 1)], [0, 1], how);
    }
  }
});

// ---- 図の置き方

Deno.test("図の良い例は、見本の図と同じ", () => {
  const good = examplesIn(FIGURES).filter(({ file }) => !file.startsWith("bad/"));
  assert.ok(good.length >= 3);
  for (const { file, yaml } of good) {
    assert.equal(yaml, Deno.readTextFileSync(`${GUIDES}/order-renewal/figures/${file}`), file);
  }
});

/** 図 1 枚だけの解説を検査したときの、問題の文 */
function messagesOf(yaml: string): string[] {
  const guide = "title: 例\nkind: planning\naudience: 人\ngoal: 知る\nas-of: 2026-12-22\n" +
    "main: [item]\n";
  const script = "title: 項目\nscenes:\n  - {id: one, figure: map, lines: [{metan: 受けるわ。}]}\n";
  return problemsOf([
    { file: "docs/guides/one/guide.yaml", yaml: guide },
    { file: "docs/guides/one/scripts/item.yaml", yaml: script },
    { file: "docs/guides/one/figures/map.yaml", yaml },
  ], "one").map(({ message }) => message);
}

Deno.test("図の悪い例は、書いてある問題だけが check で見つかる", () => {
  const bad = examplesIn(FIGURES).filter(({ file }) => file.startsWith("bad/"));
  assert.ok(bad.length >= 3);
  assert.equal(examplesIn(FIGURES).length, blocks(FIGURES));
  for (const { file, yaml } of bad) {
    const said = [...yaml.matchAll(/^# check: (.+)$/gm)].map(([, message]) => message);
    assert.deepEqual(sorted(messagesOf(yaml)), sorted(said), file);
  }
});

Deno.test("ノードに収まる文字の数は、検査と同じ", () => {
  const rows = tableUnder(FIGURES, "ノードの大きさ（`node-width`）");
  for (const [width, ...most] of rows) {
    for (const [i, count] of most.entries()) {
      const problems = (length: number) => {
        const text = "あ".repeat(length);
        const words = i % 2 ? `label: 名, note: ${text}` : `label: ${text}`;
        return messagesOf(
          `type: diagram\nsize: [400, 160]\nnode-width: ${parseInt(width)}\nnodes:\n` +
            `  - {id: a, at: [40, 40], ${i < 2 ? "icon: user, " : ""}${words}}\n`,
        ).length;
      };
      const found = [problems(Number(count)), problems(Number(count) + 1)];
      assert.deepEqual(found, [0, 1], `${width} の ${i + 1} つめ`);
    }
  }
});

Deno.test("DESIGN.md のアイコンの名前は、すべて同梱のアイコンにある", () => {
  const names = tableUnder(Deno.readTextFileSync("DESIGN.md"), "アイコン")
    .flatMap(([, icons]) => codes(icons));
  assert.ok(names.length > 15);
  assert.deepEqual(names.filter((name) => !Object.hasOwn(assets.icons, name)), []);
});

Deno.test("アイコンの表の名前は、すべて同梱のアイコンにある", () => {
  const names = tableUnder(FIGURES, "アイコンの選び方").flatMap(([, icons]) => codes(icons));
  assert.ok(names.length > 20);
  assert.deepEqual(names.filter((name) => !Object.hasOwn(assets.icons, name)), []);
});
