// owldex-impl: check.screenshots
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { exportHtml, marksOf } from "../export/html.ts";
import type { Guide, Line, Scene } from "../model/types.ts";
import { choicesOf, listedItems, optionsOf } from "../timeline/events.ts";
import { type CompiledScene, compileScene, hasNotes, stateAt } from "../timeline/timeline.ts";
import { spokenLines } from "../voice/clips.ts";
import type { Browser } from "./browser.ts";
import { CELLS, sheetHtml } from "./sheet.ts";

/** 場面 1 つを、案 1 つで見たときの画像。name はファイルの名前の始め */
type Shot = {
  name: string;
  /** 「<項目>/<場面>」 */
  scene: string;
  index: number;
  option: string | null;
  /** 案ごとに作るときの、案の名前 */
  optionName?: string;
  times: number[];
  /** 見た目を決めるものすべてから求める。同じなら、同じ画像になる */
  hash: string;
};
/** 画像の置き場に残す、前に作ったときの記録。名前から、hash と画像の数。一覧の hash は使わない */
type Made = Record<string, { hash: string; count: number }>;

const fileOf = (dir: string, name: string, number: number) => `${dir}/${name}.${number + 1}.png`;

/**
 * 姿の変わった場面を画像にして、一覧に並べる。scenes（「<項目>/<場面>」）を渡すと、その場面を必ず作る。
 * 返すのは、一覧に載せた文ごとの画像と、一覧のファイル。
 * 作るものがなければ、ブラウザーを開かない。
 */
export async function makeShots(
  guide: Guide,
  guideName: string,
  seconds: (line: Line) => number,
  dir: string,
  scenes: string[],
  open: (html: string) => Promise<Browser>,
): Promise<{ files: string[]; sheets: string[] }> {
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
  const sheet = `${guideName}.sheet`;
  const names = [sheet, ...all.map(({ name }) => name)];
  // 同じフォルダに、別の解説の画像があってもよい
  const gone = Object.keys(made).filter(
    (name) => name.startsWith(`${guideName}.`) && !names.includes(name),
  );
  const complete = (name: string, count: number) =>
    Array.from({ length: count }, (_, i) => fileOf(dir, name, i)).every((file) => existsSync(file));
  const wanted = all.filter(({ name, scene, hash, times }) =>
    scenes.length
      ? scenes.includes(scene)
      : made[name]?.hash !== hash || !complete(name, times.length),
  );
  // 前の回が途中で止まっていれば、そのとき作った画像は、まだどの一覧にも載っていない
  const listed = made[sheet] && complete(sheet, made[sheet].count);
  const shown = scenes.length || listed ? wanted : all;
  gone.forEach(forget);
  if (gone.length) save();
  if (!shown.length) return { files: [], sheets: [] };

  const browser = await open(exportHtml([guide], new Map(), (_, line) => seconds(line)));
  const cells = shown.flatMap(({ name, scene, optionName, times }) =>
    times.map((_, i) => ({
      label: `${scene} ${i + 1}${optionName ? ` ${optionName}` : ""}`,
      file: fileOf(dir, name, i),
    })),
  );
  try {
    mkdirSync(dir, { recursive: true });
    delete made[sheet];
    save();
    // 記録を消してやり直したときも、前の一覧を残さない
    for (const file of readdirSync(dir)) {
      if (file.startsWith(`${sheet}.`) && /^\d+\.png$/.test(file.slice(sheet.length + 1))) {
        rmSync(`${dir}/${file}`);
      }
    }
    for (const { name, index, option, times, hash } of wanted) {
      forget(name);
      for (const [i, time] of times.entries()) {
        writeFileSync(fileOf(dir, name, i), await browser.capture(index, time, option));
      }
      made[name] = { hash, count: times.length };
      // 途中で止まっても、作った分は次に作り直さない
      save();
    }
    const sheets: string[] = [];
    for (let i = 0; i < cells.length; i += CELLS) {
      const page = cells
        .slice(i, i + CELLS)
        .map(({ label, file }) => ({ label, image: readFileSync(file) }));
      const file = fileOf(dir, sheet, sheets.length);
      writeFileSync(file, await browser.sheet(sheetHtml(page)));
      sheets.push(file);
    }
    // 前の回が途中で止まっていれば、場面を選ばない回ですべての文を載せるまで、一覧がないままにする
    if (listed || !scenes.length) {
      made[sheet] = { hash: "", count: sheets.length };
      save();
    }
    return { files: cells.map(({ file }) => file), sheets };
  } finally {
    await browser.close();
  }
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
    [exportHtml([], new Map()), guide.images, marksOf(guide)],
    Object.keys(guide["open-items"]).length,
    [...new Set(spokenLines(guide).map(({ speaker }) => speaker))].sort(),
  ]);
  return scenes.flatMap(({ item, scene }, index) => {
    const choices = choicesOf(guide, guide.items[item]);
    const versions = optionsOf(guide, guide.items[item]).map((option) => {
      const compiled = compileScene(guide, scene, option, seconds);
      const times = compiled.lines.map(({ start, seconds }) => start + seconds);
      const { look, options } = lookOf(guide, compiled, scene, times);
      const hash = createHash("sha256")
        .update(everywhere + JSON.stringify(choices) + look + options)
        .digest("hex");
      return { option, times, look, hash };
    });
    // どの案でも、選ばれている案の印のほかが同じ姿なら、1 度だけ作る
    const same = versions.every(({ look }) => look === versions[0].look);
    return versions.slice(0, same ? 1 : undefined).map(({ look: _, ...version }) => ({
      ...version,
      optionName: same ? undefined : choices.find(({ id }) => id === version.option)?.name,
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
    // 図の中で、案の名前で見た目が変わるのは、その案の列のある表だけ
    const own = figures.some(
      (f) => f.type === "table" && f.columns.some((c) => c.option === option),
    );
    return { state, figures, option: own && option };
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
