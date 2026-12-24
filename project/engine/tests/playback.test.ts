import assert from "node:assert/strict";
import { Buffer } from "node:buffer";
import { test } from "vitest";
import { assets } from "../src/assets.ts";
import { exportHtml } from "../src/export/html.ts";
import type { Guide } from "../src/model/types.ts";
import { stateAt } from "../src/timeline/timeline.ts";
import { Clock } from "../src/viewer/clock.ts";
import type { Page } from "../src/viewer/page.ts";
import { Playback } from "../src/viewer/playback.ts";
import { Voice } from "../src/viewer/voice.ts";
import { lineKey, spokenLines } from "../src/voice/clips.ts";
import { encodeWebm } from "../src/voice/webm.ts";
import { loadFiles, small } from "./guides.ts";

const OPTIONS = "options:\n  - {id: small, name: まとめる}\n  - {id: large, name: 分ける}\n";
/** どの文も 1 秒。「短い。」だけは 0.2 秒 */
const scene = (id: string, ...lines: string[]) =>
  `  - id: ${id}\n    figure: map\n    lines:\n` +
  lines.map((text) => `      - metan: ${text}\n`).join("");
const item = (title: string, ...scenes: string[]) => `title: ${title}\nscenes:\n${scenes.join("")}`;

/** 本編 2 つ（場面は 1 つと 2 つ）、深掘り 2 つ（場面は 2 つと 1 つ） */
function guideOf(title: string, option = "") {
  const { guide, problems } = loadFiles({
    "demo/guide.yaml":
      small("guide.yaml").replace("小さい解説", title).replace("[item]", "[first, second]") +
      OPTIONS +
      "deep-dives:\n  - group: 詳しく\n    items: [deep, other]\n",
    "demo/figures/map.large.yaml":
      "type: diagram\nextends: map\nnodes:\n  - {id: d, at: [880, 400], label: 控え}\n",
    "demo/scripts/first.yaml": item("始め", scene("a", `${title}の始め。`) + option),
    "demo/scripts/second.yaml": item("次", scene("a", "二つ目。"), scene("b", "三つ目。")),
    "demo/scripts/deep.yaml": item("深い", scene("a", "深い所。"), scene("b", "もっと深い所。")),
    "demo/scripts/other.yaml": item("ほか", scene("a", "ほかの所。")),
  });
  assert.ok(guide, JSON.stringify(problems));
  return guide;
}

const playbackOf = (...guides: Guide[]) => playbackIn(false, guides);

function playbackIn(discussing: boolean, guides: Guide[]) {
  const clips = new Map(
    guides.flatMap((guide) =>
      spokenLines(guide).map((line) => [lineKey(guide, line), encodeWebm(new Int16Array(240))]),
    ),
  );
  const html = exportHtml(
    guides,
    clips,
    (_, { text }) => (text === "短い。" ? 0.2 : 1),
    discussing,
  );
  const [, body] = html.match(/data:text\/javascript;charset=utf-8;base64,([^"]*)/)!;
  const script = new TextDecoder().decode(Buffer.from(body, "base64"));
  const page: Page = JSON.parse(script.slice("globalThis.page=".length, -assets.script.length - 1));
  const real = { seconds: 100 };
  const clock = new Clock(() => real.seconds);
  const played = { count: 0 };
  const audio = {
    currentTime: 0,
    playbackRate: 1,
    preservesPitch: true,
    // 自動再生を止めるブラウザーと同じ。手で時間を進めるので、待たずに済むよう、すぐに断る
    play: () => {
      played.count++;
      return {
        then: (_: unknown, refused: (error: DOMException) => void) =>
          refused(new DOMException("", "NotAllowedError")),
      } as unknown as Promise<void>;
    },
    pause: () => {},
  };
  const playback = new Playback(page.guides, clock, new Voice(Array(99).fill(audio)), !!page.live);
  /** 再生が止まるまで進め、通った場面を返す */
  const run = (step = 0.1) => {
    const passed = [place()];
    for (let i = 0; i < 1000 && clock.playing; i++) {
      real.seconds += step;
      playback.tick();
      if (passed.at(-1) !== place()) passed.push(place());
    }
    assert.ok(!clock.playing, "止まらない");
    return passed;
  };
  const place = () => {
    const { guide, item, scene } = playback.scenes[playback.current];
    return `${guide}/${item}/${scene.id}`;
  };
  const option = () => stateAt(playback.compiled, clock.now()).option;
  return { playback, real, clock, run, place, option, played };
}
const at = (playback: Playback, place: string) =>
  playback.scenes.findIndex(({ guide, item, scene }) => `${guide}/${item}/${scene.id}` === place);

// owldex-test: viewer.main-and-deep-dives
test("本編は、すべての項目と場面を順に流し、深掘りの前で止まる", () => {
  const { playback, run } = playbackOf(guideOf("甲"));
  playback.play();
  assert.deepEqual(run(), ["0/first/a", "0/second/a", "0/second/b"]);
  assert.deepEqual([...playback.seen], ["0/first", "0/second"]);
  // もう一度押すと、本編の始めから
  playback.play();
  assert.equal(run()[0], "0/first/a");
});

test("更新が 1 秒おきでも、場面の最後の短い文を飛ばさず、すべての場面を通る", () => {
  const { playback, run, played } = playbackOf(guideOf("甲", scene("b", "長い。", "短い。")));
  playback.clock.rate = 2;
  playback.play();
  assert.deepEqual(run(1.1), ["0/first/a", "0/first/b", "0/second/a", "0/second/b"]);
  assert.equal(played.count, 5);
});

test("場面と場面の間は、等倍で 0.5 秒空く", () => {
  const { playback, real, place } = playbackOf(guideOf("甲"));
  playback.play();
  real.seconds += 1.45;
  playback.tick();
  assert.equal(place(), "0/first/a");
  real.seconds += 0.1;
  playback.tick();
  assert.equal(place(), "0/second/a");
  assert.equal(playback.clock.now(), 0);
});

test("深掘りは、選んだ項目のすべての場面だけを流し、もう一度押すとその項目の始めから", () => {
  const { playback, run } = playbackOf(guideOf("甲"));
  playback.open(at(playback, "0/deep/a"));
  playback.play();
  assert.deepEqual(run(), ["0/deep/a", "0/deep/b"]);
  assert.deepEqual([...playback.seen], ["0/deep"]);
  playback.play();
  assert.deepEqual(run(), ["0/deep/a", "0/deep/b"]);
});

test("項目の途中の場面から始めても、続きが流れる", () => {
  const { playback, run } = playbackOf(guideOf("甲"));
  playback.open(at(playback, "0/second/b"));
  playback.play();
  assert.deepEqual(run(), ["0/second/b"]);
});

// owldex-test: viewer.export-selection
test("まとめても、次の解説へ流れ込まず、選んだ案と見終わった項目も混ざらない", () => {
  const { playback, run, option } = playbackOf(guideOf("甲"), guideOf("乙"));
  playback.choose("large");
  playback.open(at(playback, "1/first/a"));
  assert.equal(option(), "small");
  playback.play();
  assert.deepEqual(run(), ["1/first/a", "1/second/a", "1/second/b"]);
  assert.deepEqual([...playback.seen], ["1/first", "1/second"]);
  playback.play();
  assert.equal(run()[0], "1/first/a");
  playback.open(0);
  assert.equal(option(), "large");
});

// owldex-test: discussion.no-interruption
test("壁打ちでは、1 つの図で止まり、もう一度押すとその図の頭から流れる", () => {
  const { playback, run, place, clock } = playbackIn(true, [guideOf("甲")]);
  playback.play();
  assert.deepEqual(run(), ["0/first/a"]);
  assert.deepEqual([...playback.seen], ["0/first"]);
  assert.equal(clock.now(), playback.compiled.seconds);
  // 本編の始めの図でなくても、その図へ戻る。場面が 2 つあれば、終わりまで流す
  playback.open(at(playback, "0/second/a"));
  playback.play();
  assert.deepEqual(run(), ["0/second/a", "0/second/b"]);
  playback.play();
  assert.deepEqual([place(), clock.now()], ["0/second/a", 0]);
  assert.deepEqual(run(), ["0/second/a", "0/second/b"]);
  assert.deepEqual([...playback.seen], ["0/first", "0/second"]);
});

/** 1 秒の文 2 つ。2 文目の始め（1.32 秒）に、台詞が案を large に替える */
const SWITCHING =
  scene("sw", "替える前。", "替えた後。") + "        motion:\n          - option: large\n";

// owldex-test: viewer.options
test("台詞で切り替わった場面を終えると、見る人が選んでいた案に戻る", () => {
  const { playback, real, option, place } = playbackOf(guideOf("甲", SWITCHING));
  playback.open(1);
  playback.play();
  real.seconds += 1.4;
  playback.tick();
  assert.equal(option(), "large");
  for (let i = 0; i < 20; i++) {
    real.seconds += 0.1;
    playback.tick();
  }
  assert.equal(place(), "0/second/a");
  assert.equal(option(), "small");
});

test("最後の場面で台詞が案を替えても、流し終えると、見る人が選んでいた案に戻る", () => {
  const guide = guideOf("甲", SWITCHING);
  guide.main = ["first"];
  const { playback, run, option } = playbackOf(guide);
  playback.play();
  run();
  assert.equal(option(), "small");
});

test("台詞が案を替えた後でも、見る人が替えられる。場面と時刻は変わらず、後の台詞はまた替える", () => {
  const { playback, real, option, clock, place } = playbackOf(guideOf("甲", SWITCHING));
  playback.open(1);
  playback.play();
  real.seconds += 0.5;
  playback.tick();
  playback.choose("small"); // 台詞が替える前に選んでも、台詞は替える
  real.seconds += 0.9;
  playback.tick();
  assert.equal(option(), "large");
  const now = clock.now();
  playback.choose("small");
  assert.deepEqual([option(), clock.now(), place()], ["small", now, "0/first/sw"]);
  playback.tick();
  assert.equal(option(), "small");
});

/** 始めの 2 項目が、どちらも before と after を、別の意味で持つ */
function ownOptions(title: string) {
  const guide = guideOf(title);
  for (const [item, name] of [
    ["first", "置き場"],
    ["second", "知らせ方"],
  ]) {
    guide.items[item].options = [
      { id: "before", name: `前の${name}` },
      { id: "after", name: `後の${name}` },
    ];
  }
  return guide;
}

// owldex-test: viewer.options
test("項目の案は項目ごとに覚え、案の名前が同じでも混ざらない", () => {
  const { playback, option } = playbackOf(ownOptions("甲"), ownOptions("乙"));
  const seen = (place: string) => {
    playback.open(at(playback, place));
    return option();
  };
  assert.equal(option(), "before");
  playback.choose("after");
  assert.equal(option(), "after");
  assert.equal(seen("0/second/a"), "before");
  assert.equal(seen("1/first/a"), "before");
  // 案のない項目では、解説の案を使う
  assert.equal(seen("0/deep/a"), "small");
  playback.open(at(playback, "0/second/a"));
  playback.choose("after");
  playback.open(at(playback, "0/first/a"));
  playback.choose("before");
  // 同じ項目の、次の場面へは引き継ぐ
  assert.equal(seen("0/second/b"), "after");
});

// 案のボタンは、この単位が変わったときに作り直す。変わらないと、前の項目のボタンが残る
test("案を覚える単位は、選べる案の違う項目へ移ると変わり、同じ案の間は変わらない", () => {
  const { playback } = playbackOf(ownOptions("甲"), ownOptions("乙"));
  const keys = playback.scenes.map((_, i) => {
    playback.open(i);
    return playback.optionKey;
  });
  // first、second の 2 場面、deep の 2 場面、other を、解説ごとに
  const [first, second, same, deep, ...rest] = keys;
  assert.equal(second, same);
  assert.deepEqual(rest.slice(0, 2), [deep, deep]);
  assert.equal(new Set([first, second, deep, ...rest.slice(2, 6)]).size, 6);
});

test("解説の案は、案のない項目どうしで引き継ぐ", () => {
  const { playback, option } = playbackOf(ownOptions("甲"));
  playback.open(at(playback, "0/deep/a"));
  playback.choose("large");
  playback.open(at(playback, "0/first/a"));
  assert.equal(option(), "before");
  playback.open(at(playback, "0/other/a"));
  assert.equal(option(), "large");
});

// owldex-test: viewer.annotations
test("カードを開くと止まり、閉じると続きから進む。始めから止まっていたら動かさない", () => {
  const { playback, real, clock } = playbackOf(guideOf("甲"));
  playback.hold();
  playback.release();
  assert.ok(!clock.playing);
  playback.play();
  real.seconds += 0.5;
  playback.hold();
  playback.hold(); // 開いたまま、別のカードを開いた
  real.seconds += 5;
  assert.deepEqual([clock.playing, clock.now()], [false, 0.5]);
  playback.release();
  assert.ok(clock.playing);
  playback.pause();
  playback.release(); // 閉じた後に、もう一度呼ばれても動かさない
  assert.ok(!clock.playing);
});
