import assert from "node:assert/strict";
import { exportHtml } from "../src/export/html.ts";
import type { Guide } from "../src/model/types.ts";
import { lineKey, spokenLines } from "../src/voice/clips.ts";
import { encodeWebm } from "../src/voice/webm.ts";
import { loadFiles, orderSystem, script } from "./guides.ts";

const WEBM = encodeWebm(new Int16Array(24000));
const clipsOf = (guide: Guide) =>
  new Map(spokenLines(guide).map((line) => [lineKey(guide, line), WEBM]));

/** HTML と、その中の base64 をすべて文字に戻したもの */
function contents(guide: Guide) {
  const html = exportHtml([guide], clipsOf(guide));
  const inside = [...html.matchAll(/data:([^;,"]+)[^,"]*;base64,([^"]*)/g)]
    .map(([, type, body]) => ({
      type,
      body: new TextDecoder().decode(Uint8Array.fromBase64(body)),
    }));
  return { html, inside, all: [html, ...inside.map(({ body }) => body)].join("\n") };
}
const page = contents(orderSystem());

// owldex-test: viewer.single-file
Deno.test("素の <style> と <script> がなく、中身はすべて data URI で入る", () => {
  assert.doesNotMatch(page.html, /<style/);
  for (const [tag] of page.html.matchAll(/<script[^>]*>/g)) assert.match(tag, /src="data:/);
  assert.match(page.html, /<script[^>]*><\/script>/);
  assert.deepEqual(
    page.inside.map(({ type }) => type).filter((type) => type !== "audio/webm").sort(),
    ["text/css", "text/javascript"],
  );
});

Deno.test("外から何も読み込まない", () => {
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
Deno.test("見せてはいけないことの指定は、HTML にも、base64 を戻した中身にも出ない", () => {
  const guide = orderSystem();
  assert.ok(page.all.includes("止めずにためる"), "中身を読めていない");
  assert.ok(!page.all.includes(guide.withhold!));
  assert.ok(!page.all.includes("withhold"));
});

// owldex-test: viewer.subtitle
Deno.test("文の中の </script> と絵文字が、そのまま入る", () => {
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
Deno.test("クレジットには、使った声だけが出る", () => {
  assert.ok(page.html.includes("VOICEVOX:四国めたん"));
  assert.ok(page.html.includes("VOICEVOX:ずんだもん"));
  const guide = orderSystem();
  guide.items["receive-order"].scenes[0].lines.shift();
  assert.ok(contents(guide).all.includes("VOICEVOX:四国めたん"));
  assert.ok(!contents(guide).all.includes("VOICEVOX:ずんだもん"));
});

// owldex-test: distribution.notices
Deno.test("owlcast とアイコンの、著作権とライセンスの表示が入る", () => {
  assert.ok(page.html.includes("Copyright (c) 2026 owoDra"));
  assert.ok(page.html.includes("Lucide Icons and Contributors"));
  assert.ok(page.html.includes("Copyright (c) 2013-present Cole Bemis"));
});

Deno.test("同じ文のクリップは 1 つだけ入り、使わないアイコンは入らない", () => {
  const guide = orderSystem();
  const { lines } = guide.items["receive-order"].scenes[0];
  lines.push({ ...lines[0], motion: [] });
  assert.equal(contents(guide).html.match(/<audio/g)!.length, 3);
  assert.ok(page.all.includes('"credit-card"'));
  assert.ok(!page.all.includes('"a-arrow-down"'));
});

Deno.test("マークには、名前と所だけが入り、未決事項の元の場所は入らない", () => {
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
