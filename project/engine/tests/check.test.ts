// owldex-test: check.data
// owldex-test: check.figures
// owldex-test: check.motions
// owldex-test: check.no-waiting
import assert from "node:assert/strict";
import process from "node:process";
import { test } from "vitest";
import { checkGuide, checkReadable } from "../src/check/check.ts";
import { estimateSeconds, PACES } from "../src/check/estimate.ts";
import { mismatch } from "../src/check/evidence.ts";
import { usedIcons } from "../src/model/load.ts";
import type { Diagram, Line } from "../src/model/types.ts";
import { inside } from "../src/timeline/events.ts";
import { linePoints } from "../src/timeline/geometry.ts";
import { loadFiles, orderRenewal, orderSystem, small, script as talk } from "./guides.ts";

const MAP = small("figures/map.yaml");
const GUIDE = small("guide.yaml");
const OPTIONS =
  GUIDE + "options:\n  - {id: small, name: まとめる}\n  - {id: large, name: 分ける}\n";

/** 図の部品の名前が文に出ない台本。名前が出ると、寄る範囲の外にあるだけで問題になる */
const script = (...lines: string[][]) => talk(...lines).replaceAll("受付から処理", "入口から出口");

/** 読めた解説を検査して、問題を「ファイル:行: 文」で並べる。1 文は 3 秒とする */
function check(files: Record<string, string>, seconds = 3): string[] {
  const { guide, problems, local } = loadFiles(files);
  assert.deepEqual(problems, []);
  return checkGuide(guide!, () => seconds)
    .map(local)
    .map((p) => `${p.file.replace("demo/", "")}:${p.line}: ${p.message}`);
}
const expectOne = (found: string[], pattern: RegExp) => {
  assert.equal(found.length, 1, JSON.stringify(found, null, 1));
  assert.match(found[0], pattern);
};
const map = (change: (text: string) => string) => {
  const changed = change(MAP);
  assert.notEqual(changed, MAP);
  return { "demo/figures/map.yaml": changed };
};
const scene = (...lines: string[][]) => ({ "demo/scripts/item.yaml": script(...lines) });

test("正しい解説では、問題が 0 件になる", () => {
  assert.deepEqual(check({}), []);
  for (const guide of [orderSystem(), orderRenewal()]) {
    const lengths = PACES.map((pace) => (line: Line) => estimateSeconds(guide, line) * pace);
    assert.deepEqual(checkGuide(guide, ...lengths), []);
  }
});

test("見本の解説は、図の種類と動きの部品を、すべて使う", () => {
  const guide = orderRenewal();
  const kinds = Object.values(guide.figures).map((f) => (f.type === "chart" ? f.form : f.type));
  assert.deepEqual([...new Set(kinds)].sort(), ["bar", "diagram", "line", "stacked", "table"]);
  const scenes = Object.values(guide.items).flatMap(({ scenes }) => scenes);
  const motions = inside([
    ...scenes.flatMap(({ lines }) => lines.flatMap(({ motion }) => motion)),
    ...Object.values(guide.motions).flat(),
  ]);
  const used = new Set(motions.map((motion) => Object.keys(motion)[0]));
  // 正本の表に載っている部品と、まとめるもの
  const parts = (
    "focus spotlight highlight flow stop start finish spawn remove count note stamp option " +
    "show pulse wait clear run sequence together"
  ).split(" ");
  assert.deepEqual([...used].sort(), parts.sort());
});

// ---- データ
test("どこからも使われていない根拠、図、質問、名前を付けた動きは問題になる", () => {
  const proof =
    "spare:\n  title: 予備\n  source: official\n  supports: technology\n" +
    "  checked: 2026-12-22\n  url: https://example.com\n";
  expectOne(
    check({ "demo/evidence.yaml": proof }),
    /evidence\.yaml:1: .*使われていない根拠.*spare/,
  );
  expectOne(check({ "demo/figures/spare.yaml": MAP }), /spare\.yaml:1: .*使われていない図.*spare/);
  // どの案にも自分の図があれば、案の名前のない図は出ない
  expectOne(
    check({
      "demo/guide.yaml": OPTIONS,
      "demo/figures/map.small.yaml": MAP,
      "demo/figures/map.large.yaml": MAP,
    }),
    /figures\/map\.yaml:1: .*使われていない図.*map/,
  );
  expectOne(
    check({ "demo/faq.yaml": "spare:\n  question: 問い\n  answer: 答え\n" }),
    /faq\.yaml:1: .*使われていない質問.*spare/,
  );
  // 使われていない組み合わせの中からの run は、使ったことに数えない
  const found = check({ "demo/motions.yaml": "x:\n  - run: y\ny:\n  - focus: a\n" });
  assert.deepEqual(
    found.map((p) => p.split(": ")[0]),
    ["motions.yaml:1", "motions.yaml:3"],
  );
});

test("マークを付ける図がどの場面にも出ない理由とリスクは、使われていないので問題になる。未決事項は一覧から開ける", () => {
  const files = {
    "demo/figures/base.yaml": MAP,
    "demo/figures/map.yaml": "type: diagram\nextends: base\n",
  };
  const reason = (at: string) => ({
    ...files,
    "demo/reasons.yaml": `why:\n  title: 理由\n  criteria: 基準\n  at: ${at}\n`,
  });
  const risk = (at: string) => ({
    ...files,
    "demo/risks.yaml": `late:\n  title: 遅れ\n  text: 遅れる\n  at: ${at}\n`,
  });
  expectOne(check(reason("base.a")), /reasons\.yaml:1: .*開けない理由.*why/);
  expectOne(check(risk("[base.a, base.b]")), /risks\.yaml:1: .*開けないリスク.*late/);
  // 1 つでも、場面に出る図を指していればよい。動きで出す図も数える
  assert.deepEqual(check(reason("[base.a, map.a]")), []);
  assert.deepEqual(
    check({ ...risk("base.a"), "demo/scripts/item.yaml": script(["focus: a"], ["show: base"]) }),
    [],
  );
  const item = "when:\n  title: 時期\n  when: later\n  decide-by: 公開の後\n  at: base.a\n";
  assert.deepEqual(check({ ...files, "demo/open-items.yaml": item }), []);
});

test("目次のどこにも載せていない台本は、使われていないので問題になる", () => {
  const spare = { "demo/scripts/spare.yaml": script(["focus: [a]"]) };
  expectOne(check(spare), /scripts\/spare\.yaml:1: .*使われていない台本.*spare/);
  const deep = GUIDE + "deep-dives:\n  - {group: ほか, items: [spare]}\n";
  assert.deepEqual(check({ ...spare, "demo/guide.yaml": deep }), []);
});

test("extends の元、案ごとの図、理由から指した根拠は、使われていると数える", () => {
  const files = {
    "demo/guide.yaml": OPTIONS,
    "demo/figures/base.yaml": MAP,
    "demo/figures/map.small.yaml": "type: diagram\nextends: base\n",
    "demo/evidence.yaml":
      "used:\n  title: 判断の記録\n  source: record\n  supports: reason\n" +
      "  checked: 2026-12-22\n  place: 議事録\n",
    "demo/reasons.yaml":
      "why:\n  title: 理由\n  criteria: 基準\n  evidence: [used]\n" + "  at: map.a\n",
  };
  assert.deepEqual(check(files), []);
});

// owldex-test: authoring.evidence-by-claim
// owldex-test: authoring.evidence-by-kind
test("根拠の種類は、裏付けるものと解説の種類の、表のとおりの組み合わせだけを使える", () => {
  // 正本の表を写したもの。実装の表からは作らない
  const allowed = `
    current code
    current observation
    reason record
    reason official
    reason pricing
    reason observation
    technology official
    requirement agreement
    estimate pricing
    estimate observation
    estimate calculation`
    .trim()
    .split("\n")
    .map((row) => row.trim());
  const notInIntroduction = ["current code", "requirement agreement"];
  const sources = "code observation record official pricing agreement calculation".split(" ");
  const supports = "current reason technology requirement estimate".split(" ");
  for (const kind of ["onboarding", "planning", "introduction", "change"]) {
    for (const s of supports) {
      for (const source of sources) {
        const pair = `${s} ${source}`;
        const ok =
          allowed.includes(pair) && !(kind === "introduction" && notInIntroduction.includes(pair));
        const found = mismatch({ title: "", checked: "", source, supports: s }, kind);
        assert.equal(found === undefined, ok, `${kind} ${pair}`);
      }
    }
  }
});

test("種類の合わない根拠は、その根拠の行の問題になる", () => {
  const proof =
    "spec:\n  title: 資料\n  source: agreement\n  supports: current\n" +
    "  checked: 2026-12-22\n  place: 共有フォルダ\n";
  const line = small("scripts/item.yaml").replace("    lines:", "    evidence: [spec]\n    lines:");
  expectOne(
    check({ "demo/evidence.yaml": proof, "demo/scripts/item.yaml": line }),
    /evidence\.yaml:1: agreement は current を裏付けられません/,
  );
});

// ---- 文
// owldex-test: check.text
test("記号や絵文字だけの文は、読み方を当てた後にも声にできなければ問題になる", () => {
  const files = (text: string) => ({
    "demo/scripts/item.yaml": small("scripts/item.yaml").replace("どう動くのだ？", text),
  });
  expectOne(check(files("…！🦉")), /item\.yaml:6: .*声にできない/);
  assert.deepEqual(check({ ...files("🦉"), "shared/readings.yaml": "🦉: ふくろう\n" }), []);
});

test("3 行以上になる字幕は問題になる", () => {
  const files = (length: number) => ({
    "demo/scripts/item.yaml": small("scripts/item.yaml").replace(
      "どう動くのだ？",
      "あ".repeat(length),
    ),
  });
  assert.deepEqual(check(files(64)), []);
  expectOne(check(files(65)), /item\.yaml:6: .*3 行/);
});

test("幅に収まらないメモとスタンプは問題になる", () => {
  const note = (title: string, text = "行") =>
    check(scene([`note: {title: ${title}, text: ${text}}`]));
  assert.deepEqual(note("あ".repeat(13), "あ".repeat(15)), []);
  expectOne(note("あ".repeat(14)), /item\.yaml:8: メモの題/);
  expectOne(note("題", "あ".repeat(16)), /item\.yaml:8: メモの行/);
  assert.deepEqual(check(scene([`stamp: ${"あ".repeat(9)}`])), []);
  expectOne(check(scene([`stamp: ${"あ".repeat(10)}`])), /item\.yaml:8: スタンプ/);
});

// ---- 図
test("20 の倍数でない座標と幅は問題になる。via だけは 10 の倍数でよい", () => {
  expectOne(check(map((t) => t.replace("[80, 200]", "[70, 200]"))), /map\.yaml:6: .*20 の倍数.*70/);
  expectOne(check(map((t) => t.replace("760, 400", "765, 400"))), /map\.yaml:4: .*20 の倍数.*765/);
  expectOne(check(map((t) => t + "node-width: 250\n")), /map\.yaml:1: .*20 の倍数.*250/);
  const via = (x: number) =>
    map((t) =>
      t
        .replace("size:", "node-width: 260\nsize:")
        .replace(
          "to: c}",
          `to: c}\n  - {id: a-c, from: a, to: c, via: [[210, ${x}], [1010, ${x}]]}`,
        ),
    );
  assert.deepEqual(check(via(390)), []);
  expectOne(check(via(395)), /map\.yaml:13: .*10 の倍数.*395/);
});

test("重なったノードと、隣に重なる長いラベルは問題になる", () => {
  expectOne(
    check(map((t) => t.replace("[880, 200]", "[700, 220]").replace(/ {2}- \{id: b-c.*\n/, ""))),
    /map\.yaml:8: .*「処理」と「知らせ」が重なって/,
  );
  const label = (text: string) => check(map((t) => t.replace("to: b}", `to: b, label: ${text}}`)));
  assert.deepEqual(label("渡す"), []);
  // ノードの間は 160。ラベルは 16 の大きさなので、線の上にあってもノードに掛からない高さ
  assert.deepEqual(label("あ".repeat(10)), []);
  const found = label("あ".repeat(11));
  assert.ok(
    found.length === 2 && found.every((p) => /map\.yaml:10: .*重なって/.test(p)),
    `${found}`,
  );
});

test("線が、つながっていないノードやラベルを横切ると問題になる", () => {
  expectOne(
    check(map((t) => t.replace("to: c}", "to: c}\n  - {id: a-c, from: a, to: c}"))),
    /map\.yaml:12: .*「処理」を横切って/,
  );
  // 枠の名前は (60, 54) から
  expectOne(
    check(
      map((t) =>
        t
          .replace("[880, 200], ", "[80, 460], ")
          .replace("to: c}", "to: c, via: [[600, 60], [60, 60], [60, 500]]}"),
      ),
    ),
    /map\.yaml:11: .*「サイト」を横切って/,
  );
});

const CROSS = `type: diagram
size: [1200, 600]
nodes:
  - {id: a, at: [80, 260], label: 左}
  - {id: b, at: [880, 260], label: 右}
  - {id: c, at: [480, 80], label: 上}
  - {id: d, at: [480, 460], label: 下}
lines:
  - {id: a-b, from: a, to: b}
  - {id: c-d, from: c, to: d}
`;
test("つながっていない線の交差は問題になり、同じノードから出る線の重なりはならない", () => {
  expectOne(
    check({ "demo/figures/map.yaml": CROSS, ...scene(["focus: [a]"]) }),
    /map\.yaml:10: .*交差/,
  );
  const shared = CROSS.replace("from: c, to: d", "from: a, to: d, via: [[600, 300]]");
  assert.deepEqual(check({ "demo/figures/map.yaml": shared, ...scene(["focus: [a]"]) }), []);
});

test("斜めの線は問題になる", () => {
  expectOne(
    check(map((t) => t.replace("[480, 200]", "[480, 220]").replace("[880, 200]", "[880, 220]"))),
    /map\.yaml:10: .*斜め/,
  );
});

test("図と、入っているはずの枠や帯からのはみ出しは問題になる", () => {
  expectOne(
    check(map((t) => t.replace("[880, 200]", "[980, 200]"))),
    /map\.yaml:8: .*図からはみ出/,
  );
  expectOne(
    check(map((t) => t.replace("760, 400", "660, 400"))),
    /map\.yaml:7: .*「サイト」からはみ出/,
  );
  const lanes =
    "type: diagram\nsize: [600, 320]\nlanes:\n  - {id: x, label: 店}\n  - {id: y, label: 倉庫}\n" +
    "nodes:\n  - {id: a, at: [200, 200], label: 詰める, in: x}\n";
  expectOne(
    check({ "demo/figures/map.yaml": lanes, ...scene(["focus: [a]"]) }),
    /map\.yaml:7: .*「店」からはみ出/,
  );
  expectOne(
    check({
      "demo/figures/map.yaml": lanes.replace("in: x", "in: y").replace("320]", "300]"),
      ...scene(["focus: [a]"]),
    }),
    /map\.yaml:5: .*「倉庫」が図からはみ出/,
  );
});

test("入っている枠の縁との間が 20 に満たないノードと枠は、問題になる", () => {
  // 「処理」の右の縁は 720、枠の左の縁は 40
  assert.deepEqual(check(map((t) => t.replace("760, 400", "700, 400"))), []);
  expectOne(
    check(map((t) => t.replace("760, 400", "680, 400"))),
    /map\.yaml:7: .*「処理」と、枠「サイト」の縁の間が 20 未満/,
  );
  const nested = (x: number) =>
    check(
      map((t) =>
        t.replace(
          "label: サイト}",
          `label: サイト}\n  - {id: inner, box: [${x}, 300, 200, 120], label: 棚, in: site}`,
        ),
      ),
    );
  assert.deepEqual(nested(60), []);
  expectOne(nested(40), /map\.yaml:5: .*「棚」と、枠「サイト」の縁の間が 20 未満/);
});

test("ノード、枠、帯に収まらない文字は問題になる", () => {
  const label = (from: string, to: string) => check(map((t) => t.replace(from, to)));
  assert.deepEqual(label("label: 受付", "label: 受付の窓口です"), []); // 7 文字で 140、幅は 152
  expectOne(
    label("label: 受付", "label: 受付の窓口ですよ"),
    /map\.yaml:6: .*収まりません.*受付の窓口ですよ/,
  );
  expectOne(
    label("label: 受付", "label: 受付, note: 注文を受け取る窓口です"),
    /map\.yaml:6: .*収まりません/,
  );
  // 文字だけの箱は、アイコンの分だけ広い
  assert.deepEqual(label("icon: user, label: 受付", "label: 受付の窓口ですよね"), []);
  expectOne(label("label: サイト", `label: ${"あ".repeat(41)}`), /map\.yaml:4: .*収まりません/);
});

/** 部品をアイコンで見せる図。中（d）を足し、c から a へ、x の所を上る線で回す */
const icons = (x: number, name = "中") =>
  map(
    (text) =>
      text
        .replace("size: [1200, 600]", "size: [1200, 600]\nnode-shape: icon\nnode-width: 200")
        .replace("label: サイト", "label: サイト, color: blue, dashed: true, icon: network")
        .replace(
          "lines:\n",
          `  - {id: d, at: [280, 320], icon: box, label: ${name}, in: site}\nlines:\n`,
        ) +
      `  - {id: loop, from: c, to: a, dashed: true, via: [[980, 540], [${x}, 540], [${x}, 310], [180, 310]]}\n`,
  );

test("アイコンの形のノードでは、線はアイコンの横の空いた所を通れ、名前の上は通れない", () => {
  assert.deepEqual(check(icons(300)), []);
  expectOne(check(icons(380)), /線 loop が「中」を横切っています/);
  expectOne(
    check(icons(260, "とても長い名前の処理係")),
    /文字が幅に収まりません（およそ全角 10 文字まで）/,
  );
});

// owldex-test: check.how-to-fix
test("収まらない文字の直し方は、ノード、枠、帯で違う", () => {
  const long = "とても長い名前なので、どこに置いても入りきらないくらい長くて困る名前";
  const fixes = (name: string) => {
    const lane = "lanes:\n  - {id: top, label: 帯}\nlines:\n";
    const { guide } = loadFiles(
      map((t) => t.replace("lines:\n", lane).replace(`label: ${name}`, `label: ${long.repeat(2)}`)),
    );
    return checkGuide(guide!, () => 3).flatMap(({ message, fix }) =>
      message.startsWith("文字が") ? fix : [],
    );
  };
  assert.match(fixes("処理")[0]!, /node-width/);
  assert.match(fixes("サイト")[0]!, /box の幅/);
  assert.equal(fixes("帯")[0], "名前を短くして残りを台本で話す");
});

test("アイコンの形のノードでは、線はアイコンの縁か、ノードの上下の縁に付く", () => {
  const { guide } = loadFiles(icons(300));
  const figure = guide!.figures.map as Diagram;
  assert.deepEqual(linePoints(figure, "a-b"), [
    [214, 240],
    [546, 240],
  ]);
  assert.deepEqual(linePoints(figure, "loop").at(0), [980, 296]);
  assert.ok(usedIcons(guide!).has("network"));
});

test("色のない枠の破線とアイコン、止まった姿に使う赤の枠は問題になる", () => {
  for (const extra of ["dashed: true", "icon: network"]) {
    const { problems } = loadFiles(map((text) => text.replace("サイト}", `サイト, ${extra}}`)));
    assert.match(problems[0]?.message ?? "", /color のある枠にだけ/);
  }
  const { problems } = loadFiles(map((text) => text.replace("サイト}", "サイト, color: red}")));
  assert.match(problems[0]?.message ?? "", /枠の色/);
});

// owldex-test: check.how-to-fix
test("図の問題のうち、直し方の決まるものには、直し方を付ける", () => {
  const fixes = (files: Record<string, string>) => {
    const { guide, problems } = loadFiles(files);
    assert.deepEqual(problems, []);
    return checkGuide(guide!, () => 3).map(({ message, fix }) => `${message} → ${fix}`);
  };
  const cases: [Record<string, string>, RegExp][] = [
    [
      map((t) => t.replace("[480, 200]", "[480, 220]").replace("[880, 200]", "[880, 220]")),
      /斜め.* → via: \[\[<to の真ん中の横>, <from の真ん中の縦>\]\] を足して曲げる$/,
    ],
    [
      map((t) => t.replace("to: c}", "to: c}\n  - {id: a-c, from: a, to: c}")),
      /横切って.* → 間のノードを別の行に移すか、via を 2 点書いて行の間を通す$/,
    ],
    [
      map((t) => t.replace("label: 受付", "label: 受付の窓口ですよ")),
      /収まりません.* → 名前を短くして残りを台本で話すか、node-width を広げる$/,
    ],
    [
      map((t) => t.replace("[80, 200]", "[70, 200]")),
      /20 の倍数.* → いちばん近い倍数に直し、同じ行と列のノードもそろえる$/,
    ],
    [
      map((t) => t.replace("760, 400", "680, 400")),
      /20 未満.* → 枠の box を広げるか、中のものを動かして、20 以上空ける$/,
    ],
    [map((t) => t.replace("[880, 200]", "[980, 200]")), /図からはみ出しています → undefined$/],
  ];
  for (const [files, pattern] of cases) expectOne(fixes(files), pattern);
});

test("受け継いだ図の同じ問題は、1 度だけ出す", () => {
  expectOne(
    check({
      "demo/guide.yaml": OPTIONS,
      ...map((t) => t.replace("[80, 200]", "[70, 200]")),
      "demo/figures/map.small.yaml": "type: diagram\nextends: map\n",
    }),
    /map\.yaml:6: /,
  );
});

// ---- 動き
test("図の姿が同じまま 3 文続くと、3 文目の問題になる", () => {
  assert.deepEqual(check(scene(["focus: [a]"], [])), []);
  expectOne(check(scene(["focus: [a]"], [], [], [])), /item\.yaml:10: .*3 文続けて/);
  // 途中で動けば数え直す。前の文から続く動きも、動いていると数える
  assert.deepEqual(check(scene(["focus: [a]"], [], ["focus: [b]"], [])), []);
  assert.deepEqual(check(scene(["sequence: [{wait: 7}, {focus: [a]}]"], [], [])), []);
});

// owldex-test: guide.compare-options
test("どの案でも同じ「3 文続けて」は、案の名前を付けずに 1 度だけ出す", () => {
  const files = { "demo/guide.yaml": OPTIONS, ...scene(["focus: [a]"], [], []) };
  expectOne(check(files), /item\.yaml:10: .*3 文続けて話しています$/);
});

test("メモだけが替わって図が変わらないと、4 文目の問題になる", () => {
  const note = (n: number) => [`note: {title: 題 ${n}}`];
  assert.deepEqual(check(scene(["focus: [a]"], note(1), note(2))), []);
  expectOne(check(scene(["focus: [a]"], note(1), note(2), note(3))), /item\.yaml:15: .*4 文続けて/);
});

test("書いたのに図の姿が変わらない動きは問題になる", () => {
  expectOne(
    check(scene(["focus: [a]"], ["focus: [a]", "spotlight: [a]"])),
    /item\.yaml:11: .*focus.*変わりません/,
  );
  expectOne(check(scene(["focus: [a]", "clear: true"])), /item\.yaml:9: .*clear.*変わりません/);
  // 図に出ていないマークを光らせても、見えない
  expectOne(
    check({
      ...scene(["pulse: [late]"]),
      ...map((t) => t.replace("label: 知らせ}", "label: 知らせ, hidden: true}")),
      "demo/risks.yaml": "late:\n  title: 遅れ\n  text: 遅れる\n  at: map.c\n",
    }),
    /item\.yaml:8: .*pulse.*変わりません/,
  );
  assert.deepEqual(check(scene(["pulse: [premises]"])), []);
  // 案や未決事項のない解説では、画面にその部品が出ない
  for (const part of ["options", "open-items"]) {
    expectOne(check(scene([`pulse: ${part}`])), /item\.yaml:8: .*pulse.*変わりません/);
  }
});

test("線や表の行と同じ名前のノードを、取り違えずに、見えるかを決める", () => {
  // 線 b は隠したノードにつながるが、ノード b は見えている
  const lines = map((t) =>
    t.replace("label: 知らせ}", "label: 知らせ, hidden: true}").replace("id: b-c", "id: b"),
  );
  assert.deepEqual(check({ ...lines, ...scene(["spotlight: b"]) }), []);
  expectOne(check({ ...lines, ...scene(["highlight: b"]) }), /item\.yaml:8: .*highlight/);
  // 表の行 c は見えているが、ノード c は隠れている
  const table =
    "type: table\ntitle: 表\ncolumns:\n  - {id: x, label: 列}\n" +
    "rows:\n  - {id: c, label: 行, cells: [値]}\n";
  const hidden = map((t) => t.replace("label: 知らせ}", "label: 知らせ, hidden: true}"));
  const files = { ...hidden, "demo/figures/list.yaml": table };
  expectOne(
    check({ ...files, ...scene(["show: list", "spotlight: c"]) }),
    /item\.yaml:9: .*spotlight/,
  );
  assert.deepEqual(check({ ...files, ...scene(["show: list", "highlight: c"]) }), []);
});

test("終わる前に、同じ相手の動きか、消す動きが始まると問題になる", () => {
  // 1 文 1 秒なので、次の文は 1.32 秒後に始まる
  const cut = (...lines: string[][]) => check(scene(...lines), 1);
  expectOne(
    cut(["{focus: [a], seconds: 2}"], ["focus: [b]"]),
    /item\.yaml:8: .*focus.*2 秒.*1\.32 秒/,
  );
  expectOne(cut(["flow: [a-b, b-c]"], ["flow: b-c"]), /item\.yaml:8: .*flow/);
  assert.deepEqual(cut(["{flow: [a-b, b-c]}"], ["focus: [b]"]), []);
  expectOne(cut(["count: {at: a, to: 9}"], ["clear: true"]), /item\.yaml:8: .*count/);
  expectOne(cut(["{stop: [a], seconds: 2}"], ["start: site"]), /item\.yaml:8: .*stop/);
  expectOne(
    cut(["{finish: site, seconds: 2}"], ["stop: [a]"]),
    /item\.yaml:8: finish が途中で切れます.*stop/,
  );
  expectOne(cut(["{finish: [a], seconds: 2}"], ["clear: true"]), /item\.yaml:8: finish .*clear/);
  expectOne(cut(["{spotlight: [a], seconds: 2}"], ["show: map"]), /item\.yaml:8: .*spotlight/);
  assert.deepEqual(cut(["{stop: [a], seconds: 2}"], ["stop: [b]"]), []);
  // 同じ文の中でも同じ
  expectOne(cut(["focus: [a]", "sequence: [{wait: 0.1}, {focus: [b]}]"]), /item\.yaml:8: .*focus/);
});

test("図が替わると、途中の印も消えるので問題になる", () => {
  const other = { "demo/figures/other.yaml": MAP };
  expectOne(
    check({ ...other, ...scene(["flow: [a-b, b-c]"], ["show: other"]) }, 1),
    /item\.yaml:8: .*flow/,
  );
});

test("画面の部品の輪は、図が替わっても続く。図のマークの輪は、途中で切れる", () => {
  const files = (id: string) => ({
    "demo/figures/other.yaml": MAP,
    "demo/risks.yaml": "late:\n  title: 遅れ\n  text: 遅れる\n  at: [map.a]\n",
    ...scene([`pulse: ${id}`], ["show: other"]),
  });
  const parts = {
    "demo/guide.yaml": OPTIONS,
    "demo/open-items.yaml": "item:\n  title: 時期\n  when: later\n  decide-by: 公開の後\n",
  };
  for (const part of ["premises", "options", "open-items"]) {
    assert.deepEqual(check({ ...files(part), ...parts }, 1), [], part);
  }
  expectOne(check(files("late"), 1), /item\.yaml:8: pulse が途中で切れます/);
});

// owldex-test: guide.compare-options
test("見ている案にない名前の動きは問題にせず、どの案でも変わらない動きだけを問題にする", () => {
  const files = (...lines: string[][]) => ({
    "demo/guide.yaml": OPTIONS,
    "demo/figures/map.large.yaml":
      "type: diagram\nextends: map\nnodes:\n  - {id: d, at: [880, 320], label: 控え}\n",
    ...scene(...lines),
  });
  assert.deepEqual(check(files(["spotlight: [d]"])), []);
  assert.deepEqual(check(files(["option: small"])), []);
  // small では d がないので、3 文続けて変わらない
  expectOne(
    check(files(["highlight: a-b"], ["spotlight: [d]"], ["stop: [d]"])),
    /item\.yaml:12: .*3 文続けて.*まとめる/,
  );
});

// owldex-test: guide.compare-options
test("図の姿が変わらない問題に付く案の名前は、項目の案の名前になる", () => {
  const files = {
    "demo/figures/map.large.yaml":
      "type: diagram\nextends: map\nnodes:\n  - {id: d, at: [880, 320], label: 控え}\n",
    "demo/scripts/item.yaml":
      script(["highlight: a-b"], ["spotlight: [d]"], ["stop: [d]"]) +
      "options:\n  - {id: small, name: 今のまま}\n  - {id: large, name: 控えを足す}\n",
  };
  expectOne(check(files), /item\.yaml:12: .*3 文続けて.*（案：今のまま）$/);
  // 解説の案の名前とは混ざらない
  expectOne(check({ ...files, "demo/guide.yaml": OPTIONS }), /（案：今のまま）$/);
});

test("項目にだけ案があるとき、`pulse: options` は、姿の変わらない動きにならない", () => {
  const pulse = script(["pulse: options"]);
  const own = "options:\n  - {id: small, name: まとめる}\n  - {id: large, name: 分ける}\n";
  const files = (item: string, other: string) => ({
    "demo/guide.yaml": GUIDE.replace("[item]", "[item, other]"),
    "demo/scripts/item.yaml": item,
    "demo/scripts/other.yaml": other,
  });
  assert.deepEqual(check(files(pulse + own, script(["focus: a"]))), []);
  expectOne(
    check(files(script(["focus: a"]) + own, pulse)),
    /other\.yaml:8: .*pulse.*変わりません/,
  );
});

test("読めない所があっても、読めた所の問題も出し、使われていないとは言わない", () => {
  const { guide, readable, problems, local } = loadFiles({
    ...map((t) => t.replace("[80, 200]", "[70, 200]")),
    "demo/figures/broken.yaml": "type: diagram\nsize: [100]\nnodes: []\n",
    "demo/faq.yaml": "limit:\n  question: 問い\n  answer: 答え\n",
    "demo/scripts/item.yaml": small("scripts/item.yaml").replace("focus:", "fcus:"),
  });
  assert.equal(guide, null);
  assert.deepEqual(
    problems.map((p) => `${p.file}:${p.line}`),
    ["demo/figures/broken.yaml:2", "demo/scripts/item.yaml:8"],
  );
  const found = checkReadable(readable, () => 3).map(local);
  assert.deepEqual(
    found.map((p) => `${p.file}:${p.line}`),
    ["demo/figures/map.yaml:6"],
  );
});

// owldex-test: check.all-problems
test("受け継ぐ図が見つからない、輪になっている、図でないときも、止まらずにほかの問題まで出す", () => {
  const child = (base: string) => `type: diagram\nextends: ${base}\n`;
  const cases: [Record<string, string>, string[]][] = [
    [{ "demo/figures/child.yaml": child("mapp") }, ["demo/figures/child.yaml:2"]],
    [
      { "demo/figures/child.yaml": child("other"), "demo/figures/other.yaml": child("child") },
      ["demo/figures/child.yaml:2", "demo/figures/other.yaml:2"],
    ],
    [
      {
        "demo/figures/child.yaml": child("list"),
        "demo/figures/list.yaml":
          "type: table\ntitle: 表\ncolumns:\n  - {id: x, label: 列}\n" +
          "rows:\n  - {id: r, label: 行, cells: [値]}\n",
      },
      ["demo/figures/child.yaml:2"],
    ],
    [
      {
        "demo/figures/child.yaml":
          child("mapp") + "size: [600, 300]\nlines:\n" + "  - {id: x, from: a, to: b}\n",
      },
      ["demo/figures/child.yaml:2"],
    ],
  ];
  for (const [files, places] of cases) {
    const { readable, problems, local } = loadFiles({
      ...files,
      ...map((t) => t.replace("[80, 200]", "[70, 200]")),
      ...scene(["show: child"], ["show: map", "focus: [a]"]),
    });
    const found = problems.map((p) => `${p.file}:${p.line}`);
    assert.ok(
      places.some((place) => found.includes(place)),
      `${found}`,
    );
    const rest = checkReadable(readable, () => 3).map(local);
    assert.deepEqual(
      rest.map((p) => `${p.file}:${p.line}`),
      ["demo/figures/map.yaml:6"],
    );
  }
});

test("声のない文は、短く見込んでも長く見込んでも問題のないことを確かめる", () => {
  const long = (files: Record<string, string>) => {
    const { guide, local } = loadFiles(files);
    return checkGuide(
      guide!,
      () => 1.5,
      () => 3,
    )
      .map(local)
      .map((p) => `${p.line}: ${p.message}`);
  };
  // 短い声なら、動きが次の文まで続く。長い声なら、文の中で終わり、3 文続けて変わらない
  const still = scene(["flow: [a-b, b-c]"], [], []);
  assert.deepEqual(check(still, 1.5), []);
  expectOne(long(still), /3 文続けて/);
  // 長い声なら、次の文が始まる前後まで待った動きが切れる
  const cut = scene(["sequence: [{wait: 3}, {focus: [a]}]"], ["focus: [b]"]);
  assert.deepEqual(check(cut, 1.5), []);
  expectOne(long(cut), /focus が途中で切れます/);
  // どちらでも切れるときは、秒の数が違っても 1 件にする
  expectOne(long(scene(["{focus: [a], seconds: 5}"], ["focus: [b]"])), /focus が途中で切れます/);
});

// owldex-test: guide.compare-options
test("案の切り替えで図が替わると、続きのない動きは途中で切れる", () => {
  const files = (large: string, ...motions: string[]) => ({
    "demo/guide.yaml": OPTIONS,
    "demo/figures/base.yaml": MAP.slice(0, MAP.indexOf("lines:")),
    "demo/figures/map.large.yaml": `type: diagram\nextends: base\nlines:\n${large}`,
    ...scene(["option: small"], motions),
  });
  const both = "  - {id: a-b, from: a, to: b}\n  - {id: b-c, from: b, to: c}\n";
  const swap = "sequence: [{wait: 0.4}, {option: large}]";
  const one = both.split("\n")[0] + "\n";
  expectOne(check(files(one, "flow: [a-b, b-c]", swap)), /flow が途中で切れます.*option/);
  assert.deepEqual(check(files(both, "flow: [a-b, b-c]", swap)), []);
  expectOne(check(files(both, "focus: [a]", swap)), /focus が途中で切れます.*option/);
  assert.deepEqual(
    check(files(both, "pulse: premises", "focus: [a]", "sequence: [{wait: 1}, {option: large}]")),
    [],
  );
});

test("重ねた表を閉じながら案を替えても、書いた順によらず、途中で切れたことにならない", () => {
  const files = (...motions: string[]) => ({
    "demo/guide.yaml": OPTIONS,
    "demo/figures/map.large.yaml": "type: diagram\nextends: map\nsize: [1240, 600]\n",
    "demo/figures/diff.yaml":
      "type: table\ntitle: 違い\ncolumns:\n  - {id: x, label: 前}\n" +
      "rows:\n  - {id: r, label: 速さ, cells: [遅い]}\n",
    ...scene(["option: small", "show: diff"], motions),
  });
  assert.deepEqual(check(files("show: map", "option: large")), []);
  assert.deepEqual(check(files("option: large", "show: map")), []);
});

test("消すのと同時に案や図を替えても、書いた順によらず、途中で切れたことにならない", () => {
  const files = (...motions: string[]) => ({
    "demo/guide.yaml": OPTIONS,
    "demo/figures/map.large.yaml": "type: diagram\nextends: map\nsize: [1240, 600]\n",
    ...scene(["option: small", "highlight: a-b"], motions),
  });
  const next = {
    "demo/figures/next.yaml": "type: diagram\nextends: map\nsize: [1280, 600]\n",
  };
  for (const [change, more] of [
    ["option: large", {}],
    ["show: next", next],
  ] as const) {
    assert.deepEqual(check({ ...files("clear: true", change), ...more }), []);
    assert.deepEqual(check({ ...files(change, "clear: true"), ...more }), []);
  }
});

test("隠したままのノードと線への動きは、見えないので問題になる。後で出すならならない", () => {
  const hidden = map((t) => t.replace("label: 知らせ", "label: 知らせ, hidden: true"));
  const risk = { "demo/risks.yaml": "late:\n  title: 遅れ\n  text: 遅れる\n  at: [map.c]\n" };
  for (const motion of [
    "focus: [c]",
    "spotlight: [c]",
    "spawn: {at: c, count: 2}",
    "count: {at: c, to: 9}",
    "highlight: b-c",
    "flow: b-c",
    "pulse: late",
  ]) {
    const part = motion.split(":")[0];
    expectOne(
      check({ ...hidden, ...risk, ...scene([motion]) }),
      new RegExp(`:8: ${part} .*変わりません`),
    );
    const later = motion.startsWith("pulse") ? "start: c" : "sequence: [{wait: 1}, {start: c}]";
    assert.deepEqual(check({ ...hidden, ...risk, ...scene([motion, later]) }), [], part);
  }
});

test("隠したノードへの finish は、姿が変わらない動きとして見つける", () => {
  const hidden = map((t) => t.replace("label: 知らせ", "label: 知らせ, hidden: true"));
  expectOne(
    check({ ...hidden, ...scene(["finish: c"]) }),
    /item\.yaml:8: finish を書いていますが、図の姿が変わりません$/,
  );
});

test("名前を付けた動きは、どこで使っても変わらないときだけ問題にし、切れる所は場面を示す", () => {
  const named = { "demo/motions.yaml": "x:\n  - focus: [a]\n  - flow: a-b\n" };
  assert.deepEqual(check({ ...named, ...scene(["run: x"], ["run: x"]) }), []);
  expectOne(
    check({ ...named, ...scene(["focus: [a]"], ["run: x"]) }),
    /motions\.yaml:2: focus .*変わりません/,
  );
  const cut = check({ ...named, ...scene(["run: x"], ["run: x", "spotlight: [a]"]) }, 0.5);
  expectOne(cut, /motions\.yaml:3: flow が途中で切れます.*場面：one/);
});

test("声の長さによって、動きが指す名前の一部だけが見つからないときも、問題になる", () => {
  // 2 文目は、1 文が 3 秒なら図が替わる前に、6 秒なら替わった後に始まる
  const files = (focus: string) => ({
    "demo/figures/other.yaml": MAP.replaceAll("id: c,", "id: z,").replace("to: c", "to: z"),
    ...scene(["sequence: [{wait: 5}, {show: other}]"], [`focus: ${focus}`]),
  });
  const found = (focus: string, ...lengths: number[]) => {
    const { guide, problems, local } = loadFiles(files(focus));
    assert.deepEqual(problems, []);
    return checkGuide(guide!, ...lengths.map((length) => () => length))
      .map(local)
      .map((p) => `${p.file}:${p.line}: ${p.message}`);
  };
  assert.deepEqual(found("[a, c]", 3), []);
  // 声があって長さが決まっていれば、その長さで見つからない名前になる
  expectOne(found("[a, c]", 6), /item\.yaml:11: 今の図にノードが見つかりません：c$/);
  expectOne(
    found("[a, c]", 3, 6),
    /item\.yaml:11: 声の長さによっては、今の図にノードが見つかりません：c$/,
  );
  // 1 つも見つからないときも、「図の姿が変わりません」とは重ねて言わない
  expectOne(found("[c]", 3, 6), /item\.yaml:11: 声の長さによっては、.*：c$/);
});

test("読み込みで見つからない名前は、検査で重ねて問題にしない", () => {
  const { readable, problems, local } = loadFiles(scene(["focus: [q]"]));
  assert.deepEqual(
    problems.map(({ line }) => line),
    [8],
  );
  assert.deepEqual(checkReadable(readable, () => 3).map(local), []);
});

// ---- 映る範囲
const TABLE =
  "type: table\ntitle: 違い\ncolumns:\n  - {id: x, label: 前}\n" +
  "rows:\n  - {id: r, label: 速さ, cells: [遅い]}\n";

// owldex-test: check.in-view
test("名前が文に出るのに画面の外にあるノードを見つける", () => {
  // 1 文目は a と b に寄るので、c は映らない
  const asked = {
    "demo/scripts/item.yaml": small("scripts/item.yaml").replace("どう", "知らせはどう"),
  };
  expectOne(check(asked), /item\.yaml:6: 話している部品が画面の外にあります：知らせ$/);
  // アイコンのないノードの名前は、手順や状態の言葉で、部品を指すとは限らない
  assert.deepEqual(check({ ...asked, ...map((t) => t.replace("icon: mail, ", "")) }), []);
  // まだ出していないノードは数えない
  const hidden = map((t) => t.replace("label: 知らせ", "label: 知らせ, hidden: true"));
  assert.deepEqual(check({ ...asked, ...hidden }), []);
});

// owldex-test: check.in-view
test("ほかのノードの長い名前の一部としてだけ文に出る名前は、画面の外にあっても問題にしない", () => {
  const said = (text: string) =>
    check({
      ...map((t) => t.replace("知らせ", "受付票")),
      "demo/scripts/item.yaml": script(["focus: [c]"]).replace("入口から出口", text),
    });
  assert.deepEqual(said("受付票が先"), []);
  expectOne(said("受付票を受付"), /画面の外にあります：受付$/);
});

test("照らしたノードの一部でも画面の外にあれば、名前が文に出なくても見つける", () => {
  expectOne(
    check(scene(["focus: [a]", "spotlight: [b]"])),
    /item\.yaml:6: 話している部品が画面の外にあります：処理$/,
  );
  assert.deepEqual(check(scene(["focus: [a, b]", "spotlight: [b]"])), []);
});

test("画面の左、上、下に外れたノードも見つける", () => {
  const seen = (near: string, lit: string, files = {}) =>
    check({ ...files, ...scene([`focus: [${near}]`, `spotlight: [${lit}]`]) });
  expectOne(seen("c", "b"), /画面の外にあります：処理$/);
  const below = map((t) => t.replace("[880, 200]", "[480, 480]"));
  expectOne(seen("b", "c", below), /画面の外にあります：知らせ$/);
  expectOne(seen("c", "b", below), /画面の外にあります：処理$/);
});

test("メモの場所の分だけ、図は小さくなる。表を重ねると、メモを 2 段まで積む", () => {
  const tall = (height: number, ...motions: string[]) =>
    check({
      "demo/figures/list.yaml": TABLE,
      "demo/figures/map.yaml":
        `type: diagram\nsize: [400, ${height}]\nnodes:\n  - {id: a, at: [80, 80], label: 上}\n` +
        `  - {id: b, at: [80, ${height - 160}], label: 下}\nlines:\n  - {id: a-b, from: a, to: b}\n`,
      ...scene(["spotlight: [a]"], ["spotlight: [b]", ...motions], ["show: list"]),
    });
  const memo = "note: {title: メモ}";
  assert.deepEqual(tall(800), []);
  expectOne(tall(800, memo), /item\.yaml:9: .*（およそ 9\.2px）：下$/);
  expectOne(tall(680, memo, "show: list"), /item\.yaml:9: .*（およそ 8\.7px）：下$/);
});

test("照らしたノードの名前が 10px より小さければ、始めの文のほかで見つける", () => {
  const wide = (width: number) =>
    check({
      ...map((t) => t.replace("[1200, 600]", `[${width}, 600]`)),
      ...scene(["spotlight: [a]"], ["spotlight: [b]"]),
    });
  // 映せる幅は 936 なので、ちょうど 0.5 倍で、名前は 10px
  assert.deepEqual(wide(1872), []);
  expectOne(wide(1880), /item\.yaml:9: 話している部品の名前が小さすぎます（およそ 9\.9px）：処理$/);
});

test("寄る途中で話し終えて、声の長さで文字の大きさが違っても、小さすぎる文字は 1 度だけ出す", () => {
  const { guide } = loadFiles({
    ...map((t) => t.replace("[1200, 600]", "[4000, 600]")),
    ...scene(["focus: [a]"], ["{focus: [], seconds: 9}", "spotlight: [a]"]),
  });
  const found = checkGuide(guide!, ...[3, 4, 6].map((seconds) => () => seconds));
  expectOne(
    found.map(({ message }) => message),
    /小さすぎます/,
  );
});

test("比較表を重ねて画面の外に出たノードを見つける", () => {
  const near = map((t) =>
    t.replace("size:", "node-width: 160\nsize:").replace("[480, 200]", "[280, 200]"),
  );
  const motions = ["focus: [a]", "spotlight: [b]"];
  assert.deepEqual(check({ ...near, ...scene(motions) }), []);
  expectOne(
    check({ ...near, "demo/figures/list.yaml": TABLE, ...scene(["show: list", ...motions]) }),
    /item\.yaml:6: 話している部品が画面の外にあります：処理$/,
  );
});

// owldex-test: guide.compare-options
test("一部の案だけで画面の外にあるときは、案の名前を付ける", () => {
  const files = {
    "demo/guide.yaml": OPTIONS,
    ...scene(["focus: [a, b]", "spotlight: [c]"]),
  };
  expectOne(check(files), /画面の外にあります：知らせ$/);
  const below =
    "type: diagram\nextends: map\nnodes:\n  - {id: c, at: [80, 320], icon: mail, label: 知らせ}\n" +
    "lines:\n  - {id: b-c, from: b, to: c, via: [[600, 360]]}\n";
  expectOne(
    check({ ...files, "demo/figures/map.small.yaml": below }),
    /画面の外にあります：知らせ（案：分ける）$/,
  );
});

// ---- 表とグラフ
// owldex-test: check.boards
test("画面に入りきらない表とグラフは問題になる", () => {
  const table = (rows: number, cell = "値") =>
    "type: table\ntitle: 表\ncolumns:\n  - {id: x, label: 列}\nrows:\n" +
    Array.from({ length: rows }, (_, i) => `  - {id: r-${i}, label: 行, cells: [${cell}]}\n`).join(
      "",
    );
  const over = (text: string) =>
    check({ "demo/figures/list.yaml": text, ...scene(["show: list"]) });
  const alone = (text: string, ...more: string[]) =>
    check({
      "demo/figures/list.yaml": text,
      "demo/figures/map.yaml": MAP,
      "demo/scripts/item.yaml":
        script(["focus: [a]"]) +
        script(["highlight: r-0", ...more])
          .slice(script().indexOf("  - id"))
          .replace("id: one", "id: two")
          .replace("figure: map", "figure: list"),
    });
  assert.deepEqual(over(table(6)), []);
  expectOne(over(table(12)), /list\.yaml:1: .*入りきりません/);
  // 折り返す行は高くなる
  expectOne(over(table(6, "あ".repeat(40))), /list\.yaml:1: .*入りきりません/);
  // 列が多すぎて、1 文字も入る幅がなくなっても見落とさない
  const wide = (columns: number) => {
    const repeat = (text: (i: number) => string) =>
      Array.from({ length: columns }, (_, i) => text(i));
    return `type: table\ntitle: 表\ncolumns:\n${repeat((i) => `  - {id: c-${i}, label: 列}\n`).join(
      "",
    )}rows:\n  - {id: r-0, label: 行, cells: [${repeat(() => "値").join(", ")}]}\n`;
  };
  assert.deepEqual(over(wide(3)), []);
  expectOne(over(wide(14)), /list\.yaml:1: .*入りきりません/);
  assert.deepEqual(alone(table(6)), []);
  expectOne(alone(table(12)), /list\.yaml:1: .*入りきりません/);
  // メモを出す場面では、その分だけ低くなる
  expectOne(alone(table(6), "note: {title: 題}"), /list\.yaml:1: .*入りきりません/);

  const chart = (form: string, count: number, label = "月") =>
    `type: chart\ntitle: 数\nform: ${form}\nunit: 件\nitems:\n` +
    Array.from(
      { length: count },
      (_, i) => `  - {id: i-${i}, label: ${i + 1} ${label}, values: [${i}]}\n`,
    ).join("");
  assert.deepEqual(over(chart("bar", 5)), []);
  expectOne(over(chart("bar", 9)), /list\.yaml:1: .*入りきりません/);
  assert.deepEqual(over(chart("line", 6)), []);
  expectOne(over(chart("line", 12)), /list\.yaml:1: .*横の名前.*重なります/);
});

test("表の大きさは、声が長いときの重なり方でも確かめる", () => {
  const table = (rows: number) =>
    "type: table\ntitle: 表\ncolumns:\n  - {id: x, label: 列}\nrows:\n" +
    Array.from(
      { length: rows },
      (_, i) => `  - {id: r-${i}, label: 行, cells: [${"あ".repeat(24)}]}\n`,
    ).join("");
  // 1 文が 1 秒なら、図に替わる前に表どうしで替わるので、単独で出る。3 秒なら、図の右に重なる
  const { guide, problems } = loadFiles({
    "demo/figures/list.yaml": table(5),
    "demo/figures/first.yaml": table(1),
    "demo/scripts/item.yaml": script(
      ["highlight: r-0", "sequence: [{wait: 2}, {show: map}]"],
      ["show: list"],
    ).replace("figure: map", "figure: first"),
  });
  assert.deepEqual(problems, []);
  const wide = (...lengths: number[]) =>
    checkGuide(guide!, ...lengths.map((length) => () => length)).filter(({ message }) =>
      message.includes("入りきりません"),
    ).length;
  assert.deepEqual([wide(1), wide(3), wide(1, 3)], [0, 1, 1]);
});

// owldex-test: check.fast
test("場面 100、文 600 の解説を 10 秒以内に検査する", () => {
  const lines = [
    ["focus: [a, b]", "spotlight: [a]", "flow: a-b"],
    ["spotlight: [b]", "note: {title: 題}"],
    ["focus: [b, c]", "stop: [b]", "stamp: 拒否"],
    ["clear: true", "spawn: {at: c, count: 3}"],
    ["spotlight: [a]", "sequence: [{focus: [a]}, {wait: 0.2}, {start: [a]}]"],
    ["count: {at: b, to: 90, unit: 秒}", "highlight: a-b"],
  ];
  const [head, body] = script(...lines).split("scenes:\n");
  const scenes = Array.from({ length: 100 }, (_, i) => body.replace("id: one", `id: s-${i}`));
  const files = {
    "demo/guide.yaml": OPTIONS,
    "demo/scripts/item.yaml": `${head}scenes:\n${scenes.join("")}`,
  };
  const { guide } = loadFiles(files);
  // 並べて流すほかのテストを待つ時間を含めないよう、使った CPU の時間で測る
  const start = process.cpuUsage();
  // 声がまだないときは、いくつもの長さを試すので、いちばん時間がかかる
  assert.deepEqual(checkGuide(guide!, ...PACES.map((pace) => () => 3 * pace)), []);
  const { user, system } = process.cpuUsage(start);
  const seconds = (user + system) / 1e6;
  console.log(`検査に ${seconds.toFixed(2)} 秒`);
  assert.ok(seconds < 10, `${seconds} 秒`);
});
