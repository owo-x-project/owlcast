// owldex-test: check.screenshots
import assert from "node:assert/strict";
import { tmpdir } from "node:os";
import { findBrowser, openBrowser } from "../src/check/browser.ts";
import { makeShots } from "../src/check/shot.ts";
import type { Guide } from "../src/model/types.ts";
import { loadFiles, small } from "./guides.ts";

/** 場面 2 つの解説。change で台本を書き換える */
function twoScenes(change = (text: string) => text, files: Record<string, string> = {}): Guide {
  const text = small("scripts/item.yaml");
  const second = text.slice(text.indexOf("  - id: one")).replace("id: one", "id: two");
  const { guide, problems } = loadFiles({
    "demo/scripts/item.yaml": change(text + second),
    ...files,
  });
  assert.deepEqual(problems, []);
  return guide!;
}
const seconds = () => 3;

/** 頼まれた所を覚えるだけの、ブラウザーの代わり */
function fakeBrowser() {
  const asked: [number, number, string | null][] = [];
  const open = (_html: string) =>
    Promise.resolve({
      capture: (scene: number, time: number, option: string | null) => {
        asked.push([scene, time, option]);
        return Promise.resolve(new Uint8Array([1]));
      },
      close: () => Promise.resolve(),
    });
  return { asked, open };
}
/** deepEqual は、違うときの表示に何分もかかる */
const same = (a: Uint8Array, b: Uint8Array) =>
  a.length === b.length && a.every((v, i) => v === b[i]);
const files = (dir: string) => [...Deno.readDirSync(dir)].map(({ name }) => name).sort();

Deno.test("すべての場面を、文を話し終える時刻で画像にし、変わっていなければブラウザーも開かない", async () => {
  const dir = Deno.makeTempDirSync();
  const { asked, open } = fakeBrowser();
  const made = await makeShots(twoScenes(), seconds, `${dir}/shots`, [], open);
  assert.deepEqual(made.map((file) => file.slice(dir.length + 7)), [
    "item.one.1.png",
    "item.one.2.png",
    "item.two.1.png",
    "item.two.2.png",
  ]);
  assert.deepEqual(asked, [[0, 3, null], [0, 6.32, null], [1, 3, null], [1, 6.32, null]]);
  const again = await makeShots(twoScenes(), seconds, `${dir}/shots`, [], () => {
    throw new Error("開いた");
  });
  assert.deepEqual(again, []);
  Deno.removeSync(dir, { recursive: true });
});

Deno.test("姿の変わった場面だけを作り直し、なくなった文と場面の画像を消す", async () => {
  const dir = Deno.makeTempDirSync();
  const { asked, open } = fakeBrowser();
  await makeShots(twoScenes(), seconds, dir, [], open);
  Deno.writeTextFileSync(`${dir}/memo.png`, "ユーザーのファイル");
  asked.length = 0;
  // 2 つ目の場面の、後の文をなくす
  const shorter = twoScenes((t) => t.slice(0, t.lastIndexOf("      - metan")));
  await makeShots(shorter, seconds, dir, [], open);
  assert.deepEqual(asked, [[1, 3, null]]);
  assert.deepEqual(files(dir), [
    "item.one.1.png",
    "item.one.2.png",
    "item.two.1.png",
    "memo.png",
    "shots.json",
  ]);
  const one = twoScenes((t) => t.slice(0, t.indexOf("  - id: two")));
  await makeShots(one, seconds, dir, [], open);
  assert.deepEqual(files(dir), ["item.one.1.png", "item.one.2.png", "memo.png", "shots.json"]);
  // 図が変われば、その図を使う場面をすべて作り直す
  asked.length = 0;
  const map = small("figures/map.yaml").replace("label: 処理", "label: 新しい処理");
  await makeShots(twoScenes(undefined, { "demo/figures/map.yaml": map }), seconds, dir, [], open);
  assert.equal(asked.length, 4);
  Deno.removeSync(dir, { recursive: true });
});

Deno.test("選んだ場面は、変わっていなくても作る。ない場面なら、ある場面を挙げて止まる", async () => {
  const dir = Deno.makeTempDirSync();
  const { asked, open } = fakeBrowser();
  await makeShots(twoScenes(), seconds, dir, [], open);
  asked.length = 0;
  await makeShots(twoScenes(), seconds, dir, ["item/two"], open);
  assert.deepEqual(asked.map(([scene]) => scene), [1, 1]);
  assert.equal(files(dir).length, 5);
  await assert.rejects(
    makeShots(twoScenes(), seconds, dir, ["item/three"], open),
    /item\/three[^]*item\/one[^]*item\/two/,
  );
  Deno.removeSync(dir, { recursive: true });
});

Deno.test("案で姿の変わる場面は、案ごとに作る", async () => {
  const dir = Deno.makeTempDirSync();
  const { open } = fakeBrowser();
  const guide = twoScenes(
    (t) => t.replace(/(id: two\n {4}figure: )map/, "$1plan"),
    {
      "demo/guide.yaml": small("guide.yaml") +
        "options:\n  - {id: small, name: まとめる}\n  - {id: large, name: 分ける}\n",
      "demo/figures/plan.yaml": small("figures/map.yaml"),
      "demo/figures/plan.large.yaml":
        "type: diagram\nextends: map\nnodes:\n  - {id: d, at: [880, 400], label: 控え}\n",
    },
  );
  await makeShots(guide, seconds, dir, [], open);
  assert.deepEqual(files(dir), [
    "item.one.1.png",
    "item.one.2.png",
    "item.two.large.1.png",
    "item.two.large.2.png",
    "item.two.small.1.png",
    "item.two.small.2.png",
    "shots.json",
  ]);
  Deno.removeSync(dir, { recursive: true });
});

Deno.test("ブラウザーは、環境変数、Chrome、Chromium、Edge、Brave の順に探す", () => {
  const find = (os: typeof Deno.build.os, env: Record<string, string>, ...files: string[]) =>
    findBrowser(os, env, (file) => files.includes(file));
  assert.equal(find("linux", { PATH: "/a:/b" }, "/b/brave", "/b/chromium"), "/b/chromium");
  assert.equal(find("linux", { PATH: "/a:/b" }, "/b/ls"), undefined);
  assert.equal(
    find("linux", { PATH: "/a", OWLCAST_BROWSER: "/x/own" }, "/x/own", "/a/brave"),
    "/x/own",
  );
  assert.throws(() => find("linux", { OWLCAST_BROWSER: "/x/none" }), /OWLCAST_BROWSER.*\/x\/none/);
  const edge = "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge";
  assert.equal(find("darwin", { HOME: "/Users/a" }, edge), edge);
  const chrome = "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";
  assert.equal(find("windows", { PROGRAMFILES: "C:\\Program Files" }, chrome), chrome);
});

Deno.test({
  name: "入っているブラウザーで、決めた時刻の姿を画像にし、一時のファイルを残さない",
  ignore: !findBrowser(),
  fn: async () => {
    const dir = Deno.makeTempDirSync();
    const temporary = () => files(tmpdir()).filter((name) => name.startsWith("owlcast-shot-"));
    const before = temporary();
    const [first, second] = await makeShots(
      twoScenes(),
      seconds,
      dir,
      ["item/one"],
      (html) => openBrowser(findBrowser()!, html),
    );
    const [a, b] = [first, second].map((file) => Deno.readFileSync(file));
    assert.deepEqual([...a.slice(1, 4)], [..."PNG"].map((c) => c.charCodeAt(0)));
    // 幅は IHDR の初めの 4 バイト
    assert.equal(new DataView(a.buffer).getUint32(16), 1280);
    assert.ok(!same(a, b), "文が替わっても同じ画像になっている");
    assert.deepEqual(temporary(), before);
    Deno.removeSync(dir, { recursive: true });
  },
});

// owldex-test: viewer.boards
Deno.test({
  name: "図に重ねた表は、次の場面に残らない",
  ignore: !findBrowser(),
  fn: async () => {
    const table = "type: table\ntitle: 違い\ncolumns:\n  - {id: x, label: 前}\n" +
      "rows:\n  - {id: r, label: 速さ, cells: [遅い]}\n";
    const guide = twoScenes(
      (t) => t.replace("- focus:", "- show: diff\n          - focus:"),
      { "demo/figures/diff.yaml": table },
    );
    const [dir, plain] = [Deno.makeTempDirSync(), Deno.makeTempDirSync()];
    const open = (html: string) => openBrowser(findBrowser()!, html);
    await Promise.all([
      makeShots(guide, seconds, dir, [], open),
      makeShots(twoScenes(), seconds, plain, [], open),
    ]);
    const second = (from: string) => Deno.readFileSync(`${from}/item.two.1.png`);
    assert.ok(same(second(dir), second(plain)), "前の場面の表が残っている");
    for (const made of [dir, plain]) Deno.removeSync(made, { recursive: true });
  },
});
