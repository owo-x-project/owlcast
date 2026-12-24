// owldex-test: viewer.current-spot
// owldex-test: viewer.open-items
import assert from "node:assert/strict";
import { Buffer } from "node:buffer";
import { test } from "vitest";
import { exportHtml } from "../src/export/html.ts";
import type { Guide } from "../src/model/types.ts";
import { firstSceneFor } from "../src/timeline/scenes.ts";
import type { PageGuide } from "../src/viewer/page.ts";
import { loadFiles, orderRenewal, script, small } from "./guides.ts";

/** ページに入れたデータ。どの文も 3 秒 */
function pageOf(guide: Guide): PageGuide {
  const html = exportHtml([guide], new Map(), () => 3);
  const body = html.match(/<script src="data:text\/javascript;charset=utf-8;base64,([^"]+)/)![1];
  const code = new TextDecoder().decode(Buffer.from(body, "base64"));
  // 初めの文が、ページのデータ
  return JSON.parse(code.slice("globalThis.page=".length, code.indexOf("};") + 1)).guides[0];
}

const guide = pageOf(orderRenewal());

/** 本編が item、深掘りが deep の解説 */
function withDeep(item: string, deep: string, files: Record<string, string> = {}) {
  const { guide, problems } = loadFiles({
    "demo/guide.yaml": small("guide.yaml") + "deep-dives:\n  - {group: 詳しく, items: [deep]}\n",
    "demo/scripts/item.yaml": item,
    "demo/scripts/deep.yaml": deep,
    ...files,
  });
  assert.deepEqual(problems, []);
  return pageOf(guide!);
}

test("ノードに寄るか、明るくする最初の場面を返す", () => {
  assert.equal(firstSceneFor(guide, { node: "plan.reception" }), "two-plans/small");
  assert.equal(firstSceneFor(guide, { node: "plan.worker" }), "two-plans/large");
  assert.equal(firstSceneFor(guide, { node: "release-steps.build" }), "release/steps");
});

test("深掘りにしか出ないノードは、深掘りの場面を返し、本編にもあれば本編を先に選ぶ", () => {
  assert.equal(firstSceneFor(guide, { node: "plan.standby" }), "outage/stop");
  const [a, b] = [script(["spotlight: [a]"]), script(["spotlight: [b]"], ["focus: [a]"])];
  assert.equal(firstSceneFor(withDeep(a, b), { node: "map.a" }), "item/one");
  assert.equal(firstSceneFor(withDeep(a, b), { node: "map.b" }), "deep/one");
});

test("寄りも明るくもしないノードと、別の図の同じ名前のノードは、選ばない", () => {
  assert.equal(firstSceneFor(guide, { node: "plan.user" }), null);
  const other = withDeep(script(["spotlight: [a]"]), script([]), {
    "demo/figures/other.yaml": small("figures/map.yaml"),
  });
  assert.equal(firstSceneFor(other, { node: "other.a" }), null);
});

test("組み合わせの中の動きと、途中で替わった図の動きも見る", () => {
  const files = {
    "demo/motions.yaml": "look:\n  - sequence:\n      - wait: 1\n      - focus: [b]\n",
    "demo/figures/other.yaml": small("figures/map.yaml"),
    "demo/figures/list.yaml":
      "type: table\ntitle: 表\ncolumns:\n  - {id: x, label: 列}\nrows:\n  - {id: r, label: 行, cells: [値]}\n",
  };
  const named = withDeep(script(["run: look"]), script([]), files);
  assert.equal(firstSceneFor(named, { node: "map.b" }), "item/one");
  const shown = withDeep(script(["show: other"], ["spotlight: [a]"]), script([]), files);
  assert.equal(firstSceneFor(shown, { node: "other.a" }), "item/one");
  assert.equal(firstSceneFor(shown, { node: "map.a" }), null);
  // 重ねた表では、下の図は替わらない
  const over = withDeep(script(["show: list"], ["spotlight: [a]"]), script([]), files);
  assert.equal(firstSceneFor(over, { node: "map.a" }), "item/one");
});

test("前の文の動きの途中で、次の文が始まるときは、時刻の順で図を追う", () => {
  // 1 文目の show は 5 秒後。2 文目は、図が替わる前に a を照らす
  const guide = withDeep(
    script(["sequence: [{wait: 5}, {show: other}]"], ["spotlight: [a]"]),
    script([]),
    { "demo/figures/other.yaml": small("figures/map.yaml") },
  );
  assert.equal(firstSceneFor(guide, { node: "map.a" }), "item/one");
  assert.equal(firstSceneFor(guide, { node: "other.a" }), null);
});

test("案によって図にも表にもなる名前は、図になる案の動きで選ぶ", () => {
  const table =
    "type: table\ntitle: 表\ncolumns:\n  - {id: x, label: 列}\nrows:\n  - {id: r, label: 行, cells: [値]}\n";
  const guide = withDeep(script(["show: view"], ["spotlight: [a]"]), script([]), {
    "demo/guide.yaml":
      small("guide.yaml") +
      "deep-dives:\n  - {group: 詳しく, items: [deep]}\n" +
      "options:\n  - {id: x, name: 前}\n  - {id: y, name: 後}\n",
    "demo/figures/view.x.yaml": table,
    "demo/figures/view.y.yaml": small("figures/map.yaml"),
  });
  assert.equal(firstSceneFor(guide, { node: "view.a" }), "item/one");
  assert.equal(firstSceneFor(guide, { node: "map.a" }), "item/one");
});

// owldex-test: guide.compare-options
test("項目の案の図しかない表を重ねても、下の図で選ぶ", () => {
  const table =
    "type: table\ntitle: 表\ncolumns:\n  - {id: x, label: 列}\nrows:\n  - {id: r, label: 行, cells: [値]}\n";
  const own = "options:\n  - {id: x, name: 前}\n  - {id: y, name: 後}\n";
  const guide = withDeep(script(["show: list"], ["spotlight: [a]"]) + own, script([]), {
    "demo/figures/list.x.yaml": table,
    "demo/figures/list.y.yaml": table,
  });
  assert.equal(firstSceneFor(guide, { node: "map.a" }), "item/one");
});

test("未決事項は、話す最初の場面を返す", () => {
  assert.equal(firstSceneFor(guide, { openItem: "overseas" }), "remaining/undecided");
  assert.equal(firstSceneFor(guide, { openItem: "standby-place" }), "remaining/undecided");
});

test("話す場面のない未決事項は、図の場所で選び、それもなければ null を返す", () => {
  const items =
    "place:\n  title: 置き場所\n  when: blocking\n  candidates: [前, 後]\n" +
    "  affects: 費用\n  at: [map.c, map.b]\nnowhere:\n  title: 名前\n  when: later\n" +
    "  decide-by: 公開後\n";
  const deep = withDeep(script(["spotlight: [a]"]), script(["spotlight: [b]"]), {
    "demo/open-items.yaml": items,
  });
  assert.equal(firstSceneFor(deep, { openItem: "place" }), "deep/one");
  assert.equal(firstSceneFor(deep, { openItem: "nowhere" }), null);
});
