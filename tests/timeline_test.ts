// owldex-test: viewer.current-spot
// owldex-test: voice.natural-pause
import assert from "node:assert/strict";
import type { Motion } from "../src/model/types.ts";
import { linePoints } from "../src/timeline/geometry.ts";
import { compileScene, stateAt } from "../src/timeline/timeline.ts";
import { orderSystem } from "./guides.ts";

const guide = orderSystem();
const [scene] = guide.items["receive-order"].scenes;
/** 文の始まりは 0、3.32、6.64。最後の文は 9.64 に終わる */
const compiled = compileScene(guide, scene, null, () => 3);

/** 文ごとに 1 秒で話す場面を、動きだけ差し替えて作る */
const withMotions = (...motions: Motion[][]) =>
  compileScene(
    guide,
    { ...scene, lines: motions.map((motion) => ({ speaker: "metan", text: "文", motion })) },
    null,
    () => 1,
  );

const near = (actual: number, expected: number) =>
  assert.ok(Math.abs(actual - expected) < 1e-9, `${actual} は ${expected} ではない`);

Deno.test("文の始まりの時刻で、その文に替わる。間は前の文のまま", () => {
  const lineAt = (t: number) => stateAt(compiled, t).line;
  assert.deepEqual([0, 3, 3.31, 3.32, 6.63, 6.64, 100].map(lineAt), [0, 0, 0, 1, 1, 2, 2]);
});

Deno.test("場面の長さは、文の長さと、間の 0.32 秒を足したものになる", () => {
  near(compiled.seconds, 9.64);
});

Deno.test("最後の文より長い動きがあると、場面がその分延びる", () => {
  // 2 文目は 1.32 に始まる。線 1 本に 1.3 秒かかる
  near(withMotions([], [{ flow: ["user-reception", "reception-queue"] }]).seconds, 3.92);
  near(withMotions([{ flow: ["user-reception", "reception-queue"] }], []).seconds, 2.6);
});

Deno.test("flow の真ん中の時刻で、印が線の長さの半分の点にある", () => {
  // 利用者の右の縁 280 から、受付の左の縁 360 まで
  assert.deepEqual(stateAt(compiled, 0.65).tokens, [[320, 340]]);
  // 2 文目は 2 本の線を順に通る。2 本目は 600 から 680 まで
  const [[x, y]] = stateAt(compiled, 3.32 + 1.3 + 0.65).tokens;
  near(x, 640);
  near(y, 340);
});

Deno.test("印は、流れ終わると消える", () => {
  assert.deepEqual(stateAt(compiled, 1.29).tokens.length, 1);
  assert.deepEqual(stateAt(compiled, 1.31).tokens, []);
});

Deno.test("線は、ノードの縁の真ん中どうしを、並んでいる向きに結ぶ", () => {
  const { overview } = guide.figures;
  assert.deepEqual(linePoints(overview, "queue-worker"), [[920, 340], [1000, 340]]);
  assert.deepEqual(linePoints(overview, "worker-mail"), [[1120, 300], [1120, 220]]);
  assert.deepEqual(linePoints(overview, "worker-orders"), [[1120, 380], [1120, 460]]);
});

Deno.test("focus は、ノードに左右 60、上下 80 の余白を付けた範囲へ、0.7 秒かけて寄る", () => {
  const first = [-20, 220, 680, 240];
  const second = [300, 220, 680, 240];
  // 場面の始まりでは、寄り終えている
  assert.deepEqual(stateAt(compiled, 0).view, first);
  assert.deepEqual(stateAt(compiled, 3.32).view, first);
  const [x] = stateAt(compiled, 3.32 + 0.2).view;
  assert.ok(x > first[0] && x < second[0], `${x}`);
  stateAt(compiled, 3.32 + 0.7).view.forEach((n, i) => near(n, second[i]));
});

Deno.test("focus がないか空なら、図の全体を映す", () => {
  assert.deepEqual(stateAt(withMotions([]), 0).view, [0, 0, 1600, 640]);
  assert.deepEqual(stateAt(withMotions([{ focus: [] }]), 0).view, [0, 0, 1600, 640]);
});

Deno.test("spotlight は、次の spotlight まで残り、空なら戻す", () => {
  const s = withMotions([{ spotlight: ["user"] }], [], [{ spotlight: ["mail"] }], [{
    spotlight: [],
  }]);
  assert.deepEqual(stateAt(s, 0).lit, { user: 1 });
  assert.deepEqual(stateAt(s, 2).lit, { user: 1 });
  // 3 文目は 2.64、4 文目は 3.96 に始まる。0.24 秒で替わる
  const middle = stateAt(s, 2.64 + 0.12);
  near(middle.lit.user + middle.lit.mail, 1);
  near(middle.veil, 1);
  assert.deepEqual(stateAt(s, 3).lit, { mail: 1 });
  assert.deepEqual(stateAt(s, 4.5).lit, {});
  assert.equal(stateAt(s, 4.5).veil, 0);
});

Deno.test("メモは 4 つまで残り、超えたら古いものから消える", () => {
  const notes = [1, 2, 3, 4, 5].map((n): Motion[] => [{ note: { title: `${n}` } }]);
  const s = withMotions(...notes);
  const titles = (t: number) => stateAt(s, t).notes.map((n) => n.title).join("");
  assert.equal(titles(0), "1");
  assert.equal(titles(3.96), "1234");
  assert.equal(titles(5.28), "2345");
  assert.equal(stateAt(s, 1.32).notes[1].shown, 0);
  near(stateAt(s, 1.32 + 0.24).notes[1].shown, 1);
});

Deno.test("時刻を前後させて求めても、同じ時刻なら同じ姿になる", () => {
  const times = [0, 0.4, 3.4, 5, 6.8, 9];
  const forward = times.map((t) => stateAt(compiled, t));
  const backward = times.toReversed().map((t) => stateAt(compiled, t)).toReversed();
  assert.deepEqual(backward, forward);
});
