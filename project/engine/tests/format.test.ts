// owldex-test: authoring.guided-steps
// スキルの案内が、コードと食い違わないことを確かめる
import assert from "node:assert/strict";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "vitest";
import { parse } from "yaml";
import { assets } from "../src/assets.ts";
import { checkGuide } from "../src/check/check.ts";
import { estimateSeconds, PACES } from "../src/check/estimate.ts";
import { KINDS, mismatch } from "../src/check/evidence.ts";
import { mistake, parse as parseCommand, sourceOf } from "../src/cli.ts";
import { loadGuide } from "../src/model/load.ts";
import { SCREEN_PARTS } from "../src/model/script.ts";
import type { Problem } from "../src/model/types.ts";
import { GUIDES } from "./guides.ts";

const SKILL = "../../plugin/owlcast/skills/guide";
const REFERENCES = `${SKILL}/references`;
const FORMAT = readFileSync(`${REFERENCES}/format.md`, "utf8");
const ANNOTATIONS = readFileSync(`${REFERENCES}/annotations.md`, "utf8");
const CLOUD = readFileSync(`${REFERENCES}/cloud.md`, "utf8");
const BOARDS = readFileSync(`${REFERENCES}/boards.md`, "utf8");
const FIGURES = readFileSync(`${REFERENCES}/figures.md`, "utf8");

/** 「`a`、`b`」の、a と b */
const codes = (text: string) => [...text.matchAll(/`([^`\n]+)`/g)].map(([, code]) => code);

/** `kind` に書ける言葉 */
const GUIDE_KINDS = codes(
  readFileSync("src/model/load.ts", "utf8")
    .match(/oneOf\("解説の種類", \[([^\]]+)\]/)![1]
    .replaceAll('"', "`"),
);

/** 見出しの下の、最初の表の行。見出しも表も、なければ落とす */
function tableUnder(text: string, heading: string): string[][] {
  const section = text.split(/^#+ /m).find((part) => part.split("\n")[0] === heading);
  assert.ok(section, `見出しがありません：${heading}`);
  const table = section.split("\n\n").find((part) => part.startsWith("|"));
  assert.ok(table, `表がありません：${heading}`);
  return table
    .trim()
    .split("\n")
    .slice(2)
    .map((row) =>
      row
        .split("|")
        .slice(1, -1)
        .map((cell) => cell.trim()),
    );
}
const sorted = <T>(items: Iterable<T>) => [...items].sort();

test("決まった言葉から選ぶ項目は、コードにある言葉をすべて示す", () => {
  const words = ["annotations", "figure", "load", "script"].flatMap((file) => {
    const code = readFileSync(`src/model/${file}.ts`, "utf8");
    return [...code.matchAll(/oneOf\(\s*"[^"]+",\s*\[([^\]]+)\]/g)].flatMap(([, list]) =>
      [...list.matchAll(/"([^"]+)"/g)].map(([, word]) => word),
    );
  });
  assert.ok(words.length > 15, words.join());
  const known = codes(FORMAT + ANNOTATIONS + CLOUD + BOARDS);
  assert.deepEqual(
    [...words, ...SCREEN_PARTS].filter((word) => !known.includes(word)),
    [],
  );
});

test("根拠の組み合わせの表と、種類ごとの使わない根拠は、検査と同じ", () => {
  const rows = tableUnder(ANNOTATIONS, "根拠は、言っていることの種類で選ぶ").map(
    ([, supports, sources]) => ({ name: codes(supports)[0], sources: codes(sources) }),
  );
  assert.equal(rows.length, 5);
  for (const kind of GUIDE_KINDS) {
    const guide = readFileSync(`${REFERENCES}/kind-${kind}.md`, "utf8");
    const banned = codes(guide.match(/^\| 使わない `source` \|(.*)\|$/m)?.[1] ?? "");
    for (const { name, sources } of rows) {
      const usable = KINDS.filter(
        (source) => !mismatch({ title: "", checked: "", source, supports: name }, kind),
      );
      const said = sources.filter((source) => !banned.includes(source));
      assert.deepEqual(sorted(said), sorted(usable), `${kind} の ${name}`);
    }
  }
});

test("コマンドと引数は、使い方に出るものをすべて示す", () => {
  const [, usage] = readFileSync("src/cli.ts", "utf8").match(/const USAGE = `([^`]*)`/)!;
  const skill = readFileSync(`${SKILL}/SKILL.md`, "utf8");
  const section = skill.slice(skill.indexOf("\n## コマンド"), skill.indexOf("\n## 7 つの段階"));
  const commands = [...usage.matchAll(/owlcast ([a-z]+)/g)].map(([, command]) => command);
  assert.ok(commands.length >= 5);
  assert.deepEqual(
    commands.filter((command) => !section.includes(`\`owlcast ${command}`)),
    [],
  );
  const flags = [...usage.matchAll(/(?<=[ [])--?[a-z][a-z-]*/g)].map(([flag]) => flag);
  assert.deepEqual(
    flags.filter((flag) => !section.includes(flag)),
    [],
  );
});

// owldex-test: authoring.by-kind
test("種類ごとの案内が、書ける種類のすべてにあり、SKILL.md から指されている", () => {
  const skill = readFileSync(`${SKILL}/SKILL.md`, "utf8");
  const files = readdirSync(REFERENCES).filter((file) => file.startsWith("kind-"));
  assert.deepEqual(sorted(files), sorted(GUIDE_KINDS.map((kind) => `kind-${kind}.md`)));
  for (const kind of GUIDE_KINDS) {
    assert.ok(skill.includes(`](references/kind-${kind}.md)`), kind);
    assert.ok(readFileSync(`${REFERENCES}/kind-${kind}.md`, "utf8").includes(`\`kind: ${kind}\``));
  }
});

// owldex-test: authoring.setup-on-demand
test("取得するものと規約の案内は、スキルには書かず、足りないときにコマンドが出す", () => {
  const files = ["SKILL.md", ...readdirSync(REFERENCES).map((file) => `references/${file}`)];
  for (const file of files) {
    const text = readFileSync(`${SKILL}/${file}`, "utf8");
    assert.doesNotMatch(text, /install-node|accept-voicevox-terms|TERMS\.txt| MB/, file);
  }
});

// owldex-test: authoring.guidance-on-demand
test("現状整理で読む案内は 42,000 字以下", () => {
  const common = readdirSync(REFERENCES).filter((file) => !/^(kind-|cloud|boards)/.test(file));
  const files = [
    `${SKILL}/SKILL.md`,
    ...[...common, "kind-onboarding.md"].map((f) => `${REFERENCES}/${f}`),
  ];
  const count = files.reduce((sum, file) => sum + [...readFileSync(file, "utf8")].length, 0);
  assert.ok(count <= 42_000, `${count} 字あります`);
});

// ---- 例

/** 1 行目に「# <パス>」のある YAML の例 */
const examplesIn = (text: string) =>
  [...text.matchAll(/^```yaml\n# (\S+\.yaml)[^\n]*\n([^]*?)^```$/gm)].map(([, file, yaml]) => ({
    file,
    yaml,
  }));
const blocks = (text: string) => [...text.matchAll(/^```yaml$/gm)].length;

/** ファイルを一時の場所に置いて読み、check と同じように確かめる。name は、コマンドに書く名前 */
function problemsOf(files: { file: string; yaml: string }[], name: string): Problem[] {
  const dir = mkdtempSync(join(tmpdir(), "owlcast-test-"));
  try {
    for (const { file, yaml } of files) {
      mkdirSync(dirname(`${dir}/${file}`), { recursive: true });
      writeFileSync(`${dir}/${file}`, yaml);
    }
    const [folder, own, shared] = sourceOf(name);
    const { guide, problems } = loadGuide(
      `${dir}/${folder}`,
      own,
      shared?.map((path) => `${dir}/${path}`),
    );
    if (!guide) return problems.map((p) => ({ ...p, file: p.file.slice(dir.length + 1) }));
    const lengths = PACES.map(
      (pace) => (line: Parameters<typeof estimateSeconds>[1]) =>
        estimateSeconds(guide, line) * pace,
    );
    return checkGuide(guide, ...lengths);
  } finally {
    rmSync(dir, { recursive: true });
  }
}

const EXAMPLE = "order-flow";
const examples = examplesIn(FORMAT);
const root = `docs/guides/${EXAMPLE}`;

/** 例の解説の本編に、項目を足す */
const withItem = (item: string) =>
  examples.map(({ file, yaml }) => ({
    file,
    yaml: file === `${root}/guide.yaml` ? yaml.replace(/^main: \[/m, `main: [${item}, `) : yaml,
  }));

// owldex-test: authoring.guidance-on-demand
test.each([
  ["format.md だけ", FORMAT, undefined],
  ["cloud.md を足す", CLOUD, "placement"],
  ["boards.md を足す", BOARDS, "compare"],
])("例の YAML は、合わせると 1 つの解説になり、検査を通る：%s", (_, text, item) => {
  const added = examplesIn(text);
  assert.ok(added.length > 0);
  assert.equal(added.length, blocks(text), "1 行目にパスのない例があります");
  const files = item ? [...withItem(item), ...added] : added;
  assert.equal(new Set(files.map(({ file }) => file)).size, files.length);
  assert.deepEqual(problemsOf(files, EXAMPLE), []);
});

/** 例の解説に、文ごとの YAML を並べた項目を足す */
const withLines = (lines: string[]) => [
  ...withItem("extra"),
  {
    file: `${root}/scripts/extra.yaml`,
    yaml:
      `title: 足した項目\nscenes:\n  - id: extra\n    figure: overview\n    lines:\n` +
      lines.map((line) => `      - ${line}\n`).join(""),
  },
];

test("部品の書き方の例は、どれも読める", () => {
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

test("文字の長さの上限は、検査と同じ", () => {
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

test("図の変わらない文を続けられる数は、検査と同じ", () => {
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

test("画面に入る表の行と棒の数は、検査と同じ", () => {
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
  const rows = tableUnder(BOARDS, "表とグラフの大きさ");
  assert.deepEqual(
    rows.map(([how]) => how),
    Object.keys(line),
  );
  for (const [how, ...most] of rows) {
    for (const [i, make] of [table, bars].entries()) {
      const count = (length: number) =>
        problemsOf(
          [
            ...withLines([line[how]]).map(({ file, yaml }) => ({
              file,
              yaml:
                file.endsWith("extra.yaml") && how.startsWith("単独")
                  ? yaml
                      .replace("figure: overview", "figure: board")
                      .replace("{show: board}", "{highlight: r0}")
                  : yaml,
            })),
            { file: `${root}/figures/board.yaml`, yaml: make(length) },
          ],
          EXAMPLE,
        ).filter(({ message }) => message.startsWith("画面に入りきりません")).length;
      assert.deepEqual([count(Number(most[i])), count(Number(most[i]) + 1)], [0, 1], how);
    }
  }
});

// ---- 図の置き方

test("図の良い例は、見本の図と同じ", () => {
  const good = examplesIn(FIGURES).filter(({ file }) => !file.startsWith("bad/"));
  assert.ok(good.length >= 3);
  for (const { file, yaml } of good) {
    assert.equal(yaml, readFileSync(`${GUIDES}/order-renewal/figures/${file}`, "utf8"), file);
  }
});

/** 図 1 枚だけの解説を検査したときの、問題の文 */
function messagesOf(yaml: string): string[] {
  const guide =
    "title: 例\nkind: planning\naudience: 人\ngoal: 知る\nas-of: 2026-12-22\n" + "main: [item]\n";
  const script = "title: 項目\nscenes:\n  - {id: one, figure: map, lines: [{metan: 受けるわ。}]}\n";
  return problemsOf(
    [
      { file: "docs/guides/one/guide.yaml", yaml: guide },
      { file: "docs/guides/one/scripts/item.yaml", yaml: script },
      { file: "docs/guides/one/figures/map.yaml", yaml },
    ],
    "one",
  ).map(({ message }) => message);
}

test("図の悪い例は、書いてある問題だけが check で見つかる", () => {
  const bad = examplesIn(FIGURES).filter(({ file }) => file.startsWith("bad/"));
  assert.ok(bad.length > 0);
  assert.equal(examplesIn(FIGURES).length, blocks(FIGURES));
  for (const { file, yaml } of bad) {
    const said = [...yaml.matchAll(/^# check: (.+)$/gm)].map(([, message]) => message);
    assert.deepEqual(sorted(messagesOf(yaml)), sorted(said), file);
  }
});

test("ノードに収まる文字の数は、検査と同じ", () => {
  const rows = tableUnder(FIGURES, "ノードの大きさ（`node-width`）");
  for (const [width, ...most] of rows) {
    for (const [i, count] of most.entries()) {
      const problems = (length: number) => {
        const text = "あ".repeat(length);
        const words = i % 2 ? `label: 名, note: ${text}` : `label: ${text}`;
        return messagesOf(
          `type: diagram\nsize: [400, 160]\nnode-width: ${Number.parseInt(width, 10)}\nnodes:\n` +
            `  - {id: a, at: [40, 40], ${i < 2 ? "icon: user, " : ""}${words}}\n`,
        ).length;
      };
      const found = [problems(Number(count)), problems(Number(count) + 1)];
      assert.deepEqual(found, [0, 1], `${width} の ${i + 1} つめ`);
    }
  }
});

test("DESIGN.md のアイコンの名前は、すべて同梱のアイコンにある", () => {
  const names = tableUnder(readFileSync("DESIGN.md", "utf8"), "アイコン").flatMap(([, icons]) =>
    codes(icons),
  );
  assert.ok(names.length > 15);
  assert.deepEqual(
    names.filter((name) => !Object.hasOwn(assets.icons, name)),
    [],
  );
});

test("アイコンの表の名前は、すべて同梱のアイコンにある", () => {
  const names = tableUnder(FIGURES, "アイコンの選び方").flatMap(([, icons]) => codes(icons));
  assert.ok(names.length > 20);
  assert.deepEqual(
    names.filter((name) => !Object.hasOwn(assets.icons, name)),
    [],
  );
});

// ---- 壁打ちのスキル

const DISCUSS = "../../plugin/owlcast/skills/discuss";
const readDiscuss = () => readFileSync(`${DISCUSS}/SKILL.md`, "utf8");

// owldex-test: discussion.short-figure
// owldex-test: discussion.honest-basis
test("壁打ちのスキルの例が、検査を通る", () => {
  const text = readDiscuss();
  const files = examplesIn(text);
  assert.equal(files.length, blocks(text), "1 行目にパスのない例があります");
  const [talk] = files[0].file.match(/^\.owlcast\/[^/]+/)!;
  assert.deepEqual(problemsOf(files, talk), []);

  const scripts = files.filter(({ file }) => file.includes("/scripts/"));
  assert.ok(scripts.length > 0);
  for (const { file, yaml } of scripts) {
    const { scenes } = parse(yaml);
    assert.equal(scenes.length, 1, file);
    const [{ lines, evidence }] = scenes;
    assert.ok(lines.length >= 3 && lines.length <= 5, file);
    assert.ok("zundamon" in lines[0] && "metan" in lines.at(-1), file);
    assert.ok(evidence && lines.some((line: object) => "basis" in line), file);
  }

  // どのファイルの名前を 1 字変えても、検査が気づく
  for (const broken of files) {
    const renamed = files.map((f) =>
      f === broken ? { ...f, file: f.file.replace(/\.yaml$/, "x.yaml") } : f,
    );
    assert.notDeepEqual(problemsOf(renamed, talk), [], broken.file);
  }
});

test("壁打ちのスキルが指しているファイルは、すべてある", () => {
  const links = [...readDiscuss().matchAll(/\]\(([^)#]+)[^)]*\)/g)].map(([, link]) => link);
  assert.ok(links.length >= 5, links.join());
  assert.deepEqual(
    links.filter((link) => !existsSync(`${DISCUSS}/${link}`)),
    [],
  );
});

// owldex-test: discussion.keep-as-html
test("壁打ちのスキルのコマンドの表は、使い方と合っている", () => {
  const [, usage] = readFileSync("src/cli.ts", "utf8").match(/const USAGE = `([^`]*)`/)!;
  const known = [...usage.matchAll(/owlcast ([a-z]+)/g)].map(([, command]) => command);
  const written = tableUnder(readDiscuss(), "コマンド").flatMap(([commands]) => codes(commands));
  const used = written.map((command) => {
    const args = command.replace("<壁打ちの名前>", "talk").replace(/<[^>]+>/g, "x");
    const parsed = parseCommand(args.split(" ").slice(1));
    assert.equal(mistake(parsed), undefined, command);
    const [name, talk] = parsed.positionals;
    const own = name === "serve" || name === "update";
    if (name !== "setup") assert.equal(talk, own ? "talk" : ".owlcast/talk", command);
    return name;
  });
  assert.deepEqual(sorted(used), sorted(known));
});

test("壁打ちのスキルは 6,000 字以下", () => {
  const count = [...readDiscuss()].length;
  assert.ok(count <= 6_000, `${count} 字あります`);
});
