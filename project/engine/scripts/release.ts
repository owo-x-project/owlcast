// リリースするコミットの中身を作る。進める順序は .github/workflows/release.yml にある。
//   npm run release -- <版>            dist/ のエンジンをプラグインに入れ、plugin.json のバージョンを上げる
//   npm run release -- <版> --deliver  使う人に届くよう、marketplace.json の ref と plugin.json を書き換える
// owldex-impl: distribution.same-version
import { copyFileSync, readFileSync, writeFileSync } from "node:fs";
import process from "node:process";

function replaced(text: string, key: string, value: string): string {
  const old = new RegExp(`("${key}": )"[^"]*"`);
  if (!old.test(text)) throw new Error(`"${key}" がありません`);
  return text.replace(old, `$1"${value}"`);
}

/** marketplace.json の ref と、plugin.json のバージョンを書き換えた文面を返す。ほかは変えない */
export const withRef = (marketplace: string, version: string) =>
  replaced(marketplace, "ref", `v${version}`);
export const withVersion = (plugin: string, version: string) =>
  replaced(plugin, "version", version);

if (process.argv[1] === import.meta.filename) {
  const [, , version = "", mode] = process.argv;
  if (!/^\d+\.\d+\.\d+$/.test(version) || (mode && mode !== "--deliver")) {
    console.error("使い方：npm run release -- <1.2.3 の形のバージョン> [--deliver]");
    process.exit(2);
  }
  const root = new URL("../../../", import.meta.url);
  const rewrite = (path: string, change: typeof withRef) => {
    const file = new URL(path, root);
    writeFileSync(file, change(readFileSync(file, "utf8"), version));
  };
  rewrite("plugin/owlcast/.claude-plugin/plugin.json", withVersion);
  if (mode) {
    rewrite(".claude-plugin/marketplace.json", withRef);
  } else {
    const dist = new URL("../dist/", import.meta.url);
    const plugin = new URL("plugin/owlcast/", root);
    for (const file of ["owlcast.mjs", "opus.wasm", "simd.wasm"]) {
      copyFileSync(new URL(file, dist), new URL(`bin/${file}`, plugin));
    }
    const notices = "THIRD-PARTY-LICENSES.txt";
    copyFileSync(new URL(notices, dist), new URL(notices, plugin));
  }
}
