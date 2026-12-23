// owldex-test: distribution.no-setup
// owldex-test: distribution.node
// owldex-test: distribution.platforms
// owldex-test: distribution.verified-download
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { once } from "node:events";
import {
  chmodSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import process from "node:process";
import { text } from "node:stream/consumers";
import { afterAll, beforeAll, test } from "vitest";
import { cacheDir } from "../src/voice/fetch.ts";
import { serve } from "./server.ts";

const windows = process.platform === "win32";
const BIN = join(import.meta.dirname!, "../../../plugin/owlcast/bin");
const VERSION = "v24.24.0";
const NODE = windows ? "node.exe" : "node";
const NAME = `node-${VERSION}-${windows ? "win" : process.platform}-${process.arch}`;
const FILE = `${NAME}.${windows ? "zip" : "tar.gz"}`;
const ARGS = ["check", "a b", "日本語"];

/** 見せかけの node。-p には答え、それ以外には、版と、エンジンのパスを除いた引数を 1 行ずつ返し、3 で終わる */
const nodeSh = (version: string, arch: string = process.arch) =>
  `if [ "$1" = -p ]; then echo "${version} ${arch}"; exit; fi\nshift\nprintf '%s\\n' ${version} "$@"\nexit 3`;
const nodeCmd = (version: string, arch: string = process.arch) =>
  [
    "@echo off",
    `if "%~1"=="-p" (echo ${version} ${arch}& exit /b 0)`,
    `echo ${version}`,
    ":next",
    "shift",
    'if "%~1"=="" exit /b 3',
    "echo %~1",
    "goto next",
  ].join("\r\n");
/** Windows で取得させるのは本物の node.exe なので、エンジンの代わりが、見せかけの node と同じことをする */
const ENGINE = `console.log([process.versions.node, ...process.argv.slice(2)].join("\\n"));
process.exitCode = 3;`;
const ran = (version: string, args = ARGS) => ({
  code: 3,
  stdout: `${[version, ...args].join("\n")}\n`,
});
const FETCHED = ran(windows ? process.versions.node : VERSION.slice(1));

/** 配布元のものと同じ並びの、見せかけの Node.js */
let archive: Uint8Array<ArrayBuffer>;
let made: string;
beforeAll(() => {
  made = mkdtempSync(join(tmpdir(), "owlcast-test-"));
  const bin = join(made, NAME, windows ? "" : "bin");
  mkdirSync(bin, { recursive: true });
  if (windows) copyFileSync(process.execPath, join(bin, NODE));
  else fake(bin, NODE, nodeSh(VERSION.slice(1)), "");
  for (const extra of ["LICENSE", "README.md"]) writeFileSync(join(made, NAME, extra), extra);
  const tar = windows ? join(process.env.SystemRoot!, "System32/tar.exe") : "tar";
  execFileSync(tar, [windows ? "-acf" : "-czf", FILE, NAME], { cwd: made });
  archive = new Uint8Array(readFileSync(join(made, FILE)));
});
afterAll(() => rmSync(made, { recursive: true }));

/** 起動し、終わるまで待つ。引数に渡した文字は、cmd の決まりで書いてあるので、そのまま渡す */
async function execute(file: string, args: string[], env: Record<string, string>) {
  const child = spawn(file, args, {
    env: { ...process.env, ...env },
    windowsVerbatimArguments: file === "cmd.exe",
  });
  const [stdout, stderr, [code]] = await Promise.all([
    text(child.stdout),
    text(child.stderr),
    once(child, "close"),
  ]);
  const unix = (output: string) => output.replaceAll("\r\n", "\n");
  return { code: code as number, stdout: unix(stdout), stderr: unix(stderr) };
}

type Launcher = "sh" | "cmd";
const LAUNCHERS: Launcher[] = windows ? ["sh", "cmd"] : ["sh"];

type Setup = {
  dir: string;
  /** 起動スクリプトの置き場 */
  bin: string;
  /** PATH の先頭。始めは、起動できない node だけがある */
  fakes: string;
  /** OS のキャッシュの場所の中の、owlcast のフォルダ */
  cache: string;
  requests: () => number;
  run: (
    args?: string[],
    env?: Record<string, string>,
  ) => Promise<{ code: number; stdout: string; stderr: string }>;
};

/** 空白、日本語、丸括弧を含む場所に起動スクリプトを写し、手元の HTTP サーバーから配る */
async function withLauncher(
  launcher: Launcher,
  check: (setup: Setup) => Promise<void>,
  respond: (count: number) => Response | Promise<Response> = () => new Response(archive),
) {
  const dir = mkdtempSync(join(tmpdir(), "owlcast-test-"));
  const [bin, home, fakes] = ["プラグイン の場所", "ホーム (仕事)", "fakes (x86)"].map((name) =>
    join(dir, name),
  );
  copyBin(bin);
  for (const made of [home, fakes]) mkdirSync(made);
  writeFileSync(join(bin, "owlcast.mjs"), ENGINE);
  fake(fakes, "node", "exit 1", "@exit /b 1");
  const server = await serve(respond);
  const sha256 = createHash("sha256").update(archive).digest("hex");
  writeFileSync(
    join(bin, "node.txt"),
    `http://localhost:${server.port}/dist/${VERSION}\n` +
      `${"1".repeat(64)}  node-other\n${sha256}  ${FILE}\n`,
  );
  const own = { HOME: home, LOCALAPPDATA: home, XDG_CACHE_HOME: home };
  const run = (args = ARGS, more: Record<string, string> = {}) => {
    const env = { ...own, PATH: `${fakes}${delimiter}${process.env.PATH}`, ...more };
    const quoted = [join(bin, "owlcast.cmd"), ...args].map((arg) => `"${arg}"`).join(" ");
    return launcher === "cmd"
      ? execute("cmd.exe", ["/d", "/s", "/c", `"${quoted}"`], env)
      : windows
        ? execute("C:\\Program Files\\Git\\bin\\bash.exe", [join(bin, "owlcast"), ...args], env)
        : execute(join(bin, "owlcast"), args, env);
  };
  try {
    await check({ dir, bin, fakes, cache: cacheDir(own), requests: server.count, run });
  } finally {
    server.close();
    rmSync(dir, { recursive: true });
  }
}

function fake(dir: string, name: string, sh: string, cmd: string) {
  writeFileSync(join(dir, name), `#!/bin/sh\n${sh}\n`);
  if (windows) writeFileSync(join(dir, `${name}.cmd`), `${cmd}\r\n`);
  else chmodSync(join(dir, name), 0o755);
}
/** Windows の Node 22 の cpSync は、日本語のパスにフォルダを写せない */
function copyBin(dir: string) {
  mkdirSync(dir, { recursive: true });
  for (const file of readdirSync(BIN)) copyFileSync(join(BIN, file), join(dir, file));
}
/** キャッシュに残ったファイル。フォルダは数えない */
const left = (cache: string) =>
  existsSync(cache)
    ? readdirSync(cache, { recursive: true, withFileTypes: true })
        .filter((entry) => !entry.isDirectory())
        .map(({ name }) => name)
        .sort()
    : [];
/** 前の owlcast が取得した Node.js */
function placeOld(cache: string, version: string) {
  const old = join(cache, "node", version);
  mkdirSync(old, { recursive: true });
  for (const file of [NODE, "LICENSE"]) writeFileSync(join(old, file), "前のもの");
  return old;
}

for (const launcher of LAUNCHERS) {
  const name = (text: string) => `${launcher}：${text}`;

  test(name("PATH の Node.js が使えれば、通信せずに使い、終了コードを返す"), async () => {
    await withLauncher(launcher, async ({ fakes, run, requests, cache }) => {
      const args = ["check", "a b"];
      for (const version of ["22.21.0", "24.0.0", "26.0.0"]) {
        fake(fakes, "node", nodeSh(version), nodeCmd(version));
        assert.deepEqual(await run(args), { ...ran(version, args), stderr: "" });
      }
      const { code, stdout } = await run(["install-node"]);
      assert.equal(code, 0);
      assert.match(stdout, /使えます/);
      assert.equal(requests(), 0);
      assert.deepEqual(left(cache), []);
    });
  });

  test(
    name("使えない Node.js しかなければ、通信せずに、同意を得るための案内を出して止まる"),
    async () => {
      const other = process.arch === "x64" ? "arm64" : "x64";
      const unusable = [
        ["exit 1", "@exit /b 1"],
        ["echo だめ >&2; exit 1", "@echo SHIM ERROR>&2\r\n@exit /b 1"],
        ["echo こわれている", "@echo broken"],
        ...["22.20.0", "23.11.0", "8.17.0"].map((old) => [nodeSh(old), nodeCmd(old)]),
        [nodeSh("24.0.0", other), nodeCmd("24.0.0", other)],
      ];
      await withLauncher(launcher, async ({ bin, fakes, run, requests, cache }) => {
        const guide = ["install-node.txt", "voicevox.txt"].map((file) =>
          readFileSync(join(bin, file), "utf8"),
        );
        for (const [sh, cmd] of unusable) {
          fake(fakes, "node", sh, cmd);
          assert.deepEqual(await run(), { code: 1, stdout: "", stderr: guide.join("") }, sh);
        }
        mkdirSync(join(cache, "voicevox"), { recursive: true });
        assert.deepEqual(await run(), { code: 1, stdout: "", stderr: guide[0] });
        assert.equal(requests(), 0);
        assert.deepEqual(left(cache), []);
      });
    },
  );

  test(
    name("install-node で取得し、次からは通信せずに、引数と終了コードをそのまま渡す"),
    async () => {
      await withLauncher(launcher, async ({ run, requests, cache }) => {
        const { code, stderr } = await run(["install-node"]);
        assert.equal(code, 0, stderr);
        assert.ok(existsSync(join(cache, "node", VERSION, NODE)));
        assert.deepEqual(left(cache), ["LICENSE", NODE]);
        assert.deepEqual(await run(), { ...FETCHED, stderr: "" });
        assert.equal(requests(), 1);
      });
    },
  );

  test(
    name("前の版の Node.js があれば、聞かずに取得する。置けたら前の版を消し、取得中のものは残す"),
    async () => {
      const respond = (count: number) => new Response(archive, { status: count === 1 ? 500 : 200 });
      await withLauncher(
        launcher,
        async ({ run, cache }) => {
          const old = placeOld(cache, "v22.21.0");
          mkdirSync(join(old, ".part-1"));
          writeFileSync(join(old, ".part-1", "取得中"), "");
          // 取得できなければ、前のものも残す
          assert.equal((await run()).code, 1);
          assert.deepEqual(left(cache), ["LICENSE", NODE, "取得中"]);
          const { stderr, ...result } = await run();
          assert.deepEqual(result, FETCHED, stderr);
          assert.deepEqual(left(old), ["取得中"]);
          assert.deepEqual(left(cache), ["LICENSE", NODE, "取得中"]);
        },
        respond,
      );
    },
  );

  test(name("取得した Node.js が壊れていれば、聞かずに取得し直す"), async () => {
    await withLauncher(launcher, async ({ run, cache }) => {
      placeOld(cache, VERSION);
      const { stderr, ...result } = await run();
      assert.deepEqual(result, FETCHED, stderr);
    });
  });

  test(name("同時に 2 つ起動しても、どちらも動く"), async () => {
    const both = Promise.withResolvers<void>();
    const respond = async (count: number) => {
      if (count === 2) both.resolve();
      await both.promise;
      return new Response(archive);
    };
    await withLauncher(
      launcher,
      async ({ run, requests, cache }) => {
        placeOld(cache, "v22.21.0");
        for (const { stderr, ...result } of await Promise.all([run(), run()])) {
          assert.deepEqual(result, FETCHED, stderr);
        }
        assert.equal(requests(), 2);
        assert.deepEqual(left(cache), ["LICENSE", NODE]);
      },
      respond,
    );
  });

  test(name("チェックサムが違えば、消して止まり、期待した値と実際の値を伝える"), async () => {
    const respond = () => new Response("書き換えられたもの");
    await withLauncher(
      launcher,
      async ({ run, cache }) => {
        const { code, stdout, stderr } = await run(["install-node"]);
        assert.deepEqual([code, stdout], [1, ""]);
        assert.match(
          stderr,
          new RegExp(
            `チェックサム[^]*${FILE}[^]*期待\\S*\\s+[0-9a-f]{64}\\s+実際\\S*\\s+[0-9a-f]{64}`,
          ),
        );
        assert.deepEqual(left(cache), []);
      },
      respond,
    );
  });

  test(name("途中で切れた取得は残さず、もう一度呼べばやり直せる"), async () => {
    const cut = () =>
      new Response(
        new ReadableStream({
          start: (c) => c.enqueue(archive.subarray(0, 4)),
          pull: (c) => c.error(new Error("切断")),
        }),
      );
    await withLauncher(
      launcher,
      async ({ run, cache }) => {
        const { code, stderr } = await run(["install-node"]);
        assert.equal(code, 1);
        assert.match(stderr, /取得できませんでした/);
        assert.deepEqual(left(cache), []);
        const again = await run(["install-node"]);
        assert.equal(again.code, 0, again.stderr);
      },
      (count) => (count === 1 ? cut() : new Response(archive)),
    );
  });

  test(name("前の実行ファイルのフォルダがあれば消す"), async () => {
    await withLauncher(launcher, async ({ fakes, run, cache }) => {
      fake(fakes, "node", nodeSh("24.0.0"), nodeCmd("24.0.0"));
      mkdirSync(join(cache, "bin/v0.1.1"), { recursive: true });
      writeFileSync(join(cache, "bin/v0.1.1/owlcast-linux-x86_64"), "");
      assert.equal((await run()).code, 3);
      assert.ok(!existsSync(join(cache, "bin")));
    });
  });

  test(name("owlcast.mjs がなければ、まだリリースがないことを伝え、通信せずに止まる"), async () => {
    await withLauncher(launcher, async ({ bin, run, requests, cache }) => {
      rmSync(join(bin, "owlcast.mjs"));
      const { code, stderr } = await run(["install-node"]);
      assert.equal(code, 1);
      assert.match(stderr, /まだリリースがありません/);
      assert.equal(requests(), 0);
      assert.deepEqual(left(cache), []);
    });
  });
}

for (const launcher of LAUNCHERS) {
  const name = (text: string) => `${launcher}：${text}`;

  test(name("使う人の NO_PROXY を残して、127.0.0.1 を足す"), async () => {
    await withLauncher(launcher, async ({ fakes, run }) => {
      fake(
        fakes,
        "node",
        `[ "$1" = -p ] && { echo "24.0.0 ${process.arch}"; exit; }\necho "$NODE_USE_ENV_PROXY $NO_PROXY $no_proxy"`,
        `@if "%~1"=="-p" (echo 24.0.0 ${process.arch}& exit /b 0)\r\n@echo %NODE_USE_ENV_PROXY% %NO_PROXY% %no_proxy%`,
      );
      const cases: [Record<string, string>, string][] = [
        [{}, "127.0.0.1"],
        [{ NO_PROXY: "example.com" }, "example.com,127.0.0.1"],
        [{ no_proxy: "example.com" }, "example.com,127.0.0.1"],
        [{ NO_PROXY: "*" }, "*"],
      ];
      for (const [env, value] of cases) {
        const { stdout, stderr } = await run(["check"], env);
        assert.equal(stdout, `1 ${value} ${value}\n`, stderr);
      }
    });
  });

  test(name("Node.js が読めないプロキシの書き方でも、起動できる"), async () => {
    await withLauncher(launcher, async ({ fakes, run }) => {
      fake(
        fakes,
        "node",
        `[ "$1" = -p ] && { echo "24.0.0 ${process.arch}"; exit; }\necho "$NODE_USE_ENV_PROXY|$HTTPS_PROXY"`,
        `@if "%~1"=="-p" (echo 24.0.0 ${process.arch}& exit /b 0)\r\n@echo %NODE_USE_ENV_PROXY%^|%HTTPS_PROXY%`,
      );
      for (const [value, seen] of [
        ["proxy.corp:8080", "1|http://proxy.corp:8080"],
        ["http://a:b%40c@proxy.corp:8080", "1|http://a:b%40c@proxy.corp:8080"],
        ["https://proxy.corp", "1|https://proxy.corp"],
        // 使えない種類のプロキシは、読ませない
        ["socks5://127.0.0.1:1080", "|socks5://127.0.0.1:1080"],
      ]) {
        const { stdout, stderr } = await run(["check"], { HTTPS_PROXY: value });
        assert.equal(stdout, `${seen}\n`, stderr);
      }
    });
  });

  test(name("HTTPS_PROXY を通して取得する"), async () => {
    const asked: string[] = [];
    const proxy = createServer().on("connect", ({ url }, socket) => {
      asked.push(url!);
      socket.end("HTTP/1.1 502 Bad Gateway\r\n\r\n");
    });
    await once(proxy.listen(0), "listening");
    try {
      await withLauncher(launcher, async ({ bin, run }) => {
        const file = join(bin, "node.txt");
        const list = readFileSync(file, "utf8");
        writeFileSync(file, list.replace(/^\S+/, `https://nodejs.invalid/dist/${VERSION}`));
        const { port } = proxy.address() as AddressInfo;
        const { code } = await run(["install-node"], { HTTPS_PROXY: `http://localhost:${port}` });
        assert.equal(code, 1);
      });
    } finally {
      proxy.close();
    }
    assert.deepEqual(asked, ["nodejs.invalid:443"]);
  });
}

/** リポジトリの中と同じ並びに、起動スクリプト、ソース、手元のビルドを置いて動かす。newer は、ビルドより新しくするもの */
async function runInRepository({ newer, built = true }: { newer?: string; built?: boolean } = {}) {
  const dir = mkdtempSync(join(tmpdir(), "owlcast-test-"));
  const bin = join(dir, "plugin/owlcast/bin");
  const engine = join(dir, "project/engine");
  copyBin(bin);
  const old = new Date(Date.now() - 60_000);
  const sources = ["src/check/check.ts", "scripts/assets.ts", "scripts/build.ts"];
  for (const file of [...sources, "package.json", "package-lock.json"]) {
    mkdirSync(join(engine, file, ".."), { recursive: true });
    writeFileSync(join(engine, file), "");
  }
  writeFileSync(join(dir, "mise.toml"), "");
  if (built) {
    mkdirSync(join(engine, "dist"));
    writeFileSync(join(engine, "dist/owlcast.mjs"), "");
  }
  const fakes = join(dir, "fakes");
  mkdirSync(fakes);
  fake(
    fakes,
    "node",
    `[ "$1" = -p ] && { echo "24.0.0 ${process.arch}"; exit; }\necho "$@"\nexit 3`,
    "",
  );
  for (const path of [".", ...(readdirSync(dir, { recursive: true }) as string[])]) {
    if (!path.endsWith("owlcast.mjs")) utimesSync(join(dir, path), old, old);
  }
  if (newer) {
    const later = new Date(Date.now() + 60_000);
    utimesSync(join(dir, newer), later, later);
  }
  try {
    const env = { HOME: dir, XDG_CACHE_HOME: dir, PATH: `${fakes}:${process.env.PATH}` };
    return await execute(join(bin, "owlcast"), ["a b"], env);
  } finally {
    rmSync(dir, { recursive: true });
  }
}

test("sh：リポジトリの中では、手元のビルドを Node.js で起動する", { skip: windows }, async () => {
  const { code, stdout, stderr } = await runInRepository();
  assert.deepEqual([code, stderr], [3, ""]);
  assert.match(stdout, /^\S*\/project\/engine\/dist\/owlcast\.mjs a b\n$/);
});

test("sh：リポジトリの中で、手元のビルドがなければ、伝えて止まる", { skip: windows }, async () => {
  const { code, stdout, stderr } = await runInRepository({ built: false });
  assert.deepEqual([code, stdout], [1, ""]);
  assert.match(stderr, /ビルドがありません[^]*mise run build/);
});

test("sh：手元のビルドが、ソースや、消したファイルのあったフォルダより古ければ、作り直すよう伝えて止まる", {
  skip: windows,
}, async () => {
  for (const newer of [
    "project/engine/src/check/check.ts",
    "project/engine/src/check",
    "project/engine/scripts/build.ts",
    "project/engine/package-lock.json",
    "mise.toml",
    "plugin/owlcast/bin/voicevox.txt",
  ]) {
    const { code, stdout, stderr } = await runInRepository({ newer });
    assert.deepEqual([code, stdout], [1, ""], newer);
    assert.match(stderr, /古[^]*mise run build/);
  }
});

/** 対応しない環境のとき、対応する環境を示し、通信せずに止まる */
async function assertUnsupported({ run, requests }: Setup, env: Record<string, string>) {
  const { code, stderr } = await run(["install-node"], env);
  assert.equal(code, 1);
  assert.match(stderr, /対応していない環境です[^]*Linux[^]*2\.28[^]*macOS[^]*Windows/);
  assert.equal(requests(), 0);
}

// Git Bash は、自分の uname を PATH の先頭に置くので、見せかけに替えられない
test("sh：対応しない OS、CPU、古い glibc では、対応する環境を示して止まる", {
  skip: windows,
}, async () => {
  for (const [system, cpu] of [
    ["FreeBSD", "x86_64"],
    ["Linux", "riscv64"],
    ["Linux", "x86_64"],
  ]) {
    await withLauncher("sh", async (setup) => {
      fake(setup.fakes, "uname", `[ "$1" = -s ] && echo ${system} || echo ${cpu}`, "");
      fake(setup.fakes, "getconf", "echo glibc 2.27", "");
      await assertUnsupported(setup, {});
    });
  }
});

test(
  "sh：声を作れない古い glibc では、VOICEVOX の同意を求めない",
  {
    skip: process.platform !== "linux",
  },
  () =>
    withLauncher("sh", async ({ bin, fakes, run }) => {
      fake(fakes, "getconf", "echo glibc 2.31", "");
      const { stderr } = await run();
      assert.equal(stderr, readFileSync(join(bin, "install-node.txt"), "utf8"));
    }),
);

test("cmd：対応しない CPU では、対応する環境を示して止まる", { skip: !windows }, () =>
  withLauncher("cmd", (setup) => assertUnsupported(setup, { PROCESSOR_ARCHITEW6432: "ARM64" })),
);

test("node.txt は、5 つの環境のチェックサムを sha256sum の形で持ち、案内と同じ版を指す", () => {
  const [base, ...sums] = readFileSync(join(BIN, "node.txt"), "utf8").trimEnd().split("\n");
  assert.match(base, /^https:\/\/nodejs\.org\/dist\/v\d+\.\d+\.\d+$/);
  const version = base.split("/").at(-1)!;
  assert.deepEqual(
    sums.map((line) => line.replace(/^[0-9a-f]{64} {2}/, "")),
    ["linux-x64.tar.gz", "linux-arm64.tar.gz", "darwin-x64.tar.gz", "darwin-arm64.tar.gz"]
      .concat("win-x64.zip")
      .map((end) => `node-${version}-${end}`),
  );
  const guide = readFileSync(join(BIN, "install-node.txt"), "utf8");
  assert.ok(guide.includes(`Node.js ${version}（`));
  assert.ok(guide.includes(`：${base}\n`));
});
