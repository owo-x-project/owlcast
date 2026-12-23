// ビルドした dist/owlcast.mjs を、使う人と同じように Node.js で動かす。環境変数 OWLCAST_NODE で Node.js の
// コマンドを渡したときだけ試す。
// owldex-test: distribution.one-build
// owldex-test: distribution.node
// owldex-test: distribution.platforms
// owldex-test: check.screenshots
import assert from "node:assert/strict";
import { cpSync, existsSync, readdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { cacheDir, fetchVoicevox } from "../src/voice/fetch.ts";
import { addProblems, GUIDES } from "./guides.ts";

const node = Deno.env.get("OWLCAST_NODE");
const { os, arch } = Deno.build;
// PATH によっては、思ったものと違う版が動くので、動かす版を出す
if (node) await new Deno.Command(node, { args: ["-v"], stdout: "inherit" }).output();

type Run = (...args: string[]) => Promise<{ code: number; stdout: string; stderr: string }>;
type Spawn = (args: string[], more?: Record<string, string>) => Deno.ChildProcess;

/** 解説を写した一時の場所で動かす。キャッシュと一時フォルダも、その中に置く */
async function withProject(test: (owlcast: Run, dir: string, spawn: Spawn) => Promise<void>) {
  const dir = Deno.makeTempDirSync();
  const temporary = join(dir, "t");
  Deno.mkdirSync(temporary);
  cpSync(GUIDES, join(dir, "docs/guides"), { recursive: true });
  // 利用者の名前が日本語のパソコンでも、声を作れるようにする
  const home = join(dir, "ホーム の場所");
  const env = {
    HOME: home,
    LOCALAPPDATA: home,
    XDG_CACHE_HOME: home,
    TMPDIR: temporary,
    TEMP: temporary,
    TMP: temporary,
  };
  // 声は作り直し、VOICEVOX は取得済みのものを使う。koffi は置かず、Node.js で取得させる
  const from = await fetchVoicevox(true);
  const to = join(cacheDir(env), "voicevox");
  Deno.mkdirSync(to, { recursive: true });
  for (const name of readdirSync(from).filter((name) => !name.startsWith("koffi-"))) {
    Deno.symlinkSync(join(from, name), join(to, name), { type: "junction" });
  }
  const spawn: Spawn = (args, more) =>
    new Deno.Command(node!, {
      args: [resolve("dist/owlcast.mjs"), ...args],
      cwd: dir,
      env: { ...env, ...more },
      stdout: "piped",
      stderr: "piped",
      // 接続や子プロセスが残って終わらなければ、失敗にする
      signal: AbortSignal.timeout(60_000),
    }).spawn();
  const owlcast: Run = (...args) => finished(spawn(args));
  try {
    await test(owlcast, dir, spawn);
  } finally {
    Deno.removeSync(dir, { recursive: true });
  }
}

async function finished(child: Deno.ChildProcess): ReturnType<Run> {
  const { code, stdout, stderr } = await child.output();
  const [out, error] = [stdout, stderr].map((bytes) => new TextDecoder().decode(bytes));
  return { code, stdout: out, stderr: error };
}

/** 成功したことを確かめて、標準出力を返す */
async function succeeded(result: ReturnType<Run>): Promise<string> {
  const { code, stdout, stderr } = await result;
  assert.equal(code, 0, stdout + stderr);
  return stdout;
}

const leftovers = (dir: string) =>
  readdirSync(join(dir, "t")).filter((name) => name.startsWith("owlcast-shot-"));

/** 見せかけのブラウザー（fake_browser.ts）を使って shot を呼ぶ。起動用のスクリプトは、本体の終わりを待つ */
function shotWithFake(dir: string, spawn: Spawn, how: Record<string, string>) {
  const file = join(dir, "browser");
  const fake = `"${Deno.execPath()}" run -A "${resolve("tests/fake_browser.ts")}"`;
  Deno.writeTextFileSync(file, `#!/bin/sh\n${fake}\nexit 0\n`);
  Deno.chmodSync(file, 0o755);
  const env = { SILENT: "", FAILING: "", ...how, LOG: join(dir, "log"), OWLCAST_BROWSER: file };
  return spawn(["shot", "order-system", "-o", "shots"], env);
}

/** 動いているすべてのプロセスの、起動したときの引数 */
async function processes(): Promise<string> {
  const command = os === "windows"
    ? ["powershell", "-NoProfile", "-Command", "Get-CimInstance Win32_Process | % CommandLine"]
    : ["ps", "-Awwo", "args"];
  const { success, stdout } = await new Deno.Command(command[0], { args: command.slice(1) })
    .output();
  assert.ok(success);
  return new TextDecoder().decode(stdout);
}

// owldex-test: distribution.voicevox-consent
Deno.test({
  name: "Node.js で、koffi を同意なしで取得して声を作り、検査し、1 つの HTML にできる",
  ignore: !node,
  fn: () =>
    withProject(async (owlcast, dir) => {
      assert.match(await succeeded(owlcast("voice", "order-system")), /3 文の声/);
      await succeeded(owlcast("check", "order-system"));
      await succeeded(owlcast("export", "order-system", "-o", "out.html"));
      assert.match(Deno.readTextFileSync(join(dir, "out.html")), /<audio src="data:audio\/webm/);
    }),
});

// owldex-test: check.all-problems
Deno.test({
  name: "Node.js で、問題がたくさんあっても、最後まで出してから止まる",
  ignore: !node,
  fn: () =>
    withProject(async (owlcast, dir) => {
      addProblems(join(dir, "docs/guides"), 3000);
      const { code, stderr } = await owlcast("check", "order-system");
      assert.equal(code, 1);
      assert.equal(stderr.trimEnd().split("\n").at(-1), "3000 件の問題があります");
    }),
});

Deno.test({
  name: "Node.js で、場面を画像にでき、終わった後にブラウザーと一時フォルダが残らない",
  // GitHub の Linux の arm64 の環境には、Chrome 系のブラウザーがない
  ignore: !node || os === "linux" && arch === "aarch64",
  fn: () =>
    withProject(async (owlcast, dir) => {
      const files = (await succeeded(owlcast("shot", "order-system", "-o", "shots")))
        .trim().split("\n");
      for (const file of files) assert.ok(Deno.statSync(join(dir, file)).size > 1000, file);
      assert.deepEqual(leftovers(dir), []);
      const left = (await processes()).split("\n").filter((line) => line.includes("owlcast-shot-"))
        .filter((line) => line.includes(dir));
      assert.deepEqual(left, []);
    }),
});

Deno.test({
  name: "Node.js で、ページを開いている間に止めても、一時フォルダも、よけいな出力も残さない",
  ignore: !node || os === "windows",
  fn: () =>
    withProject(async (_owlcast, dir, spawn) => {
      const child = shotWithFake(dir, spawn, { SILENT: "Page.navigate" });
      const log = join(dir, "log");
      const opening = () =>
        existsSync(log) && Deno.readTextFileSync(log).includes("Page.navigate\n");
      for (let i = 0; i < 400 && !opening(); i++) await delay(50);
      child.kill("SIGTERM");
      assert.deepEqual(await finished(child), { code: 1, stdout: "", stderr: "" });
      assert.deepEqual(leftovers(dir), []);
    }),
});

Deno.test({
  name: "Node.js で、起動用のスクリプト越しのブラウザーが閉じなくても、owlcast は終わる",
  ignore: !node || os === "windows",
  fn: () =>
    withProject(async (_owlcast, dir, spawn) => {
      const how = { FAILING: "Page.navigate", SILENT: "Browser.close" };
      try {
        const { code, stderr } = await finished(shotWithFake(dir, spawn, how));
        assert.deepEqual([code, stderr], [1, "失敗\n"]);
        assert.deepEqual(leftovers(dir), []);
      } finally {
        Deno.kill(Number(Deno.readTextFileSync(join(dir, "log")).split("\n")[0]), "SIGKILL");
      }
    }),
});
