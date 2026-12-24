import assert from "node:assert/strict";
import { Buffer } from "node:buffer";
import { test } from "vitest";
import { assets } from "../src/assets.ts";
import { exportHtml } from "../src/export/html.ts";
import type { Guide } from "../src/model/types.ts";
import { stateAt } from "../src/timeline/timeline.ts";
import { Clock } from "../src/viewer/clock.ts";
import { readSaved, resume, type Saved } from "../src/viewer/live.ts";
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
  const played = { count: 0, error: "NotAllowedError" };
  const audio = {
    currentTime: 0,
    playbackRate: 1,
    preservesPitch: true,
    // 自動再生を止めるブラウザーと同じ。手で時間を進めるので、待たずに済むよう、すぐに断る
    play: () => {
      played.count++;
      return {
        then: (_: unknown, refused: (error: DOMException) => void) =>
          refused(new DOMException("", played.error)),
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
  return { playback, real, clock, run, place, option, played, live: page.live! };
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

// owldex-test: discussion.no-interruption
test("終わりまで再生して止まったときだけ、図を終えたことになる", () => {
  const { playback, real, clock, run } = playbackIn(true, [guideOf("甲")]);
  assert.equal(playback.ended, false);
  playback.play();
  assert.equal(playback.ended, false);
  run();
  assert.equal(playback.ended, true);
  // 止めたまま案を選んでも、カードを開いて閉じても、終えたまま
  playback.choose("large");
  playback.hold();
  playback.release();
  assert.equal(playback.ended, true);
  // 頭から見直すか、ほかの所に移れば、途中になる
  playback.play();
  assert.equal(playback.ended, false);
  run();
  playback.replayLine();
  assert.equal(playback.ended, false);
  run();
  playback.open(playback.current);
  assert.equal(playback.ended, false);
  // 終わりを過ぎていても、気づく前に人が止めたなら、途中で止めている
  playback.play();
  real.seconds += 1.1;
  playback.pause();
  assert.ok(clock.now() > playback.compiled.seconds);
  assert.equal(playback.ended, false);
});

// owldex-test: discussion.no-interruption
test("場面が 2 つある図は、場面の間で止めても、終えたことにならない", () => {
  const { playback, real } = playbackIn(true, [guideOf("甲")]);
  playback.open(at(playback, "0/second/a"));
  playback.play();
  real.seconds += 1.1;
  playback.tick();
  playback.pause();
  assert.deepEqual([playback.ended, playback.seen.size], [false, 0]);
});

// owldex-test: discussion.voice-together
test("自動で始めた図の声を断られたら、図の頭で止め、人が押し直せば進む", () => {
  const { playback, run, place, clock } = playbackIn(true, [guideOf("甲")]);
  playback.autoplay(at(playback, "0/second/a"));
  assert.deepEqual(run(), ["0/second/a"]);
  assert.deepEqual([clock.now(), playback.ended, playback.silent], [0, false, false]);
  assert.equal(playback.seen.size, 0);
  playback.play();
  assert.deepEqual(run(), ["0/second/a", "0/second/b"]);
  assert.deepEqual([place(), playback.ended, playback.silent], ["0/second/b", true, true]);
});

// owldex-test: discussion.voice-together
test("自動で始めた図の途中の場面で断られても、図の頭に戻す", () => {
  const { playback, run, place, clock, played } = playbackIn(true, [guideOf("甲")]);
  played.error = "NotSupportedError";
  playback.autoplay(at(playback, "0/second/a"));
  playback.tick();
  played.error = "NotAllowedError";
  assert.deepEqual(run(), ["0/second/a", "0/second/b", "0/second/a"]);
  assert.deepEqual([place(), clock.now(), playback.ended], ["0/second/a", 0, false]);
});

// owldex-test: discussion.voice-together
test("自動で始めた後に、人が止めて押し直すか、図を選べば、断られても進む", () => {
  const { playback, run } = playbackIn(true, [guideOf("甲")]);
  playback.autoplay(0);
  playback.pause();
  playback.play();
  assert.deepEqual(run(), ["0/first/a"]);
  assert.equal(playback.ended, true);
  playback.autoplay(0);
  playback.open(at(playback, "0/other/a"));
  run();
  assert.equal(playback.ended, true);
});

// owldex-test: discussion.voice-together
test("自動で始めた図は、断られたのでなければ、声が鳴らなくても、声がなくても終わりまで進む", () => {
  const { playback, run, played } = playbackIn(true, [guideOf("甲")]);
  // 前の図の声が断られたことを引きずらない
  playback.play();
  run();
  played.error = "NotSupportedError";
  playback.autoplay(at(playback, "0/second/a"));
  assert.deepEqual(run(), ["0/second/a", "0/second/b"]);
  assert.equal(playback.ended, true);
  playback.play();
  run();
  for (const { scene } of playback.scenes) for (const line of scene.lines) line.clip = -1;
  played.error = "NotAllowedError";
  playback.autoplay(at(playback, "0/other/a"));
  assert.deepEqual(run(), ["0/other/a"]);
  assert.equal(playback.ended, true);
});

/** 置いてから、読み込み直したページで当て直す。change は、その間に変わったもの */
function reloaded(before: ReturnType<typeof playbackIn>, after: Guide, change?: Partial<Saved>) {
  const text = JSON.stringify({
    ...before.playback.saved,
    own: { zoom: 1, x: 0, y: 0 },
    all: false,
    cards: [],
    opened: before.live,
    ...change,
  });
  const saved = readSaved(text);
  assert.ok(saved, text);
  const next = playbackIn(true, [after]);
  next.playback.restore(resume(next.live, Object.keys(next.live), saved), saved);
  return next;
}

// owldex-test: discussion.keep-place
test("途中で止めて読み込み直しても、場面、時刻、速さ、案、見終わった印が戻る", () => {
  const before = playbackIn(true, [guideOf("甲")]);
  before.playback.play();
  before.run();
  before.playback.choose("large");
  before.playback.open(at(before.playback, "0/second/b"));
  before.clock.rate = 1.5;
  before.playback.play();
  before.real.seconds += 0.4;
  before.playback.pause();
  const { playback, place, clock, option } = reloaded(before, guideOf("甲"));
  assert.deepEqual([place(), clock.now(), clock.rate], ["0/second/b", before.clock.now(), 1.5]);
  assert.deepEqual([clock.playing, playback.ended, option()], [false, false, "large"]);
  assert.deepEqual([...playback.seen], ["0/first"]);
});

// owldex-test: discussion.keep-place
test("見終わって止まっていれば、読み込み直しても見終わったままで、台詞が替えた案に戻らない", () => {
  const before = playbackIn(true, [guideOf("甲", SWITCHING)]);
  before.playback.open(1);
  before.playback.play();
  before.run();
  before.playback.open(1);
  before.playback.play();
  before.run();
  const { playback, clock, option } = reloaded(before, guideOf("甲", SWITCHING));
  assert.deepEqual([playback.ended, clock.playing, option()], [true, false, "small"]);
  assert.equal(clock.now(), playback.compiled.seconds);
});

// owldex-test: discussion.keep-place
test("台詞が案を替えた後で止めても、見せている案は、選び直したかどうかも含めて変わらない", () => {
  for (const chosen of [null, "small"]) {
    const before = playbackIn(true, [guideOf("甲", SWITCHING)]);
    before.playback.open(1);
    before.playback.play();
    before.real.seconds += 1.6;
    before.playback.tick();
    before.playback.pause();
    if (chosen) before.playback.choose(chosen);
    const { option } = reloaded(before, guideOf("甲", SWITCHING));
    assert.equal(option(), before.option());
    assert.equal(option(), chosen ?? "large");
  }
});

// owldex-test: discussion.keep-place
test("止めている図が差し替わったら、新しい図の頭にし、速さと案は残す", () => {
  const before = playbackIn(true, [guideOf("甲")]);
  before.playback.choose("large");
  before.clock.rate = 2;
  before.clock.seek(0.5);
  const { place, clock, option } = reloaded(before, guideOf("乙"));
  assert.deepEqual([place(), clock.now(), clock.rate], ["0/first/a", 0, 2]);
  assert.equal(option(), "large");
});

// owldex-test: discussion.keep-place
test("声の長さが変わっても場面からはみ出さず、なくなった場面と案は使わない", () => {
  const before = playbackIn(true, [guideOf("甲")]);
  const long = reloaded(before, guideOf("甲"), { time: 99 });
  assert.equal(long.clock.now(), long.playback.compiled.seconds);
  const ended = reloaded(before, guideOf("甲"), { time: 0.5, ended: true });
  assert.equal(ended.clock.now(), ended.playback.compiled.seconds);
  const gone = reloaded(before, guideOf("甲"), {
    item: "second",
    scene: "gone",
    time: 0.5,
    options: { 0: "gone" },
  });
  assert.deepEqual([gone.place(), gone.clock.now()], ["0/second/a", 0]);
  assert.equal(gone.option(), "small");
});

// owldex-test: discussion.keep-place
test("置いたものがなければ、最後の図の頭で止める", () => {
  const { playback, place, clock, live } = playbackIn(true, [guideOf("甲")]);
  playback.restore(resume(live, Object.keys(live), null), null);
  assert.deepEqual([place(), clock.now(), clock.playing], ["0/other/a", 0, false]);
});
