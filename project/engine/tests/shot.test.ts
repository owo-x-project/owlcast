// owldex-test: check.screenshots
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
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
/** ブラウザーが使った一時のもの */
const leftovers = () =>
  files(tmpdir()).filter((name) => /^owlcast-shot-|^(org\.chromium|com\.google)\./i.test(name));
const files = (dir: string) => readdirSync(dir).sort();

test("すべての場面を、文を話し終える時刻で画像にし、変わっていなければブラウザーも開かない", async () => {
  const dir = mkdtempSync(join(tmpdir(), "owlcast-test-"));
  const { asked, open } = fakeBrowser();
  const made = await makeShots(twoScenes(), "demo", seconds, `${dir}/shots`, [], open);
  assert.deepEqual(
    made.map((file) => file.slice(dir.length + 7)),
    ["demo.item.one.1.png", "demo.item.one.2.png", "demo.item.two.1.png", "demo.item.two.2.png"],
  );
  assert.deepEqual(asked, [
    [0, 3, null],
    [0, 6.32, null],
    [1, 3, null],
    [1, 6.32, null],
  ]);
  const again = await makeShots(twoScenes(), "demo", seconds, `${dir}/shots`, [], () => {
    throw new Error("開いた");
  });
  assert.deepEqual(again, []);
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
    "memo.png",
    "shots.json",
  ]);
  const one = twoScenes((t) => t.slice(0, t.indexOf("  - id: two")));
  await makeShots(one, "demo", seconds, dir, [], open);
  assert.deepEqual(files(dir), [
    "demo.item.one.1.png",
    "demo.item.one.2.png",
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
  assert.equal(files(dir).length, 5);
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
    "other.item.one.1.png",
    "other.item.one.2.png",
    "shots.json",
  ]);
  assert.deepEqual(await makeShots(one, "demo", seconds, dir, [], open), []);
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
    "shots.json",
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
