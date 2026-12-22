import assert from "node:assert/strict";
import { applyReadings, clipKey, makeClips, readClips, VOICE } from "../src/voice/clips.ts";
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
  assert.ok(spoken[2].includes("決済会社の エーピーアイ で"), spoken[2]);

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
