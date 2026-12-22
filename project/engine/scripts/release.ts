// リリースするものを作る。バージョン（1.2.3 の形）を渡すと、5 つの環境の実行ファイルを dist/release/ に置き、
// プラグインの release.txt と plugin.json を書き換える。公開は .github/workflows/release.yml が行う。
// owldex-impl: distribution.platforms
import { createHash } from "node:crypto";

const PLUGIN = `${import.meta.dirname}/../../../plugin/owlcast`;
const OUT = "dist/release";

/** 配るファイルの名前と、deno compile の --target。名前は、起動スクリプトが OS と CPU から決めるものと同じにする */
const TARGETS = {
  "owlcast-linux-x86_64": "x86_64-unknown-linux-gnu",
  "owlcast-linux-aarch64": "aarch64-unknown-linux-gnu",
  "owlcast-darwin-x86_64": "x86_64-apple-darwin",
  "owlcast-darwin-aarch64": "aarch64-apple-darwin",
  "owlcast-windows-x86_64.exe": "x86_64-pc-windows-msvc",
};

export function releaseText(
  old: string,
  version: string,
  files: { name: string; bytes: Uint8Array }[],
): string {
  const [base] = old.split("\n");
  const sums = files.map(({ name, bytes }) =>
    `${createHash("sha256").update(bytes).digest("hex")}  ${name}\n`
  );
  return `${base.replace(/[^/]*$/, `v${version}`)}\n${sums.join("")}`;
}

if (import.meta.main) {
  const [version] = Deno.args;
  if (!/^\d+\.\d+\.\d+$/.test(version ?? "")) {
    console.error("使い方：deno task release <バージョン>（1.2.3 の形）");
    Deno.exit(2);
  }
  const files = await Promise.all(
    Object.entries(TARGETS).map(async ([name, target]) => {
      const { success, stderr } = await new Deno.Command(Deno.execPath(), {
        args: ["task", "compile", "--target", target, "--output", `${OUT}/${name}`, "src/main.ts"],
      }).output();
      if (!success) throw new Error(`${name}：${new TextDecoder().decode(stderr)}`);
      return { name, bytes: Deno.readFileSync(`${OUT}/${name}`) };
    }),
  );
  const rewrite = (file: string, change: (old: string) => string) =>
    Deno.writeTextFileSync(file, change(Deno.readTextFileSync(file)));
  rewrite(`${PLUGIN}/bin/release.txt`, (old) => releaseText(old, version, files));
  // バージョンが変わらないと、入れてある人のプラグインが更新されない
  rewrite(
    `${PLUGIN}/.claude-plugin/plugin.json`,
    (old) => old.replace(/("version": ")[^"]*/, `$1${version}`),
  );
  console.log(files.map(({ name, bytes }) => `${name} ${bytes.length}`).join("\n"));
}
