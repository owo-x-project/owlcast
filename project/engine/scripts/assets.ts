// ページに入れる JavaScript と CSS、アイコン、ライセンスの文面を dist/assets.json にまとめる。
// 実行ファイルの中ではバンドルできず、lucide-static は丸ごと入れると 60 MB あるため、先に作っておく。
const read = (path: string) => Deno.readTextFile(new URL(path, import.meta.url));
const lucide = (file: string) => read(import.meta.resolve(`lucide-static/${file}`));

const { success, stdout, stderr } = await new Deno.Command(Deno.execPath(), {
  args: ["bundle", "--quiet", "--platform=browser", "--format=iife", "--minify"]
    .concat(new URL("../src/viewer/main.ts", import.meta.url).pathname),
}).output();
if (!success) throw new Error(new TextDecoder().decode(stderr));

const assets = {
  script: new TextDecoder().decode(stdout),
  style: await read("../src/viewer/style.css"),
  icons: JSON.parse(await lucide("icon-nodes.json")),
  notices: `owlcast (MIT OR Apache-2.0)\n\n${await read("../../../LICENSE-MIT")}\n` +
    `Lucide https://lucide.dev/\n\n${await lucide("LICENSE")}`,
};
await Deno.mkdir(new URL("../dist", import.meta.url), { recursive: true });
await Deno.writeTextFile(new URL("../dist/assets.json", import.meta.url), JSON.stringify(assets));
