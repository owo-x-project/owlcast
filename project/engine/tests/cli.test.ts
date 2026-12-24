import assert from "node:assert/strict";
import { test } from "vitest";
import { checkGuide } from "../src/check/check.ts";
import { lengthText, list, mistake, parse } from "../src/cli.ts";
import { loadFiles, orderRenewal, orderSystem, small } from "./guides.ts";

// owldex-test: check.length
test("本編と深掘りの長さを出し、見込みが 2 つあれば幅で出す", () => {
  // 3 文と、文の間 0.32 秒が 2 つ
  assert.equal(
    lengthText(orderSystem(), [() => 6]),
    "本編：0 分 19 秒（receive-order 0 分 19 秒）",
  );
  assert.equal(
    lengthText(orderSystem(), [() => 6, () => 30]),
    "本編：0 分 19 秒〜1 分 31 秒の見込み（receive-order 0 分 19 秒〜1 分 31 秒）",
  );
  assert.match(lengthText(orderRenewal(), [() => 5]), /^本編：.+\n深掘り：/);
});

// owldex-test: check.all-problems
test("問題は、ファイルと行の順にすべて並べる", () => {
  const at = (file: string, line: number) => ({ file, line, message: "x" });
  assert.equal(
    list([at("b.yaml", 1), at("a.yaml", 10), at("a.yaml", 9)]),
    "a.yaml:9: x\na.yaml:10: x\nb.yaml:1: x",
  );
});

// owldex-test: check.how-to-fix
test("同じ種類の問題が 2 つあっても、直し方は 1 度だけ出す", () => {
  const { guide } = loadFiles({
    "demo/figures/map.yaml": small("figures/map.yaml")
      .replace("[80, 200]", "[90, 200]")
      .replace("[880, 200]", "[890, 200]")
      .replace("label: 処理", "label: 処理の係の窓口です"),
  });
  const rows = list(checkGuide(guide!, () => 3)).split("\n");
  assert.equal(rows.length, 5);
  assert.ok(rows.slice(0, 3).every((row) => /map\.yaml:\d+: /.test(row)));
  assert.deepEqual(rows.slice(3), [
    "直し方：いちばん近い倍数に直し、同じ行と列のノードもそろえる",
    "直し方：名前を短くして残りを台本で話すか、node-width を広げる",
  ]);
});

test("使い方が違えば、何が違うかを日本語で伝える", () => {
  const wrong: [string[], RegExp][] = [
    [[], /コマンドを書いて/],
    [["y"], /知らないコマンドです：y/],
    [["check"], /解説の名前を書いて/],
    [["voice"], /解説の名前を書いて/],
    [["check", "a", "b"], /1 つだけ.*：b/],
    [["check", "a", "-o", "b"], /check に -o は/],
    [["export", "order-system"], /-o で/],
    [["shot", "x"], /-o で/],
    [["export", "a", "-o"], /-o で/],
    [["export", "a", "-o", ""], /-o で/],
    [["export", "a", "-o", "--no"], /-o で/],
    [["voice", "x", "--no"], /知らないオプションです：--no/],
    [["setup", "--accept-voicevox-terms=1"], /--accept-voicevox-terms に値は/],
    [["voice", "x", "--accept-voicevox-terms"], /voice に --accept-voicevox-terms は/],
    [["setup", "x"], /setup に解説の名前は/],
    [["setup", "-o", "x"], /setup に -o は/],
  ];
  for (const [args, pattern] of wrong) {
    assert.match(mistake(parse(args)) ?? "", pattern, args.join(" "));
  }
  for (const args of [
    ["check", "a"],
    ["setup"],
    ["setup", "--accept-voicevox-terms"],
    ["export", "a", "b", "-o", "c"],
    ["shot", "a", "-o", "b"],
  ]) {
    assert.equal(mistake(parse(args)), undefined, args.join(" "));
  }
});
