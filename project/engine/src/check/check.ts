// owldex-impl: check.data
// owldex-impl: check.text
// owldex-impl: check.fast
import { problemAt } from "../model/parse.ts";
import type { Guide, Line, Motion, Problem } from "../model/types.ts";
import { inside, listedItems, shownFigures } from "../timeline/events.ts";
import { textWidth } from "../timeline/geometry.ts";
import { spokenText } from "../voice/clips.ts";
import { boardProblems } from "./board.ts";
import { mismatch } from "./evidence.ts";
import { figureProblems } from "./figure.ts";
import { keyOf, motionProblems } from "./motion.ts";
import { lateNames } from "./names.ts";
import { viewProblems } from "./view.ts";

// 幅 1280 の画面での大きさ。文字の数は全角で数える
/** 字幕の 1 行は 35 文字。文節で折り返す分の余裕を引く */
const SUBTITLE_WIDTH = 35 * 2 - 6;
const NOTE_TITLE_WIDTH = 13;
const NOTE_TEXT_WIDTH = 15;
const STAMP_WIDTH = 9;

type Seconds = (line: Line) => number;

/** lengths は、文の長さ。声がなく、長さが決まっていなければ、ありうる長さを短い順に渡す */
export const checkGuide = (guide: Guide, ...lengths: Seconds[]): Problem[] => [
  ...unused(guide),
  ...checkReadable(guide, ...lengths),
];

/** 読めない所があって、使われているかを決められない解説の検査 */
export function checkReadable(guide: Guide, ...lengths: Seconds[]): Problem[] {
  const scenes = Object.values(guide.items).flatMap(({ scenes }) => scenes);
  const lines = scenes.flatMap(({ lines }) => lines);
  const motions = [
    ...lines.flatMap(({ motion }) => motion),
    ...Object.values(guide.motions).flat(),
  ];
  const problems = [
    ...Object.entries(guide.evidence).flatMap(([name, proof]) => {
      const reason = mismatch(proof, guide.kind);
      return reason ? [problemAt(proof, `${reason}：${name}`)] : [];
    }),
    ...lines.flatMap((line) => lineProblems(guide, line)),
    ...inside(motions).flatMap(noteProblems),
    ...Object.values(guide.figures).flatMap((f) => (f.type === "diagram" ? figureProblems(f) : [])),
    ...lengths.flatMap((seconds) => boardProblems(guide, scenes, seconds)),
    ...lateNames(guide, scenes, lengths),
    ...lengths.flatMap((seconds) => motionProblems(guide, scenes, seconds)),
    ...lengths.flatMap((seconds) => viewProblems(guide, scenes, seconds)),
  ];
  // 受け継いだ図、案、文の長さを替えても同じ問題は、1 度だけ出す
  const known = new Map<string, Problem>();
  for (const problem of problems) {
    const key = keyOf(problem);
    if (!known.has(key)) known.set(key, problem);
  }
  return [...known.values()];
}

function lineProblems(guide: Guide, line: Line): Problem[] {
  return [
    ...(!/[\p{L}\p{N}]/u.test(spokenText(guide, line))
      ? [problemAt(line, `声にできない文です。記号や絵文字だけでは話せません：${line.text}`)]
      : []),
    ...(textWidth(line.text) > SUBTITLE_WIDTH
      ? [problemAt(line, "字幕が 3 行以上になります。2 つの文に分けてください")]
      : []),
  ];
}

function noteProblems(motion: Motion): Problem[] {
  const tooLong = (what: string, text: string, width: number) =>
    textWidth(text) > width
      ? [problemAt(motion, `${what}が幅に収まりません（およそ全角 ${width} 文字まで）：${text}`)]
      : [];
  if ("stamp" in motion) return tooLong("スタンプ", motion.stamp, STAMP_WIDTH);
  if (!("note" in motion)) return [];
  const { title, text = "" } = motion.note;
  return [
    ...tooLong("メモの題", title, NOTE_TITLE_WIDTH),
    ...tooLong("メモの行", text, NOTE_TEXT_WIDTH),
  ];
}

function unused(guide: Guide): Problem[] {
  const scenes = Object.values(guide.items).flatMap(({ scenes }) => scenes);
  const lines = scenes.flatMap(({ lines }) => lines);
  const runs = new Set<string>();
  const used: Motion[] = [];
  const follow = (motions: Motion[]) => {
    for (const motion of inside(motions)) {
      used.push(motion);
      if ("run" in motion && !runs.has(motion.run)) {
        runs.add(motion.run);
        follow(guide.motions[motion.run]);
      }
    }
  };
  follow(lines.flatMap(({ motion }) => motion));

  const evidence = [
    ...scenes,
    ...Object.values(guide.reasons),
    ...Object.values(guide.risks),
    ...Object.values(guide.faq),
  ].flatMap((item) => item.evidence ?? []);
  const names = [
    ...scenes.map(({ figure }) => figure),
    ...used.flatMap((motion) => ("show" in motion ? [motion.show] : [])),
  ];
  const shown = shownFigures(guide, names);
  const listed = listedItems(guide);
  const inherited = Object.values(guide.figures).flatMap((figure) =>
    figure.type === "diagram" && figure.extends ? [figure.extends] : [],
  );
  const unopened = (what: string, items: Record<string, { at: string[] }>) =>
    Object.entries(items).flatMap(([name, item]) =>
      item.at.some((at) => names.includes(at.split(".")[0]))
        ? []
        : [
            problemAt(
              item,
              `マークを付ける図（at）がどの場面にも出ないので、ページのどこからも開けない${what}です：${name}`,
            ),
          ],
    );
  const report = (what: string, items: Record<string, object>, isUsed: (name: string) => boolean) =>
    Object.entries(items).flatMap(([name, item]) =>
      isUsed(name) ? [] : [problemAt(item, `どこからも使われていない${what}です：${name}`)],
    );
  return [
    ...report("台本", guide.items, (name) => listed.includes(name)),
    ...report("根拠", guide.evidence, (name) => evidence.includes(name)),
    ...report("図", guide.figures, (name) => shown.has(name) || inherited.includes(name)),
    ...unopened("理由", guide.reasons),
    ...unopened("リスク", guide.risks),
    ...report("質問", guide.faq, (name) => lines.some(({ faq }) => faq === name)),
    ...report("名前を付けた動き", guide.motions, (name) => runs.has(name)),
  ];
}
