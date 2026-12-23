// tests/ の直下のテストを、CPU の数だけ並べて流す。環境変数を書き換えるテストがあるので、ファイルごとにプロセスを分ける。
const files = [...Deno.readDirSync("tests")].map(({ name }) => name)
  .filter((name) => name.endsWith("_test.ts")).sort();
if (!files.length) throw new Error("テストがありません");
let failed = 0;
async function run(files: string[]) {
  for (let name = files.shift(); name; name = files.shift()) {
    const { success, stdout, stderr } = await new Deno.Command(Deno.execPath(), {
      args: ["test", "--allow-all", `tests/${name}`],
      env: Deno.noColor ? {} : { FORCE_COLOR: "1" },
    }).output();
    if (!success) failed++;
    for (const bytes of [stdout, stderr]) console.log(new TextDecoder().decode(bytes));
  }
}
await Promise.all(Array.from({ length: navigator.hardwareConcurrency }, () => run(files)));
if (failed) console.error(`${failed} 個のファイルで失敗しました`);
Deno.exit(failed ? 1 : 0);
