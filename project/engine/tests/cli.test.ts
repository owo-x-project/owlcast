import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import process from "node:process";
import { test, vi } from "vitest";
import { checkGuide } from "../src/check/check.ts";
import { lengthText, list, main, mistake, parse, Stop, sourceOf } from "../src/cli.ts";
import { prepareFolder } from "../src/discussion/folder.ts";
import { loadFiles, orderRenewal, orderSystem, small } from "./guides.ts";

// owldex-test: check.length
test("本編と深掘りの長さを出し、見込みが 2 つあれば幅で出す", () => {
  // 3 文と、文の間 0.32 秒が 2 つ
  assert.equal(
    lengthText(orderSystem(), [() => 6]),
    "本編：0 分 19 秒（receive-order 0 分 19 秒）",
  );
  assert.equal(
    lengthText(orderSystem(), [() => 6, () => 30]),
    "本編：0 分 19 秒〜1 分 31 秒の見込み（receive-order 0 分 19 秒〜1 分 31 秒）",
  );
  assert.match(lengthText(orderRenewal(), [() => 5]), /^本編：.+\n深掘り：/);
});

// owldex-test: check.all-problems
test("問題は、ファイルと行の順にすべて並べる", () => {
  const at = (file: string, line: number) => ({ file, line, message: "x" });
  assert.equal(
    list([at("b.yaml", 1), at("a.yaml", 10), at("a.yaml", 9)]),
    "a.yaml:9: x\na.yaml:10: x\nb.yaml:1: x",
  );
});

// owldex-test: check.how-to-fix
test("同じ種類の問題が 2 つあっても、直し方は 1 度だけ出す", () => {
  const { guide } = loadFiles({
    "demo/figures/map.yaml": small("figures/map.yaml")
      .replace("[80, 200]", "[90, 200]")
      .replace("[880, 200]", "[890, 200]")
      .replace("label: 処理", "label: 処理の係の窓口です"),
  });
  const rows = list(checkGuide(guide!, () => 3)).split("\n");
  assert.equal(rows.length, 5);
  assert.ok(rows.slice(0, 3).every((row) => /map\.yaml:\d+: /.test(row)));
  assert.deepEqual(rows.slice(3), [
    "直し方：いちばん近い倍数に直し、同じ行と列のノードもそろえる",
    "直し方：名前を短くして残りを台本で話すか、node-width を広げる",
  ]);
});

test("使い方が違えば、何が違うかを日本語で伝える", () => {
  const wrong: [string[], RegExp][] = [
    [[], /コマンドを書いて/],
    [["y"], /知らないコマンドです：y/],
    [["check"], /解説の名前を書いて/],
    [["voice"], /解説の名前を書いて/],
    [["check", "a", "b"], /1 つだけ.*：b/],
    [["check", "a", "-o", "b"], /check に -o は/],
    [["export", "order-system"], /-o で/],
    [["shot", "x"], /-o で/],
    [["export", "a", "-o"], /-o で/],
    [["export", "a", "-o", ""], /-o で/],
    [["export", "a", "-o", "--no"], /-o で/],
    [["voice", "x", "--no"], /知らないオプションです：--no/],
    [["setup", "--accept-voicevox-terms=1"], /--accept-voicevox-terms に値は/],
    [["voice", "x", "--accept-voicevox-terms"], /voice に --accept-voicevox-terms は/],
    [["setup", "x"], /setup に解説の名前は/],
    [["setup", "-o", "x"], /setup に -o は/],
  ];
  for (const [args, pattern] of wrong) {
    assert.match(mistake(parse(args)) ?? "", pattern, args.join(" "));
  }
  for (const args of [
    ["check", "a"],
    ["setup"],
    ["setup", "--accept-voicevox-terms"],
    ["export", "a", "b", "-o", "c"],
    ["shot", "a", "-o", "b"],
  ]) {
    assert.equal(mistake(parse(args)), undefined, args.join(" "));
  }
});

/** files を置いた一時の場所をリポジトリのルートとして、run を動かす。声のキャッシュも、その中にする */
async function inRepository(files: Record<string, string>, run: () => unknown) {
  const before = process.cwd();
  const dir = mkdtempSync(join(tmpdir(), "owlcast-test-"));
  try {
    for (const [file, text] of Object.entries(files)) {
      mkdirSync(dirname(`${dir}/${file}`), { recursive: true });
      writeFileSync(`${dir}/${file}`, text);
    }
    vi.stubEnv("XDG_CACHE_HOME", `${dir}/cache`);
    process.chdir(dir);
    await run();
  } finally {
    process.chdir(before);
    vi.unstubAllEnvs();
    rmSync(dir, { recursive: true });
  }
}
const FILES = ["guide.yaml", "figures/map.yaml", "scripts/item.yaml"];
const guideAt = (dir: string) =>
  Object.fromEntries(FILES.map((file) => [`${dir}/${file}`, small(file)]));

/** コマンドの出したもの。止まったときは、その文 */
async function run(...args: string[]): Promise<string> {
  const log = vi.spyOn(console, "log").mockImplementation(() => {});
  try {
    await main(args);
    return log.mock.calls.join("\n");
  } catch (error) {
    assert.ok(error instanceof Stop, `${error}`);
    return error.message;
  } finally {
    log.mockRestore();
  }
}

// owldex-test: discussion.same-expression
test(".owlcast/ で始まる名前は、.owlcast の下を、2 つの shared で読む", async () => {
  assert.deepEqual(sourceOf("demo"), ["docs/guides", "demo"]);
  // 2 つ目は、shot の画像の名前にもなる
  assert.deepEqual(sourceOf(".owlcast/demo"), [
    ".owlcast",
    "demo",
    ["docs/guides/shared", ".owlcast/shared"],
  ]);
  const icon = (name: string) => small("figures/map.yaml").replace("icon: user", `icon: ${name}`);
  await inRepository(
    {
      ...guideAt(".owlcast/talk"),
      ".owlcast/talk/figures/map.yaml": icon("ours").replace("icon: mail", "icon: theirs"),
      ".owlcast/shared/icons/ours.svg": "<svg/>",
      "docs/guides/shared/icons/theirs.svg": "<svg/>",
    },
    async () => assert.match(await run("check", ".owlcast/talk"), /^問題はありません\n本編：/),
  );
});

test("壁打ちの問題は、実際のファイルのパスで出す", async () => {
  await inRepository(
    {
      ...guideAt(".owlcast/talk"),
      ".owlcast/talk/scripts/item.yaml": small("scripts/item.yaml").replace("a-b", "a-z"),
      ".owlcast/shared/readings.yaml": "API: 1\n",
      "docs/guides/shared/glossary.yaml": "受付: 1\n",
    },
    async () => {
      const files = (await run("check", ".owlcast/talk"))
        .split("\n")
        .map((row) => row.split(":")[0]);
      assert.deepEqual(files, [
        ".owlcast/shared/readings.yaml",
        ".owlcast/talk/scripts/item.yaml",
        "docs/guides/shared/glossary.yaml",
        "3 件の問題があります",
      ]);
    },
  );
});

// owldex-test: discussion.keep-as-html
test("export は、解説と壁打ちを並べられ、声のない文は、書いた名前で案内する", async () => {
  await inRepository({ ...guideAt("docs/guides/demo"), ...guideAt(".owlcast/demo") }, async () => {
    const text = await run("export", "demo", ".owlcast/demo", "-o", "all.html");
    assert.deepEqual(
      [...text.matchAll(/owlcast voice (\S+) を/g)].map(([, name]) => name),
      ["demo", ".owlcast/demo"],
    );
  });
});

test("解説は、.owlcast/shared を読まない", async () => {
  await inRepository(
    {
      ...guideAt("docs/guides/demo"),
      ".owlcast/shared/glossary.yaml": "受付: 1\n",
      ".owlcast/shared/readings.yaml": "受付: 1\n",
    },
    async () => assert.match(await run("check", "demo"), /^問題はありません/),
  );
});

test("壁打ちの名前に使えない文字があれば、何も読まずに止まる", async () => {
  await inRepository(
    { "x/guide.yaml": "secret: 1\n", ".owlcast/a/b/guide.yaml": "secret: 1\n" },
    async () => {
      for (const name of ["", "..", "../x", "a/b", "a/", "Talk", "talk.v2"]) {
        assert.equal(
          await run("check", `.owlcast/${name}`),
          `.owlcast/${name}:1: 壁打ちの名前に使えるのは、小文字の英字、数字、ハイフンだけです：${name}`,
        );
      }
    },
  );
});

// owldex-test: discussion.local-only
test("壁打ちの置き場を、中身が * の .gitignore と一緒に作り、今ある .gitignore を書き換えない", async () => {
  const ignored = () => readFileSync(".owlcast/.gitignore", "utf8");
  await inRepository({}, () => {
    prepareFolder();
    assert.equal(ignored(), "*\n");
    prepareFolder("nested");
    assert.equal(readFileSync("nested/.owlcast/.gitignore", "utf8"), "*\n");
  });
  await inRepository({ ".owlcast/talk/guide.yaml": "" }, () => {
    prepareFolder();
    assert.equal(ignored(), "*\n");
  });
  await inRepository({ ".owlcast/.gitignore": "talk/\n" }, () => {
    prepareFolder();
    assert.equal(ignored(), "talk/\n");
  });
});
