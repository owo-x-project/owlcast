// owldex-test: viewer.current-spot
// owldex-test: voice.natural-pause
import assert from "node:assert/strict";
import { test } from "vitest";
import type { Diagram, Figure, Motion } from "../src/model/types.ts";
import { chartShape, lineChartArea, linePoints } from "../src/timeline/geometry.ts";
import { type CompiledScene, compileScene, stateAt as stateOf } from "../src/timeline/timeline.ts";
import { orderSystem } from "./guides.ts";

/** 名前から引く表はプロトタイプを持たないので、{} と比べられるように写す */
const stateAt = (scene: CompiledScene, t: number) => structuredClone(stateOf(scene, t));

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

test("文の始まりの時刻で、その文に替わる。間は前の文のまま", () => {
  const lineAt = (t: number) => stateAt(compiled, t).line;
  assert.deepEqual([0, 3, 3.31, 3.32, 6.63, 6.64, 100].map(lineAt), [0, 0, 0, 1, 1, 2, 2]);
});

test("場面の長さは、文の長さと、間の 0.32 秒を足したものになる", () => {
  near(compiled.seconds, 9.64);
});

test("最後の文より長い動きがあると、場面がその分延びる", () => {
  // 2 文目は 1.32 に始まる。線 1 本に 1.3 秒かかる
  near(withMotions([], [{ flow: ["user-reception", "reception-queue"] }]).seconds, 3.92);
  near(withMotions([{ flow: ["user-reception", "reception-queue"] }], []).seconds, 2.6);
});

test("flow の真ん中の時刻で、印が線の長さの半分の点にある", () => {
  // 利用者の右の縁 280 から、受付の左の縁 360 まで
  assert.deepEqual(stateAt(compiled, 0.65).tokens, [{ at: [320, 340], key: false }]);
  // 2 文目は 2 本の線を順に通る。2 本目は 600 から 680 まで
  const [
    {
      at: [x, y],
    },
  ] = stateAt(compiled, 3.32 + 1.3 + 0.65).tokens;
  near(x, 640);
  near(y, 340);
});

test("印は、流れ終わると消える", () => {
  assert.deepEqual(stateAt(compiled, 1.29).tokens.length, 1);
  assert.deepEqual(stateAt(compiled, 1.31).tokens, []);
});

test("線は、ノードの縁の真ん中どうしを、並んでいる向きに結ぶ", () => {
  const overview = guide.figures.overview as Diagram;
  assert.deepEqual(linePoints(overview, "queue-worker"), [
    [920, 340],
    [1000, 340],
  ]);
  assert.deepEqual(linePoints(overview, "worker-mail"), [
    [1120, 300],
    [1120, 220],
  ]);
  assert.deepEqual(linePoints(overview, "worker-orders"), [
    [1120, 380],
    [1120, 460],
  ]);
});

test("focus は、ノードに左右 60、上下 80 の余白を付けた範囲へ、0.7 秒かけて寄る", () => {
  const first = [-20, 220, 680, 240];
  const second = [300, 220, 680, 240];
  // 場面の始まりでは、寄り終えている
  assert.deepEqual(stateAt(compiled, 0).view, first);
  assert.deepEqual(stateAt(compiled, 3.32).view, first);
  const [x] = stateAt(compiled, 3.32 + 0.2).view;
  assert.ok(x > first[0] && x < second[0], `${x}`);
  stateAt(compiled, 3.32 + 0.7).view.forEach((n, i) => near(n, second[i]));
});

test("focus がないか空なら、図の全体を映す", () => {
  assert.deepEqual(stateAt(withMotions([]), 0).view, [0, 0, 1600, 640]);
  assert.deepEqual(stateAt(withMotions([{ focus: [] }]), 0).view, [0, 0, 1600, 640]);
});

test("spotlight は、次の spotlight まで残り、空なら戻す", () => {
  const s = withMotions(
    [{ spotlight: ["user"] }],
    [],
    [{ spotlight: ["mail"] }],
    [
      {
        spotlight: [],
      },
    ],
  );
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

test("メモは 4 つまで残り、超えたら古いものから消える", () => {
  const notes = [1, 2, 3, 4, 5].map((n): Motion[] => [{ note: { title: `${n}` } }]);
  const s = withMotions(...notes);
  const titles = (t: number) =>
    stateAt(s, t)
      .notes.map((n) => n.title)
      .join("");
  assert.equal(titles(0), "1");
  assert.equal(titles(3.96), "1234");
  assert.equal(titles(5.28), "2345");
  assert.equal(stateAt(s, 1.32).notes[1].shown, 0);
  near(stateAt(s, 1.32 + 0.24).notes[1].shown, 1);
});

test("時刻を前後させて求めても、同じ時刻なら同じ姿になる", () => {
  const times = [0, 0.4, 3.4, 5, 6.8, 9];
  const forward = times.map((t) => stateAt(compiled, t));
  const backward = times
    .toReversed()
    .map((t) => stateAt(compiled, t))
    .toReversed();
  assert.deepEqual(backward, forward);
});

// ---- 部品ごとの姿。図は、案 large のときだけ cache がある
const map: Diagram = {
  type: "diagram",
  size: [1000, 600],
  frames: [
    { id: "site", box: [0, 0, 700, 600], label: "サイト" },
    { id: "core", box: [300, 0, 400, 600], label: "中", in: "site" },
  ],
  nodes: [
    { id: "a", at: [20, 100], label: "A", icon: "user", in: "site" },
    { id: "b", at: [320, 100], label: "B", icon: "server", in: "core" },
    { id: "c", at: [720, 300], label: "C", hidden: true },
  ],
  lines: [
    { id: "a-b", from: "a", to: "b" },
    { id: "b-c", from: "b", to: "c", via: [[840, 140]] },
  ],
};
const figures: Record<string, Figure> = {
  map,
  "map.large": { ...map, nodes: [...map.nodes, { id: "cache", at: [320, 400], label: "控え" }] },
  other: { ...map, lines: [] },
  "mix.large": { ...map, lines: [] },
  "mix.small": {
    type: "table",
    title: "案の表",
    columns: [{ id: "x", label: "X" }],
    rows: [{ id: "cost", label: "費用", cells: ["1"] }],
  },
  table: {
    type: "table",
    title: "表",
    columns: [{ id: "x", label: "X" }],
    rows: [{ id: "cost", label: "費用", cells: ["1"] }],
  },
};
const motions = { both: [{ stop: ["a"] }, { spotlight: ["b"] }] as Motion[] };
/** 1 文 10 秒の場面。文の始まりは 0、10.32、20.64 */
const play = (lines: Motion[][], option: string | null = null, figure = "map") => {
  const compiled = compileScene(
    { figures, motions },
    { figure, lines: lines.map((motion) => ({ speaker: "metan", text: "文", motion })) },
    option,
    () => 10,
  );
  return (t: number) => stateAt(compiled, t);
};
const [L2, L3] = [10.32, 20.64];
/** 小数の誤差を除いて比べる */
const round = (values: Record<string, number>) =>
  Object.fromEntries(Object.entries(values).map(([k, v]) => [k, Math.round(v * 1000) / 1000]));
const between = (value: number) => assert.ok(value > 0 && value < 1, `${value}`);

test("highlight は 0.24 秒かけて強まり、次の highlight か clear まで残る", () => {
  const at = play([[], [{ highlight: ["a-b"] }], [{ highlight: ["b-c"] }], [{ clear: true }]]);
  assert.deepEqual(at(5).highlights, {});
  between(at(L2 + 0.1).highlights["a-b"]);
  assert.deepEqual(round(at(L3).highlights), { "a-b": 1 });
  assert.deepEqual(round(at(L3 + 1).highlights), { "b-c": 1 });
  assert.deepEqual(at(40).highlights, {});
});

test("flow は、長さ、逆向き、鍵の形を選べ、折れ線の上を一定の速さで進む", () => {
  const flow = { flow: ["a-b", "b-c"], seconds: 2, reverse: true, token: "key" };
  const at = play([[], [flow]]);
  // b-c は、右へ 280、下へ 160。逆にたどるので C から始まる
  assert.deepEqual(at(L2).tokens, [{ at: [840, 300], key: true }]);
  const [middle] = at(L2 + 0.5).tokens;
  near(middle.at[0], 780);
  near(middle.at[1], 140);
  const [last] = at(L2 + 1.5).tokens;
  near(last.at[0], 290);
  assert.deepEqual(at(L2 + 2.01).tokens, []);
});

test("stop と start は、枠の中のノードをまとめて変え、同じノードの次の動きか clear まで残る", () => {
  const at = play([[], [{ stop: ["site"] }], [{ start: ["b"] }], [{ clear: true }]]);
  assert.deepEqual([at(5).stopped, at(5).running], [{}, {}]);
  between(at(L2 + 0.1).stopped.a);
  assert.deepEqual(round(at(L3).stopped), { a: 1, b: 1 });
  assert.deepEqual([round(at(L3 + 1).stopped), round(at(L3 + 1).running)], [{ a: 1 }, { b: 1 }]);
  assert.deepEqual([at(40).stopped, at(40).running], [{}, {}]);
});

test("finish したノードは完了の姿になり、stop、start、clear で変わる", () => {
  for (const [next, changed] of [
    [{ stop: ["a"] }, { stopped: { a: 1 }, running: {}, finished: {} }],
    [{ start: ["a"] }, { stopped: {}, running: { a: 1 }, finished: {} }],
    [{ clear: true }, { stopped: {}, running: {}, finished: {} }],
  ] as const) {
    // 前の姿から完了へ、完了から次の姿へ変えても、変わり終えたら 1 つだけが残る
    for (const before of [{ stop: ["a"] }, { start: ["a"] }]) {
      const at = play([[before], [{ finish: ["a"] }], [next as Motion]]);
      const states = (t: number) => {
        const { stopped, running, finished } = at(t);
        return { stopped: round(stopped), running: round(running), finished: round(finished) };
      };
      assert.deepEqual(at(5).finished, {});
      between(at(L2 + 0.1).finished.a);
      assert.deepEqual(states(L2 + 0.25), { stopped: {}, running: {}, finished: { a: 1 } });
      assert.deepEqual(states(L3 + 0.25), changed);
    }
  }
});

test("finish に枠を書くと、中のノードがすべて完了の姿になる", () => {
  const at = play([[], [{ finish: ["site"] }]]);
  assert.deepEqual(round(at(L3).finished), { a: 1, b: 1 });
});

test("隠したノードは start で出て、stop と finish では出ず、clear で隠れる", () => {
  const at = play([[{ stop: ["c"] }], [{ start: ["c"] }], [{ stop: ["c"] }], [{ clear: true }]]);
  assert.deepEqual([at(5).hidden, at(5).stopped], [{ c: 1 }, {}]);
  between(at(L2 + 0.1).hidden.c);
  assert.deepEqual(at(L3 + 1).hidden, {});
  assert.deepEqual(round(at(40).hidden), { c: 1 });
  const finished = play([[{ finish: ["c"] }]])(5);
  assert.deepEqual([finished.hidden, finished.finished], [{ c: 1 }, {}]);
});

test("spawn は数だけ増やし、remove で減らし、数を省けばすべて消す", () => {
  const at = play([
    [],
    [{ spawn: { at: "b", count: 3, icon: "package" } }],
    [{ remove: { at: "b", count: 1 } }],
    [{ remove: { at: "b" } }],
  ]);
  assert.deepEqual(at(5).spawned, {});
  assert.ok(at(L2 + 0.1).spawned.b.count > 0 && at(L2 + 0.1).spawned.b.count < 3);
  assert.deepEqual(at(L3).spawned, { b: { count: 3, icon: "package" } });
  assert.deepEqual(at(L3 + 1).spawned, { b: { count: 2, icon: "package" } });
  assert.deepEqual(at(40).spawned, {});
});

test("count は 1.6 秒で最後の数まで一定の速さで進み、clear まで残る", () => {
  const at = play([
    [],
    [{ count: { at: "a", to: 30, unit: "秒" } }],
    [
      {
        count: { at: "a", to: 0.5 },
        seconds: 1,
      },
    ],
    [{ clear: true }],
  ]);
  assert.deepEqual(at(5).counts, {});
  assert.deepEqual(at(L2).counts, { a: "0秒" });
  assert.deepEqual(at(L2 + 0.8).counts, { a: "15秒" });
  assert.deepEqual(at(L3 - 0.1).counts, { a: "30秒" });
  assert.deepEqual(at(L3 + 0.41).counts, { a: "0.2" });
  assert.deepEqual(at(40).counts, {});
});

test("stamp は、メモと同じ並びに出て、clear で消える", () => {
  const at = play([[{ note: { title: "題" } }], [{ stamp: "拒否" }], [{ clear: true }]]);
  assert.deepEqual(at(L2 + 5).notes, [
    { title: "題", stamp: false, shown: 1 },
    { title: "拒否", stamp: true, shown: 1 },
  ]);
  between(at(L2 + 0.1).notes[1].shown);
  assert.deepEqual(at(L3).notes, []);
});

test("pulse は、輪を 1 秒かけて消すのを 3 回くり返す", () => {
  const at = play([[], [{ pulse: ["late"] }]]);
  assert.deepEqual(at(5).pulses, {});
  assert.deepEqual(at(L2).pulses, { late: 1 });
  near(at(L2 + 1.5).pulses.late, 0.5);
  assert.deepEqual(at(L2 + 3.01).pulses, {});
});

test("option は、次の option か場面の終わりまで案を替え、その案の図で同じ部品に寄る", () => {
  const at = play(
    [[{ focus: ["b", "cache"] }], [{ option: "large" }], [{ option: "small" }]],
    "small",
  );
  assert.deepEqual([at(5).option, at(5).figure], ["small", "map"]);
  // small には cache がないので、その名前だけを除く
  assert.deepEqual(at(5).view, [260, 20, 360, 240]);
  assert.deepEqual([at(L2).option, at(L2).figure], ["large", "map.large"]);
  // 別の図なので、途中の範囲を見せずに切り替える
  assert.deepEqual(at(L2).view, [260, 20, 360, 540]);
  assert.equal(at(L3).figure, "map");
});

test("選んでいる案の図に名前がなければ、focus は全体を映し、spotlight は暗くしない", () => {
  const at = play([[{ focus: ["cache"] }, { spotlight: ["cache"] }]], "small");
  assert.deepEqual([at(5).view, at(5).veil, at(5).lit], [[0, 0, 1000, 600], 0, {}]);
});

test("案にない名前を飛ばしても、場面の長さと、続く動きの時刻は変わらない", () => {
  const steps: Motion[] = [{ sequence: [{ focus: ["cache"] }, { stop: ["a"] }] }];
  assert.deepEqual(play([steps], "small")(0.75).stopped, play([steps], "large")(0.75).stopped);
});

test("show は図を替え、寄りと明るさを戻す。同時に書いた focus は、書いた順によらず効く", () => {
  const first: Motion[] = [{ focus: ["a"] }, { spotlight: ["a"] }];
  const at = play([first, [{ focus: ["b"] }, { show: "other" }], [{ show: "map" }]]);
  assert.deepEqual([at(L2 - 1).figure, at(L2 - 1).lit], ["map", { a: 1 }]);
  assert.deepEqual([at(L2).figure, at(L2).lit, at(L2).veil], ["other", {}, 0]);
  assert.deepEqual(at(L2).view, [260, 20, 360, 240]);
  assert.deepEqual([at(L3).figure, at(L3).view], ["map", [0, 0, 1000, 600]]);
});

// owldex-test: guide.reusable-motions
test("同時に書いた show と option は、書いた順によらず同じ姿になる", () => {
  const both: Motion[] = [{ show: "map" }, { option: "large" }];
  const [a, b] = [both, both.toReversed()].map((motions) =>
    play([[{ option: "small" }, { show: "table" }], motions], "small"),
  );
  for (const t of [L2, L2 + 0.1, L2 + 1]) assert.deepEqual(a(t), b(t));
});

// owldex-test: viewer.boards
test("表の show は、図の右に重ね、次の show まで残る。単独の表の後なら図を替える", () => {
  const at = play([[], [{ show: "table" }, { highlight: ["cost"] }], [{ show: "map" }]]);
  assert.equal(at(5).board, null);
  between(at(L2 + 0.1).board!.shown);
  assert.deepEqual([at(L2 + 1).figure, at(L2 + 1).board], ["map", { figure: "table", shown: 1 }]);
  assert.deepEqual(round(at(L2 + 1).highlights), { cost: 1 });
  between(at(L3 + 0.1).board!.shown);
  assert.equal(at(L3 + 1).board, null);
  const alone = play([[], [{ show: "map" }], [{ show: "table" }]], null, "table");
  assert.deepEqual([alone(5).figure, alone(5).board], ["table", null]);
  assert.deepEqual([alone(L3 + 1).figure, alone(L3 + 1).board?.figure], ["map", "table"]);
});

// owldex-test: guide.compare-options
test("案によって表と図が入れ替わる名前は、案を替えると、初めからその案だったときと同じ出し方になる", () => {
  const swap: Motion[][] = [[{ show: "mix" }], [{ option: "large" }], [{ option: "small" }]];
  const at = play(swap, "small");
  const shown = (t: number) => [at(t).figure, at(t).board];
  assert.deepEqual(shown(5), ["map", { figure: "mix.small", shown: 1 }]);
  // 表のない案では、図が全面に出る。右を空けたままにしない
  assert.deepEqual(shown(L2), ["mix.large", null]);
  assert.deepEqual(shown(L2 + 1), ["mix.large", null]);
  assert.deepEqual(shown(L3 + 1), ["map", { figure: "mix.small", shown: 1 }]);
  const large = play(swap.slice(0, 1), "large");
  assert.deepEqual([large(5).figure, large(5).board], ["mix.large", null]);
});

test("ノードや線の名前が constructor でも、動きがなければ何も変わっていないことになる", () => {
  const id = "constructor";
  const figure: Diagram = {
    ...map,
    nodes: [...map.nodes, { id, at: [320, 400], label: "組み立て" }],
    lines: [{ id, from: "a", to: "b" }],
  };
  const lines = [{ speaker: "metan" as const, text: "文", motion: [] }];
  const state = stateOf(
    compileScene({ figures: { map: figure }, motions }, { figure: "map", lines }, null, () => 1),
    0,
  );
  for (const key of [
    "lit",
    "highlights",
    "stopped",
    "running",
    "finished",
    "hidden",
    "spawned",
    "counts",
    "pulses",
  ] as const)
    assert.ok(!(id in state[key]), key);
});

test("sequence は順番に、その中の together と run は同時に進み、wait だけ待つ", () => {
  const at = play([
    [],
    [
      {
        sequence: [
          { focus: ["a"] },
          { wait: 1 },
          { together: [{ stop: ["b"] }, { note: { title: "題" } }] },
          { run: "both" },
        ],
      },
    ],
  ]);
  assert.deepEqual([at(L2 + 1.69).stopped, at(L2 + 1.69).notes], [{}, []]);
  assert.deepEqual(Object.keys(at(L2 + 1.8).stopped), ["b"]);
  assert.equal(at(L2 + 1.8).notes.length, 1);
  assert.deepEqual(Object.keys(at(L2 + 2.1).stopped), ["a", "b"]);
  assert.deepEqual(Object.keys(at(L2 + 2.1).lit), ["b"]);
});

test("clear は、寄り、明るさ、図、案を変えない", () => {
  const at = play([
    [{ focus: ["a"] }, { spotlight: ["a"] }, { option: "large" }],
    [
      {
        clear: true,
      },
    ],
  ]);
  assert.deepEqual({ ...at(L2 + 1), line: 0 }, at(L2 - 1));
});

test("前の文の動きが次の文に食い込んでも、始まりの順に当てる", () => {
  const long: Motion[] = [{ sequence: [{ wait: 12 }, { spotlight: ["b"] }] }];
  const at = play([long, [{ spotlight: ["a"] }]]);
  assert.deepEqual(round(at(11).lit), { a: 1 });
  assert.deepEqual(round(at(13).lit), { b: 1 });
});

test("グラフは、0 だけでも、1 つだけの値でも、枠の中に描ける", () => {
  const chart = (form: "bar" | "stacked" | "line", ...values: number[][]) =>
    chartShape({
      type: "chart",
      title: "",
      unit: "",
      form,
      items: values.map((v, i) => ({ id: `${i}`, label: "", values: v })),
    });
  assert.deepEqual(chart("bar", [3], [6]).values, [[0.5], [1]]);
  assert.deepEqual(chart("bar", [0]).values, [[0]]);
  assert.deepEqual(chart("stacked", [1, 1], [4, 0]).values, [
    [0.25, 0.25],
    [1, 0],
  ]);
  assert.deepEqual(chart("line", [5]).values, [[1]]);
  assert.deepEqual(chart("line", [0], [0]).values, [[0], [0]]);
  // 負の値があれば、いちばん下を 0 ではなく、その値にする
  const { values, low, high } = chart("line", [-5], [0], [5]);
  assert.deepEqual([values, low, high], [[[0], [0.5], [1]], -5, 5]);
});

test("折れ線の目盛りは、値が 0 をまたいでも 2 本以上になる", () => {
  const marks = (...values: number[]) =>
    lineChartArea(
      {
        type: "chart",
        title: "",
        unit: "",
        form: "line",
        items: values.map((v, i) => ({ id: `${i}`, label: "", values: [v] })),
      },
      440,
    ).marks;
  assert.deepEqual(marks(-0.4, 0.4), [-0.4, -0.2, 0, 0.2, 0.4]);
  assert.deepEqual(marks(-8, 8), [-5, 0, 5]);
  assert.deepEqual(marks(0, 0.9), [0, 0.5]);
  assert.deepEqual(marks(0, 30), [0, 10, 20, 30]);
});
