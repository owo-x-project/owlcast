// ページに入れる JavaScript と CSS、アイコン、ライセンスの文面、VOICEVOX の案内を dist/assets.json にまとめる。
// lucide-static は丸ごと入れると 60 MB あるため、使う部分だけを先に取り出しておく。
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
const lucide = (file: string) => read(import.meta.resolve(`lucide-static/${file}`));

const { outputFiles } = await build({
  entryPoints: [fileURLToPath(new URL("../src/viewer/main.ts", import.meta.url))],
  bundle: true,
  charset: "utf8",
  format: "iife",
  minify: true,
  target: "es2022",
  write: false,
});

const assets = {
  script: outputFiles[0].text,
  style: read("../src/viewer/style.css"),
  icons: JSON.parse(lucide("icon-nodes.json")),
  notices:
    `owlcast (MIT OR Apache-2.0)\n\n${read("../../../LICENSE-MIT")}\n` +
    `Lucide https://lucide.dev/\n\n${lucide("LICENSE")}`,
  // 起動スクリプトも、Node.js がないときに同じものを出す
  voicevox: read("../../../plugin/owlcast/bin/voicevox.txt").trimEnd(),
};
mkdirSync(new URL("../dist/", import.meta.url), { recursive: true });
writeFileSync(new URL("../dist/assets.json", import.meta.url), JSON.stringify(assets));
