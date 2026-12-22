// ビルドした実行ファイルを、使う人と同じように動かす。環境変数 OWLCAST_EXE で渡したときだけ試す。
// owldex-test: distribution.platforms
// owldex-test: check.screenshots
import assert from "node:assert/strict";
import { cpSync } from "node:fs";
import { join, resolve } from "node:path";
import { cacheDir, fetchVoicevox } from "../src/voice/fetch.ts";
import { GUIDES } from "./guides.ts";

const exe = Deno.env.get("OWLCAST_EXE");
const { os, arch } = Deno.build;

/** 解説を写した一時の場所で動かす。キャッシュと一時フォルダも、その中に置く */
async function withProject(
  test: (owlcast: (...args: string[]) => Promise<string>, dir: string) => Promise<void>,
) {
  // macOS の既定の一時フォルダはパスが長く、中に置くとブラウザーのソケットのパスが上限を超える
  const dir = Deno.makeTempDirSync(os === "windows" ? {} : { dir: "/tmp" });
  const temporary = join(dir, "t");
  Deno.mkdirSync(temporary);
  cpSync(GUIDES, join(dir, "docs/guides"), { recursive: true });
  const env = {
    HOME: dir,
    LOCALAPPDATA: dir,
    XDG_CACHE_HOME: dir,
    TMPDIR: temporary,
    TEMP: temporary,
    TMP: temporary,
  };
  // 声は作り直し、VOICEVOX は取得済みのものを使う
  Deno.mkdirSync(cacheDir(env), { recursive: true });
  Deno.symlinkSync(await fetchVoicevox(true), join(cacheDir(env), "voicevox"), {
    type: "junction",
  });
  try {
    await test(async (...args) => {
      const { code, stdout, stderr } = await new Deno.Command(resolve(exe!), {
        args,
        cwd: dir,
        env,
      }).output();
      const [out, error] = [stdout, stderr].map((bytes) => new TextDecoder().decode(bytes));
      assert.equal(code, 0, `${args.join(" ")}\n${out}${error}`);
      return out;
    }, dir);
  } finally {
    Deno.removeSync(dir, { recursive: true });
  }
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

Deno.test({
  name: "実行ファイルで、声を作り、検査し、1 つの HTML にできる",
  ignore: !exe,
  fn: () =>
    withProject(async (owlcast, dir) => {
      assert.match(await owlcast("voice", "order-system", "--accept-voicevox-terms"), /3 文の声/);
      await owlcast("check", "order-system");
      await owlcast("export", "order-system", "-o", "out.html");
      assert.match(Deno.readTextFileSync(join(dir, "out.html")), /<audio src="data:audio\/webm/);
    }),
});

Deno.test({
  name: "実行ファイルで、場面を画像にでき、終わった後にブラウザーと一時フォルダが残らない",
  // GitHub の Linux の arm64 の環境には、Chrome 系のブラウザーがない
  ignore: !exe || os === "linux" && arch === "aarch64",
  fn: () =>
    withProject(async (owlcast, dir) => {
      const files = (await owlcast("shot", "order-system", "-o", "shots")).trim().split("\n");
      for (const file of files) assert.ok(Deno.statSync(join(dir, file)).size > 1000, file);
      assert.deepEqual(
        [...Deno.readDirSync(join(dir, "t"))].map(({ name }) => name)
          .filter((name) => name.startsWith("owlcast-shot-")),
        [],
      );
      const left = (await processes()).split("\n").filter((line) => line.includes("owlcast-shot-"))
        .filter((line) => line.includes(dir));
      assert.deepEqual(left, []);
    }),
});
