import assert from "node:assert/strict";
import {
  applyReadings,
  clipKey,
  makeClips,
  readClips,
  spokenText,
  VOICE,
} from "../src/voice/clips.ts";
import { encodeWebm, webmSeconds } from "../src/voice/webm.ts";
import { fetchVoicevox, voicevoxReady } from "../src/voice/fetch.ts";
import { openSynthesizer } from "../src/voice/synthesizer.ts";
import { orderSystem } from "./guides.ts";

// owldex-test: voice.readings
Deno.test("読み方は、長い語から当て、当てた後の文字には重ねて当てない", () => {
  const readings = { CI: "シーアイ", "CI/CD": "シーアイシーディー", "C++": "シープラプラ" };
  assert.equal(
    applyReadings("CI/CD と CI と C++", readings),
    "シーアイシーディー と シーアイ と シープラプラ",
  );
  assert.equal(applyReadings("甲乙", { 甲: "乙", 乙: "丙" }), "乙丙");
  assert.equal(applyReadings("そのまま", {}), "そのまま");
});

/** readings を当てて、声にする文 */
const spoken = (text: string, readings: Record<string, string> = {}) =>
  spokenText({ ...orderSystem(), readings }, { speaker: "metan", text, motion: [] });

// owldex-test: voice.natural-pause
Deno.test("声にするときは、日本語と数字に隣り合う半角の空白を詰める", () => {
  assert.equal(spoken("注文を 1 件ずつ、10 秒で送る"), "注文を1件ずつ、10秒で送る");
  assert.equal(spoken("注文 API を呼ぶ。"), "注文APIを呼ぶ。");
  assert.equal(spoken("C++ と、 Go で書く"), "C++と、Goで書く");
  assert.equal(spoken("担当は  受付 です"), "担当は受付です");
  assert.equal(spoken("Web 2 つ"), "Web2つ");
});

// owldex-test: voice.natural-pause
Deno.test("英単語どうしと、数字どうしの間の空白は残す", () => {
  assert.equal(
    spoken("注文 API は Google Cloud Storage に置く"),
    "注文APIはGoogle Cloud Storageに置く",
  );
  // 数字の付いた名前も、英単語と数える
  assert.equal(spoken("AWS EC2 S3 を使う"), "AWS EC2 S3を使う");
  assert.equal(spoken("S3 Bucket に置く"), "S3 Bucketに置く");
  assert.equal(spoken("1 2 と １ ２ を足す"), "1 2と１ ２を足す");
  assert.equal(spoken("Café Latte を出す"), "Café Latteを出す");
});

// owldex-test: voice.readings
// owldex-test: voice.natural-pause
Deno.test("読み方は、空白を詰める前の、書いたとおりの文に当てる。当てた後の空白も詰める", () => {
  const readings = { "EC 2": "イーシーツー", "1 日": "ついたち", API: "エーピーアイ" };
  assert.equal(spoken("EC 2 を 3 台", readings), "イーシーツーを3台");
  assert.equal(spoken("毎月 1 日 に送る", readings), "毎月ついたちに送る");
  // 英単語どうしの間でも、片方が読み方で日本語になれば、そこで声が止まる
  assert.equal(spoken("REST API を呼ぶ", readings), "RESTエーピーアイを呼ぶ");
});

// owldex-test: voice.incremental
Deno.test("クリップの名前は、文、話す人、声の設定、バージョンのどれが変わっても変わる", () => {
  const keys = [
    clipKey("文", "metan"),
    clipKey("文。", "metan"),
    clipKey("文", "zundamon"),
    clipKey("文", "metan", { ...VOICE, query: { ...VOICE.query, speedScale: 1.6 } }),
    clipKey("文", "metan", { ...VOICE, versions: { ...VOICE.versions, core: "0.18.0" } }),
    clipKey("文", "metan", { ...VOICE, bitrate: 48000 }),
  ];
  assert.equal(new Set(keys).size, keys.length);
  assert.equal(clipKey("文", "metan"), keys[0]);
  assert.match(keys[0], /^[0-9a-f]{64}$/);
});

// owldex-test: voice.incremental
Deno.test("声の設定が同じなら、前のバージョンで作ったクリップを使い続ける", () => {
  assert.equal(
    clipKey("注文を受け付けます", "metan"),
    "1b1dc11ebc92b122d16f64ffb3c1d3f4a9d05f4c62165bdc47001b4258caecb7",
  );
});

/** 1 秒の 440 Hz の音 */
const tone = Int16Array.from(
  { length: 24000 },
  (_, i) => 8000 * Math.sin(2 * Math.PI * 440 * i / 24000),
);

Deno.test("WebM の長さは、元の音より短くならず、30 ミリ秒より長くもならない", () => {
  const seconds = webmSeconds(encodeWebm(tone));
  assert.ok(seconds >= 1 && seconds < 1.03, `${seconds}`);
});

Deno.test("10 秒の声が 60 KB に収まる", () => {
  // 32 kbps の 40 KB に、入れ物の分を足した大きさ。圧縮する前は 480 KB
  assert.ok(
    encodeWebm(Int16Array.from({ length: 240000 }, (_, i) => tone[i % 24000])).length < 60_000,
  );
});

Deno.test("あるクリップは作り直さず、ないものだけを作る", async () => {
  const cache = await Deno.makeTempDir();
  const guide = orderSystem();
  assert.equal(readClips(guide, cache).missing.length, 3);
  const spoken: string[] = [];
  const speak = (text: string) => {
    spoken.push(text);
    return tone;
  };
  const synthesizer = () => Promise.resolve({ speak, close: () => {} });
  assert.equal(await makeClips(guide, cache, synthesizer), 3);
  // 声には読み方が当たっている
  assert.ok(spoken[2].includes("決済会社のエーピーアイで"), spoken[2]);

  assert.equal(await makeClips(guide, cache, () => Promise.reject(new Error("開いた"))), 0);
  guide.items["receive-order"].scenes[0].lines[0].text = "直した文なのだ";
  assert.equal(await makeClips(guide, cache, synthesizer), 1);
  assert.equal(spoken.at(-1), "直した文なのだ");
  const { clips, missing } = readClips(guide, cache);
  assert.deepEqual([clips.size, missing], [3, []]);
  await Deno.remove(cache, { recursive: true });
});

// owldex-test: voice.two-speakers
// owldex-test: voice.base-speed
Deno.test("四国めたんとずんだもんのノーマルの声を、正本に決めた話速と無音で使う", () => {
  assert.deepEqual(VOICE.styles, { metan: 2, zundamon: 3 });
  assert.deepEqual(VOICE.query, {
    speedScale: 1.5,
    intonationScale: 1.1,
    prePhonemeLength: 0.05,
    postPhonemeLength: 0.08,
  });
});

Deno.test({
  name: "合成せずに求めた声の長さは、合成した声と同じになる",
  ignore: !voicevoxReady(),
  fn: async () => {
    const synthesizer = openSynthesizer(await fetchVoicevox(false));
    const spoken = (["metan", "zundamon"] as const).flatMap((speaker) =>
      ["受付は、すぐに返す。", "えっ？どうして？"].map((text) => [
        synthesizer.samples(text, speaker),
        synthesizer.speak(text, speaker).length,
      ])
    );
    synthesizer.close();
    for (const [found, real] of spoken) assert.equal(found, real);
  },
});

// owldex-test: voice.no-extra-install
Deno.test({
  name: "VOICEVOX で 2 人の声を作る",
  ignore: !voicevoxReady(),
  fn: async () => {
    const synthesizer = openSynthesizer(await fetchVoicevox(false));
    const spoken = [
      synthesizer.speak("待ち行列にためるの。", "metan"),
      synthesizer.speak("待ち行列にためるの。", "zundamon"),
    ];
    synthesizer.close();
    for (const pcm of spoken) {
      const seconds = webmSeconds(encodeWebm(pcm));
      assert.ok(seconds > 0.5 && seconds < 5, `${seconds}`);
      assert.ok(Math.abs(seconds - pcm.length / 24000) < 0.03);
      assert.ok(Math.max(...pcm) > 1000, "無音になっている");
    }
    assert.notDeepEqual(spoken[0], spoken[1]);
  },
});
