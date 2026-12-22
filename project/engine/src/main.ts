import { parseArgs } from "node:util";
import { checkGuide, checkReadable } from "./check/check.ts";
import { estimateSeconds, PACES } from "./check/estimate.ts";
import { findBrowser, openBrowser } from "./check/browser.ts";
import { makeShots } from "./check/shot.ts";
import { exportHtml } from "./export/html.ts";
import { loadGuide } from "./model/load.ts";
import { listedItems, optionsOf } from "./timeline/events.ts";
import { compileScene, SCENE_GAP } from "./timeline/timeline.ts";
import type { Guide, Line, Problem } from "./model/types.ts";
import { lineKey, makeClips, readClips } from "./voice/clips.ts";
import { cacheDir, fetchVoicevox } from "./voice/fetch.ts";
import { openSynthesizer } from "./voice/synthesizer.ts";
import { webmSeconds } from "./voice/webm.ts";

const GUIDES = "docs/guides";

const USAGE = `使い方（解説は、${GUIDES}/ の下のフォルダの名前）
  owlcast check <解説>                             問題を探し、長さを出す。声がなくてもよい
  owlcast shot <解説> -o <フォルダ> [<項目>/<場面> …]
      場面の見た目を画像にする。場面を書かなければ、前に作ったときから変わった場面だけを作る
  owlcast voice <解説> [--accept-voicevox-terms]   声を作る
  owlcast export <解説> [<解説> …] -o <ファイル>   1 つの HTML にする。並べた解説は 1 つにまとめる`;

/** 使う人に伝えて止まる。スタックトレースは出さない */
class Stop extends Error {
  constructor(message: string, readonly code = 1) {
    super(message);
  }
}

const list = (problems: Problem[]) =>
  problems.toSorted((a, b) => a.file < b.file ? -1 : a.file > b.file ? 1 : a.line - b.line)
    .map((p) => `${p.file}:${p.line}: ${p.message}`).join("\n");

function load(name: string): Guide {
  const { guide, problems } = loadGuide(GUIDES, name);
  if (guide) return guide;
  throw new Stop(list(problems));
}

/** 声があればその長さ、なければ見込みの pace 倍 */
const secondsOf = (
  guide: Guide,
  clips: ReturnType<typeof readClips>["clips"],
  pace = 1,
) =>
(line: Line) => {
  const clip = clips.get(lineKey(guide, line));
  return clip ? webmSeconds(clip) : estimateSeconds(guide, line) * pace;
};

/** 読めない所があっても、読めた所は検査する。問題があれば、すべて挙げて止まる */
function checked(name: string) {
  const { guide, readable, problems } = loadGuide(GUIDES, name);
  const { clips, missing } = readClips(readable, cacheDir());
  // 声のない文は、長さが決まっていない。遅く話した場合にだけ出る問題も、声を作る前に見つける
  const lengths = (missing.length ? PACES : [1]).map((pace) => secondsOf(readable, clips, pace));
  const found = guide
    ? checkGuide(guide, ...lengths)
    : [...problems, ...checkReadable(readable, ...lengths)];
  return { guide: readable, problems: found, clips, missing, lengths };
}

const clockText = (seconds: number) =>
  `${Math.floor(Math.round(seconds) / 60)} 分 ${Math.round(seconds) % 60} 秒`;

// owldex-impl: check.length
/** 等倍で続けて見たときの長さ。lengths が 2 つ以上なら、短い見込みから長い見込みまで */
function lengthText(guide: Guide, lengths: ReturnType<typeof secondsOf>[]) {
  const text = (items: string[]) => {
    const scenes = items.flatMap((item) => guide.items[item].scenes);
    const texts = lengths.map((seconds) =>
      // 間は場面と場面の間だけに入り、最後の場面の後には入らない
      clockText(scenes.reduce(
        (sum, scene) =>
          sum + SCENE_GAP + compileScene(guide, scene, optionsOf(guide)[0], seconds).seconds,
        -SCENE_GAP,
      ))
    );
    return [...new Set([texts[0], texts[texts.length - 1]])].join("〜");
  };
  const about = lengths.length > 1 ? "の見込み" : "";
  const row = (label: string, items: string[]) =>
    `${label}：${text(items)}${about}（${
      items.map((item) => `${item} ${text([item])}`).join("、")
    }）`;
  const deep = listedItems(guide).filter((item) => !guide.main.includes(item));
  return [row("本編", guide.main), ...deep.length ? [row("深掘り", deep)] : []].join("\n");
}

function check(name: string) {
  const { guide, problems, lengths } = checked(name);
  if (problems.length) throw new Stop(`${list(problems)}\n${problems.length} 件の問題があります`);
  console.log(`問題はありません\n${lengthText(guide, lengths)}`);
}

async function shot(name: string, dir: string, scenes: string[]) {
  const guide = load(name);
  const browser = findBrowser();
  if (!browser) {
    throw new Stop(
      "見た目は確かめていません。画像を作るには、Chrome、Chromium、Edge、Brave のどれかを入れるか、" +
        "環境変数 OWLCAST_BROWSER にブラウザーの実行ファイルを書いてください。",
    );
  }
  const seconds = secondsOf(guide, readClips(guide, cacheDir()).clips);
  const files = await makeShots(
    guide,
    name,
    seconds,
    dir,
    scenes,
    (html) => openBrowser(browser, html),
  );
  console.log(files.length ? files.join("\n") : "前に作ったときから変わった場面はありません");
}

async function voice(name: string, accepted: boolean) {
  const open = async () => openSynthesizer(await fetchVoicevox(accepted));
  const made = await makeClips(load(name), cacheDir(), open);
  console.log(`${made} 文の声を作りました`);
}

function exportGuides(names: string[], file: string) {
  const guides = names.map((name) => ({ name, ...checked(name) }));
  // 共有のファイルの問題は、使う解説のすべてで見つかる
  const problems = new Map(
    guides.flatMap(({ problems }) => problems).map((problem) => [list([problem]), problem]),
  );
  const messages = problems.size ? [list([...problems.values()])] : [];
  for (const { name, missing } of guides) {
    if (!missing.length) continue;
    const lines = missing.map(({ text }) => `  ${text}`).join("\n");
    messages.push(
      `声のない文があります。先に owlcast voice ${name} を呼んでください。\n${lines}`,
    );
  }
  if (messages.length) throw new Stop(messages.join("\n"));
  const clips = new Map(guides.flatMap(({ clips }) => [...clips]));
  Deno.writeTextFileSync(file, exportHtml(guides.map(({ guide }) => guide), clips));
  console.log(`${file} に書きました`);
}

function parse(args: string[]) {
  try {
    return parseArgs({
      args,
      allowPositionals: true,
      options: {
        "accept-voicevox-terms": { type: "boolean", default: false },
        output: { type: "string", short: "o" },
      },
    });
  } catch (error) {
    throw new Stop(`${(error as Error).message}\n${USAGE}`, 2);
  }
}

try {
  const { values, positionals: [command, name, ...rest] } = parse(Deno.args);
  const { output } = values;
  if (command === "voice" && name && !rest.length && output === undefined) {
    await voice(name, values["accept-voicevox-terms"]);
  } else if (command === "check" && name && !rest.length && output === undefined) {
    check(name);
  } else if (command === "shot" && name && output) {
    await shot(name, output, rest);
  } else if (command === "export" && name && output) {
    exportGuides([...new Set([name, ...rest])], output);
  } else {
    throw new Stop(USAGE, 2);
  }
} catch (error) {
  console.error((error as Error).message);
  Deno.exit(error instanceof Stop ? error.code : 1);
}
