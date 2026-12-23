// owldex-impl: distribution.one-build
// どの環境でも同じ、1 つの dist/owlcast.mjs にまとめる。声の圧縮に使う wasm は、隣に置く
import { execFileSync } from "node:child_process";
import { copyFileSync } from "node:fs";
import process from "node:process";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const dist = new URL("../dist/", import.meta.url);
const outfile = fileURLToPath(new URL("owlcast.mjs", dist));
await build({
  entryPoints: [fileURLToPath(new URL("../src/main.ts", import.meta.url))],
  outfile,
  // 依存の中の CommonJS が使う require と __dirname は、ES モジュールにはないので、足す
  banner: {
    js: `import { createRequire as requireFrom } from "node:module";
const require = requireFrom(import.meta.url), __dirname = import.meta.dirname;`,
  },
  bundle: true,
  charset: "utf8",
  format: "esm",
  minify: true,
  platform: "node",
  // 使える中で最も古い Node.js
  target: "node22.21",
});
for (const wasm of ["opus.wasm", "simd.wasm"]) {
  copyFileSync(new URL(import.meta.resolve(`@evan/opus/wasm/${wasm}`)), new URL(wasm, dist));
}
// まとめ方の誤りは、ソースを直接動かす単体のテストでは分からないので、起動できることを確かめる
execFileSync(process.execPath, [outfile, "--help"]);
