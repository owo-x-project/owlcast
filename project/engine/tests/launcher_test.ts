// owldex-test: distribution.no-setup
// owldex-test: distribution.platforms
// owldex-test: distribution.verified-download
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { cpSync, existsSync, readdirSync, utimesSync } from "node:fs";
import { delimiter, join } from "node:path";
import { cacheDir } from "../src/voice/fetch.ts";

const { os, arch } = Deno.build;
const windows = os === "windows";
const BIN = join(import.meta.dirname!, "../../../plugin/owlcast/bin");
const VERSION = "v1.2.3";
const FILE = `owlcast-${os}-${arch}${windows ? ".exe" : ""}`;

/** 配る実行ファイルの代わり。ARGS で起動すると、残りの引数を 1 行ずつ出し、3 で終わる */
const EXE = () =>
  windows
    ? Deno.readFileSync(Deno.execPath())
    : new TextEncoder().encode(`#!/bin/sh\nshift 2\nprintf '%s\\n' "$@"\nexit 3\n`);
const ARGS = ["eval", "for (const a of Deno.args) console.log(a); Deno.exit(3)", "a b", "日本語"];
const RAN = { code: 3, stdout: "a b\n日本語\n" };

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
  test: (setup: Setup) => Promise<void>,
  body = new Uint8Array(),
) {
  const dir = Deno.makeTempDirSync();
  const [bin, home, fakes] = ["プラグイン の場所", "ホーム の場所", "fakes"].map((name) =>
    join(dir, name)
  );
  cpSync(BIN, bin, { recursive: true });
  for (const made of [home, fakes]) Deno.mkdirSync(made);
  let count = 0;
  const server = Deno.serve(
    { port: 0, onListen: () => {}, onError: () => new Response(null, { status: 500 }) },
    () => respond(++count),
  );
  const sha256 = createHash("sha256").update(body).digest("hex");
  Deno.writeTextFileSync(
    join(bin, "release.txt"),
    `http://localhost:${server.addr.port}/shop/orders/releases/download/${VERSION}\n` +
      `${"1".repeat(64)}  owlcast-other\n${sha256}  ${FILE}\n`,
  );
  // 手元の gh を呼ばせない
  fake(fakes, "gh", "exit 1", "@exit /b 1");
  const own = { HOME: home, LOCALAPPDATA: home, XDG_CACHE_HOME: home };
  const run = async (more: Record<string, string> = {}) => {
    const env = { ...own, PATH: `${fakes}${delimiter}${Deno.env.get("PATH")}`, ...more };
    const quoted = [join(bin, "owlcast.cmd"), ...ARGS].map((arg) => `"${arg}"`).join(" ");
    const command = launcher === "cmd"
      ? new Deno.Command("cmd.exe", {
        args: ["/d", "/s", "/c", `"${quoted}"`],
        windowsRawArguments: true,
        env,
      })
      : new Deno.Command(windows ? "C:\\Program Files\\Git\\bin\\bash.exe" : join(bin, "owlcast"), {
        args: windows ? [join(bin, "owlcast"), ...ARGS] : ARGS,
        env,
      });
    const { code, stdout, stderr } = await command.output();
    const text = (bytes: Uint8Array) => new TextDecoder().decode(bytes).replaceAll("\r\n", "\n");
    return { code, stdout: text(stdout), stderr: text(stderr) };
  };
  try {
    await test({ dir, fakes, cache: join(cacheDir(own), "bin"), requests: () => count, run });
  } finally {
    await server.shutdown();
    Deno.removeSync(dir, { recursive: true });
  }
}

function fake(dir: string, name: string, sh: string, cmd: string) {
  Deno.writeTextFileSync(join(dir, name), `#!/bin/sh\n${sh}\n`);
  if (windows) Deno.writeTextFileSync(join(dir, `${name}.cmd`), `${cmd}\r\n`);
  else Deno.chmodSync(join(dir, name), 0o755);
}
/** キャッシュに残ったファイル。フォルダは数えない */
const left = (cache: string) =>
  existsSync(cache)
    ? readdirSync(cache, { recursive: true, withFileTypes: true })
      .filter((entry) => !entry.isDirectory()).map(({ name }) => name)
    : [];

for (const launcher of LAUNCHERS) {
  const name = (text: string) => `${launcher}：${text}`;

  Deno.test(name("初回だけ取得し、引数と終了コードをそのまま渡す"), async () => {
    const exe = EXE();
    await withLauncher(launcher, () => new Response(exe), async ({ run, requests, cache }) => {
      const { stderr, ...first } = await run();
      assert.deepEqual(first, RAN, stderr);
      assert.ok(existsSync(join(cache, VERSION, FILE)));
      assert.deepEqual(left(cache), [FILE]);
      assert.deepEqual(await run(), { ...RAN, stderr: "" });
      assert.equal(requests(), 1);
    }, exe);
  });

  Deno.test(
    name("新しいバージョンを置けたら、前の実行ファイルを消し、取得中のものは残す"),
    async () => {
      const exe = EXE();
      const respond = (count: number) => new Response(exe, { status: count === 1 ? 500 : 200 });
      await withLauncher(launcher, respond, async ({ run, cache }) => {
        const old = join(cache, "v1.0.0");
        Deno.mkdirSync(join(old, ".part-1"), { recursive: true });
        Deno.writeTextFileSync(join(old, FILE), "前のもの");
        Deno.writeTextFileSync(join(old, ".part-1", "取得中"), "");
        // 取得できなければ、前のものも残す
        assert.equal((await run()).code, 1);
        assert.deepEqual(left(cache).sort(), [FILE, "取得中"]);
        const { stderr, ...result } = await run();
        assert.deepEqual(result, RAN, stderr);
        assert.ok(!existsSync(join(old, FILE)));
        assert.deepEqual(left(cache).sort(), [FILE, "取得中"]);
      }, exe);
    },
  );

  Deno.test(name("同時に 2 つ起動しても、どちらも動く"), async () => {
    const exe = EXE();
    const both = Promise.withResolvers<void>();
    const respond = async (count: number) => {
      if (count === 2) both.resolve();
      await both.promise;
      return new Response(exe);
    };
    await withLauncher(launcher, respond, async ({ run, requests, cache }) => {
      for (const { stderr, ...result } of await Promise.all([run(), run()])) {
        assert.deepEqual(result, RAN, stderr);
      }
      assert.equal(requests(), 2);
      assert.deepEqual(left(cache), [FILE]);
    }, exe);
  });

  Deno.test(name("チェックサムが違えば、消して止まり、何が合わなかったかを伝える"), async () => {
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

  Deno.test(name("途中で切れた取得は、残さずに止まり、もう一度呼べばやり直せる"), async () => {
    const exe = EXE();
    const cut = () =>
      new Response(
        new ReadableStream({
          start: (c) => c.enqueue(exe.subarray(0, 4)),
          pull: (c) => c.error(new Error("切断")),
        }),
      );
    const respond = (count: number) => count === 1 ? cut() : new Response(exe);
    await withLauncher(launcher, respond, async ({ run, cache }) => {
      const { code, stderr } = await run();
      assert.equal(code, 1);
      assert.match(stderr, /取得できませんでした/);
      assert.deepEqual(left(cache), []);
      const again = await run();
      assert.deepEqual([again.code, again.stdout], [RAN.code, RAN.stdout], again.stderr);
    }, exe);
  });

  Deno.test(name("URL から取得できなければ、gh の認証で同じリリースから取得する"), async () => {
    const exe = EXE();
    const respond = () => new Response("ない", { status: 404 });
    await withLauncher(launcher, respond, async ({ dir, fakes, run }) => {
      const env = { GH_LOG: join(dir, "gh.log"), GH_BODY: join(dir, "body"), GH_FILE: FILE };
      Deno.writeFileSync(env.GH_BODY, exe);
      fake(
        fakes,
        "gh",
        `echo "$@" >"$GH_LOG"; cp "$GH_BODY" "$GH_FILE"`,
        `@echo %*>"%GH_LOG%"\r\n@copy /y "%GH_BODY%" "%GH_FILE%" >nul`,
      );
      const { stderr, ...result } = await run(env);
      assert.deepEqual(result, RAN, stderr);
      assert.match(
        Deno.readTextFileSync(env.GH_LOG),
        new RegExp(
          `^release download ${VERSION} --repo localhost:\\d+/shop/orders --pattern ${FILE} --output ${FILE} --clobber`,
        ),
      );
    }, exe);
  });

  Deno.test(name("リリースの前の仮の値なら、通信せずに、そのことを伝える"), async () => {
    await withLauncher(launcher, () => new Response(), async ({ dir, run, requests, cache }) => {
      const release = join(dir, "プラグイン の場所/release.txt");
      const old = Deno.readTextFileSync(release);
      Deno.writeTextFileSync(release, old.replace(/^[0-9a-f]{64}/gm, "0".repeat(64)));
      const { code, stderr } = await run();
      assert.equal(code, 1);
      assert.match(stderr, /まだリリースがありません/);
      assert.equal(requests(), 0);
      assert.deepEqual(left(cache), []);
    });
  });
}

/** リポジトリの中と同じ並びに、起動スクリプト、ソース、手元のビルドを置いて動かす。newer は、ビルドより新しくするもの */
async function runInRepository({ newer, built = true }: { newer?: string; built?: boolean } = {}) {
  const dir = Deno.makeTempDirSync();
  const bin = join(dir, "plugin/owlcast/bin");
  const engine = join(dir, "project/engine");
  cpSync(BIN, bin, { recursive: true });
  const old = new Date(Date.now() - 60_000);
  const sources = ["src/check/check.ts", "scripts/assets.ts", "scripts/build.ts"];
  for (const file of [...sources, "deno.json", "deno.lock"]) {
    Deno.mkdirSync(join(engine, file, ".."), { recursive: true });
    Deno.writeTextFileSync(join(engine, file), "");
  }
  Deno.writeTextFileSync(join(dir, "mise.toml"), "");
  if (built) {
    Deno.mkdirSync(join(engine, "dist"));
    Deno.writeTextFileSync(join(engine, "dist/owlcast.mjs"), "");
  }
  const fakes = join(dir, "fakes");
  Deno.mkdirSync(fakes);
  fake(fakes, "node", `echo "$@"\nexit 3`, "");
  for (const path of [".", ...readdirSync(dir, { recursive: true }) as string[]]) {
    if (!path.endsWith("owlcast.mjs")) utimesSync(join(dir, path), old, old);
  }
  if (newer) {
    const later = new Date(Date.now() + 60_000);
    utimesSync(join(dir, newer), later, later);
  }
  try {
    const env = { HOME: dir, XDG_CACHE_HOME: dir, PATH: `${fakes}:${Deno.env.get("PATH")}` };
    const { code, stdout, stderr } = await new Deno.Command(join(bin, "owlcast"), {
      args: ["a b"],
      env,
    }).output();
    return {
      code,
      stdout: new TextDecoder().decode(stdout),
      stderr: new TextDecoder().decode(stderr),
    };
  } finally {
    Deno.removeSync(dir, { recursive: true });
  }
}

Deno.test({
  name: "sh：リポジトリの中では、手元のビルドを Node.js で起動する",
  ignore: windows,
  fn: async () => {
    const { code, stdout, stderr } = await runInRepository();
    assert.deepEqual([code, stderr], [3, ""]);
    assert.match(stdout, /^\S*\/project\/engine\/dist\/owlcast\.mjs a b\n$/);
  },
});

Deno.test({
  name: "sh：リポジトリの中で、手元のビルドがなければ、伝えて止まる",
  ignore: windows,
  fn: async () => {
    const { code, stdout, stderr } = await runInRepository({ built: false });
    assert.deepEqual([code, stdout], [1, ""]);
    assert.match(stderr, /ビルドがありません[^]*mise run build/);
  },
});

Deno.test({
  name:
    "sh：手元のビルドが、ソースや、消したファイルのあったフォルダより古ければ、作り直すよう伝えて止まる",
  ignore: windows,
  fn: async () => {
    for (
      const newer of [
        "project/engine/src/check/check.ts",
        "project/engine/src/check",
        "project/engine/scripts/build.ts",
        "project/engine/deno.lock",
        "mise.toml",
      ]
    ) {
      const { code, stdout, stderr } = await runInRepository({ newer });
      assert.deepEqual([code, stdout], [1, ""], newer);
      assert.match(stderr, /古[^]*mise run build/);
    }
  },
});

/** 対応しない環境のとき、対応する環境を示し、通信せずに止まる */
async function assertUnsupported({ run, requests }: Setup, env: Record<string, string>) {
  const { code, stderr } = await run(env);
  assert.equal(code, 1);
  assert.match(stderr, /対応していない環境です[^]*Linux[^]*2\.34[^]*macOS[^]*Windows/);
  assert.equal(requests(), 0);
}

Deno.test({
  name: "sh：対応しない OS、CPU、古い glibc では、対応する環境を示して止まる",
  // Git Bash は、自分の uname を PATH の先頭に置くので、見せかけに替えられない
  ignore: windows,
  fn: async () => {
    for (
      const [system, cpu] of [["FreeBSD", "x86_64"], ["Linux", "riscv64"], ["Linux", "x86_64"]]
    ) {
      await withLauncher("sh", () => new Response(), async (setup) => {
        fake(setup.fakes, "uname", `[ "$1" = -s ] && echo ${system} || echo ${cpu}`, "");
        fake(setup.fakes, "getconf", "echo glibc 2.31", "");
        await assertUnsupported(setup, {});
      });
    }
  },
});

Deno.test({
  name: "cmd：対応しない CPU では、対応する環境を示して止まる",
  ignore: !windows,
  fn: () =>
    withLauncher(
      "cmd",
      () => new Response(),
      (setup) => assertUnsupported(setup, { PROCESSOR_ARCHITEW6432: "ARM64" }),
    ),
});

Deno.test("release.txt は、5 つの環境のチェックサムを、sha256sum の形で持つ", () => {
  const [base, ...sums] = Deno.readTextFileSync(join(BIN, "release.txt")).trimEnd().split("\n");
  assert.match(base, /^https:\/\/github\.com\/[^/]+\/[^/]+\/releases\/download\/v\d+\.\d+\.\d+$/);
  assert.deepEqual(sums.map((line) => line.replace(/^[0-9a-f]{64} {2}/, "")), [
    "owlcast-linux-x86_64",
    "owlcast-linux-aarch64",
    "owlcast-darwin-x86_64",
    "owlcast-darwin-aarch64",
    "owlcast-windows-x86_64.exe",
  ]);
});
