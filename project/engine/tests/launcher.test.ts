// owldex-test: distribution.no-setup
// owldex-test: distribution.platforms
// owldex-test: distribution.verified-download
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { once } from "node:events";
import {
  chmodSync,
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import process from "node:process";
import { text } from "node:stream/consumers";
import { test } from "vitest";
import { cacheDir } from "../src/voice/fetch.ts";
import { serve } from "./server.ts";

const windows = process.platform === "win32";
const BIN = join(import.meta.dirname!, "../../../plugin/owlcast/bin");
const VERSION = "v1.2.3";
const FILE = `owlcast-${windows ? "windows" : process.platform}-${
  process.arch === "x64" ? "x86_64" : "aarch64"
}${windows ? ".exe" : ""}`;

/** 配る実行ファイルの代わり。ARGS で起動すると、残りの引数を 1 行ずつ出し、3 で終わる */
const EXE = () =>
  windows
    ? readFileSync(process.execPath)
    : new TextEncoder().encode(`#!/bin/sh\nshift 2\nprintf '%s\\n' "$@"\nexit 3\n`);
const ARGS = [
  "-e",
  "for (const a of process.argv.slice(1)) console.log(a); process.exit(3)",
  "a b",
  "日本語",
];
const RAN = { code: 3, stdout: "a b\n日本語\n" };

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
  return { code: code as number, stdout, stderr };
}

type Launcher = "sh" | "cmd";
const LAUNCHERS: Launcher[] = windows ? ["sh", "cmd"] : ["sh"];

type Setup = {
  dir: string;
  /** 起動スクリプトの置き場。前にある見せかけのコマンドが、本物より先に見つかる */
  fakes: string;
  cache: string;
  requests: () => number;
  run: (env?: Record<string, string>) => Promise<{ code: number; stdout: string; stderr: string }>;
};

/** 空白と日本語を含む場所に起動スクリプトを写し、手元の HTTP サーバーから配る */
async function withLauncher(
  launcher: Launcher,
  respond: (count: number) => Response | Promise<Response>,
  check: (setup: Setup) => Promise<void>,
  body = new Uint8Array(),
) {
  const dir = mkdtempSync(join(tmpdir(), "owlcast-test-"));
  const [bin, home, fakes] = ["プラグイン の場所", "ホーム の場所", "fakes"].map((name) =>
    join(dir, name),
  );
  cpSync(BIN, bin, { recursive: true });
  for (const made of [home, fakes]) mkdirSync(made);
  const server = await serve(respond);
  const sha256 = createHash("sha256").update(body).digest("hex");
  writeFileSync(
    join(bin, "release.txt"),
    `http://localhost:${server.port}/shop/orders/releases/download/${VERSION}\n` +
      `${"1".repeat(64)}  owlcast-other\n${sha256}  ${FILE}\n`,
  );
  // 手元の gh を呼ばせない
  fake(fakes, "gh", "exit 1", "@exit /b 1");
  const own = { HOME: home, LOCALAPPDATA: home, XDG_CACHE_HOME: home };
  const run = async (more: Record<string, string> = {}) => {
    const env = { ...own, PATH: `${fakes}${delimiter}${process.env.PATH}`, ...more };
    const quoted = [join(bin, "owlcast.cmd"), ...ARGS].map((arg) => `"${arg}"`).join(" ");
    const { code, stdout, stderr } =
      launcher === "cmd"
        ? await execute("cmd.exe", ["/d", "/s", "/c", `"${quoted}"`], env)
        : windows
          ? await execute(
              "C:\\Program Files\\Git\\bin\\bash.exe",
              [join(bin, "owlcast"), ...ARGS],
              env,
            )
          : await execute(join(bin, "owlcast"), ARGS, env);
    const unix = (output: string) => output.replaceAll("\r\n", "\n");
    return { code, stdout: unix(stdout), stderr: unix(stderr) };
  };
  try {
    await check({ dir, fakes, cache: join(cacheDir(own), "bin"), requests: server.count, run });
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
/** キャッシュに残ったファイル。フォルダは数えない */
const left = (cache: string) =>
  existsSync(cache)
    ? readdirSync(cache, { recursive: true, withFileTypes: true })
        .filter((entry) => !entry.isDirectory())
        .map(({ name }) => name)
    : [];

for (const launcher of LAUNCHERS) {
  const name = (text: string) => `${launcher}：${text}`;

  test(name("初回だけ取得し、引数と終了コードをそのまま渡す"), async () => {
    const exe = EXE();
    await withLauncher(
      launcher,
      () => new Response(exe),
      async ({ run, requests, cache }) => {
        const { stderr, ...first } = await run();
        assert.deepEqual(first, RAN, stderr);
        assert.ok(existsSync(join(cache, VERSION, FILE)));
        assert.deepEqual(left(cache), [FILE]);
        assert.deepEqual(await run(), { ...RAN, stderr: "" });
        assert.equal(requests(), 1);
      },
      exe,
    );
  });

  test(name("新しいバージョンを置けたら、前の実行ファイルを消し、取得中のものは残す"), async () => {
    const exe = EXE();
    const respond = (count: number) => new Response(exe, { status: count === 1 ? 500 : 200 });
    await withLauncher(
      launcher,
      respond,
      async ({ run, cache }) => {
        const old = join(cache, "v1.0.0");
        mkdirSync(join(old, ".part-1"), { recursive: true });
        writeFileSync(join(old, FILE), "前のもの");
        writeFileSync(join(old, ".part-1", "取得中"), "");
        // 取得できなければ、前のものも残す
        assert.equal((await run()).code, 1);
        assert.deepEqual(left(cache).sort(), [FILE, "取得中"]);
        const { stderr, ...result } = await run();
        assert.deepEqual(result, RAN, stderr);
        assert.ok(!existsSync(join(old, FILE)));
        assert.deepEqual(left(cache).sort(), [FILE, "取得中"]);
      },
      exe,
    );
  });

  test(name("同時に 2 つ起動しても、どちらも動く"), async () => {
    const exe = EXE();
    const both = Promise.withResolvers<void>();
    const respond = async (count: number) => {
      if (count === 2) both.resolve();
      await both.promise;
      return new Response(exe);
    };
    await withLauncher(
      launcher,
      respond,
      async ({ run, requests, cache }) => {
        for (const { stderr, ...result } of await Promise.all([run(), run()])) {
          assert.deepEqual(result, RAN, stderr);
        }
        assert.equal(requests(), 2);
        assert.deepEqual(left(cache), [FILE]);
      },
      exe,
    );
  });

  test(name("チェックサムが違えば、消して止まり、何が合わなかったかを伝える"), async () => {
    const respond = () => new Response("書き換えられたもの");
    await withLauncher(launcher, respond, async ({ run, cache }) => {
      const { code, stdout, stderr } = await run();
      assert.deepEqual([code, stdout], [1, ""]);
      assert.match(
        stderr,
        new RegExp(
          `チェックサム[^]*${FILE}[^]*期待\\S*\\s+[0-9a-f]{64}\\s+実際\\S*\\s+[0-9a-f]{64}`,
        ),
      );
      assert.deepEqual(left(cache), []);
    });
  });

  test(name("途中で切れた取得は、残さずに止まり、もう一度呼べばやり直せる"), async () => {
    const exe = EXE();
    const cut = () =>
      new Response(
        new ReadableStream({
          start: (c) => c.enqueue(exe.subarray(0, 4)),
          pull: (c) => c.error(new Error("切断")),
        }),
      );
    const respond = (count: number) => (count === 1 ? cut() : new Response(exe));
    await withLauncher(
      launcher,
      respond,
      async ({ run, cache }) => {
        const { code, stderr } = await run();
        assert.equal(code, 1);
        assert.match(stderr, /取得できませんでした/);
        assert.deepEqual(left(cache), []);
        const again = await run();
        assert.deepEqual([again.code, again.stdout], [RAN.code, RAN.stdout], again.stderr);
      },
      exe,
    );
  });

  test(name("URL から取得できなければ、gh の認証で同じリリースから取得する"), async () => {
    const exe = EXE();
    const respond = () => new Response("ない", { status: 404 });
    await withLauncher(
      launcher,
      respond,
      async ({ dir, fakes, run }) => {
        const env = { GH_LOG: join(dir, "gh.log"), GH_BODY: join(dir, "body"), GH_FILE: FILE };
        writeFileSync(env.GH_BODY, exe);
        fake(
          fakes,
          "gh",
          `echo "$@" >"$GH_LOG"; cp "$GH_BODY" "$GH_FILE"`,
          `@echo %*>"%GH_LOG%"\r\n@copy /y "%GH_BODY%" "%GH_FILE%" >nul`,
        );
        const { stderr, ...result } = await run(env);
        assert.deepEqual(result, RAN, stderr);
        assert.match(
          readFileSync(env.GH_LOG, "utf8"),
          new RegExp(
            `^release download ${VERSION} --repo localhost:\\d+/shop/orders --pattern ${FILE} --output ${FILE} --clobber`,
          ),
        );
      },
      exe,
    );
  });

  test(name("リリースの前の仮の値なら、通信せずに、そのことを伝える"), async () => {
    await withLauncher(
      launcher,
      () => new Response(),
      async ({ dir, run, requests, cache }) => {
        const release = join(dir, "プラグイン の場所/release.txt");
        const old = readFileSync(release, "utf8");
        writeFileSync(release, old.replace(/^[0-9a-f]{64}/gm, "0".repeat(64)));
        const { code, stderr } = await run();
        assert.equal(code, 1);
        assert.match(stderr, /まだリリースがありません/);
        assert.equal(requests(), 0);
        assert.deepEqual(left(cache), []);
      },
    );
  });
}

/** リポジトリの中と同じ並びに、起動スクリプト、ソース、手元のビルドを置いて動かす。newer は、ビルドより新しくするもの */
async function runInRepository({ newer, built = true }: { newer?: string; built?: boolean } = {}) {
  const dir = mkdtempSync(join(tmpdir(), "owlcast-test-"));
  const bin = join(dir, "plugin/owlcast/bin");
  const engine = join(dir, "project/engine");
  cpSync(BIN, bin, { recursive: true });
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
  fake(fakes, "node", `echo "$@"\nexit 3`, "");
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
  ]) {
    const { code, stdout, stderr } = await runInRepository({ newer });
    assert.deepEqual([code, stdout], [1, ""], newer);
    assert.match(stderr, /古[^]*mise run build/);
  }
});

/** 対応しない環境のとき、対応する環境を示し、通信せずに止まる */
async function assertUnsupported({ run, requests }: Setup, env: Record<string, string>) {
  const { code, stderr } = await run(env);
  assert.equal(code, 1);
  assert.match(stderr, /対応していない環境です[^]*Linux[^]*2\.34[^]*macOS[^]*Windows/);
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
    await withLauncher(
      "sh",
      () => new Response(),
      async (setup) => {
        fake(setup.fakes, "uname", `[ "$1" = -s ] && echo ${system} || echo ${cpu}`, "");
        fake(setup.fakes, "getconf", "echo glibc 2.31", "");
        await assertUnsupported(setup, {});
      },
    );
  }
});

test("cmd：対応しない CPU では、対応する環境を示して止まる", { skip: !windows }, () =>
  withLauncher(
    "cmd",
    () => new Response(),
    (setup) => assertUnsupported(setup, { PROCESSOR_ARCHITEW6432: "ARM64" }),
  ),
);

test("release.txt は、5 つの環境のチェックサムを、sha256sum の形で持つ", () => {
  const [base, ...sums] = readFileSync(join(BIN, "release.txt"), "utf8").trimEnd().split("\n");
  assert.match(base, /^https:\/\/github\.com\/[^/]+\/[^/]+\/releases\/download\/v\d+\.\d+\.\d+$/);
  assert.deepEqual(
    sums.map((line) => line.replace(/^[0-9a-f]{64} {2}/, "")),
    [
      "owlcast-linux-x86_64",
      "owlcast-linux-aarch64",
      "owlcast-darwin-x86_64",
      "owlcast-darwin-aarch64",
      "owlcast-windows-x86_64.exe",
    ],
  );
});
