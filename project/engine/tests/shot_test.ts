// owldex-test: check.screenshots
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { assets } from "../src/assets.ts";
import { findBrowser, openBrowser, removeBusy, settled } from "../src/check/browser.ts";
import { exportHtml } from "../src/export/html.ts";
import { makeShots } from "../src/check/shot.ts";
import type { Guide } from "../src/model/types.ts";
import { GUIDES, loadFiles, orderSystem, script, small } from "./guides.ts";

// 同時に動くほかのブラウザーの一時ファイルを数えないよう、このテストだけの置き場を使う
const temporary = Deno.makeTempDirSync({ prefix: "shot-test-" });
Deno.test.afterAll(() => Deno.removeSync(temporary, { recursive: true }));
for (const name of ["TMPDIR", "TMP", "TEMP"]) Deno.env.set(name, temporary);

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
/** ブラウザーが使った一時のもの */
const leftovers = () =>
  files(tmpdir()).filter((name) => /^owlcast-shot-|^(org\.chromium|com\.google)\./i.test(name));
const files = (dir: string) => [...Deno.readDirSync(dir)].map(({ name }) => name).sort();

Deno.test("すべての場面を、文を話し終える時刻で画像にし、変わっていなければブラウザーも開かない", async () => {
  const dir = Deno.makeTempDirSync();
  const { asked, open } = fakeBrowser();
  const made = await makeShots(twoScenes(), "demo", seconds, `${dir}/shots`, [], open);
  assert.deepEqual(made.map((file) => file.slice(dir.length + 7)), [
    "demo.item.one.1.png",
    "demo.item.one.2.png",
    "demo.item.two.1.png",
    "demo.item.two.2.png",
  ]);
  assert.deepEqual(asked, [[0, 3, null], [0, 6.32, null], [1, 3, null], [1, 6.32, null]]);
  const again = await makeShots(twoScenes(), "demo", seconds, `${dir}/shots`, [], () => {
    throw new Error("開いた");
  });
  assert.deepEqual(again, []);
  Deno.removeSync(dir, { recursive: true });
});

Deno.test("姿の変わった場面だけを作り直し、なくなった文と場面の画像を消す", async () => {
  const dir = Deno.makeTempDirSync();
  const { asked, open } = fakeBrowser();
  await makeShots(twoScenes(), "demo", seconds, dir, [], open);
  Deno.writeTextFileSync(`${dir}/memo.png`, "ユーザーのファイル");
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
  Deno.removeSync(dir, { recursive: true });
});

Deno.test("字幕の横と上の段に出るものが変われば、画像を作り直す", async () => {
  const dir = Deno.makeTempDirSync();
  const { asked, open } = fakeBrowser();
  const make = (guide: Guide) => makeShots(guide, "demo", seconds, dir, [], open);
  await make(twoScenes());
  const line = (guide: Guide) => guide.items.item.scenes[0].lines[0];
  for (
    const change of [
      (guide: Guide) => line(guide).basis = "decision",
      (guide: Guide) => line(guide).faq = "x",
      (guide: Guide) => line(guide).terms = [{ phrase: "ど", term: "ど" }],
      (guide: Guide) => guide.items.item.scenes[0].evidence = ["x"],
      (guide: Guide) => guide.options = [{ id: "x", name: "案" }],
      (guide: Guide) => guide["open-items"] = { x: { title: "x", when: "later" } },
    ]
  ) {
    asked.length = 0;
    const guide = twoScenes();
    change(guide);
    await make(guide);
    assert.ok(asked.some(([scene]) => scene === 0), `${change}`);
    await make(twoScenes());
  }
  Deno.removeSync(dir, { recursive: true });
});

Deno.test("ページのひな型が変われば、すべての画像を作り直す", async () => {
  const dir = Deno.makeTempDirSync();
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
  Deno.removeSync(dir, { recursive: true });
});

Deno.test("ほかの時刻の動きやほかの場面を直しても、姿が変わるなら、画像を作り直す", async () => {
  const options = (small: string) =>
    `options:\n  - {id: small, name: ${small}}\n  - {id: large, name: 分ける}\n`;
  const guideOf = (item: string) => ({
    "demo/guide.yaml": small("guide.yaml") + options("まとめる"),
    "demo/scripts/item.yaml": item,
  });
  const asking = small("scripts/item.yaml");
  const second = asking.slice(asking.indexOf("  - id: one"), asking.indexOf("      - metan"))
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
    const dir = Deno.makeTempDirSync();
    const { asked, open } = fakeBrowser();
    for (const item of [before, after]) {
      const { guide, problems } = loadFiles(guideOf(item));
      assert.deepEqual(problems, []);
      asked.length = 0;
      await makeShots(guide!, "demo", seconds, dir, [], open);
    }
    assert.ok(asked.some(([scene]) => scene === 0), what);
    // どの案でも図が同じなら、案ごとには作らない
    assert.ok(existsSync(`${dir}/demo.item.one.1.png`), what);
    Deno.removeSync(dir, { recursive: true });
  }
});

Deno.test("選んだ場面は、変わっていなくても作る。ない場面なら、ある場面を挙げて止まる", async () => {
  const dir = Deno.makeTempDirSync();
  const { asked, open } = fakeBrowser();
  await makeShots(twoScenes(), "demo", seconds, dir, [], open);
  asked.length = 0;
  await makeShots(twoScenes(), "demo", seconds, dir, ["item/two"], open);
  assert.deepEqual(asked.map(([scene]) => scene), [1, 1]);
  assert.equal(files(dir).length, 5);
  await assert.rejects(
    makeShots(twoScenes(), "demo", seconds, dir, ["item/three"], open),
    /item\/three[^]*item\/one[^]*item\/two/,
  );
  Deno.removeSync(dir, { recursive: true });
});

Deno.test("同じフォルダに別の解説の画像を作っても、前の解説の画像を消さない", async () => {
  const dir = Deno.makeTempDirSync();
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
  Deno.removeSync(dir, { recursive: true });
});

Deno.test("前の記録が壊れていれば、画像を作る前に、直す所を伝えて止まる", async () => {
  const dir = Deno.makeTempDirSync();
  const { asked, open } = fakeBrowser();
  for (const broken of ['{"demo.item.one": {', "null", "[]"]) {
    Deno.writeTextFileSync(`${dir}/shots.json`, broken);
    await assert.rejects(
      makeShots(twoScenes(), "demo", seconds, dir, [], open),
      (error: Error) => error.message.includes(`${dir}/shots.json`) && /消/.test(error.message),
      broken,
    );
  }
  assert.deepEqual([asked, files(dir)], [[], ["shots.json"]]);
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
  Deno.removeSync(dir, { recursive: true });
});

Deno.test("ブラウザーは、環境変数、Chrome、Chromium、Edge、Brave の順に探す", () => {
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

Deno.test({
  name: "入っているブラウザーで、決めた時刻の姿を画像にし、一時のファイルを残さない",
  ignore: !findBrowser(),
  fn: async () => {
    const dir = Deno.makeTempDirSync();
    const temporary = () => leftovers();
    const before = temporary();
    const [first, second] = await makeShots(
      twoScenes(),
      "demo",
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

Deno.test({
  name: "ノードの名前が constructor でも、画像にできる",
  ignore: !findBrowser(),
  fn: async () => {
    const dir = Deno.makeTempDirSync();
    const map = small("figures/map.yaml").replace("id: c,", "id: constructor,")
      .replace("to: c}", "to: constructor}");
    const guide = twoScenes(undefined, { "demo/figures/map.yaml": map });
    const open = (html: string) => openBrowser(findBrowser()!, html);
    assert.equal((await makeShots(guide, "demo", seconds, dir, ["item/one"], open)).length, 2);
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
      makeShots(guide, "demo", seconds, dir, [], open),
      makeShots(twoScenes(), "demo", seconds, plain, [], open),
    ]);
    const second = (from: string) => Deno.readFileSync(`${from}/demo.item.two.1.png`);
    assert.ok(same(second(dir), second(plain)), "前の場面の表が残っている");
    for (const made of [dir, plain]) Deno.removeSync(made, { recursive: true });
  },
});

Deno.test({
  name: "1 枚目の画像も、同じ姿をもう一度撮った画像と同じになる",
  ignore: !findBrowser(),
  fn: async () => {
    // 起動した直後は、画面の一部が並んだ壊れた画像になることがある
    const guide = orderSystem();
    const html = exportHtml([guide], new Map(), () => 3);
    for (let i = 0; i < 3; i++) {
      const browser = await openBrowser(findBrowser()!, html);
      const [first, again] = [await browser.capture(0, 3, null), await browser.capture(0, 3, null)];
      await browser.close();
      assert.ok(same(first, again), "1 枚目が違う");
    }
  },
});

Deno.test("始めの 1 枚は、続けて 2 枚が同じになるまで撮り直し、同じにならなければ止まる", async () => {
  const from = (...shots: number[]) => () => Promise.resolve(new Uint8Array([shots.shift()!]));
  assert.deepEqual(await settled(from(1, 2, 3, 3, 4)), new Uint8Array([3]));
  let count = 0;
  await assert.rejects(
    settled(() => Promise.resolve(new Uint8Array([count++]))),
    /画像が定まりません/,
  );
  assert.equal(count, 10);
});

Deno.test({
  name: "一時フォルダのパスが、文字数では短く、バイト数で長くても、画像にできる",
  // パスの長さの上限に当たるのは、Linux だけ
  ignore: !findBrowser() || Deno.build.os !== "linux",
  fn: async () => {
    const long = `${temporary}/${"長".repeat(12)}`;
    assert.ok(new TextEncoder().encode(long).length > 62 && long.length <= 62, long);
    Deno.mkdirSync(long);
    Deno.env.set("TMPDIR", long);
    try {
      const html = exportHtml([orderSystem()], new Map(), () => 3);
      const browser = await openBrowser(findBrowser()!, html);
      assert.ok((await browser.capture(0, 3, null)).length);
      await browser.close();
      assert.deepEqual(files(long), []);
    } finally {
      Deno.env.set("TMPDIR", temporary);
    }
  },
});

Deno.test("起動できないブラウザーを指しても、一時フォルダを残さない", async () => {
  const before = leftovers();
  await assert.rejects(openBrowser(tmpdir(), "<p></p>"), /起動できませんでした/);
  assert.deepEqual(leftovers(), before);
});

Deno.test({
  name: "閉じるように頼んでも、止める合図を送っても終わらないブラウザーを、残さない",
  ignore: Deno.build.os !== "linux" || !findBrowser(),
  fn: async () => {
    const dir = Deno.makeTempDirSync();
    const slow = `${dir}/slow`;
    // 本体が終わった後も動き続ける、起動用のスクリプト
    Deno.writeTextFileSync(
      slow,
      `#!/bin/sh\ntrap '' TERM\necho $$ >${dir}/pid\n"${findBrowser()}" "$@"\nwhile :; do sleep 0.1; done\n`,
    );
    Deno.chmodSync(slow, 0o755);
    const browser = await openBrowser(slow, exportHtml([orderSystem()], new Map(), () => 3));
    await browser.close();
    const pid = Number(Deno.readTextFileSync(`${dir}/pid`));
    const alive = existsSync(`/proc/${pid}`);
    if (alive) Deno.kill(pid, "SIGKILL");
    assert.equal(alive, false);
    Deno.removeSync(dir, { recursive: true });
  },
});

Deno.test("使用中で消せない一時フォルダは、消せるまで試し、消せなくても失敗にしない", async () => {
  let tries = 0;
  const busy = (until: number) => () => {
    if (++tries < until) throw new Error("EBUSY");
  };
  await removeBusy("dir", busy(3), 1);
  assert.equal(tries, 3);
  await removeBusy("dir", busy(Infinity), 1);
  assert.ok(tries > 10);
});

Deno.test({
  name: "途中で止めても、ブラウザーと一時フォルダを残さない",
  ignore: Deno.build.os !== "linux" || !findBrowser(),
  fn: async () => {
    const dir = Deno.makeTempDirSync();
    Deno.mkdirSync(`${dir}/tmp`);
    Deno.mkdirSync(`${dir}/docs`);
    Deno.symlinkSync(`${Deno.cwd()}/${GUIDES}`, `${dir}/docs/guides`);
    const root = Deno.cwd();
    for (const signal of ["SIGTERM", "SIGINT"] as const) {
      const process = new Deno.Command(Deno.execPath(), {
        args: ["run", "-A", "--no-check", "--config", `${root}/deno.json`, `${root}/src/main.ts`]
          .concat("shot", "order-renewal", "-o", signal),
        cwd: dir,
        env: { TMPDIR: `${dir}/tmp` },
        stdout: "null",
        stderr: "null",
      }).spawn();
      // 1 枚目ができたら、ブラウザーは動いている
      const made = () => existsSync(`${dir}/${signal}/shots.json`);
      for (let i = 0; i < 200 && !made(); i++) await new Promise((done) => setTimeout(done, 50));
      assert.ok(made());
      process.kill(signal);
      assert.equal((await process.status).success, false);
      const running = [...Deno.readDirSync("/proc")].filter(({ name }) => {
        try {
          return /^\d+$/.test(name) &&
            Deno.readTextFileSync(`/proc/${name}/cmdline`).includes(`${dir}/tmp`);
        } catch {
          return false; // ほかの人のプロセスか、もう終わったもの
        }
      });
      assert.deepEqual(running, [], signal);
      assert.deepEqual(
        files(`${dir}/tmp`).filter((name) => name.startsWith("owlcast")),
        [],
        signal,
      );
    }
    Deno.removeSync(dir, { recursive: true });
  },
});

// owldex-test: viewer.boards
Deno.test({
  name: "表とグラフの文字は、欠けず、重ならず、メモにも隠れない",
  ignore: !findBrowser(),
  fn: async () => {
    const chart = (form: string, items: [string, number][]) =>
      `type: chart\ntitle: 数\nform: ${form}\nunit: 件\nitems:\n` +
      items.map(([label, value], i) => `  - {id: r-${i}, label: ${label}, values: [${value}]}\n`)
        .join("");
    /** 描いた後に、はみ出しと重なりを調べて、あれば capture を失敗させる */
    const probe = `<script>{
      const { show } = owlcast;
      owlcast.show = async (...args) => {
        await show(...args);
        const found = [];
        const box = (e) => e.getBoundingClientRect();
        const board = document.querySelector(".board");
        const inner = box(board);
        for (const text of board.querySelectorAll("text:not(.value), span, td, th")) {
          if (!text.textContent) continue;
          const range = document.createRange();
          range.selectNodeContents(text);
          const { left, right } = text.tagName === "text" ? box(text) : range.getBoundingClientRect();
          const svg = text.closest("svg"); // 枠の外は描かれない
          const { left: from, right: to } = svg ? box(svg) : inner;
          if (left < from || right > to) found.push("はみ出し " + text.textContent);
          const bars = text.parentElement.querySelector(":scope > .bars");
          if (bars && text === text.parentElement.firstChild && right > box(bars).left) {
            found.push("棒に重なる " + text.textContent);
          }
        }
        const note = document.querySelector(".note");
        for (const row of board.querySelectorAll("tr, .bar-row")) {
          if (note && box(row).bottom > box(note).top) found.push("メモに隠れる " + row.textContent);
        }
        if (found.length) throw new Error(found.join("、"));
      };
    }</script>`;
    // メモのある場面で、検査を通るいちばん多い行
    const rows = Array.from({ length: 5 }, (_, i) => `  - {id: r-${i}, label: 行, cells: [値]}\n`);
    const figures = [
      chart("line", [["前", 300000], ["後", 1000000]]),
      chart("bar", [["AuthenticationService", 1000000], ["受付", 20]]),
      `type: table\ntitle: 表\ncolumns:\n  - {id: x, label: 列}\nrows:\n${rows.join("")}`,
    ];
    // 並べて動かすと、1 つが失敗したときに、ほかのブラウザーを閉じずに終わる
    for (const figure of figures) {
      const guide = twoScenes(
        (t) =>
          script(["show: list"], ["note: {title: 題}"]) +
          script(["note: {title: 題}"], ["highlight: r-0"]).slice(script().indexOf("  - id"))
            .replace("id: one", "id: two").replace("figure: map", "figure: list") +
          t.slice(t.length),
        { "demo/figures/list.yaml": figure },
      );
      const html = exportHtml([guide], new Map(), () => 3) + probe;
      const browser = await openBrowser(findBrowser()!, html);
      try {
        for (const scene of [0, 1]) await browser.capture(scene, 6, null);
      } finally {
        await browser.close();
      }
    }
  },
});
