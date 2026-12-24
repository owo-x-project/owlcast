import assert from "node:assert/strict";
import { Buffer } from "node:buffer";
import { test } from "vitest";
import { assets } from "../src/assets.ts";
import { exportHtml, UI_ICONS } from "../src/export/html.ts";
import type { Diagram, Guide } from "../src/model/types.ts";
import { optionsOf } from "../src/timeline/events.ts";
import { compileScene, stateAt } from "../src/timeline/timeline.ts";
import type { Page } from "../src/viewer/page.ts";
import { lineKey, spokenLines } from "../src/voice/clips.ts";
import { encodeWebm } from "../src/voice/webm.ts";
import { loadFiles, orderRenewal, orderSystem, script, small } from "./guides.ts";

const WEBM = encodeWebm(new Int16Array(24000));
const clipsOf = (guide: Guide) =>
  new Map(spokenLines(guide).map((line) => [lineKey(guide, line), WEBM]));

/** HTML と、その中の base64 をすべて文字に戻したもの */
function contents(...guides: Guide[]) {
  const html = exportHtml(guides, new Map(guides.flatMap((guide) => [...clipsOf(guide)])));
  const inside = [...html.matchAll(/data:([^;,"]+)[^,"]*;base64,([^"]*)/g)].map(
    ([, type, body]) => ({
      type,
      body: new TextDecoder().decode(Buffer.from(body, "base64")),
    }),
  );
  return { html, inside, all: [html, ...inside.map(({ body }) => body)].join("\n") };
}
const page = contents(orderSystem());

/** ページに入れたデータ */
function dataOf(...guides: Guide[]): Page {
  const js = contents(...guides).inside.find(({ type }) => type === "text/javascript")!.body;
  return JSON.parse(js.slice("globalThis.page=".length, -assets.script.length - 1));
}

// owldex-test: viewer.single-file
test("素の <style> と <script> がなく、中身はすべて data URI で入る", () => {
  assert.doesNotMatch(page.html, /<style/);
  for (const [tag] of page.html.matchAll(/<script[^>]*>/g)) assert.match(tag, /src="data:/);
  assert.match(page.html, /<script[^>]*><\/script>/);
  assert.deepEqual(
    page.inside
      .map(({ type }) => type)
      .filter((type) => type !== "audio/webm")
      .sort(),
    ["text/css", "text/javascript"],
  );
});

test("外から何も読み込まない", () => {
  for (const [, url] of page.html.matchAll(/(?:src|href)="([^"]*)"/g)) assert.match(url, /^data:/);
  const css = page.inside.find(({ type }) => type === "text/css")!.body;
  assert.doesNotMatch(css, /@import|url\(/);
  const js = page.inside.find(({ type }) => type === "text/javascript")!.body;
  assert.doesNotMatch(js, /\bfetch\(|XMLHttpRequest|\bimport\(/);
  // 残る URL は、読み込まない SVG の名前空間だけ
  assert.deepEqual(
    [...new Set((css + js).match(/https?:\/\/[^"'`\s]+/g))],
    ["http://www.w3.org/2000/svg"],
  );
});

// owldex-test: viewer.no-internal-notes
test("見せてはいけないことの指定は、HTML にも、base64 を戻した中身にも出ない", () => {
  const guide = orderSystem();
  assert.ok(page.all.includes("止めずにためる"), "中身を読めていない");
  assert.ok(!page.all.includes(guide.withhold!));
  assert.ok(!page.all.includes("withhold"));
});

// owldex-test: viewer.subtitle
test("文の中の </script> と絵文字が、そのまま入る", () => {
  const guide = orderSystem();
  const text = '</script><b>"押す"</b> & 🦉';
  guide.items["receive-order"].scenes[0].lines[0].text = text;
  guide.title = "<b>題</b> & 🦉";
  const { html, inside } = contents(guide);
  assert.ok(html.includes("<title>&lt;b&gt;題&lt;/b&gt; &amp; 🦉</title>"));
  const js = inside.find(({ type }) => type === "text/javascript")!.body;
  assert.ok(js.includes(JSON.stringify(text)));
  assert.match(html, /src="data:text\/javascript;charset=utf-8;base64,/);
});

// owldex-test: viewer.voice-credit
test("クレジットには、使った声だけが出る", () => {
  assert.ok(page.html.includes("VOICEVOX:四国めたん"));
  assert.ok(page.html.includes("VOICEVOX:ずんだもん"));
  const guide = orderSystem();
  guide.items["receive-order"].scenes[0].lines.shift();
  assert.ok(contents(guide).all.includes("VOICEVOX:四国めたん"));
  assert.ok(!contents(guide).all.includes("VOICEVOX:ずんだもん"));
});

// owldex-test: distribution.notices
test("owlcast とアイコンの、著作権とライセンスの表示が入る", () => {
  assert.ok(page.html.includes("Copyright (c) 2026 owoDra"));
  assert.ok(page.html.includes("Lucide Icons and Contributors"));
  assert.ok(page.html.includes("Copyright (c) 2013-present Cole Bemis"));
});

test("同じ文のクリップは 1 つだけ入り、使わないアイコンは入らない", () => {
  const guide = orderSystem();
  const { lines } = guide.items["receive-order"].scenes[0];
  lines.push({ ...lines[0], motion: [] });
  assert.equal(contents(guide).html.match(/<audio/g)!.length, 3);
  assert.ok(page.all.includes('"credit-card"'));
  assert.ok(!page.all.includes('"a-arrow-down"'));
});

test("マークには、名前と所だけが入り、未決事項の元の場所は入らない", () => {
  const { guide } = loadFiles({
    "demo/open-items.yaml": `timing:
  title: 更新の時期
  when: later
  decide-by: 公開の後
  at: [map.b]
  source: docs/plans/secret-place.md
`,
    "shared/icons/server.svg": "<svg/>",
    "demo/scripts/item.yaml": script(["pulse: timing", "stamp: 拒否"]),
  });
  const { all } = contents(guide!);
  assert.ok(all.includes('"marks":[{"id":"timing","kind":"open-item","at":["map.b"]}]'));
  assert.ok(!all.includes("secret-place"));
  assert.ok(all.includes(`"server":"data:image/svg+xml;base64,${btoa("<svg/>")}"`));
});

// owldex-test: viewer.no-internal-notes
test("ページで開けない用語、図、根拠は、HTML に入らない", () => {
  const proof = (name: string) =>
    `${name}:\n  title: ${name} の根拠\n  source: record\n  supports: reason\n` +
    "  checked: 2026-12-22\n  place: 議事録\n";
  const map = small("figures/map.yaml");
  const { guide, problems } = loadFiles({
    "demo/guide.yaml":
      small("guide.yaml") +
      "options:\n  - {id: small, name: まとめる}\n  - {id: large, name: 分ける}\n",
    "demo/figures/base.yaml": map
      .replace("label: 受付", "label: 元の図だけの名前")
      .replace("icon: user", "icon: hidden-icon"),
    "demo/figures/map.yaml":
      "type: diagram\nextends: base\nnodes:\n" +
      "  - {id: a, at: [80, 200], label: 受付, in: site}\n",
    "demo/figures/map.large.yaml": "type: diagram\nextends: map\n",
    "demo/figures/late.yaml": map,
    "demo/motions.yaml": "swap:\n  - sequence: [{wait: 1}, {show: late}]\n",
    "demo/scripts/item.yaml": script(["focus: a"], ["run: swap"]) + "        terms: [受付]\n",
    "demo/evidence.yaml": proof("seen") + proof("unseen"),
    "demo/reasons.yaml":
      "seen:\n  title: 見える理由\n  criteria: 基準\n  evidence: [seen]\n  at: map.a\n",
    "shared/glossary.yaml": "受付: 注文を受ける所\n別の用語: ほかの解説だけの説明\n",
    "shared/icons/hidden-icon.svg": "<svg/>",
  });
  assert.deepEqual(problems, []);
  const [data] = dataOf(guide!).guides;
  assert.deepEqual(
    [data.glossary, data.figures, data.evidence, data.images].map((items) =>
      Object.keys(items).sort(),
    ),
    [["受付"], ["late", "map", "map.large"], ["seen"], []],
  );
});

test("ページに入れたデータだけで、どの場面も、どの案でも、すべての時刻の姿を求められる", () => {
  for (const guide of [orderSystem(), orderRenewal()]) {
    const [data] = dataOf(guide).guides;
    for (const scene of Object.values(data.items).flatMap(({ scenes }) => scenes)) {
      for (const option of optionsOf(data)) {
        const compiled = compileScene(data, scene, option, ({ seconds }) => seconds);
        const whole = compileScene(guide, scene, option, ({ seconds }) => seconds);
        for (const { start } of [...compiled.lines, ...compiled.events]) {
          assert.deepEqual(stateAt(compiled, start), stateAt(whole, start));
        }
      }
    }
  }
});

// owldex-test: guide.compare-options
test("項目ごとの案の図が、すべて HTML に入る", () => {
  const own = (...ids: string[]) =>
    `options:\n${ids.map((id) => `  - {id: ${id}, name: ${id} の案}\n`).join("")}`;
  const map = small("figures/map.yaml");
  const child = "type: diagram\nextends: base\n";
  const { guide, problems } = loadFiles({
    "demo/guide.yaml": small("guide.yaml").replace("[item]", "[item, queue, notice]"),
    "demo/scripts/queue.yaml":
      script(["focus: a"]).replace("figure: map", "figure: queue") + own("one", "two"),
    // 動きの中で出す図も、使う項目の案で入れる
    "demo/scripts/notice.yaml": script(["focus: a"], ["run: swap"]) + own("mail", "chat"),
    "demo/motions.yaml": "swap:\n  - sequence: [{wait: 1}, {show: notice}]\n",
    "demo/figures/base.yaml": map,
    "demo/figures/queue.one.yaml": child,
    "demo/figures/queue.two.yaml": child,
    "demo/figures/notice.mail.yaml": child,
    "demo/figures/notice.chat.yaml": child,
  });
  assert.deepEqual(problems, []);
  const [data] = dataOf(guide!).guides;
  assert.deepEqual(Object.keys(data.figures).sort(), [
    "map",
    "notice.chat",
    "notice.mail",
    "queue.one",
    "queue.two",
  ]);
  assert.deepEqual(
    Object.values(data.items).map(({ options }) => options?.map(({ id }) => id)),
    [undefined, ["one", "two"], ["mail", "chat"]],
  );
  assert.ok(!("options" in data.items.item) && !("options" in data));
});

// owldex-test: viewer.export-selection
test("まとめても、同じ名前の項目、図、根拠、案が、解説ごとに分かれ、同じ文のクリップは 1 つだけ入る", () => {
  const guideOf = (title: string) =>
    loadFiles({
      "demo/guide.yaml":
        small("guide.yaml").replace("小さい解説", title) +
        `options:\n  - {id: small, name: ${title}の案}\n`,
      "demo/figures/map.yaml": small("figures/map.yaml").replace(
        "label: 受付",
        `label: ${title}の受付`,
      ),
      "demo/evidence.yaml":
        `proof:\n  title: ${title}の根拠\n  source: official\n` +
        "  supports: technology\n  checked: 2026-12-22\n  url: https://example.com/a\n",
      "demo/scripts/item.yaml":
        `${small("scripts/item.yaml")
          .replace("title: 項目", `title: ${title}の項目`)
          .replace("figure: map", "figure: map\n    evidence: [proof]")}` +
        `      - metan: ${title}だけの文。\n`,
    }).guide!;
  const guides = [guideOf("甲"), guideOf("乙")];
  const { html } = contents(...guides);
  const page = dataOf(...guides);
  const seen = page.guides.map(({ title, options, items, figures, evidence }) => {
    const map = figures.map as Diagram;
    return [title, options![0].name, items.item.title, map.nodes[0].label, evidence.proof.title];
  });
  assert.deepEqual(
    seen,
    ["甲", "乙"].map((t) => [t, `${t}の案`, `${t}の項目`, `${t}の受付`, `${t}の根拠`]),
  );
  // 同じ文が 2 つと、それぞれの文が 1 つずつ
  assert.equal(html.match(/<audio/g)!.length, 4);
  const clips = page.guides.map(({ items }) => items.item.scenes[0].lines.map(({ clip }) => clip));
  assert.deepEqual(clips, [
    [0, 1, 2],
    [0, 1, 3],
  ]);
});

test("画面で使うアイコンは、すべて入る", () => {
  const js = page.inside.find(({ type }) => type === "text/javascript")!.body;
  for (const name of UI_ICONS) assert.ok(js.includes(`"${name}":[[`), name);
});
