// owldex-test: viewer.reduced-motion
import assert from "node:assert/strict";
import { test } from "vitest";
import { optionsOf } from "../src/timeline/events.ts";
import { lookAt } from "../src/timeline/look.ts";
import { compileScene, stateAt } from "../src/timeline/timeline.ts";
import { loadFiles, orderRenewal, orderSystem, script, small } from "./guides.ts";

function scene(...lines: string[][]) {
  const { guide, problems } = loadFiles({ "demo/scripts/item.yaml": script(...lines) });
  assert.deepEqual(problems, []);
  return compileScene(guide!, guide!.items.item.scenes[0], null, () => 5);
}
const calm = (compiled: ReturnType<typeof scene>, t: number) => lookAt(compiled, t, true);

test("動きを減らす設定がなければ、姿は変わらない", () => {
  const compiled = scene(["focus: [a]", "flow: a-b", "count: {at: a, to: 12}"]);
  for (const t of [0, 0.5, 3]) {
    const { moved: _, ...state } = lookAt(compiled, t, false);
    assert.deepEqual(state, stateAt(compiled, t));
  }
});

test("動きを減らす設定では、寄りを一瞬で切り替え、数は始めから最後の値を出す", () => {
  const compiled = scene([], ["focus: [a]", "count: {at: a, to: 12, unit: 秒}"]);
  const start = 5.32;
  const [before, after] = [calm(compiled, start - 0.01), calm(compiled, start)];
  assert.deepEqual(before.view, stateAt(compiled, 0).view);
  assert.deepEqual(after.view.map(Math.round), stateAt(compiled, 9).view);
  assert.deepEqual({ ...after.counts }, { a: "12秒" });
  // 場面の始めで止まっているときも、最後の値を出す
  assert.deepEqual({ ...calm(scene(["count: {at: a, to: 12}"]), 0).counts }, { a: "12" });
});

test("動きを減らす設定では、流れる印の代わりに、通る線をすべて強調する", () => {
  const compiled = scene(["flow: [a-b, b-c]"]);
  const state = calm(compiled, 0.5);
  assert.deepEqual(state.tokens, []);
  assert.deepEqual({ ...state.highlights }, { "a-b": 1, "b-c": 1 });
  assert.deepEqual({ ...calm(compiled, 3).highlights }, {});
});

test("鍵の形の印は、最後の線の先に止めて出す", () => {
  const key = calm(scene(["{flow: [a-b, b-c], token: key}"]), 0.5);
  assert.deepEqual(key.tokens, [{ at: [880, 240], key: true }]);
  const back = calm(scene(["{flow: [a-b, b-c], token: key, reverse: true}"]), 0.5);
  assert.deepEqual(back.tokens, [{ at: [320, 240], key: true }]);
});

test("光らせる輪は、消さずに出したままにする", () => {
  const compiled = scene(["pulse: [options]"]);
  for (const t of [0, 0.4, 0.9, 2.9]) {
    assert.deepEqual({ ...calm(compiled, t).pulses }, { options: 1 });
  }
});

test("動きを減らす設定でも、書いていない名前は、constructor でも引けない", () => {
  const { highlights, pulses } = calm(scene(["flow: a-b", "pulse: [options]"]), 0.5);
  assert.equal(highlights.constructor, undefined);
  assert.equal(pulses.constructor, undefined);
});

test("動きを減らす設定でも、図か表が替わった時刻に、重ねた表と明るいノードが見える", () => {
  const { guide } = loadFiles({
    "demo/scripts/item.yaml": script(
      ["show: other", "spotlight: [a]"],
      ["show: map", "spotlight: [a]"],
    ),
    "demo/figures/other.yaml": small("figures/map.yaml"),
  });
  const swapped = compileScene(guide!, guide!.items.item.scenes[0], null, () => 5);
  const compare = orderRenewal().items["two-plans"].scenes[2];
  const over = compileScene(orderRenewal(), compare, "large", () => 5);
  for (const [compiled, t] of [
    [swapped, 0],
    [swapped, 5.32],
    [over, 0],
  ] as const) {
    const [plain, reduced] = [lookAt(compiled, t, false), calm(compiled, t)];
    for (const key of ["board", "lit", "veil", "view"] as const) {
      assert.deepEqual(reduced[key], plain[key], `${t} 秒の ${key}`);
    }
  }
  assert.equal(calm(over, 0).board?.shown, 1);
});

test("動きを減らす設定の有無で、文の始まりの時刻、話している文、場面の長さが変わらない", () => {
  for (const guide of [orderSystem(), orderRenewal()]) {
    const scenes = Object.values(guide.items).flatMap(({ scenes }) => scenes);
    for (const option of optionsOf(guide)) {
      for (const one of scenes) {
        const compiled = compileScene(guide, one, option, () => 3);
        const before = structuredClone(compiled);
        for (let t = 0; t < compiled.seconds + 1; t += 0.1) {
          const [plain, reduced] = [lookAt(compiled, t, false), lookAt(compiled, t, true)];
          assert.equal(reduced.line, plain.line);
          assert.equal(reduced.figure, plain.figure);
        }
        for (const { start, seconds } of compiled.lines) {
          const t = start + seconds;
          assert.deepEqual(lookAt(compiled, t, true).lit, lookAt(compiled, t, false).lit);
        }
        assert.deepEqual(compiled, before);
      }
    }
  }
});

// owldex-test: viewer.current-spot
test("図を映す範囲を決める動きの、始まった数と進み具合が分かる", () => {
  const compiled = scene(["spotlight: [a]"], ["focus: [a]"], ["focus: [a]"]);
  const moved = (t: number, reduced = false) => lookAt(compiled, t, reduced).moved;
  assert.deepEqual(moved(5), { count: 0, passed: 1 });
  assert.equal(moved(5.32 + 0.35).count, 1);
  assert.ok(Math.abs(moved(5.32 + 0.35).passed - 0.5) < 1e-6);
  // 同じ所への寄りも数える
  assert.deepEqual(moved(12), { count: 2, passed: 1 });
  assert.deepEqual(moved(5.32, true), { count: 1, passed: 1 });
});
