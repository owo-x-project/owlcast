// owldex-test: check.screenshots
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import process from "node:process";
import { afterAll, test } from "vitest";
import { assets } from "../src/assets.ts";
import { findBrowser, openBrowser, removeBusy, settled } from "../src/check/browser.ts";
import { makeShots } from "../src/check/shot.ts";
import type { Guide } from "../src/model/types.ts";
import { loadFiles, script, small } from "./guides.ts";

// 同時に動くほかのブラウザーの一時ファイルを数えないよう、このテストだけの置き場を使う
const temporary = mkdtempSync(join(tmpdir(), "shot-test-"));
afterAll(() => rmSync(temporary, { recursive: true }));
for (const name of ["TMPDIR", "TMP", "TEMP"]) process.env[name] = temporary;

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
  /** 一覧ごとの、載せた画像の上に書いた文字 */
  const sheets: string[][] = [];
  const open = (_html: string) =>
    Promise.resolve({
      capture: (scene: number, time: number, option: string | null) => {
        asked.push([scene, time, option]);
        return Promise.resolve(new Uint8Array([1]));
      },
      sheet: (html: string) => {
        sheets.push([...html.matchAll(/<figcaption>(.*?)<\/figcaption>/g)].map(([, text]) => text));
        return Promise.resolve(new Uint8Array([2]));
      },
      close: () => Promise.resolve(),
    });
  return { asked, sheets, open };
}
/** ブラウザーが使った一時のもの */
const leftovers = () =>
  files(tmpdir()).filter((name) => /^owlcast-shot-|^(org\.chromium|com\.google)\./i.test(name));
const files = (dir: string) => readdirSync(dir).sort();

test("すべての場面を、文を話し終える時刻で画像にし、変わっていなければブラウザーも開かない", async () => {
  const dir = mkdtempSync(join(tmpdir(), "owlcast-test-"));
  const { asked, open } = fakeBrowser();
  const made = await makeShots(twoScenes(), "demo", seconds, `${dir}/shots`, [], open);
  assert.deepEqual(
    made.files.map((file) => file.slice(dir.length + 7)),
    ["demo.item.one.1.png", "demo.item.one.2.png", "demo.item.two.1.png", "demo.item.two.2.png"],
  );
  assert.deepEqual(made.sheets, [`${dir}/shots/demo.sheet.1.png`]);
  assert.deepEqual(asked, [
    [0, 3, null],
    [0, 6.32, null],
    [1, 3, null],
    [1, 6.32, null],
  ]);
  const again = await makeShots(twoScenes(), "demo", seconds, `${dir}/shots`, [], () => {
    throw new Error("開いた");
  });
  assert.deepEqual(again, { files: [], sheets: [] });
  rmSync(dir, { recursive: true });
});

test("姿の変わった場面だけを作り直し、なくなった文と場面の画像を消す", async () => {
  const dir = mkdtempSync(join(tmpdir(), "owlcast-test-"));
  const { asked, open } = fakeBrowser();
  await makeShots(twoScenes(), "demo", seconds, dir, [], open);
  writeFileSync(`${dir}/memo.png`, "ユーザーのファイル");
  asked.length = 0;
  // 2 つ目の場面の、後の文をなくす
  const shorter = twoScenes((t) => t.slice(0, t.lastIndexOf("      - metan")));
  await makeShots(shorter, "demo", seconds, dir, [], open);
  assert.deepEqual(asked, [[1, 3, null]]);
  assert.deepEqual(files(dir), [
    "demo.item.one.1.png",
    "demo.item.one.2.png",
    "demo.item.two.1.png",
    "demo.sheet.1.png",
    "memo.png",
    "shots.json",
  ]);
  const one = twoScenes((t) => t.slice(0, t.indexOf("  - id: two")));
  await makeShots(one, "demo", seconds, dir, [], open);
  assert.deepEqual(files(dir), [
    "demo.item.one.1.png",
    "demo.item.one.2.png",
    "demo.sheet.1.png",
    "memo.png",
    "shots.json",
  ]);
  // 図が変われば、その図を使う場面をすべて作り直す
  asked.length = 0;
  const map = small("figures/map.yaml").replace("label: 処理", "label: 新しい処理");
  await makeShots(
    twoScenes(undefined, { "demo/figures/map.yaml": map }),
    "demo",
    seconds,
    dir,
    [],
    open,
  );
  assert.equal(asked.length, 4);
  rmSync(dir, { recursive: true });
});

test("字幕の横と上の段に出るものが変われば、画像を作り直す", async () => {
  const dir = mkdtempSync(join(tmpdir(), "owlcast-test-"));
  const { asked, open } = fakeBrowser();
  const make = (guide: Guide) => makeShots(guide, "demo", seconds, dir, [], open);
  await make(twoScenes());
  const line = (guide: Guide) => guide.items.item.scenes[0].lines[0];
  for (const change of [
    (guide: Guide) => (line(guide).basis = "decision"),
    (guide: Guide) => (line(guide).faq = "x"),
    (guide: Guide) => (line(guide).terms = [{ phrase: "ど", term: "ど" }]),
    (guide: Guide) => (guide.items.item.scenes[0].evidence = ["x"]),
    (guide: Guide) => (guide.options = [{ id: "x", name: "案" }]),
    (guide: Guide) => (guide["open-items"] = { x: { title: "x", when: "later" } }),
  ]) {
    asked.length = 0;
    const guide = twoScenes();
    change(guide);
    await make(guide);
    assert.ok(
      asked.some(([scene]) => scene === 0),
      `${change}`,
    );
    await make(twoScenes());
  }
  rmSync(dir, { recursive: true });
});

test("ページのひな型が変われば、すべての画像を作り直す", async () => {
  const dir = mkdtempSync(join(tmpdir(), "owlcast-test-"));
  const { asked, open } = fakeBrowser();
  await makeShots(twoScenes(), "demo", seconds, dir, [], open);
  asked.length = 0;
  // ひな型の文面はテストから替えられないので、ひな型だけが入れる、操作のアイコンを替える
  const { play } = assets.icons;
  assets.icons.play = assets.icons.pause;
  try {
    await makeShots(twoScenes(), "demo", seconds, dir, [], open);
  } finally {
    assets.icons.play = play;
  }
  assert.equal(asked.length, 4);
  rmSync(dir, { recursive: true });
});

test("ほかの時刻の動きやほかの場面を直しても、姿が変わるなら、画像を作り直す", async () => {
  const options = (small: string) =>
    `options:\n  - {id: small, name: ${small}}\n  - {id: large, name: 分ける}\n`;
  const guideOf = (item: string) => ({
    "demo/guide.yaml": small("guide.yaml") + options("まとめる"),
    "demo/scripts/item.yaml": item,
  });
  const asking = small("scripts/item.yaml");
  const second = asking
    .slice(asking.indexOf("  - id: one"), asking.indexOf("      - metan"))
    .replace("id: one", "id: two");
  const plain = script(["focus: a"]);
  const cases: [string, string, string][] = [
    // メモが消えた後も、メモの場所は空いている
    [
      "消えるメモ",
      plain,
      script(["focus: a", "sequence: [{note: {title: 題}}, {wait: 1}, {clear: true}]"]),
    ],
    // 図は同じでも、上の段で選ばれている案が違う
    ["台詞の案", script(["option: small"]), script(["option: large"])],
    // クレジットは、どの場面にも出る
    ["話す人", plain, plain + second],
  ];
  for (const [what, before, after] of cases) {
    const dir = mkdtempSync(join(tmpdir(), "owlcast-test-"));
    const { asked, open } = fakeBrowser();
    for (const item of [before, after]) {
      const { guide, problems } = loadFiles(guideOf(item));
      assert.deepEqual(problems, []);
      asked.length = 0;
      await makeShots(guide!, "demo", seconds, dir, [], open);
    }
    assert.ok(
      asked.some(([scene]) => scene === 0),
      what,
    );
    // どの案でも図が同じなら、案ごとには作らない
    assert.ok(existsSync(`${dir}/demo.item.one.1.png`), what);
    rmSync(dir, { recursive: true });
  }
});

test("選んだ場面は、変わっていなくても作る。ない場面なら、ある場面を挙げて止まる", async () => {
  const dir = mkdtempSync(join(tmpdir(), "owlcast-test-"));
  const { asked, open } = fakeBrowser();
  await makeShots(twoScenes(), "demo", seconds, dir, [], open);
  asked.length = 0;
  await makeShots(twoScenes(), "demo", seconds, dir, ["item/two"], open);
  assert.deepEqual(
    asked.map(([scene]) => scene),
    [1, 1],
  );
  assert.equal(files(dir).length, 6);
  await assert.rejects(
    makeShots(twoScenes(), "demo", seconds, dir, ["item/three"], open),
    /item\/three[^]*item\/one[^]*item\/two/,
  );
  rmSync(dir, { recursive: true });
});

test("同じフォルダに別の解説の画像を作っても、前の解説の画像を消さない", async () => {
  const dir = mkdtempSync(join(tmpdir(), "owlcast-test-"));
  const { open } = fakeBrowser();
  const one = twoScenes((t) => t.slice(0, t.indexOf("  - id: two")));
  await makeShots(one, "demo", seconds, dir, [], open);
  await makeShots(one, "other", seconds, dir, [], open);
  assert.deepEqual(files(dir), [
    "demo.item.one.1.png",
    "demo.item.one.2.png",
    "demo.sheet.1.png",
    "other.item.one.1.png",
    "other.item.one.2.png",
    "other.sheet.1.png",
    "shots.json",
  ]);
  assert.deepEqual(await makeShots(one, "demo", seconds, dir, [], open), {
    files: [],
    sheets: [],
  });
  rmSync(dir, { recursive: true });
});

test("前の記録が壊れていれば、画像を作る前に、直す所を伝えて止まる", async () => {
  const dir = mkdtempSync(join(tmpdir(), "owlcast-test-"));
  const { asked, open } = fakeBrowser();
  for (const broken of ['{"demo.item.one": {', "null", "[]"]) {
    writeFileSync(`${dir}/shots.json`, broken);
    await assert.rejects(
      makeShots(twoScenes(), "demo", seconds, dir, [], open),
      (error: Error) => error.message.includes(`${dir}/shots.json`) && /消/.test(error.message),
      broken,
    );
  }
  assert.deepEqual([asked, files(dir)], [[], ["shots.json"]]);
  rmSync(dir, { recursive: true });
});

test("案で姿の変わる場面は、案ごとに作る", async () => {
  const dir = mkdtempSync(join(tmpdir(), "owlcast-test-"));
  const { open } = fakeBrowser();
  const guide = twoScenes((t) => t.replace(/(id: two\n {4}figure: )map/, "$1plan"), {
    "demo/guide.yaml":
      small("guide.yaml") +
      "options:\n  - {id: small, name: まとめる}\n  - {id: large, name: 分ける}\n",
    "demo/figures/plan.yaml": small("figures/map.yaml"),
    "demo/figures/plan.large.yaml":
      "type: diagram\nextends: map\nnodes:\n  - {id: d, at: [880, 400], label: 控え}\n",
  });
  await makeShots(guide, "demo", seconds, dir, [], open);
  assert.deepEqual(files(dir), [
    "demo.item.one.1.png",
    "demo.item.one.2.png",
    "demo.item.two.large.1.png",
    "demo.item.two.large.2.png",
    "demo.item.two.small.1.png",
    "demo.item.two.small.2.png",
    "demo.sheet.1.png",
    "shots.json",
  ]);
  rmSync(dir, { recursive: true });
});

/** 案のある項目と、案のない項目を持つ解説。name は、案のある項目の案の名前 */
function ownOptions(name = "まとめる"): Guide {
  const item = small("scripts/item.yaml");
  const { guide, problems } = loadFiles({
    "demo/guide.yaml": small("guide.yaml").replace("[item]", "[item, own]"),
    "demo/scripts/own.yaml":
      item.replace("figure: map", "figure: plan") +
      `options:\n  - {id: small, name: ${name}}\n  - {id: large, name: 分ける}\n`,
    "demo/figures/plan.small.yaml": small("figures/map.yaml"),
    "demo/figures/plan.large.yaml":
      "type: diagram\nextends: map\nnodes:\n  - {id: d, at: [880, 400], label: 控え}\n",
  });
  assert.deepEqual(problems, []);
  return guide!;
}

// owldex-test: guide.compare-options
test("案のある項目だけ、案ごとに画像を作る", async () => {
  const dir = mkdtempSync(join(tmpdir(), "owlcast-test-"));
  const { asked, sheets, open } = fakeBrowser();
  await makeShots(ownOptions(), "demo", seconds, dir, [], open);
  assert.deepEqual(
    asked.map(([scene, , option]) => [scene, option]),
    [
      [0, null],
      [0, null],
      [1, "small"],
      [1, "small"],
      [1, "large"],
      [1, "large"],
    ],
  );
  assert.deepEqual(sheets, [
    [
      ...labels("one", 2),
      ...["まとめる", "分ける"].flatMap((name) => [`own/one 1 ${name}`, `own/one 2 ${name}`]),
    ],
  ]);
  rmSync(dir, { recursive: true });
});

test("その項目にない案の列を持つ表では、案ごとに分けず、1 度だけ画像を作る", async () => {
  const dir = mkdtempSync(join(tmpdir(), "owlcast-test-"));
  const { asked, open } = fakeBrowser();
  const { guide, problems } = loadFiles({
    "demo/guide.yaml": `${small("guide.yaml")}options:\n  - {id: old, name: 前}\n`,
    "demo/scripts/item.yaml":
      "title: 項目\nscenes:\n  - id: one\n    figure: list\n    lines:\n      - metan: 遅いわ。\n" +
      "options:\n  - {id: small, name: まとめる}\n  - {id: large, name: 分ける}\n",
    "demo/figures/list.yaml":
      "type: table\ntitle: 表\ncolumns:\n  - {id: x, label: 前, option: old}\n" +
      "rows:\n  - {id: r, label: 速さ, cells: [遅い]}\n",
  });
  assert.deepEqual(problems, []);
  await makeShots(guide!, "demo", seconds, dir, [], open);
  assert.equal(asked.length, 1);
  rmSync(dir, { recursive: true });
});

test("項目の案の名前を変えると、その項目の画像だけを作り直す", async () => {
  const dir = mkdtempSync(join(tmpdir(), "owlcast-test-"));
  const { asked, open } = fakeBrowser();
  await makeShots(ownOptions(), "demo", seconds, dir, [], open);
  asked.length = 0;
  await makeShots(ownOptions("1 か所に置く"), "demo", seconds, dir, [], open);
  assert.deepEqual(
    asked.map(([scene]) => scene),
    [1, 1, 1, 1],
  );
  rmSync(dir, { recursive: true });
});

/** 文 7 つの場面と、文 6 つの場面。change で台本を書き換える */
const thirteenLines = (change = (text: string) => text) =>
  twoScenes((text) => {
    const more = (count: number) =>
      Array.from({ length: count }, (_, i) => `      - metan: 続き ${i + 1}\n`).join("");
    const at = text.indexOf("  - id: two");
    return change(`${text.slice(0, at)}${more(5)}${text.slice(at)}${more(4)}`);
  });
const labels = (scene: string, count: number) =>
  Array.from({ length: count }, (_, i) => `item/${scene} ${i + 1}`);

test("12 文ごとに 1 枚の一覧にし、目次の順に並べる", async () => {
  const dir = mkdtempSync(join(tmpdir(), "owlcast-test-"));
  const { sheets, open } = fakeBrowser();
  const made = await makeShots(thirteenLines(), "demo", seconds, dir, [], open);
  assert.deepEqual(made.sheets, [`${dir}/demo.sheet.1.png`, `${dir}/demo.sheet.2.png`]);
  assert.ok(made.sheets.every((file) => existsSync(file)));
  assert.equal(made.files.length, 13);
  assert.deepEqual(sheets, [[...labels("one", 7), ...labels("two", 5)], ["item/two 6"]]);
  rmSync(dir, { recursive: true });
});

test("直した場面だけを、新しい一覧に載せ、前の一覧を消す", async () => {
  const dir = mkdtempSync(join(tmpdir(), "owlcast-test-"));
  const { sheets, open } = fakeBrowser();
  await makeShots(thirteenLines(), "demo", seconds, dir, [], open);
  // 一覧の後に、残っていたものがあっても消す。記録を消してやり直すと、記録にない一覧が残る
  writeFileSync(`${dir}/demo.sheet.3.png`, "前の一覧");
  sheets.length = 0;
  const changed = thirteenLines((t) => t.replace(/続き 4\n$/, "直した\n"));
  const made = await makeShots(changed, "demo", seconds, dir, [], open);
  assert.deepEqual(made.sheets, [`${dir}/demo.sheet.1.png`]);
  assert.deepEqual(sheets, [labels("two", 6)]);
  assert.deepEqual(
    files(dir).filter((name) => name.includes("sheet")),
    ["demo.sheet.1.png"],
  );
  rmSync(dir, { recursive: true });
});

test("変わった場面がなければ、前の一覧を残し、ブラウザーを開かない", async () => {
  const dir = mkdtempSync(join(tmpdir(), "owlcast-test-"));
  await makeShots(thirteenLines(), "demo", seconds, dir, [], fakeBrowser().open);
  const before = files(dir);
  const made = await makeShots(thirteenLines(), "demo", seconds, dir, [], () => {
    throw new Error("開いた");
  });
  assert.deepEqual(made, { files: [], sheets: [] });
  assert.deepEqual(files(dir), before);
  rmSync(dir, { recursive: true });
});

test("一覧がないまま止まっていたら、すべての文を載せて作る", async () => {
  const dir = mkdtempSync(join(tmpdir(), "owlcast-test-"));
  const { asked, sheets, open } = fakeBrowser();
  const make = (scenes: string[] = [], guide = twoScenes()) =>
    makeShots(guide, "demo", seconds, dir, scenes, open);
  const every = [...labels("one", 2), ...labels("two", 2)];
  await make();
  const record = `${dir}/shots.json`;
  const { "demo.sheet": _, ...rest } = JSON.parse(readFileSync(record, "utf8"));
  for (const lose of [
    () => writeFileSync(record, JSON.stringify(rest)),
    () => rmSync(`${dir}/demo.sheet.1.png`),
  ]) {
    lose();
    [asked.length, sheets.length] = [0, 0];
    const made = await make();
    assert.deepEqual([asked, sheets], [[], [every]]);
    assert.deepEqual([made.files.length, made.sheets.length], [4, 1]);
  }
  // 場面を選んでいれば、選んだ場面だけを載せる
  writeFileSync(record, JSON.stringify(rest));
  sheets.length = 0;
  await make(["item/two"]);
  assert.deepEqual(sheets, [labels("two", 2)]);
  // その次に場面を選ばなければ、止まった回の画像も載せる
  sheets.length = 0;
  await make();
  assert.deepEqual(sheets, [every]);

  // 作っている途中で止まったときは、前の一覧も残っていない
  const changed = twoScenes((t) => t.replaceAll("metan: ", "metan: では、"));
  let left = 3;
  await assert.rejects(
    makeShots(changed, "demo", seconds, dir, [], async (html) => ({
      ...(await open(html)),
      capture: () => (left-- ? Promise.resolve(new Uint8Array([1])) : Promise.reject("止まった")),
    })),
  );
  assert.ok(!existsSync(`${dir}/demo.sheet.1.png`));
  [asked.length, sheets.length] = [0, 0];
  await make([], changed);
  assert.deepEqual(
    asked.map(([scene]) => scene),
    [1, 1],
  );
  assert.deepEqual(sheets, [every]);
  rmSync(dir, { recursive: true });
});

test("別の解説の一覧を消さない", async () => {
  const dir = mkdtempSync(join(tmpdir(), "owlcast-test-"));
  const { open } = fakeBrowser();
  const make = (name: string, scenes: string[] = []) =>
    makeShots(twoScenes(), name, seconds, dir, scenes, open);
  // 名前の前半が同じ解説
  await make("demo-sheet");
  await make("demo");
  await make("demo", ["item/one"]);
  assert.deepEqual(
    files(dir).filter((name) => name.includes(".sheet.")),
    ["demo-sheet.sheet.1.png", "demo.sheet.1.png"],
  );
  assert.deepEqual(await make("demo-sheet"), { files: [], sheets: [] });
  rmSync(dir, { recursive: true });
});

test("sheet という名前の項目の画像と、一覧を取り違えない", async () => {
  const dir = mkdtempSync(join(tmpdir(), "owlcast-test-"));
  const { sheets, open } = fakeBrowser();
  const guideOf = (item: string) => {
    const { guide, problems } = loadFiles({
      "demo/guide.yaml": small("guide.yaml").replace("[item]", `[${item}]`),
      [`demo/scripts/${item}.yaml`]: small("scripts/item.yaml").replace("id: one", 'id: "1"'),
    });
    assert.deepEqual(problems, []);
    return guide!;
  };
  await makeShots(guideOf("sheet"), "demo", seconds, dir, [], open);
  await makeShots(guideOf("sheet"), "demo", seconds, dir, ["sheet/1"], open);
  assert.deepEqual(files(dir), [
    "demo.sheet.1.1.png",
    "demo.sheet.1.2.png",
    "demo.sheet.1.png",
    "shots.json",
  ]);
  assert.deepEqual(sheets[1], ["sheet/1 1", "sheet/1 2"]);
  await makeShots(guideOf("item"), "demo", seconds, dir, [], open);
  assert.ok(!existsSync(`${dir}/demo.sheet.1.1.png`));
  rmSync(dir, { recursive: true });
});

test("案の名前の記号は、一覧のページでも文字として出る", async () => {
  const dir = mkdtempSync(join(tmpdir(), "owlcast-test-"));
  const { sheets, open } = fakeBrowser();
  const guide = twoScenes((t) => t.replace(/(id: two\n {4}figure: )map/, "$1plan"), {
    "demo/guide.yaml":
      small("guide.yaml") + 'options:\n  - {id: small, name: "A<B"}\n  - {id: large, name: C&D}\n',
    "demo/figures/plan.yaml": small("figures/map.yaml"),
    "demo/figures/plan.large.yaml":
      "type: diagram\nextends: map\nnodes:\n  - {id: d, at: [880, 400], label: 控え}\n",
  });
  await makeShots(guide, "demo", seconds, dir, [], open);
  assert.deepEqual(sheets, [
    [
      // どの案でも同じ場面には、案の名前を付けない
      ...labels("one", 2),
      ...labels("two", 2).map((label) => `${label} A&lt;B`),
      ...labels("two", 2).map((label) => `${label} C&amp;D`),
    ],
  ]);
  rmSync(dir, { recursive: true });
});

test("ブラウザーは、環境変数、Chrome、Chromium、Edge、Brave の順に探す", () => {
  const find = (os: NodeJS.Platform, env: Record<string, string>, ...files: string[]) =>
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
  const edge64 = "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe";
  // Windows の環境変数は、大文字と小文字が混ざった名前で返る
  assert.equal(find("win32", { "ProgramFiles(x86)": "C:\\Program Files (x86)" }, edge64), edge64);
  const chrome = "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";
  assert.equal(find("win32", { PROGRAMFILES: "C:\\Program Files" }, chrome), chrome);
});

test("始めの 1 枚は、続けて 2 枚が同じになるまで撮り直し、同じにならなければ止まる", async () => {
  const from =
    (...shots: number[]) =>
    () =>
      Promise.resolve(new Uint8Array([shots.shift()!]));
  assert.deepEqual(await settled(from(1, 2, 3, 3, 4)), new Uint8Array([3]));
  let count = 0;
  await assert.rejects(
    settled(() => Promise.resolve(new Uint8Array([count++]))),
    /画像が定まりません/,
  );
  assert.equal(count, 10);
});

test("起動できないブラウザーを指しても、一時フォルダを残さない", async () => {
  const before = leftovers();
  await assert.rejects(openBrowser(tmpdir(), "<p></p>"), /起動できませんでした/);
  // Windows で .cmd を渡したときと同じく、spawn がその場で投げる
  await assert.rejects(openBrowser("\0", "<p></p>"), /起動できませんでした/);
  assert.deepEqual(leftovers(), before);
});

test("使用中で消せない一時フォルダは、消せるまで試し、消せなくても失敗にしない", async () => {
  let tries = 0;
  const busy = (until: number) => () => {
    if (++tries < until) throw new Error("EBUSY");
  };
  await removeBusy("dir", busy(3), 1);
  assert.equal(tries, 3);
  await removeBusy("dir", busy(Infinity), 1);
  assert.ok(tries > 10);
});
