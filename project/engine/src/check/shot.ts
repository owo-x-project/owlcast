// owldex-impl: check.screenshots
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { exportHtml, marksOf } from "../export/html.ts";
import type { Guide, Line, Scene } from "../model/types.ts";
import { listedItems, optionsOf } from "../timeline/events.ts";
import { type CompiledScene, compileScene, hasNotes, stateAt } from "../timeline/timeline.ts";
import { spokenLines } from "../voice/clips.ts";
import type { Browser } from "./browser.ts";

/** 場面 1 つを、案 1 つで見たときの画像。name はファイルの名前の始め */
type Shot = {
  name: string;
  /** 「<項目>/<場面>」 */
  scene: string;
  index: number;
  option: string | null;
  times: number[];
  /** 見た目を決めるものすべてから求める。同じなら、同じ画像になる */
  hash: string;
};
/** 画像の置き場に残す、前に作ったときの記録。名前から、hash と画像の数 */
type Made = Record<string, { hash: string; count: number }>;

const fileOf = (dir: string, name: string, number: number) => `${dir}/${name}.${number + 1}.png`;

/**
 * 姿の変わった場面を画像にし、作ったファイルを返す。scenes（「<項目>/<場面>」）を渡すと、その場面を必ず作る。
 * 作るものがなければ、ブラウザーを開かない。
 */
export async function makeShots(
  guide: Guide,
  guideName: string,
  seconds: (line: Line) => number,
  dir: string,
  scenes: string[],
  open: (html: string) => Promise<Browser>,
): Promise<string[]> {
  const all = plan(guide, guideName, seconds);
  const known = [...new Set(all.map(({ scene }) => scene))];
  const missing = scenes.filter((scene) => !known.includes(scene));
  if (missing.length) {
    throw new Error(
      `場面が見つかりません：${missing.join("、")}\nある場面：\n  ${known.join("\n  ")}`,
    );
  }

  const record = `${dir}/shots.json`;
  const made = readRecord(record);
  const save = () => writeFileSync(record, JSON.stringify(made, null, 2));
  const forget = (name: string) => {
    for (let i = 0; i < made[name]?.count; i++) {
      const file = fileOf(dir, name, i);
      rmSync(file, { force: true });
    }
    delete made[name];
  };
  const names = all.map(({ name }) => name);
  // 同じフォルダに、別の解説の画像があってもよい
  const gone = Object.keys(made).filter(
    (name) => name.startsWith(`${guideName}.`) && !names.includes(name),
  );
  const wanted = all.filter(({ name, scene, hash, times }) =>
    scenes.length
      ? scenes.includes(scene)
      : made[name]?.hash !== hash || !times.every((_, i) => existsSync(fileOf(dir, name, i))),
  );
  gone.forEach(forget);
  if (gone.length) save();
  if (!wanted.length) return [];

  const browser = await open(exportHtml([guide], new Map(), (_, line) => seconds(line)));
  const files: string[] = [];
  try {
    mkdirSync(dir, { recursive: true });
    for (const { name, index, option, times, hash } of wanted) {
      forget(name);
      for (const [i, time] of times.entries()) {
        const file = fileOf(dir, name, i);
        writeFileSync(file, await browser.capture(index, time, option));
        files.push(file);
      }
      made[name] = { hash, count: times.length };
      // 途中で止まっても、作った分は次に作り直さない
      save();
    }
  } finally {
    await browser.close();
  }
  return files;
}

function readRecord(file: string): Made {
  if (!existsSync(file)) return {};
  try {
    const made = JSON.parse(readFileSync(file, "utf8"));
    if (typeof made === "object" && made && !Array.isArray(made)) return made;
  } catch {
    /* 下で伝える */
  }
  // 空として続けると、どの画像を消してよいかが分からなくなる
  throw new Error(
    `前に画像を作ったときの記録を読めません。消してからやり直すと、すべて作り直します：${file}`,
  );
}

function plan(guide: Guide, guideName: string, seconds: (line: Line) => number): Shot[] {
  const scenes = listedItems(guide).flatMap((item) =>
    guide.items[item].scenes.map((scene) => ({ item, scene })),
  );
  // どの場面の画像にも出るもの。解説のないページは、ひな型、スクリプト、スタイルだけになる。
  // クレジットは、使う声で決まる
  const everywhere = JSON.stringify([
    [exportHtml([], new Map()), guide.images, marksOf(guide), guide.options],
    Object.keys(guide["open-items"]).length,
    [...new Set(spokenLines(guide).map(({ speaker }) => speaker))].sort(),
  ]);
  return scenes.flatMap(({ item, scene }, index) => {
    const versions = optionsOf(guide).map((option) => {
      const compiled = compileScene(guide, scene, option, seconds);
      const times = compiled.lines.map(({ start, seconds }) => start + seconds);
      const { look, options } = lookOf(guide, compiled, scene, times);
      const hash = createHash("sha256")
        .update(everywhere + look + options)
        .digest("hex");
      return { option, times, look, hash };
    });
    // どの案でも、選ばれている案の印のほかが同じ姿なら、1 度だけ作る
    const same = versions.every(({ look }) => look === versions[0].look);
    return versions.slice(0, same ? 1 : undefined).map(({ look: _, ...version }) => ({
      ...version,
      index,
      scene: `${item}/${scene.id}`,
      name: [guideName, item, scene.id, ...(same ? [] : [version.option])].join("."),
    }));
  });
}

/** 場面の見た目を決めるもの。options は、上の段で選ばれて見える案 */
function lookOf(
  guide: Guide,
  compiled: CompiledScene,
  { lines, evidence }: Scene,
  times: number[],
): { look: string; options: string } {
  const states = times.map((time) => stateAt(compiled, time));
  const looks = states.map(({ option, ...state }) => {
    const figures = [state.figure, ...(state.board ? [state.board.figure] : [])].map(
      (key) => guide.figures[key],
    );
    // 図の中で、案の名前で見た目が変わるのは、案の列のある表だけ
    const columns = figures.some((f) => f.type === "table" && f.columns.some((c) => c.option));
    return { state, figures, option: columns && option };
  });
  const texts = lines.map(({ speaker, text, terms, faq, basis }) => [
    speaker,
    text,
    terms,
    basis,
    !!faq,
    !!evidence?.length,
  ]);
  return {
    look: JSON.stringify([hasNotes(compiled), texts, looks]),
    options: JSON.stringify(states.map(({ option }) => option)),
  };
}
