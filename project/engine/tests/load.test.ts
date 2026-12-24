// owldex-test: guide.text-data
// owldex-test: guide.policy
// owldex-test: guide.free-layout
// owldex-test: guide.as-of
// owldex-test: check.all-problems
import assert from "node:assert/strict";
import { cpSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "vitest";
import { checkGuide, checkReadable } from "../src/check/check.ts";
import { loadGuide } from "../src/model/load.ts";
import { GUIDES, loadChanged, loadFiles, orderSystem, script, small } from "./guides.ts";

const SCRIPT = "order-system/scripts/receive-order.yaml";
const FIGURE = "order-system/figures/overview.yaml";
const GUIDE = "order-system/guide.yaml";

/** 問題が 1 つだけで、その場所と文に含む語が合う */
function only(
  changes: Parameters<typeof loadChanged>[0],
  file: string,
  line: number,
  word: string,
) {
  const { guide, problems } = loadChanged(changes);
  assert.equal(guide, null);
  assert.deepEqual(
    problems.map((p) => [p.file, p.line]),
    [[file, line]],
    JSON.stringify(problems),
  );
  assert.ok(problems[0].message.includes(word), problems[0].message);
}

test("架空の注文システムを読める", () => {
  const guide = orderSystem();
  assert.equal(guide.title, "注文システムの現状");
  assert.equal(guide["as-of"], "2026-12-22");
  assert.deepEqual(guide.readings, { API: "エーピーアイ" });
  const [scene] = guide.items["receive-order"].scenes;
  assert.deepEqual(
    scene.lines.map((l) => l.speaker),
    ["zundamon", "metan", "metan"],
  );
  assert.deepEqual(scene.lines[0], {
    speaker: "zundamon",
    text: "注文のボタンを押したら、裏で何が起きるのだ？",
    motion: [
      { focus: ["user", "reception"] },
      { spotlight: ["user"] },
      { flow: ["user-reception"] },
    ],
  });
  assert.ok(guide.figures.overview.type === "diagram");
  assert.deepEqual(guide.figures.overview.nodes[1], {
    id: "reception",
    at: [360, 300],
    icon: "monitor",
    label: "受付",
    note: "注文を受け取る",
    in: "site",
  });
});

test("解説の種類は、現状整理、計画、紹介、変更の 4 つ", () => {
  for (const kind of ["onboarding", "planning", "introduction", "change"]) {
    const text = small("guide.yaml").replace("kind: planning", `kind: ${kind}`);
    const { guide, problems } = loadFiles({ "demo/guide.yaml": text });
    assert.deepEqual(problems, []);
    assert.equal(guide?.kind, kind);
  }
});

test("知らないキーは、その行の問題になる", () => {
  only({ [GUIDE]: (t) => t.replace("premises:", "premise:") }, GUIDE, 7, "premise");
  only({ [FIGURE]: (t) => t.replace("label: 受付, note", "label: 受付, nota") }, FIGURE, 9, "nota");
  only(
    { [SCRIPT]: (t) => t.replace("- flow: user-reception", "- flo: user-reception") },
    SCRIPT,
    10,
    "flo",
  );
});

test("見つからない名前は、その行の問題になる", () => {
  only(
    { [SCRIPT]: (t) => t.replace("figure: overview", "figure: overveiw") },
    SCRIPT,
    4,
    "overveiw",
  );
  only({ [SCRIPT]: (t) => t.replace("[user]", "[usr]") }, SCRIPT, 9, "usr");
  only({ [SCRIPT]: (t) => t.replace("flow: user-rec", "flow: usr-rec") }, SCRIPT, 10, "usr-rec");
  only({ [FIGURE]: (t) => t.replace("to: payment", "to: paymnt") }, FIGURE, 19, "paymnt");
  only({ [FIGURE]: (t) => t.replace("icon: monitor", "icon: moniter") }, FIGURE, 9, "moniter");
  only(
    { [FIGURE]: (t) => t.replace("注文を受け取る, in: site", "注文を受け取る, in: sight") },
    FIGURE,
    9,
    "sight",
  );
  only({ [GUIDE]: (t) => t.replace("[receive-order]", "[recieve-order]") }, GUIDE, 9, "recieve");
});

test("話す人のない文は問題になり、書き間違いを二重に数えない", () => {
  only(
    { [SCRIPT]: (t) => t.replace(/- metan: 受付が.*\n {8}motion/, "- motion") },
    SCRIPT,
    11,
    "話す人",
  );
  only({ [SCRIPT]: (t) => t.replace("- metan: 受付", "- metn: 受付") }, SCRIPT, 11, "metn");
});

test("足りない値、違う種類の値、YAML の書き間違いは問題になる", () => {
  only({ [GUIDE]: (t) => t.replace(/^goal.*\n/m, "") }, GUIDE, 1, "goal");
  only({ [GUIDE]: (t) => t.replace("kind: onboarding", "kind: onbording") }, GUIDE, 2, "onbording");
  only({ [FIGURE]: (t) => t.replace("at: [360, 300]", "at: [360]") }, FIGURE, 9, "2");
  only({ [FIGURE]: (t) => t.replace("type: diagram", "type: graph") }, FIGURE, 1, "graph");
  only({ [GUIDE]: (t) => t.replace("main: [receive-order]", "main: [") }, GUIDE, 10, "YAML");
});

test("中身のない目次、場面、文は問題になる", () => {
  only({ [GUIDE]: (t) => t.replace("[receive-order]", "[]") }, GUIDE, 9, "1 つ以上");
  only({ [SCRIPT]: () => "title: 空\nscenes: []\n" }, SCRIPT, 2, "1 つ以上");
  only({ [SCRIPT]: (t) => t.replace(/lines:[^]*/, "lines: []") }, SCRIPT, 5, "1 つ以上");
  only({ [SCRIPT]: (t) => t.replace("flow: user-reception", "flow: []") }, SCRIPT, 10, "1 つ以上");
});

// owldex-test: check.data
test("同じ並びの中で重なった名前は、後の行の問題になる", () => {
  only(
    { [FIGURE]: (t) => t.replace("id: orders", "id: queue").replace("to: orders", "to: queue") },
    FIGURE,
    13,
    "queue",
  );
  only(
    { [FIGURE]: (t) => t.replace("id: worker-mail", "id: queue-worker") },
    FIGURE,
    20,
    "重なって",
  );
  only(
    { [GUIDE]: (t) => t.replace("[receive-order]", "[receive-order, receive-order]") },
    GUIDE,
    9,
    "receive-order",
  );
  const items = "\ndeep-dives:\n  - {group: ほか, items: [receive-order, receive-order]}\n";
  const { problems } = loadChanged({ [GUIDE]: (t) => t.trimEnd() + items });
  // 本編にある項目を、深掘りにもう 2 度書いた
  assert.deepEqual(
    problems.map(({ line }) => line),
    [11, 11],
  );
  assert.match(problems[0].message, /目次に 2 度.*receive-order/);
  const twice = (t: string) => t + t.slice(t.indexOf("  - id: queue-first"));
  only({ [SCRIPT]: twice }, SCRIPT, 23, "queue-first");
});

test("枠の入れ子が輪になっていれば、輪の中の枠がそれぞれ問題になる", () => {
  const { problems } = loadChanged({
    [FIGURE]: (t) => t.replace("label: 注文サイト}", "label: 注文サイト, in: backstage}"),
  });
  assert.deepEqual(
    problems.map((p) => p.line),
    [5, 6],
  );
  assert.match(problems[0].message, /輪/);
});

test("文の途中の # から後ろが消える書き方は、問題になる", () => {
  only({ [SCRIPT]: (t) => t.replace("metan: 受付が", "metan: 受付 #1 が") }, SCRIPT, 11, "#");
  const { problems } = loadChanged({
    [SCRIPT]: (t) => t.replace(/metan: (受付が.*)/, 'metan: "受付 #1 が、$1"'),
  });
  assert.deepEqual(problems, []);
});

test("引用符で囲んだ文と、> で折り返した文の後のコメントは、問題にならない", () => {
  const said = (text: string) => ({
    "demo/scripts/item.yaml": small("scripts/item.yaml").replace("どう動くのだ？", () => text),
  });
  for (const text of ['"どう動くのだ？" # メモ', "'受付 #1 なのだ？' # メモ"]) {
    assert.deepEqual(problemsOf(said(text)), [], text);
  }
  assert.deepEqual(problemsOf(said("> # メモ\n          どう動くのだ？")), []);
  expectOne(said("どう動くのだ？ # メモ"), /item\.yaml:6: .*引用符/);
});

test("問題が 3 つあれば 3 つ返る", () => {
  const { problems } = loadChanged({
    [GUIDE]: (t) => t.replace("audience:", "audeince:").replace("goal:", "goal: 1 #"),
    [SCRIPT]: (t) => t.replace("[user]", "[usr]"),
  });
  // audience の書き間違いは、知らないキーと足りないキーの 2 つになる
  assert.deepEqual(
    problems.map((p) => `${p.file}:${p.line}`),
    [`${GUIDE}:3`, `${GUIDE}:4`, `${GUIDE}:1`, `${SCRIPT}:9`],
  );
});

test("解説がないときは、問題として返す", () => {
  const { guide, problems } = loadGuide(GUIDES, "no-such-guide");
  assert.equal(guide, null);
  assert.equal(problems.length, 1);
  assert.equal(problems[0].file, `${GUIDES}/no-such-guide/guide.yaml`);
});

test("解説のフォルダの名前に、使えない文字があれば問題になる", () => {
  const dir = mkdtempSync(join(tmpdir(), "owlcast-test-"));
  // 「.」があると、画像の名前が、ほかの解説の項目と見分けられない
  for (const name of ["order.v2", "Order"]) {
    cpSync(`${GUIDES}/order-system`, `${dir}/${name}`, { recursive: true });
    cpSync(`${GUIDES}/shared`, `${dir}/shared`, { recursive: true });
    const { guide, problems } = loadGuide(dir, name);
    assert.equal(guide, null);
    assert.deepEqual(
      problems.map(({ file, line }) => [file, line]),
      [[`${dir}/${name}`, 1]],
    );
    assert.match(problems[0].message, new RegExp(`解説の名前.*${name}`));
  }
  rmSync(dir, { recursive: true });
});

// owldex-test: guide.generic-location
test("guide.yaml のないフォルダは、解説として扱わず、触らない", () => {
  const dir = mkdtempSync(join(tmpdir(), "owlcast-test-"));
  mkdirSync(`${dir}/notes`);
  writeFileSync(`${dir}/notes/README.md`, "別の文書");
  const { guide, problems } = loadGuide(dir, "notes");
  assert.equal(guide, null);
  assert.deepEqual(
    problems.map(({ file }) => file),
    [`${dir}/notes/guide.yaml`],
  );
  assert.deepEqual(readdirSync(`${dir}/notes`), ["README.md"]);
  rmSync(dir, { recursive: true });
});

/** 問題の場所と文を「ファイル:行: 文」で並べる。ファイルは解説の置き場からのパス */
const problemsOf = (files: Record<string, string>) =>
  loadFiles(files).problems.map((p) => `${p.file.replace("demo/", "")}:${p.line}: ${p.message}`);
const expectOne = (files: Record<string, string>, pattern: RegExp) => {
  const problems = problemsOf(files);
  assert.equal(problems.length, 1, JSON.stringify(problems));
  assert.match(problems[0], pattern);
};
const MAP = small("figures/map.yaml");
const OPTIONS =
  small("guide.yaml") +
  "options:\n  - {id: small, name: まとめる}\n  - {id: large, name: 分ける}\n";

test("小さい解説を読める", () => assert.deepEqual(problemsOf({}), []));

// owldex-test: guide.compare-options
test("extends で受け継ぎ、同じ名前のものは上書きし、名前は合わせた後のもので確かめる", () => {
  const { guide, problems } = loadFiles({
    "demo/guide.yaml": OPTIONS,
    "demo/figures/map.small.yaml": `type: diagram
extends: map
node-width: 280
nodes:
  - {id: b, at: [480, 200], icon: server, label: 新しい処理, in: site}
  - {id: d, at: [880, 400], label: 控え}
lines:
  - {id: a-d, from: a, to: d, via: [[220, 440]], label: 写す}
`,
  });
  assert.deepEqual(problems, []);
  const figure = guide!.figures["map.small"];
  assert.ok(figure.type === "diagram");
  assert.deepEqual(
    figure.nodes.map((n) => [n.id, n.label]),
    [
      ["a", "受付"],
      ["b", "新しい処理"],
      ["c", "知らせ"],
      ["d", "控え"],
    ],
  );
  assert.deepEqual([figure.size, figure["node-width"]], [[1200, 600], 280]);
  assert.deepEqual(
    figure.lines!.map((l) => l.id),
    ["a-b", "b-c", "a-d"],
  );
});

test("輪になった extends と、見つからない extends は問題になる", () => {
  expectOne(
    {
      "demo/figures/map.yaml": MAP + "extends: other\n",
      "demo/figures/other.yaml": "type: diagram\nextends: map\n",
    },
    /figures\/other\.yaml:2: extends が輪/,
  );
  expectOne({ "demo/figures/map.yaml": MAP + "extends: mpa\n" }, /map\.yaml:12: .*mpa/);
});

test("案にない名前の図と、図のない案は問題になる", () => {
  expectOne(
    { "demo/figures/map.small.yaml": MAP },
    /map\.small\.yaml:1: 案が見つかりません：small/,
  );
  expectOne(
    {
      "demo/guide.yaml": OPTIONS,
      "demo/figures/plan.small.yaml": MAP,
      "demo/scripts/item.yaml": script(["show: plan"]),
    },
    /plan\.small\.yaml:1: .*large/,
  );
});

const own = (...ids: string[]) =>
  `options:\n${ids.map((id) => `  - {id: ${id}, name: ${id} の案}\n`).join("")}`;
/** 項目を 2 つ持つ解説。queue と notice に、それぞれの台本を渡す */
const topics = (
  queue: string,
  notice: string,
  files: Record<string, string> = {},
): Record<string, string> => ({
  "demo/guide.yaml": small("guide.yaml").replace("[item]", "[item, queue, notice]"),
  "demo/scripts/queue.yaml": queue,
  "demo/scripts/notice.yaml": notice,
  ...files,
});
const showing = (figure: string, ...lines: string[][]) =>
  script(...lines).replace("figure: map", `figure: ${figure}`);
const child = (id: string) =>
  `type: diagram\nextends: map\nnodes:\n  - {id: ${id}, at: [880, 400], label: 控え}\n`;
const QUEUE = {
  "demo/figures/queue.one.yaml": child("d"),
  "demo/figures/queue.two.yaml": child("e"),
};

// owldex-test: guide.compare-options
test("項目ごとに違う案を持てる", () => {
  const { guide, problems } = loadFiles(
    topics(
      showing("queue", ["option: two"], ["spotlight: e"]) + own("one", "two"),
      showing("notice", ["option: chat"], ["spotlight: b"]) + own("mail", "chat"),
      {
        ...QUEUE,
        "demo/figures/notice.mail.yaml": child("d"),
        "demo/figures/notice.chat.yaml": child("e"),
        "demo/risks.yaml": "late:\n  title: 遅れ\n  text: 遅れる\n  at: [queue.e]\n",
      },
    ),
  );
  assert.deepEqual(problems, []);
  assert.deepEqual(guide!.items.queue.options, [
    { id: "one", name: "one の案" },
    { id: "two", name: "two の案" },
  ]);
  // 項目の案の図も、使われていないことにならず、画面の部品も光る
  assert.deepEqual(
    checkGuide(guide!, () => 3),
    [],
  );
});

test("台本の案は、図のファイルの名前と、表の列と、マークにも使える", () => {
  const files = (at: string, option: string) =>
    topics(
      showing("queue", ["show: list"], ["highlight: r"]) + own("one", "two"),
      showing("map", ["focus: a"]),
      {
        ...QUEUE,
        "demo/figures/list.yaml":
          `type: table\ntitle: 表\ncolumns:\n  - {id: x, label: 列, option: ${option}}\n` +
          "rows:\n  - {id: r, label: 行, cells: [値]}\n",
        "demo/risks.yaml": `late:\n  title: 遅れ\n  text: 遅れる\n  at: [${at}]\n`,
      },
    );
  assert.deepEqual(problemsOf(files("queue.e", "two")), []);
  expectOne(files("queue.z", "two"), /risks\.yaml:4: .*queue\.z/);
  expectOne(files("queue.e", "tow"), /list\.yaml:4: 案が見つかりません：tow/);
  expectOne(
    { ...files("queue.e", "two"), "demo/figures/queue.three.yaml": MAP },
    /queue\.three\.yaml:1: 案が見つかりません：three/,
  );
});

test("同じ図を案の違う項目で出すと、足りない案を項目ごとに見つける", () => {
  const files = topics(
    showing("queue", ["focus: a"]) + own("one", "two"),
    showing("map", ["show: queue"]) + own("one", "mail", "chat"),
    QUEUE,
  );
  expectOne(files, /queue\.one\.yaml:1: 図のない案があります（.*）：mail、chat$/);
  assert.deepEqual(problemsOf({ ...files, "demo/figures/queue.yaml": MAP }), []);
  // 同じ項目の 2 つの場面で出しても、1 度だけ出す
  const queue = files["demo/scripts/queue.yaml"];
  const scene = queue.slice(queue.indexOf("  - id: one"), queue.indexOf("options:"));
  expectOne(
    {
      ...files,
      "demo/scripts/notice.yaml":
        `title: 項目\nscenes:\n${scene}${scene.replace("id: one", "id: two")}` + own("one", "mail"),
    },
    /queue\.one\.yaml:1: 図のない案があります（.*）：mail$/,
  );
  // どちらの項目でも足りなければ、項目ごとに出す
  const { "demo/figures/queue.two.yaml": _, ...one } = files;
  const problems = problemsOf(one);
  assert.deepEqual(
    problems.map((p) => p.split("：").at(-1)),
    ["mail、chat", "two"],
    JSON.stringify(problems),
  );
});

test("案のない項目で、案の付いた図しかなければ問題になる", () => {
  const files = topics(
    showing("queue", ["focus: a"]) + own("one", "two"),
    showing("queue", ["focus: a"]),
    QUEUE,
  );
  expectOne(
    files,
    /queue\.one\.yaml:1: 案のない項目で出す図がありません（queue\.yaml .*）：notice$/,
  );
});

test("台本の動きで、ほかの項目の案へは切り替えられない", () => {
  const files = topics(
    showing("queue", ["option: mail"]) + own("one", "two"),
    showing("map", ["focus: a"]) + own("mail"),
    QUEUE,
  );
  expectOne(files, /queue\.yaml:8: 案が見つかりません：mail/);
  // 台本に案があれば、guide.yaml の案へも切り替えられない
  expectOne(
    { ...files, "demo/guide.yaml": files["demo/guide.yaml"] + own("mail") },
    /queue\.yaml:8: 案が見つかりません：mail/,
  );
});

test("使う項目にない案へ切り替える run は問題になる", () => {
  const files = (run: string) =>
    topics(
      showing("queue", ["focus: a"], [run]) + own("one", "two"),
      showing("map", ["focus: a"], ["run: outer"]) + own("mail", "chat"),
      {
        ...QUEUE,
        "demo/motions.yaml": "outer:\n  - run: swap\nswap:\n  - sequence: [{option: chat}]\n",
      },
    );
  assert.deepEqual(problemsOf(files("focus: b")), []);
  for (const run of ["run: swap", "run: outer", "sequence: [{wait: 1}, {run: outer}]"]) {
    expectOne(files(run), /queue\.yaml:11: この項目にない案です：chat$/);
  }
  // どの項目にもない案は、motions.yaml だけの問題になる
  expectOne(
    { ...files("run: swap"), "demo/motions.yaml": "outer: [{focus: a}]\nswap:\n  - option: cat\n" },
    /motions\.yaml:3: 案が見つかりません：cat/,
  );
});

test("台本の options を書き間違えても、図のファイルの名前は問題にしない", () => {
  const files = (options: string) =>
    topics(showing("queue", ["option: two"]) + options, showing("map", ["focus: a"]), QUEUE);
  expectOne(files(own("one", "Two")), /queue\.yaml:11: 名前に/);
  expectOne(files(own("one", "two", "two")), /queue\.yaml:12: 名前が重なっています：two/);
  expectOne(files("options: []\n"), /queue\.yaml:9: 1 つ以上書いてください/);
  // YAML として読めなければ、案があるかだけを見る
  expectOne(files(own("one", "two").replace("}", "")), /queue\.yaml:\d+: YAML として読めません/);
  const problems = problemsOf(files('broken: "\n'));
  assert.deepEqual(
    problems.map((p) => p.split("：")[0].replace(/:\d+/, "")),
    [
      "figures/queue.one.yaml: 案が見つかりません",
      "figures/queue.two.yaml: 案が見つかりません",
      "scripts/queue.yaml: YAML として読めません",
    ],
    JSON.stringify(problems),
  );
});

// owldex-test: check.all-problems
test("方針を読めず、台本の option がどの図にもない案でも、検査は途中で止まらない", () => {
  const { problems, readable } = loadFiles({
    "demo/guide.yaml": small("guide.yaml").replace("kind:", "knd:"),
    "demo/figures/plan.small.yaml": MAP,
    "demo/scripts/item.yaml": showing("plan", ["option: smal"], ["focus: a"]),
  });
  assert.equal(problems.length, 2, JSON.stringify(problems));
  assert.deepEqual(
    checkReadable(readable, () => 3),
    [],
  );
});

// owldex-test: guide.free-layout
// owldex-test: check.all-problems
test("方針を読めず、ほかの項目に案があっても、案のない項目の場面は検査する", () => {
  const files = topics(
    showing("queue", ["focus: a"]) + own("one", "two"),
    showing("plan", ["focus: zz"]),
    {
      ...QUEUE,
      "demo/figures/plan.small.yaml": MAP,
      "demo/figures/plan.large.yaml": MAP,
    },
  );
  const wrong = (files["demo/guide.yaml"] + own("small", "large")).replace("planning", "plan");
  const problems = problemsOf({ ...files, "demo/guide.yaml": wrong });
  assert.equal(problems.length, 2, JSON.stringify(problems));
  assert.match(problems[0], /guide\.yaml:2: /);
  assert.match(problems[1], /notice\.yaml:8: .*見つかりません：zz/);
});

// owldex-test: check.all-problems
test("motions.yaml が読めないとき、run がどんな名前でも、検査は途中で止まらない", () => {
  for (const options of ["", own("small")]) {
    expectOne(
      {
        "demo/motions.yaml": "swap: [\n",
        "demo/scripts/item.yaml": script(["run: constructor"]) + options,
      },
      /motions\.yaml:\d+: YAML として読めません/,
    );
  }
});

test("帯、文字だけの箱、隠したノードを読める。枠とノードの名前は重ねられない", () => {
  const lanes = `type: diagram
size: [1200, 320]
lanes:
  - {id: customer, label: 利用者}
  - {id: shop, label: 店}
nodes:
  - {id: order, at: [200, 40], label: 注文する, in: customer}
  - {id: pack, at: [200, 200], label: 箱に詰める, in: shop, hidden: true}
`;
  assert.deepEqual(
    problemsOf({
      "demo/figures/flow.yaml": lanes,
      "demo/scripts/item.yaml": script(["show: flow"], ["start: shop"]),
    }),
    [],
  );
  expectOne(
    { "demo/figures/map.yaml": MAP.replace("id: c,", "id: site,").replace("to: c", "to: site") },
    /map\.yaml:8: .*site/,
  );
  expectOne(
    { "demo/figures/map.yaml": MAP.replace("to: c", "to: b") },
    /map\.yaml:11: .*from と to/,
  );
});

test("0 以下の node-width と size は問題になる", () => {
  const map = (from: string, to: string) => ({ "demo/figures/map.yaml": MAP.replace(from, to) });
  expectOne(map("size: [1200, 600]", "size: [1200, 0]"), /map\.yaml:2: 0 より大きい数/);
  expectOne(map("size: [1200, 600]", "size: [-1200, 600]"), /map\.yaml:2: 0 より大きい数/);
  for (const width of [0, -240]) {
    expectOne(map("frames:", `node-width: ${width}\nframes:`), /map\.yaml:3: 0 より大きい数/);
  }
});

// owldex-test: check.all-problems
test("ファイルの名前のフォルダは、そのパスの問題になり、ほかの問題も出る", () => {
  const problems = problemsOf({
    "demo/figures/x.yaml/keep": "",
    "demo/risks.yaml/keep": "",
    "demo/scripts/item.yaml": script(["focus: [z]"]),
  });
  assert.equal(problems.length, 3, JSON.stringify(problems));
  assert.match(problems[0], /figures\/x\.yaml:1: ファイルとして読めません/);
  assert.match(problems[1], /risks\.yaml:1: ファイルとして読めません/);
  assert.match(problems[2], /item\.yaml:8: .*z/);
  expectOne(
    {
      "shared/icons/own.png/keep": "",
      "demo/figures/map.yaml": MAP.replace("icon: user", "icon: own"),
    },
    /shared\/icons\/own\.png:1: ファイルとして読めません/,
  );
});

const TABLE = `type: table
title: 案の違い
columns:
  - {id: small, label: まとめる}
  - {id: large, label: 分ける}
rows:
  - {id: cost, label: 費用, cells: [3 万円, 9 万円]}
`;
const CHART = `type: chart
title: 月の費用
form: stacked
unit: 万円
series:
  - {id: server, label: サーバー}
  - {id: store, label: 保存}
items:
  - {id: small, label: まとめる, values: [3, 0]}
  - {id: large, label: 分ける, values: [6, 3]}
`;

test("比較表とグラフを読み、数の合わない所と、描けない値を問題にする", () => {
  const files = (table: string, chart: string) => ({
    "demo/figures/table.yaml": table,
    "demo/figures/chart.yaml": chart,
    "demo/scripts/item.yaml": script(
      ["show: table"],
      ["highlight: cost"],
      ["show: chart", "highlight: large"],
    ),
  });
  assert.deepEqual(problemsOf(files(TABLE, CHART)), []);
  expectOne(files(TABLE.replace(", 9 万円", ""), CHART), /table\.yaml:7: .*2 つ/);
  expectOne(files(TABLE, CHART.replace("[3, 0]", "[3]")), /chart\.yaml:9: .*2 つ/);
  expectOne(files(TABLE, CHART.replace("[3, 0]", "[3, -1]")), /chart\.yaml:9: .*0 以上/);
  expectOne(files(TABLE, CHART.replace("stacked", "bar")), /chart\.yaml:6: .*series/);
  const four = CHART.replace("items:", "  - {id: x, label: X}\n  - {id: y, label: Y}\nitems:")
    .replace("[3, 0]", "[3, 0, 1, 1]")
    .replace("[6, 3]", "[6, 3, 1, 1]");
  expectOne(files(TABLE, four), /chart\.yaml:6: .*3 つまで/);
});

test("basis には decision、estimate、unknown を書ける", () => {
  for (const basis of ["decision", "estimate", "unknown"]) {
    const { guide, problems } = loadFiles({
      "demo/scripts/item.yaml": `${script(["focus: a"])}        basis: ${basis}\n`,
    });
    assert.deepEqual(problems, []);
    assert.equal(guide!.items.item.scenes[0].lines[0].basis, basis);
  }
});

// owldex-test: guide.reusable-motions
test("動きの部品をすべて読める", () => {
  const { guide, problems } = loadFiles({
    "demo/guide.yaml": OPTIONS,
    "demo/motions.yaml": "deliver:\n  - flow: [a-b, b-c]\n  - spotlight: c\n",
    "shared/icons/own.svg": "<svg/>",
    "demo/risks.yaml": "late:\n  title: 遅れる\n  text: 混むと遅れる\n  at: [map.b]\n",
    "demo/scripts/item.yaml": script(
      ["focus: []", "spotlight: [a]", "highlight: a-b", "pulse: [late, options]"],
      [
        "{flow: [a-b, b-c], seconds: 2, reverse: true, token: key}",
        "stop: site",
        "start: c",
        "finish: a",
      ],
      ["spawn: {at: b, count: 3, icon: own}", "count: {at: a, to: 2.5, unit: 秒}", "stamp: 拒否"],
      [
        "sequence: [{option: large}, {wait: 0.5}, {together: [{focus: a}, {remove: {at: b}}]}]",
        "run: deliver",
      ],
      ["show: map", "clear: true", "{note: {title: 題}, seconds: 1}"],
    ),
  });
  assert.deepEqual(problems, []);
  assert.deepEqual(Object.keys(guide!.images), ["own"]);
  const { lines } = guide!.items.item.scenes[0];
  assert.deepEqual(lines[1].motion[0], {
    flow: ["a-b", "b-c"],
    seconds: 2,
    reverse: true,
    token: "key",
  });
  assert.deepEqual(lines[1].motion[1], { stop: ["site"] });
});

test("動きの書き間違いは、その行の問題になる", () => {
  const bad = (motion: string, pattern: RegExp) =>
    expectOne({ "demo/scripts/item.yaml": script([motion]) }, pattern);
  bad("wait: 1", /item\.yaml:8: wait は sequence/);
  bad("{seconds: 1}", /:8: .*部品/);
  bad("{show: map, seconds: 1}", /:8: .*seconds/);
  bad("{focus: [a], stop: [a]}", /:8: .*1 つだけ/);
  bad("{focus: [a], seconds: 0}", /:8: .*0 より大きい/);
  bad("spawn: {at: a, count: 1.5}", /:8: .*整数/);
  bad("{flow: [a-b, b-c], seconds: 3}", /:8: .*1\.3 秒/);
  bad("sequence: []", /:8: .*1 つ以上/);
  bad("run: deliver", /:8: .*deliver/);
  bad("option: large", /:8: .*large/);
  bad("pulse: late", /:8: .*late/);
});

test("輪になった run は、組み合わせごとの問題になる", () => {
  const problems = problemsOf({
    "demo/motions.yaml": "x:\n  - run: y\ny:\n  - sequence: [{run: x}]\n",
    "demo/scripts/item.yaml": script(["run: x"]),
  });
  assert.deepEqual(problems, [
    "motions.yaml:2: run が輪になっています：y",
    "motions.yaml:4: run が輪になっています：x",
  ]);
});

test("motions.yaml の書き間違いは、それを使う run の問題にせず、場面の検査もしない", () => {
  const { problems, readable, local } = loadFiles({
    "demo/motions.yaml": "x:\n  - run: y\ny:\n  - fcus: [a]\n",
    "demo/scripts/item.yaml": script(["run: x"], ["run: y"], [], []),
  });
  assert.deepEqual(
    problems.map((p) => `${p.file}:${p.line}`),
    ["demo/motions.yaml:4"],
  );
  // 欠けた動きで姿を求めると、3 文続けて変わらないことになる
  assert.deepEqual(checkReadable(readable, () => 3).map(local), []);
  // 書いていない名前は、今までどおり問題にする
  expectOne(
    {
      "demo/motions.yaml": "x:\n  - run: z\n",
      "demo/scripts/item.yaml": script(["run: x"]),
    },
    /motions\.yaml:2: .*見つかりません：z/,
  );
  // どのオブジェクトにもある名前でも、書いた動きと取り違えない
  expectOne(
    {
      "demo/motions.yaml": "x:\n  - run: constructor\n",
      "demo/scripts/item.yaml": script(["run: x"]),
    },
    /motions\.yaml:2: .*見つかりません：constructor/,
  );
});

test("動きの名前は、その時に出ている図で確かめる", () => {
  const other = MAP.replaceAll("id: c,", "id: z,").replace("to: c", "to: z");
  const files = (...lines: string[][]) => ({
    "demo/figures/other.yaml": other,
    "demo/motions.yaml": "look:\n  - spotlight: [z]\n",
    "demo/scripts/item.yaml": script(...lines),
  });
  // 並べた順によらず、同じ時に替わった後の図で確かめる
  assert.deepEqual(problemsOf(files(["focus: z", "show: other"], ["run: look"])), []);
  expectOne(files(["show: other"], ["focus: c"], ["run: look"]), /item\.yaml:11: .*c/);
  expectOne(files(["run: look"], ["show: other"]), /motions\.yaml:2: .*z/);
  assert.deepEqual(problemsOf(files(["sequence: [{show: other}, {focus: z}]"], ["run: look"])), []);
});

test("文をまたいで続く動きの名前も、文の順でなく、時刻の順で確かめる", () => {
  const files = (...lines: string[][]) => ({
    "demo/figures/other.yaml": MAP.replaceAll("id: c,", "id: z,").replace("to: c", "to: z"),
    "demo/scripts/item.yaml": script(...lines),
  });
  // 1 文はおよそ 2 秒から 4 秒。2 文目を話し始めてから、図が替わる
  const late = ["sequence: [{wait: 5}, {show: other}]"];
  assert.deepEqual(problemsOf(files(late, ["focus: c"])), []);
  expectOne(files(late, ["focus: z"]), /item\.yaml:11: .*z/);
  expectOne(files(late, [], [], [], ["focus: c"]), /item\.yaml:14: .*c/);
  // 2 文目で図が替わった後に、1 文目の続きが始まる
  assert.deepEqual(problemsOf(files(["sequence: [{wait: 5}, {focus: z}]"], ["show: other"])), []);
  expectOne(files(["sequence: [{wait: 5}, {focus: c}]"], ["show: other"]), /item\.yaml:8: .*c/);
});

test("動きの名前は、どれか 1 つの案の図にあればよく、どれにもなければ問題になる", () => {
  const files = (motion: string) => ({
    "demo/guide.yaml": OPTIONS,
    "demo/figures/map.large.yaml":
      "type: diagram\nextends: map\nnodes:\n  - {id: d, at: [880, 400], label: 控え}\n",
    "demo/scripts/item.yaml": script([motion]),
  });
  assert.deepEqual(problemsOf(files("focus: [a, d]")), []);
  expectOne(files("focus: [a, e]"), /item\.yaml:8: .*e/);
});

test("案で表と図が入れ替わる名前の後も、名前は案ごとに、その案で出ている図で確かめる", () => {
  const files = (id: string) => ({
    "demo/guide.yaml": OPTIONS,
    "demo/figures/mix.small.yaml": TABLE,
    "demo/figures/mix.large.yaml":
      "type: diagram\nextends: map\nnodes:\n  - {id: d, at: [880, 400], label: 控え}\n",
    "demo/figures/list.yaml": TABLE,
    "demo/scripts/item.yaml": script(["show: mix"], ["show: list"], [`focus: ${id}`]),
  });
  // large では、mix の図の上に list を重ねている
  assert.deepEqual(problemsOf(files("d")), []);
  expectOne(files("e"), /item\.yaml:14: .*e/);
});

const NOTES = {
  "shared/glossary.yaml": "待ち行列: 順番を待つ所\n",
  "demo/evidence.yaml": `spec:
  title: 要件の資料
  source: agreement
  supports: requirement
  checked: 2026-12-22
  place: 共有フォルダの要件の資料
code:
  title: 受付の処理
  source: code
  supports: current
  checked: 2026-12-22
  commit: 3f2a9c1
  file: src/receive.ts
  lines: 10-42
`,
  "demo/reasons.yaml": `why:
  title: 先にためる
  criteria: 受付が止まらないこと
  rejected:
    - {name: その場で処理する, why: 遅れると受付も止まる}
  evidence: [spec]
  at: [map.a]
`,
  "demo/faq.yaml": "limit:\n  question: 上限は？\n  answer: ない\n  evidence: [code]\n",
  "demo/open-items.yaml": `timing:
  title: 更新の時期
  when: blocking
  candidates: [即時, 毎晩]
  affects: 費用
  at: [map.b]
later:
  title: 海外への対応
  when: later
  decide-by: 公開の後
`,
  "demo/scripts/item.yaml": `title: 項目
scenes:
  - id: one
    figure: map
    evidence: [spec]
    lines:
      - metan: 待ち行列にためて、列から取り出すの。
        terms: [待ち行列, {phrase: 列, term: 待ち行列}]
        faq: limit
        open-items: [timing]
        basis: decision
`,
};

// owldex-test: guide.open-items
test("根拠、理由、質問、未決事項、用語を読める", () => {
  const { guide, problems } = loadFiles(NOTES);
  assert.deepEqual(problems, []);
  assert.equal(guide!.evidence.code.lines, "10-42");
  assert.deepEqual(guide!["open-items"].timing.candidates, ["即時", "毎晩"]);
  assert.deepEqual(guide!.items.item.scenes[0].lines[0].terms, [
    { phrase: "待ち行列", term: "待ち行列" },
    { phrase: "列", term: "待ち行列" },
  ]);
});

test("根拠、理由、質問、未決事項、用語の誤りは、その行の問題になる", () => {
  const change = (file: string, from: string, to: string, pattern: RegExp) => {
    const old = NOTES[file as keyof typeof NOTES];
    assert.ok(old.includes(from), from);
    expectOne({ ...NOTES, [file]: old.replace(from, to) }, pattern);
  };
  change(
    "demo/evidence.yaml",
    "  place: 共有フォルダの要件の資料\n",
    "",
    /evidence\.yaml:2: .*url か place/,
  );
  change("demo/evidence.yaml", "place: 共有", "url: 共有", /evidence\.yaml:6: .*http/);
  change("demo/evidence.yaml", "  commit: 3f2a9c1\n", "", /evidence\.yaml:8: .*commit/);
  change("demo/evidence.yaml", "source: code", "source: cod", /evidence\.yaml:9: .*cod/);
  change("demo/reasons.yaml", "[spec]", "[spce]", /reasons\.yaml:6: .*spce/);
  change("demo/reasons.yaml", "[spec]", "[spec, spec]", /reasons\.yaml:6: .*重なって.*spec/);
  change("demo/reasons.yaml", "  at: [map.a]\n", "", /reasons\.yaml:2: .*at/);
  change("demo/reasons.yaml", "[map.a]", "[]", /reasons\.yaml:7: 1 つ以上/);
  change("demo/reasons.yaml", "map.a", "map.x", /reasons\.yaml:7: .*map\.x/);
  change("demo/reasons.yaml", "map.a", "map.a.extra", /reasons\.yaml:7: .*map\.a\.extra/);
  change("demo/open-items.yaml", "[即時, 毎晩]", "[即時]", /open-items\.yaml:4: .*2 つ以上/);
  change("demo/open-items.yaml", "  affects: 費用\n", "", /open-items\.yaml:2: .*affects/);
  change("demo/open-items.yaml", "  decide-by: 公開の後\n", "", /open-items\.yaml:8: .*decide-by/);
  change("demo/scripts/item.yaml", "[待ち行列,", "[待行列,", /item\.yaml:8: .*待行列/);
  change("demo/scripts/item.yaml", "phrase: 列", "phrase: 山", /item\.yaml:8: .*山/);
  change("demo/scripts/item.yaml", "faq: limit", "faq: limt", /item\.yaml:9: .*limt/);
  change("demo/scripts/item.yaml", "basis: decision", "basis: guess", /item\.yaml:11: .*guess/);
});

test("YAML の別名は、使えないことが分かる問題になる", () => {
  expectOne(
    {
      "demo/figures/map.yaml": MAP.replace("[80, 200]", "&p [80, 200]").replace("[480, 200]", "*p"),
    },
    /map\.yaml:7: .*別名（\*p）は使えません/,
  );
});

// owldex-test: voice.readings
test("readings.yaml の空の語は問題になり、コメントだけなら空の辞書になる", () => {
  expectOne({ "shared/readings.yaml": 'API: エーピーアイ\n"": 空\n' }, /readings\.yaml:2: .*空/);
  const { guide, problems } = loadFiles({ "shared/readings.yaml": "# まだない\n" });
  assert.deepEqual([guide?.readings, problems], [{}, []]);
});

// owldex-test: guide.independent
test("shared/icons/ の画像を使え、Lucide と同じ名前なら画像を使い、使う分だけを読む", () => {
  const svg = '<svg xmlns="http://www.w3.org/2000/svg"/>';
  const { guide, problems } = loadFiles({
    "shared/icons/README.md": "取得元",
    "shared/icons/server.svg": svg,
    "shared/icons/unused.svg": svg,
  });
  assert.deepEqual(problems, []);
  assert.deepEqual(guide!.images, { server: `data:image/svg+xml;base64,${btoa(svg)}` });
  expectOne(
    { "shared/icons/server.svg": svg, "shared/icons/server.png": "x" },
    /shared\/icons\/server\.svg:1: .*2 つ/,
  );
});

test("アイコンの拡張子は、.jpeg でも大文字でもよい", () => {
  const { guide, problems } = loadFiles({
    "shared/icons/photo.jpeg": "x",
    "shared/icons/logo.PNG": "y",
    "demo/figures/map.yaml": MAP.replace("icon: user", "icon: photo").replace(
      "icon: mail",
      "icon: logo",
    ),
  });
  assert.deepEqual(problems, []);
  assert.deepEqual(guide!.images, {
    logo: `data:image/png;base64,${btoa("y")}`,
    photo: `data:image/jpeg;base64,${btoa("x")}`,
  });
});

/** 壁打ちと同じ、共有のフォルダが 2 つの読み方。後ろの own を優先する */
const loadBoth = (files: Record<string, string>) => loadFiles(files, ["shared", "own"]);
const bothProblems = (files: Record<string, string>) =>
  loadBoth(files).problems.map((p) => `${p.file}:${p.line}: ${p.message}`);

// owldex-test: discussion.same-expression
test("壁打ちは、2 つの shared の用語、読み方、アイコンを使え、同じ名前なら壁打ちの方を使う", () => {
  const { guide, problems } = loadBoth({
    ...NOTES,
    "shared/glossary.yaml": "待ち行列: 解説の説明\n受付: 解説だけ\n",
    "own/glossary.yaml": "待ち行列: 壁打ちの説明\n順番: 壁打ちだけ\n",
    "shared/readings.yaml": "API: エーピーアイ\nDB: ディービー\n",
    "own/readings.yaml": "API: アピ\nMR: エムアール\n",
    "shared/icons/user.svg": "a",
    "shared/icons/server.svg": "b",
    "own/icons/server.png": "c",
    "own/icons/mail.svg": "d",
  });
  assert.deepEqual(problems, []);
  assert.deepEqual(guide!.glossary, {
    待ち行列: "壁打ちの説明",
    受付: "解説だけ",
    順番: "壁打ちだけ",
  });
  assert.deepEqual(guide!.readings, { API: "アピ", DB: "ディービー", MR: "エムアール" });
  assert.deepEqual(guide!.images, {
    user: `data:image/svg+xml;base64,${btoa("a")}`,
    server: `data:image/png;base64,${btoa("c")}`,
    mail: `data:image/svg+xml;base64,${btoa("d")}`,
  });
});

test("2 つの shared は、片方だけでも、両方なくてもよい", () => {
  const { "shared/glossary.yaml": glossary, ...rest } = NOTES;
  assert.deepEqual(bothProblems({}), []);
  assert.deepEqual(bothProblems({ ...rest, "shared/glossary.yaml": glossary }), []);
  assert.deepEqual(bothProblems({ ...rest, "own/glossary.yaml": glossary }), []);
});

test("片方の用語が読めなければ、その問題だけを出し、台本の用語は問題にしない", () => {
  const bad = "待ち行列: [順番を待つ所]\n";
  for (const file of ["shared/glossary.yaml", "own/glossary.yaml"]) {
    const { "shared/glossary.yaml": _, ...rest } = NOTES;
    const problems = bothProblems({ ...rest, [file]: bad });
    assert.equal(problems.length, 1, JSON.stringify(problems));
    assert.ok(problems[0].startsWith(`${file}:1: `), problems[0]);
  }
});

test("1 つのフォルダの中で重なったアイコンは、もう片方に同じ名前があっても問題になる", () => {
  for (const [twice, once] of [
    ["shared", "own"],
    ["own", "shared"],
  ]) {
    const problems = bothProblems({
      [`${twice}/icons/server.svg`]: "a",
      [`${twice}/icons/server.png`]: "b",
      [`${once}/icons/server.svg`]: "c",
    });
    assert.deepEqual(problems, [
      `${twice}/icons/server.svg:1: 同じ名前のアイコンが 2 つあります：server`,
    ]);
  }
});

test("使わない方の同じ名前のアイコンは、読めなくても問題にしない", () => {
  assert.deepEqual(
    bothProblems({ "shared/icons/server.svg/keep": "", "own/icons/server.svg": "a" }),
    [],
  );
});
