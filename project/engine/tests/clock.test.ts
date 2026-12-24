// owldex-test: viewer.speed
import assert from "node:assert/strict";
import { test } from "vitest";
import { Clock } from "../src/viewer/clock.ts";
import { Voice } from "../src/viewer/voice.ts";

/** 実際の時間の代わりに、手で進める秒 */
function manual() {
  const real = { seconds: 100 };
  return { real, clock: new Clock(() => real.seconds) };
}

test("速さ 2.0 では、実際の 1 秒で 2 秒進む", () => {
  const { real, clock } = manual();
  clock.rate = 2;
  clock.play();
  real.seconds += 1;
  assert.equal(clock.now(), 2);
});

test("途中で速さを変えても、時刻が飛ばない", () => {
  const { real, clock } = manual();
  clock.play();
  real.seconds += 3;
  clock.rate = 0.25;
  assert.equal(clock.now(), 3);
  real.seconds += 4;
  assert.equal(clock.now(), 4);
});

test("止めている間は進まず、続きから進む", () => {
  const { real, clock } = manual();
  real.seconds += 1;
  assert.equal(clock.now(), 0);
  clock.play();
  clock.play(); // 二度押しても変わらない
  real.seconds += 1;
  clock.pause();
  real.seconds += 5;
  assert.equal(clock.now(), 1);
  clock.play();
  real.seconds += 1;
  assert.equal(clock.now(), 2);
});

test("seek は、再生中でも止めていても、その時刻に移る", () => {
  const { real, clock } = manual();
  clock.seek(5);
  assert.equal(clock.now(), 5);
  clock.play();
  real.seconds += 1;
  clock.seek(2);
  real.seconds += 1;
  assert.equal(clock.now(), 3);
});

/** 声を断るブラウザー。手で時間を進めるテストが待たずに済むよう、すぐに断る */
const refuse = () =>
  ({
    then: (_: unknown, refused: (error: DOMException) => void) =>
      refused(new DOMException("", "NotAllowedError")),
  }) as unknown as Promise<void>;

/** 鳴らした分だけ currentTime を手で進める、audio の代わり */
function fakeAudio(play: () => Promise<void> = () => Promise.resolve()) {
  const audio = {
    currentTime: 0,
    playbackRate: 1,
    preservesPitch: false,
    paused: true,
    play: () => {
      audio.paused = false;
      return play();
    },
    pause: () => {
      audio.paused = true;
    },
  };
  return audio;
}
const LINE = { clip: 0, start: 10, seconds: 3 };

test("文の途中から始めると、声も同じ所から、同じ速さで、高さを変えずに鳴る", () => {
  const { clock } = manual();
  const audio = fakeAudio();
  clock.rate = 1.5;
  clock.seek(11);
  const voice = new Voice([audio]);
  voice.follow(clock, [LINE]);
  assert.ok(audio.paused, "止めているのに鳴った");
  clock.play();
  voice.follow(clock, [LINE]);
  assert.deepEqual(audio, { ...audio, currentTime: 1, playbackRate: 1.5, preservesPitch: true });
  assert.ok(!audio.paused);
  clock.rate = 0.5;
  voice.follow(clock, [LINE]);
  assert.equal(audio.playbackRate, 0.5);
  clock.pause();
  voice.follow(clock, [LINE]);
  assert.ok(audio.paused);
});

test("声が鳴り始めるまで文の頭で待ち、鳴り始めたら声に合わせて進む", () => {
  const { real, clock } = manual();
  const audio = fakeAudio();
  const voice = new Voice([audio]);
  clock.seek(10);
  clock.play();
  voice.follow(clock, [LINE]);
  real.seconds += 0.6;
  voice.follow(clock, [LINE]);
  assert.deepEqual([clock.playing, clock.now()], [true, 10]);
  clock.rate = 2; // 待っている間に変えても、待つ
  real.seconds += 0.1;
  voice.follow(clock, [LINE]);
  assert.equal(clock.now(), 10);
  audio.currentTime = 0.02;
  voice.follow(clock, [LINE]);
  real.seconds += 0.5;
  assert.equal(clock.now(), 11);
});

test("声が進まなければ、3 秒で待つのをやめ、時計だけで進む", () => {
  const { real, clock } = manual();
  const voice = new Voice([fakeAudio()]);
  clock.seek(10);
  clock.play();
  voice.follow(clock, [LINE]);
  real.seconds += 3;
  voice.follow(clock, [LINE]);
  assert.equal(clock.now(), 10);
  real.seconds += 1;
  voice.follow(clock, [LINE]);
  assert.equal(clock.now(), 11);
});

test("待っている間に止めて、また再生しても、その時刻から進む", () => {
  const { real, clock } = manual();
  clock.seek(10);
  clock.play();
  clock.wait();
  real.seconds += 1;
  clock.pause();
  assert.deepEqual([clock.now(), clock.waited], [10, null]);
  clock.play();
  real.seconds += 1;
  assert.equal(clock.now(), 11);
});

test("声が少し遅れても、時計は戻らず、遅く進んで声に追いつかれる", () => {
  for (const [rate, late] of [
    [1, 0.3],
    [2, 0.3],
    [1, -0.3],
  ]) {
    const { real, clock } = manual();
    const audio = fakeAudio();
    const voice = new Voice([audio]);
    const line = { ...LINE, seconds: 20 };
    clock.rate = rate;
    clock.seek(10);
    clock.play();
    voice.follow(clock, [line]);
    audio.currentTime = 0.001;
    voice.follow(clock, [line]);
    let before = clock.now();
    for (let i = 1; i <= 240; i++) {
      real.seconds += 1 / 60;
      audio.currentTime = (i * rate) / 60 - late;
      voice.follow(clock, [line]);
      const passed = clock.now() - before;
      assert.ok(passed > (0.8 * rate) / 60 && passed < (1.2 * rate) / 60, `${passed} 秒進んだ`);
      before = clock.now();
    }
    assert.ok(Math.abs(clock.now() - 10 - audio.currentTime) < 0.051);
  }
});

test("声が大きく遅れたら、時計を声の位置に合わせる", () => {
  const { real, clock } = manual();
  const audio = fakeAudio();
  const voice = new Voice([audio]);
  clock.seek(10);
  clock.play();
  voice.follow(clock, [LINE]);
  audio.currentTime = 0.01;
  voice.follow(clock, [LINE]);
  real.seconds += 1;
  audio.currentTime = 0.5;
  voice.follow(clock, [LINE]);
  assert.equal(clock.now(), 10.5);
  // 小さいずれでは動かさない
  real.seconds += 1;
  audio.currentTime = 1.47;
  voice.follow(clock, [LINE]);
  assert.equal(clock.now(), 11.5);
});

test("ブラウザーが声を止めても、時計は進む", async () => {
  const { real, clock } = manual();
  const audio = fakeAudio(() => Promise.reject(new DOMException("", "NotAllowedError")));
  const voice = new Voice([audio]);
  clock.seek(10);
  clock.play();
  voice.follow(clock, [LINE]);
  await Promise.resolve();
  real.seconds += 2;
  voice.follow(clock, [LINE]);
  assert.equal(clock.now(), 12);
});

// owldex-test: discussion.voice-together
test("最後の声が NotAllowedError で断られたかを持ち、ほかの失敗と、次に鳴らす文では持たない", async () => {
  const { clock } = manual();
  let error = "NotAllowedError";
  const audio = fakeAudio(() => Promise.reject(new DOMException("", error)));
  const voice = new Voice([audio]);
  const start = async (line = LINE) => {
    voice.stop();
    clock.seek(10);
    clock.play();
    voice.follow(clock, [line]);
    await Promise.resolve();
    return [voice.refused, voice.silent];
  };
  assert.deepEqual(await start(), [true, true]);
  // 声のない文に移れば、前に断られたことは残らない
  assert.deepEqual(await start({ ...LINE, clip: 9 }), [false, true]);
  error = "NotSupportedError";
  assert.deepEqual(await start(), [false, true]);
  voice.silent = false;
  error = "AbortError";
  assert.deepEqual(await start(), [false, false]);
});

// owldex-test: discussion.voice-together
test("止めた後に届いた断りは、次の声が断られたことにしない", async () => {
  const { clock } = manual();
  const voice = new Voice([
    fakeAudio(() => Promise.reject(new DOMException("", "NotAllowedError"))),
  ]);
  clock.seek(10);
  clock.play();
  voice.follow(clock, [LINE]);
  voice.stop();
  await Promise.resolve();
  assert.equal(voice.refused, false);
});

test("文が替わると前の声を止め、間では何も鳴らさない", () => {
  const { real, clock } = manual();
  const [first, second] = [fakeAudio(), fakeAudio()];
  const voice = new Voice([first, second]);
  const lines = [LINE, { clip: 1, start: 13.32, seconds: 1 }];
  clock.seek(10);
  clock.play();
  voice.follow(clock, lines);
  first.currentTime = 0.01; // 鳴り始めた
  voice.follow(clock, lines);
  real.seconds += 3.1;
  voice.follow(clock, lines);
  assert.ok(first.paused && second.paused);
  real.seconds += 0.23;
  voice.follow(clock, lines);
  assert.ok(first.paused && !second.paused);
});

test("続けて再生していて次の文に気づくのが遅れても、文の始めから鳴らす", () => {
  const { real, clock } = manual();
  const [first, second] = [fakeAudio(), fakeAudio()];
  const voice = new Voice([first, second]);
  const lines = [LINE, { clip: 1, start: 13.32, seconds: 1 }];
  clock.seek(10);
  clock.play();
  voice.follow(clock, lines);
  first.currentTime = 0.01; // 鳴り始めた
  voice.follow(clock, lines);
  real.seconds += 3.1; // 文と文の間
  voice.follow(clock, lines);
  real.seconds += 0.4;
  voice.follow(clock, lines);
  assert.equal(second.currentTime, 0);
  assert.equal(clock.now(), 13.32);
  // 移った後は、その時刻から鳴らす
  voice.stop();
  clock.seek(13.8);
  voice.follow(clock, lines);
  assert.ok(Math.abs(second.currentTime - 0.48) < 1e-9);
});

test("更新が 1 秒おきでも、短い文を飛ばさず、頭から順に鳴らす", () => {
  for (const rate of [1, 2]) {
    const { real, clock } = manual();
    const played: number[] = [];
    // ブラウザーが声を止めていても、同じ順に進む
    const clips: ReturnType<typeof fakeAudio>[] = Array.from({ length: 4 }, (_, i) =>
      fakeAudio(() => {
        assert.equal(clips[i].currentTime, 0, "文の頭が欠けた");
        played.push(i);
        return refuse();
      }),
    );
    const voice = new Voice(clips);
    const lines = [2, 0.4, 0.3, 0.5].map((seconds, clip) => ({ clip, seconds, start: 0 }));
    lines.forEach(
      (line, i) => (line.start = i && lines[i - 1].start + lines[i - 1].seconds + 0.32),
    );
    clock.rate = rate;
    clock.play();
    for (let i = 0; i < 10; i++, real.seconds += 1) voice.follow(clock, lines);
    assert.deepEqual(played, [0, 1, 2, 3]);
    assert.ok(clips.every(({ paused }) => paused));
  }
});

test("声のない文も、落ちずに、同じ長さで進む", () => {
  const { real, clock } = manual();
  const voice = new Voice([]);
  const lines = [{ clip: -1, start: 0, seconds: 1 }];
  clock.play();
  for (let i = 0; i < 3; i++, real.seconds += 0.5) voice.follow(clock, lines);
  assert.equal(clock.now(), 1.5);
});
