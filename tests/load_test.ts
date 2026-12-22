// owldex-test: guide.text-data
// owldex-test: guide.policy
// owldex-test: guide.free-layout
// owldex-test: guide.as-of
// owldex-test: check.all-problems
import assert from "node:assert/strict";
import { cpSync } from "node:fs";
import { listGuides, loadGuide } from "../src/model/load.ts";
import { GUIDES, loadChanged, orderSystem } from "./guides.ts";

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
  assert.deepEqual(problems.map((p) => [p.file, p.line]), [[file, line]], JSON.stringify(problems));
  assert.ok(problems[0].message.includes(word), problems[0].message);
}

Deno.test("架空の注文システムを読める", () => {
  const guide = orderSystem();
  assert.equal(guide.title, "注文システムの現状");
  assert.equal(guide["as-of"], "2026-12-22");
  assert.deepEqual(guide.readings, { API: "エーピーアイ" });
  const [scene] = guide.items["receive-order"].scenes;
  assert.deepEqual(scene.lines.map((l) => l.speaker), ["zundamon", "metan", "metan"]);
  assert.deepEqual(scene.lines[0], {
    speaker: "zundamon",
    text: "注文のボタンを押したら、裏で何が起きるのだ？",
    motion: [
      { focus: ["user", "reception"] },
      { spotlight: ["user"] },
      { flow: ["user-reception"] },
    ],
  });
  assert.deepEqual(guide.figures.overview.nodes[1], {
    id: "reception",
    at: [360, 300],
    icon: "monitor",
    label: "受付",
    note: "注文を受け取る",
    in: "site",
  });
});

Deno.test("知らないキーは、その行の問題になる", () => {
  only({ [GUIDE]: (t) => t.replace("premises:", "premise:") }, GUIDE, 7, "premise");
  only({ [FIGURE]: (t) => t.replace("label: 受付, note", "label: 受付, nota") }, FIGURE, 9, "nota");
  only(
    { [SCRIPT]: (t) => t.replace("- flow: user-reception", "- flo: user-reception") },
    SCRIPT,
    10,
    "flo",
  );
});

Deno.test("見つからない名前は、その行の問題になる", () => {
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

Deno.test("話す人のない文は問題になり、書き間違いを二重に数えない", () => {
  only(
    { [SCRIPT]: (t) => t.replace(/- metan: 受付が.*\n {8}motion/, "- motion") },
    SCRIPT,
    11,
    "話す人",
  );
  only({ [SCRIPT]: (t) => t.replace("- metan: 受付", "- metn: 受付") }, SCRIPT, 11, "metn");
});

Deno.test("まだ使えない、案ごとの図のファイルは、黙って無視しない", () => {
  const dir = Deno.makeTempDirSync();
  cpSync(GUIDES, dir, { recursive: true });
  Deno.renameSync(`${dir}/${FIGURE}`, `${dir}/${FIGURE.replace("overview", "overview.small")}`);
  const { problems } = loadGuide(dir, "order-system");
  assert.deepEqual(problems.map((p) => p.file.slice(dir.length + 1)), [
    FIGURE.replace("overview", "overview.small"),
    SCRIPT,
  ]);
  Deno.removeSync(dir, { recursive: true });
});

Deno.test("足りない値、違う種類の値、YAML の書き間違いは問題になる", () => {
  only({ [GUIDE]: (t) => t.replace(/^goal.*\n/m, "") }, GUIDE, 1, "goal");
  only({ [GUIDE]: (t) => t.replace("kind: onboarding", "kind: onbording") }, GUIDE, 2, "onbording");
  only({ [FIGURE]: (t) => t.replace("at: [360, 300]", "at: [360]") }, FIGURE, 9, "2");
  only({ [FIGURE]: (t) => t.replace("type: diagram", "type: graph") }, FIGURE, 1, "graph");
  only({ [GUIDE]: (t) => t.replace("main: [receive-order]", "main: [") }, GUIDE, 10, "YAML");
});

Deno.test("中身のない目次、場面、文は問題になる", () => {
  only({ [GUIDE]: (t) => t.replace("[receive-order]", "[]") }, GUIDE, 9, "1 つ以上");
  only({ [SCRIPT]: () => "title: 空\nscenes: []\n" }, SCRIPT, 2, "1 つ以上");
  only(
    { [SCRIPT]: (t) => t.replace(/lines:[^]*/, "lines: []") },
    SCRIPT,
    5,
    "1 つ以上",
  );
  only({ [SCRIPT]: (t) => t.replace("flow: user-reception", "flow: []") }, SCRIPT, 10, "1 つ以上");
});

// owldex-test: check.data
Deno.test("同じ並びの中で重なった名前は、後の行の問題になる", () => {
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
  const twice = (t: string) => t + t.slice(t.indexOf("  - id: queue-first"));
  only({ [SCRIPT]: twice }, SCRIPT, 23, "queue-first");
});

Deno.test("枠の入れ子が輪になっていれば、輪の中の枠がそれぞれ問題になる", () => {
  const { problems } = loadChanged({
    [FIGURE]: (t) => t.replace("label: 注文サイト}", "label: 注文サイト, in: backstage}"),
  });
  assert.deepEqual(problems.map((p) => p.line), [5, 6]);
  assert.match(problems[0].message, /輪/);
});

Deno.test("文の途中の # から後ろが消える書き方は、問題になる", () => {
  only({ [SCRIPT]: (t) => t.replace("metan: 受付が", "metan: 受付 #1 が") }, SCRIPT, 11, "#");
  const { problems } = loadChanged({
    [SCRIPT]: (t) => t.replace(/metan: (受付が.*)/, 'metan: "受付 #1 が、$1"'),
  });
  assert.deepEqual(problems, []);
});

Deno.test("問題が 3 つあれば 3 つ返る", () => {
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

Deno.test("解説がないときは、問題として返す", () => {
  const { guide, problems } = loadGuide(GUIDES, "no-such-guide");
  assert.equal(guide, null);
  assert.equal(problems.length, 1);
  assert.equal(problems[0].file, `${GUIDES}/no-such-guide/guide.yaml`);
});

// owldex-test: guide.generic-location
Deno.test("guide.yaml のないフォルダは、解説の一覧に出ない", () => {
  const dir = Deno.makeTempDirSync();
  for (const name of ["b-guide", "a-guide", "empty", "notes"]) Deno.mkdirSync(`${dir}/${name}`);
  Deno.writeTextFileSync(`${dir}/a-guide/guide.yaml`, "");
  Deno.writeTextFileSync(`${dir}/b-guide/guide.yaml`, "");
  Deno.writeTextFileSync(`${dir}/notes/README.md`, "");
  Deno.writeTextFileSync(`${dir}/guide.yaml`, "");
  assert.deepEqual(listGuides(dir), ["a-guide", "b-guide"]);
  assert.deepEqual(listGuides(`${dir}/none`), []);
  Deno.removeSync(dir, { recursive: true });
});
