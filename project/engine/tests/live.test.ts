import assert from "node:assert/strict";
import { test } from "vitest";
import {
  afterAsking,
  mayReload,
  nextFigure,
  readSaved,
  resume,
  type Saved,
  versionChanged,
} from "../src/viewer/live.ts";
import { serve } from "./server.ts";

const order = ["first", "second", "third"];
const items = { first: "1", second: "2", third: "3" };
const still = { playing: false, card: false, hidden: false, dragging: false };
/** second を途中で止めて見ている。どの図も開いたことがある */
const saved = (change: Partial<Saved> = {}): Saved => ({
  item: "second",
  scene: "main",
  time: 4.5,
  ended: false,
  switched: false,
  own: { zoom: 2, x: 30, y: -10 },
  all: true,
  rate: 1.5,
  options: { first: "small" },
  seen: ["first"],
  cards: ["reason/cost"],
  opened: { ...items },
  ...change,
});

// owldex-test: discussion.no-interruption
test("置いたものがなければ、最後の図の頭で止め、すべての図を開いたことにする", () => {
  const now = resume(items, order, null);
  assert.deepEqual(now, { item: "third", at: "start", play: false, opened: items, seen: [] });
  assert.equal(nextFigure(items, order, now.opened), null);
});

// owldex-test: discussion.no-interruption
test("見終わって止まっていれば、まだ開いていない図のうち、目次でいちばん前を頭から再生する", () => {
  const now = resume(items, order, saved({ item: "first", ended: true, opened: { first: "1" } }));
  assert.deepEqual(now, {
    item: "second",
    at: "start",
    play: true,
    opened: { first: "1", second: "2" },
    seen: ["first"],
  });
  // 2 つ続けて届いても、残りは次に選ぶ
  assert.equal(nextFigure(items, order, now.opened), "third");
});

// owldex-test: discussion.no-interruption
test("見終わって止まっていて、見ていた図が目次になくても、まだ開いていない図を先に再生する", () => {
  for (const item of ["", "gone"]) {
    const now = resume(items, order, saved({ item, ended: true, opened: {} }));
    assert.deepEqual([now.item, now.at, now.play], ["first", "start", true]);
  }
});

// owldex-test: discussion.keep-place
test("見終わって止まっていて、ほかに開いていない図がなければ、前の所のままにする", () => {
  const now = resume(items, order, saved({ ended: true, seen: ["first", "second"] }));
  assert.deepEqual(now, {
    item: "second",
    at: "kept",
    play: false,
    opened: items,
    seen: ["first", "second"],
  });
});

// owldex-test: discussion.keep-place
test("途中で止めていて、その図の版が同じなら、新しい図が届いても前の所のままにする", () => {
  const now = resume(items, order, saved({ opened: { first: "1", second: "2" } }));
  assert.deepEqual([now.item, now.at, now.play], ["second", "kept", false]);
  assert.equal(nextFigure(items, order, now.opened), "third");
});

// owldex-test: discussion.keep-place
test("途中で止めていて、その図が差し替わったら、その図の頭で止める", () => {
  const now = resume({ ...items, second: "2b" }, order, saved({ seen: ["first", "second"] }));
  assert.deepEqual(now, {
    item: "second",
    at: "start",
    play: false,
    opened: { ...items, second: "2b" },
    seen: ["first"],
  });
});

// owldex-test: discussion.keep-place
test("途中で止めていて、見ていた図が目次になければ、最後の図の頭で止める", () => {
  const now = resume(items, order, saved({ item: "gone", opened: { ...items, gone: "9" } }));
  assert.deepEqual([now.item, now.at, now.play], ["third", "start", false]);
  assert.deepEqual(now.opened, items);
});

// owldex-test: discussion.no-interruption
// owldex-test: discussion.keep-place
test("差し替えた図は見終わった印が外れ、次に再生する図になる", () => {
  const changed = { ...items, first: "1b" };
  const now = resume(changed, order, saved({ seen: ["first", "second"] }));
  assert.deepEqual([now.item, now.at, now.seen], ["second", "kept", ["second"]]);
  assert.equal(nextFigure(changed, order, now.opened), "first");
});

// owldex-test: discussion.no-interruption
test("続きを見終えても、画面に出した差し替え後の図は、もう一度流れない", () => {
  const changed = { ...items, second: "2b" };
  const now = resume(changed, order, saved());
  assert.equal(nextFigure(changed, order, now.opened), null);
  const later = resume(changed, order, saved({ ended: true, opened: now.opened }));
  assert.deepEqual([later.item, later.at, later.play], ["second", "kept", false]);
});

// owldex-test: discussion.no-interruption
test("カードを開いているとき、再生中、隠れているとき、図をドラッグしている間は読み込み直さない", () => {
  assert.equal(mayReload(still), true);
  for (const name of Object.keys(still)) {
    assert.equal(mayReload({ ...still, [name]: true }), false, name);
  }
});

// owldex-test: discussion.no-interruption
test("版を聞いた後は、変わっていれば読み込み直し、変わっていなければ、終えたときだけ次の図へ続ける", () => {
  const none = { reload: false, play: null };
  assert.deepEqual(afterAsking(still, true, true, "third"), { reload: true, play: null });
  assert.deepEqual(afterAsking(still, true, false, null), { reload: true, play: null });
  assert.deepEqual(afterAsking(still, false, true, "third"), { reload: false, play: "third" });
  assert.deepEqual(afterAsking(still, false, true, null), none);
  assert.deepEqual(afterAsking(still, false, false, "third"), none);
  for (const name of Object.keys(still)) {
    const now = { ...still, [name]: true };
    assert.deepEqual(afterAsking(now, true, true, "third"), none, name);
    assert.deepEqual(afterAsking(now, false, true, "third"), none, name);
  }
});

// owldex-test: discussion.stop
test("版は、答えがあって違うときだけ変わったとみなす", async () => {
  const replies = [
    new Response("1"),
    new Response("2"),
    new Response(""),
    new Response("2", { status: 500 }),
  ];
  const { port, close } = await serve((count) => replies[count - 1]);
  const ask = () => fetch(`http://127.0.0.1:${port}/version`);
  const changed: boolean[] = [];
  for (const _ of replies) changed.push(await versionChanged("1", ask));
  close();
  assert.deepEqual(changed, [false, true, false, false]);
  assert.equal(await versionChanged("1", ask), false, "止まったサーバー");
});

// owldex-test: discussion.keep-place
test("置いたものを読み、読めない中身と形の違うものは、置いたものがないとして扱う", () => {
  const whole = saved({ item: "", scene: "", opened: {} });
  assert.deepEqual(readSaved(JSON.stringify(whole)), whole);
  for (const text of [null, "", "{", "null", "1", "[]", "{}"]) {
    assert.equal(readSaved(text), null, `${text}`);
  }
  for (const name of Object.keys(whole)) {
    assert.equal(readSaved(JSON.stringify({ ...whole, [name]: undefined })), null, name);
    assert.equal(readSaved(JSON.stringify({ ...whole, [name]: null })), null, name);
  }
  for (const wrong of [
    { own: { zoom: 1, x: 0 } },
    { seen: [1] },
    { cards: "x" },
    { options: { first: 1 } },
    { options: "x" },
    { opened: ["1"] },
  ]) {
    assert.equal(readSaved(JSON.stringify({ ...whole, ...wrong })), null, JSON.stringify(wrong));
  }
});
