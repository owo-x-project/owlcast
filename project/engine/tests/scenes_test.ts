// owldex-test: viewer.current-spot
// owldex-test: viewer.open-items
import assert from "node:assert/strict";
import { exportHtml } from "../src/export/html.ts";
import { firstSceneFor } from "../src/timeline/scenes.ts";
import type { PageGuide } from "../src/viewer/page.ts";
import { loadFiles, orderRenewal, script, small } from "./guides.ts";

const guide = orderRenewal();

/** 本編が item、深掘りが deep の解説 */
function withDeep(item: string, deep: string, files: Record<string, string> = {}) {
  const { guide, problems } = loadFiles({
    "demo/guide.yaml": small("guide.yaml") + "deep-dives:\n  - {group: 詳しく, items: [deep]}\n",
    "demo/scripts/item.yaml": item,
    "demo/scripts/deep.yaml": deep,
    ...files,
  });
  assert.deepEqual(problems, []);
  return guide!;
}

Deno.test("ノードに寄るか、明るくする最初の場面を返す", () => {
  assert.equal(firstSceneFor(guide, { node: "plan.reception" }), "two-plans/small");
  assert.equal(firstSceneFor(guide, { node: "plan.worker" }), "two-plans/large");
  assert.equal(firstSceneFor(guide, { node: "release-steps.build" }), "release/steps");
});

Deno.test("深掘りにしか出ないノードは、深掘りの場面を返し、本編にもあれば本編を先に選ぶ", () => {
  assert.equal(firstSceneFor(guide, { node: "plan.standby" }), "outage/stop");
  const [a, b] = [script(["spotlight: [a]"]), script(["spotlight: [b]"], ["focus: [a]"])];
  assert.equal(firstSceneFor(withDeep(a, b), { node: "map.a" }), "item/one");
  assert.equal(firstSceneFor(withDeep(a, b), { node: "map.b" }), "deep/one");
});

Deno.test("寄りも明るくもしないノードと、別の図の同じ名前のノードは、選ばない", () => {
  assert.equal(firstSceneFor(guide, { node: "plan.user" }), null);
  const other = withDeep(script(["spotlight: [a]"]), script([]), {
    "demo/figures/other.yaml": small("figures/map.yaml"),
  });
  assert.equal(firstSceneFor(other, { node: "other.a" }), null);
});

Deno.test("組み合わせの中の動きと、途中で替わった図の動きも見る", () => {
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

Deno.test("案によって図にも表にもなる名前は、図になる案の動きで選ぶ", () => {
  const table =
    "type: table\ntitle: 表\ncolumns:\n  - {id: x, label: 列}\nrows:\n  - {id: r, label: 行, cells: [値]}\n";
  const guide = withDeep(script(["show: view"], ["spotlight: [a]"]), script([]), {
    "demo/guide.yaml": small("guide.yaml") +
      "deep-dives:\n  - {group: 詳しく, items: [deep]}\n" +
      "options:\n  - {id: x, name: 前}\n  - {id: y, name: 後}\n",
    "demo/figures/view.x.yaml": table,
    "demo/figures/view.y.yaml": small("figures/map.yaml"),
  });
  assert.equal(firstSceneFor(guide, { node: "view.a" }), "item/one");
  assert.equal(firstSceneFor(guide, { node: "map.a" }), "item/one");
});

Deno.test("未決事項は、話す最初の場面を返す", () => {
  assert.equal(firstSceneFor(guide, { openItem: "overseas" }), "remaining/undecided");
  assert.equal(firstSceneFor(guide, { openItem: "standby-place" }), "remaining/undecided");
});

Deno.test("話す場面のない未決事項は、図の場所で選び、それもなければ null を返す", () => {
  const items = "place:\n  title: 置き場所\n  when: blocking\n  candidates: [前, 後]\n" +
    "  affects: 費用\n  at: [map.c, map.b]\nnowhere:\n  title: 名前\n  when: later\n" +
    "  decide-by: 公開後\n";
  const deep = withDeep(script(["spotlight: [a]"]), script(["spotlight: [b]"]), {
    "demo/open-items.yaml": items,
  });
  assert.equal(firstSceneFor(deep, { openItem: "place" }), "deep/one");
  assert.equal(firstSceneFor(deep, { openItem: "nowhere" }), null);
});

Deno.test("ページに入れたデータでも、同じ場面を返す", () => {
  const html = exportHtml([guide], new Map(), () => 3);
  const script = html.match(/<script src="data:text\/javascript;charset=utf-8;base64,([^"]+)/)![1];
  const code = new TextDecoder().decode(Uint8Array.fromBase64(script));
  // 初めの文が、ページのデータ
  const json = code.slice("globalThis.page=".length, code.indexOf("};") + 1);
  const page = JSON.parse(json).guides[0] as PageGuide;
  assert.equal(firstSceneFor(page, { openItem: "standby-place" }), "remaining/undecided");
});
