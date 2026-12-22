// owldex-test: viewer.annotations
// owldex-test: viewer.premises
import assert from "node:assert/strict";
import { assets } from "../src/assets.ts";
import { exportHtml } from "../src/export/html.ts";
import type { Card } from "../src/viewer/player.ts";
import { type Page, pageTest } from "./browser_page.ts";
import { orderRenewal } from "./guides.ts";

const bundle = await new Deno.Command(Deno.execPath(), {
  args: ["bundle", "--quiet", "--platform=browser", "--format=iife", "tests/cards_stage.ts"],
}).output();
assert.ok(bundle.success, new TextDecoder().decode(bundle.stderr));

const guide = orderRenewal();
guide.evidence.code = {
  title: "受付のコード",
  source: "code",
  supports: "current",
  checked: "2026-12-22",
  commit: "0a1b2c3",
  file: "src/reception.ts",
  lines: "10-42",
};
// どこからも指さない根拠は、ページに入らない
guide.items["two-plans"].scenes[0].evidence!.push("code");
/** 同じデータと見た目のページに、カードだけを出す */
function stage() {
  const { script } = assets;
  assets.script = new TextDecoder().decode(bundle.stdout);
  try {
    return exportHtml([guide], new Map(), () => 3);
  } finally {
    assets.script = script;
  }
}
const open = (page: Page, card: Card) => page.run(`cards.open(${JSON.stringify(card)})`);
const text = (page: Page) => page.run<string>(`document.querySelector(".card")?.innerText ?? ""`);
const log = (page: Page) => page.run<string[]>("log.splice(0)");

pageTest("カードに、種類ごとの中身を出す", stage, async (page) => {
  const shows = async (card: Card, ...parts: string[]) => {
    await open(page, card);
    const shown = await text(page);
    for (const part of parts) assert.ok(shown.includes(part), `${part} がない：\n${shown}`);
    assert.ok(!shown.includes("undefined"), shown);
  };
  await shows({ kind: "term", id: "待ち行列" }, "用語", "待ち行列", "順番にためておき");
  await shows(
    { kind: "faq", id: "queue-limit" },
    "質問",
    "いっぱいになったら？",
    "新しい注文を断り",
  );
  await shows(
    { kind: "reason", id: "split-worker" },
    ...["理由", "受付から分ける", "取りこぼさないこと"],
    ...["採らなかった案", "受付の台数だけを増やす", "待つ時間は短くならない"],
    ...["根拠", "待ち行列の順序の保証"],
  );
  await shows({ kind: "risk", id: "double-order" }, "リスク", "2 回処理する", "もう一度渡される");
  await shows(
    { kind: "open-item", id: "standby-place" },
    ...["未決事項", "予備を同じ建物に", "決めないと進めない", "同じ建物", "離れた建物", "費用、"],
  );
  await shows({ kind: "open-item", id: "overseas" }, "後で決める", "国内版の公開後");
  await shows(
    { kind: "premises" },
    ...["目的と前提", "2 つの案の違いを知り", "国内の注文だけを扱う", "2026-12-22"],
  );
});

pageTest("根拠は、リンクと、確かめた日や場所、コードなら時点と行を出す", stage, async (page) => {
  await open(page, { kind: "evidence", ids: ["queue-order", "order-count", "code"] });
  const shown = await text(page);
  for (
    const part of ["待ち行列の順序の保証", "2026-12-22", "社内の計測の記録", "0a1b2c3", "10-42"]
  ) {
    assert.ok(shown.includes(part), part);
  }
  assert.ok(shown.includes("src/reception.ts"));
  const link = `document.querySelector(".card a")`;
  assert.equal(await page.run(`${link}.href`), "https://example.com/queue");
  assert.equal(await page.run(`${link}.target + " " + ${link}.rel`), "_blank noopener noreferrer");
});

pageTest(
  "開くと止め、別のカードに替えても続きへ進めず、閉じると続きへ進む",
  stage,
  async (page) => {
    assert.equal(await page.run("cards.close()"), false);
    assert.deepEqual(await log(page), []);
    await open(page, { kind: "term", id: "予備" });
    await open(page, { kind: "risk", id: "double-order" });
    assert.deepEqual(await log(page), ["hold"]);
    assert.equal(await page.run(`document.querySelectorAll(".card").length`), 1);
    await page.until("cards.width === 456");
    await page.click(`.card [aria-label="閉じる"]`);
    assert.deepEqual(await log(page), ["release"]);
    assert.equal(await text(page), "");
    await page.until("cards.width === 0");
    assert.equal(await page.run("cards.close()"), false);
    assert.deepEqual(await log(page), []);
  },
);

pageTest("解説が替わって片付けると、カードも、止めた再生も残さない", stage, async (page) => {
  await open(page, { kind: "premises" });
  await page.run("cards.remove()");
  assert.deepEqual(await log(page), ["hold", "release"]);
  assert.equal(await page.run("cards.width"), 0);
  assert.equal(await text(page), "");
});

pageTest("閉じると、開く前にフォーカスのあった所へ戻す", stage, async (page) => {
  await page.run(`for (const id of ["one", "two"]) {
    const button = document.createElement("button");
    button.id = id;
    document.body.append(button);
  }`);
  const focused = () => page.run("document.activeElement.id");
  await page.run("one.focus()");
  await open(page, { kind: "open-items" });
  assert.ok(await page.run(`document.querySelector(".card").contains(document.activeElement)`));
  // カードの中から別のカードに替えても、戻る所は変わらない
  await open(page, { kind: "term", id: "予備" });
  await page.run("cards.close()");
  assert.equal(await focused(), "one");
  // 外から別のカードに替えたら、後から押した所に戻る
  await open(page, { kind: "term", id: "予備" });
  await page.run("two.focus()");
  await open(page, { kind: "premises" });
  await page.run("cards.close()");
  assert.equal(await focused(), "two");
});

pageTest(
  "カードの中で押したキーも、再生の操作に届く。スペースは、フォーカスのあるボタンを押す",
  stage,
  async (page) => {
    await page.run(`globalThis.keys = []; addEventListener("keydown", ({key}) => keys.push(key))`);
    await open(page, { kind: "premises" });
    await page.key("Tab"); // 閉じるボタンへ
    await page.key("Escape");
    await page.key(" ");
    assert.deepEqual(await page.run("keys"), ["Tab", "Escape", " "]);
    assert.equal(await text(page), "", "Space で閉じるボタンを押せない");
  },
);

// owldex-test: viewer.open-items
pageTest("未決事項の一覧は、2 つに分けて並べ、選ぶと話す場面へ移る", stage, async (page) => {
  await open(page, { kind: "open-items" });
  const shown = await text(page);
  const order = ["決めないと進めない", "予備を同じ建物に", "後で決める", "海外からの注文"];
  const places = order.map((part) => shown.indexOf(part));
  assert.ok(places[0] >= 0);
  assert.deepEqual(places, places.toSorted((a, b) => a - b));
  await page.click(".card li button");
  assert.deepEqual(await log(page), ["hold", "remaining/undecided", "release"]);
  assert.equal(await text(page), "");
});

const nowhere = () => {
  guide["open-items"].name = { title: "新しい名前", when: "later", "decide-by": "公開後" };
  try {
    return stage();
  } finally {
    delete guide["open-items"].name;
  }
};
pageTest("移る場面のない未決事項は、中身を見せる", nowhere, async (page) => {
  await open(page, { kind: "open-items" });
  await page.click(".card ul:last-of-type li:last-child button");
  assert.deepEqual(await log(page), ["hold"]);
  const shown = await text(page);
  assert.ok(shown.includes("新しい名前") && shown.includes("公開後"), shown);
});
