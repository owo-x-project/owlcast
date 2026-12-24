import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import process from "node:process";
import { createInterface } from "node:readline";
import { onTestFinished, test, vi } from "vitest";
import { checkGuide } from "../src/check/check.ts";
import {
  lengthText,
  list,
  main,
  mistake,
  openPage,
  parse,
  Stop,
  sourceOf,
  update,
} from "../src/cli.ts";
import { prepareFolder } from "../src/discussion/folder.ts";
import { startServer, versionOf } from "../src/discussion/server.ts";
import { lineKey, spokenLines } from "../src/voice/clips.ts";
import { cacheDir } from "../src/voice/fetch.ts";
import { encodeWebm } from "../src/voice/webm.ts";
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
    // キャッシュの場所を決める環境変数は、OS ごとに違う
    for (const name of ["XDG_CACHE_HOME", "HOME", "LOCALAPPDATA"]) {
      vi.stubEnv(name, `${dir}/cache`);
    }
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
const run = (...args: string[]) => said(() => main(args));

async function said(work: () => Promise<unknown>): Promise<string> {
  const log = vi.spyOn(console, "log").mockImplementation(() => {});
  try {
    await work();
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

// owldex-test: discussion.growing-page
test("serve と update に書ける名前は 1 つだけで、-o は書けない", () => {
  for (const command of ["serve", "update"]) {
    const wrong = (...args: string[]) => mistake(parse([command, ...args])) ?? "";
    assert.equal(wrong("talk"), "");
    assert.equal(wrong(), "壁打ちの名前を書いてください");
    assert.equal(wrong("a", "b", "c"), `${command} に書ける壁打ちは 1 つだけです：b、c`);
    assert.equal(wrong("talk", "-o", "x"), `${command} に -o は書けません`);
  }
});

// owldex-test: discussion.local-only
test("serve と update は、使えない名前なら、フォルダを作る前に止まる", async () => {
  await inRepository({}, async () => {
    for (const command of ["serve", "update"]) {
      for (const name of ["../x", "Talk", ".owlcast/talk"]) {
        assert.equal(
          await run(command, name),
          `.owlcast/${name}:1: 壁打ちの名前に使えるのは、小文字の英字、数字、ハイフンだけです：${name}`,
        );
      }
    }
    assert.deepEqual(readdirSync("."), []);
  });
});

const TALK = ".owlcast/talk";
const rewrite = (file: string, from: string, to: string) => {
  const old = readFileSync(`${TALK}/${file}`, "utf8");
  assert.ok(old.includes(from), from);
  writeFileSync(`${TALK}/${file}`, old.replace(from, to));
};
/** いちばん小さい解説の声を、音のないクリップでキャッシュに置く */
function putClips() {
  const guide = loadFiles().guide!;
  mkdirSync(`${cacheDir()}/clips`, { recursive: true });
  for (const line of spokenLines(guide)) {
    writeFileSync(
      `${cacheDir()}/clips/${lineKey(guide, line)}.webm`,
      encodeWebm(new Int16Array(72000)),
    );
  }
}

// owldex-test: discussion.growing-page
test("update は、図をページに届けて 1 行だけ出し、もう一度呼ぶと中身を替える", async () => {
  await inRepository(guideAt(TALK), async () => {
    putClips();
    const files = readdirSync(TALK);
    const server = await startServer(`${TALK}/page.html`);
    onTestFinished(server.close);
    const page = async () => (await fetch(server.url)).text();

    assert.equal(await run("update", "talk"), "図を届けました：talk");
    const first = await page();
    assert.ok(first.includes(`data-version="${versionOf(`${TALK}/page.html`)}"`));
    assert.match(first, /<title>小さい解説</);
    assert.equal(readFileSync(".owlcast/.gitignore", "utf8"), "*\n");

    rewrite("guide.yaml", "小さい解説", "次の話");
    // 書きかけを見せないよう、中身を書き換えずに、書き終えた別のファイルに替える
    const { ino } = statSync(`${TALK}/page.html`);
    assert.equal(await run("update", "talk"), "図を届けました：talk");
    assert.match(await page(), /<title>次の話</);
    assert.notEqual(statSync(`${TALK}/page.html`).ino, ino);
    assert.deepEqual(readdirSync(TALK), [...files, "page.html"].sort());
  });
});

/** work が止まり、page.html もほかのファイルも変えないこと。返すのは、止まったときの文 */
async function refused(work: () => Promise<unknown>) {
  writeFileSync(`${TALK}/page.html`, "前のページ");
  const files = readdirSync(TALK);
  const text = await said(work);
  assert.equal(readFileSync(`${TALK}/page.html`, "utf8"), "前のページ");
  assert.deepEqual(readdirSync(TALK), files);
  return text;
}

// owldex-test: discussion.checked-figures
test("問題のあるデータの update は、check と同じものを出し、ページを変えない", async () => {
  await inRepository(guideAt(TALK), async () => {
    putClips();
    rewrite("scripts/item.yaml", "flow: a-b", "flow: a-z");
    rewrite("figures/map.yaml", "[80, 200]", "[90, 200]");
    const text = await refused(() => main(["update", "talk"]));
    assert.match(text, /map\.yaml:.*\n(.*\n)*.*item\.yaml:.*\n(.*\n)*\d+ 件の問題があります$/);
    assert.equal(text, await run("check", TALK));
  });
});

/** VOICEVOX の代わり。speak が、文ごとの音を返す */
const voiced = (speak: (text: string) => Int16Array) => async () => ({ speak, close() {} });

// owldex-test: discussion.checked-figures
test("update は、作った声の長さで問題が出たら、ページを変えない", async () => {
  await inRepository(guideAt(TALK), async () => {
    rewrite("scripts/item.yaml", "focus: [a, b]", "{focus: [c], seconds: 1}");
    rewrite("scripts/item.yaml", "flow: a-b", "focus: [a, b]");
    assert.match(await run("check", TALK), /^問題はありません/);
    // 声が 0.1 秒しかなく、1 秒の動きの途中で次の文が始まる
    const text = await refused(() =>
      update(
        "talk",
        voiced(() => new Int16Array(2400)),
      ),
    );
    assert.match(text, /item\.yaml:8: focus が途中で切れます/);
    assert.equal(text, await run("check", TALK));
  });
});

// owldex-test: discussion.voice-together
test("update は、声を作れなければ、理由と声のない文をすべて出し、ページを変えない", async () => {
  await inRepository(guideAt(TALK), async () => {
    // 一時のキャッシュには VOICEVOX がないので、取得の同意を求めて止まる
    const text = await refused(() => main(["update", "talk"]));
    assert.match(text, /owlcast setup --accept-voicevox-terms/);
    assert.ok(
      text.endsWith("\n声のない文：\n  どう動くのだ？\n  受付から処理へ、順番に届くのよ。"),
      text,
    );

    // 途中まで作れたら、残りだけを挙げる
    const partly = voiced((text) => {
      if (text.startsWith("受付")) throw new Error("合成できませんでした");
      return new Int16Array(72000);
    });
    assert.equal(
      await refused(() => update("talk", partly)),
      "合成できませんでした\n声のない文：\n  受付から処理へ、順番に届くのよ。",
    );
  });
});

// owldex-test: discussion.checked-figures
test("update は、ページを替えられなければ、書きかけを残さずに止まる", async () => {
  await inRepository({ ...guideAt(TALK), [`${TALK}/page.html/x`]: "" }, async () => {
    putClips();
    const files = readdirSync(TALK);
    assert.match(
      await run("update", "talk"),
      /^HTML を書けません。.*：\.owlcast\/talk\/page\.html$/,
    );
    assert.deepEqual(readdirSync(TALK), files);
  });
});

// owldex-test: discussion.growing-page
test("ブラウザーを開けなければ、URL を開くよう 1 度だけ伝える", async () => {
  const url = "http://127.0.0.1:4000/";
  const node = (code: string) => [process.execPath, "-e", code];
  const told = `ブラウザーで開いてください：${url}`;
  assert.equal(await said(() => openPage(url, ["/nowhere/xdg-open", url])), told);
  assert.equal(await said(() => openPage(url, node("process.exit(3)"))), told);
  assert.equal(await said(() => openPage(url, node("console.log('余分')"))), "");
});

/** 偽の xdg-open と open だけが PATH にある所で、serve を動かす。本物のブラウザーは開かない */
async function serving(browser: string, ...options: string[]) {
  mkdirSync("bin");
  for (const name of ["xdg-open", "open"]) {
    writeFileSync(`bin/${name}`, `#!/bin/sh\n${browser}\n`, { mode: 0o755 });
  }
  const child = spawn(process.execPath, [...options, MAIN, "serve", "talk"], {
    env: { ...process.env, PATH: resolve("bin") },
    stdio: ["ignore", "pipe", "ignore"],
    // 端末で Ctrl-C を押したときと同じに、プロセスグループへシグナルを送れるようにする
    detached: true,
  });
  onTestFinished(() => void child.kill("SIGKILL"));
  const lines = createInterface(child.stdout)[Symbol.asyncIterator]();
  const line = async () => (await lines.next()).value as string | undefined;
  return { child, line, url: (await line())! };
}
const MAIN = resolve("src/main.ts");

// owldex-test: discussion.growing-page
// owldex-test: discussion.stop
test("serve は、図がなくても待つページを開き、ブラウザーを開けなくても動き続ける", async () => {
  await inRepository({}, async () => {
    const { child, line, url } = await serving('echo "$1" > opened; exit 3');
    assert.match(url, /^http:\/\/127\.0\.0\.1:\d+\/$/);
    assert.equal(await line(), `ブラウザーで開いてください：${url}`);
    assert.equal(readFileSync("opened", "utf8"), `${url}\n`);
    assert.match(await (await fetch(url)).text(), /最初の図を待っています/);
    assert.deepEqual(readdirSync(".owlcast"), [".gitignore"]);

    child.kill("SIGTERM");
    assert.deepEqual(await once(child, "exit"), [0, null]);
    assert.equal(await line(), undefined);
  });
});

// owldex-test: discussion.stop
test("serve は、図が 2 時間届かなければ、そのことを伝えて自分で止まる", async () => {
  await inRepository({}, async () => {
    // 時計を 3000 倍の速さで進める
    const fast = `const { now } = Date, start = now(), wait = setInterval;
Date.now = () => start + (now() - start) * 3e3;
globalThis.setInterval = (run, time) => wait(run, time / 3e3);`;
    const { child, line, url } = await serving(
      "exit 0",
      "--import",
      `data:text/javascript,${encodeURIComponent(fast)}`,
    );
    assert.equal((await fetch(url)).status, 200);
    assert.match((await line())!, /^図が 2 時間届かなかったので、.*止めました/);
    assert.deepEqual(await once(child, "exit"), [0, null]);
  });
}, 20_000);

// owldex-test: discussion.stop
test("serve は、ブラウザーが閉じるのを待たずに止まり、ブラウザーは閉じない", async () => {
  await inRepository({}, async () => {
    // serve を親に持たなくなってから、自分の番号を書く
    const stay = `echo 余分
exec "${process.execPath}" -e 'const { ppid } = process;
setInterval(() => process.ppid !== ppid && fs.writeFileSync("pid", \`\${process.pid}\`), 50)'`;
    const { child, line } = await serving(stay);
    await vi.waitFor(() => assert.ok(existsSync("pid") && readFileSync("pid", "utf8")), 10_000);
    const browser = Number(readFileSync("pid", "utf8"));
    onTestFinished(() => void process.kill(browser));
    process.kill(-child.pid!, "SIGINT");
    assert.deepEqual(await once(child, "exit"), [0, null]);
    assert.equal(await line(), undefined);
    process.kill(browser, 0);
  });
});
