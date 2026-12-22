// エクスポートした HTML を実際のブラウザーで開き、声と時計を見せかけに替えずに再生する。
// CI の環境では、どの OS でも Chrome で動く
// owldex-test: viewer.single-file
import assert from "node:assert/strict";
import { exportHtml } from "../src/export/html.ts";
import { lineKey, spokenLines } from "../src/voice/clips.ts";
import { encodeWebm } from "../src/voice/webm.ts";
import { pageTest } from "./browser_page.ts";
import { orderSystem } from "./guides.ts";

/** 混んだマシンでは鳴り始めが 1 秒より遅れるので、それより長くする */
const SECONDS = 3;
const guide = orderSystem();
const lines = spokenLines(guide);

pageTest(
  "声をすべて読み込めて、再生すると、声に合わせて時計が進む",
  () => {
    const clip = encodeWebm(new Int16Array(24000 * SECONDS));
    return exportHtml([guide], new Map(lines.map((line) => [lineKey(guide, line), clip])));
  },
  async (page) => {
    const clips = await page.run<{ seconds: number; error?: string }[]>(
      `Promise.all([...document.querySelectorAll("audio")].map((audio) => new Promise((done) => {
        audio.onloadedmetadata = () => done({ seconds: audio.duration });
        audio.onerror = () => done({ seconds: 0, error: audio.error.message });
        audio.preload = "auto";
        audio.load();
      })))`,
    );
    assert.equal(clips.length, lines.length);
    for (const { seconds, error } of clips) {
      assert.equal(error, undefined);
      assert.ok(Math.abs(seconds - SECONDS) < 0.1, `長さが ${seconds} 秒`);
    }
    assert.equal(await page.run("owlcast.clock.now()"), 0);
    await page.click("#play");
    await page.until(`document.querySelector("audio").played.length`);
    // 1 つ目の文を過ぎるまで進める
    await page.until(`owlcast.clock.now() > ${SECONDS + 0.5}`);
  },
);
