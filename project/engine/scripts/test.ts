// tests/ の直下のテストを、CPU の数だけ並べて流す。環境変数を書き換えるテストがあるので、ファイルごとにプロセスを分ける。
const files = [...Deno.readDirSync("tests")].map(({ name }) => name)
  .filter((name) => name.endsWith("_test.ts")).sort();
/** 声を実際の時間で鳴らす。混んでいると鳴り始めが遅れて失敗するので、最後に 1 つだけで流す */
const ALONE = "chrome_test.ts";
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
const together = files.filter((name) => name !== ALONE);
await Promise.all(Array.from({ length: navigator.hardwareConcurrency }, () => run(together)));
await run(files.filter((name) => name === ALONE));
if (failed) console.error(`${failed} 個のファイルで失敗しました`);
Deno.exit(failed ? 1 : 0);
