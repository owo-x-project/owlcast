import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { existsSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import process from "node:process";
import { parseArgs } from "node:util";
import { findBrowser, openBrowser } from "./check/browser.ts";
import { checkGuide, checkReadable } from "./check/check.ts";
import { estimateSeconds, PACES } from "./check/estimate.ts";
import { makeShots } from "./check/shot.ts";
import { DISCUSSIONS, prepareFolder } from "./discussion/folder.ts";
import { openCommand } from "./discussion/open.ts";
import { startServer, stopWhenIdle } from "./discussion/server.ts";
import { exportHtml } from "./export/html.ts";
import { loadGuide } from "./model/load.ts";
import { NAME, NAME_RULE } from "./model/parse.ts";
import type { Guide, Line, Problem } from "./model/types.ts";
import { listedItems } from "./timeline/events.ts";
import { compileScene, SCENE_GAP } from "./timeline/timeline.ts";
import { lineKey, makeClips, readClips } from "./voice/clips.ts";
import { cacheDir, fetchVoicevox } from "./voice/fetch.ts";
import { openSynthesizer } from "./voice/synthesizer.ts";
import { webmSeconds } from "./voice/webm.ts";

const GUIDES = "docs/guides";

const USAGE = `使い方（解説は、${GUIDES}/ の下のフォルダの名前。壁打ちは、${DISCUSSIONS}/<壁打ちの名前> と書く）
  owlcast setup                                    足りないものを調べる。取得には同意が要る
  owlcast check <解説>                             問題を探し、長さを出す。声がなくてもよい
  owlcast shot <解説> -o <フォルダ> [<項目>/<場面> …]
      文ごとの見た目を画像にし、12 文ずつの一覧に並べる。
      場面を書かなければ、前に作ったときから変わった場面だけを作る
  owlcast voice <解説>                             声を作る
  owlcast export <解説> [<解説> …] -o <ファイル>   1 つの HTML にする。並べた解説は 1 つにまとめる
  owlcast serve <壁打ちの名前>                     壁打ちのページをブラウザーで開く。止めるか、図が 2 時間届かなくなるまで動く
  owlcast update <壁打ちの名前>                    足りない声を作り、壁打ちのページに図を届ける`;

/** 使う人に伝えて止まる。スタックトレースは出さない */
export class Stop extends Error {
  readonly code: number;
  constructor(message: string, code = 1) {
    super(message);
    this.code = code;
  }
}

// owldex-impl: check.how-to-fix
/** 直し方は、問題の後に、同じ文を 1 度だけ出す */
export const list = (problems: Problem[]) => {
  const sorted = problems.toSorted((a, b) =>
    a.file < b.file ? -1 : a.file > b.file ? 1 : a.line - b.line,
  );
  const fixes = new Set(sorted.flatMap(({ fix }) => fix ?? []));
  return [
    ...sorted.map((p) => `${p.file}:${p.line}: ${p.message}`),
    ...[...fixes].map((fix) => `直し方：${fix}`),
  ].join("\n");
};

// owldex-impl: discussion.keep-as-html
/** コマンドに書いた名前から、loadGuide に渡すもの */
export function sourceOf(name: string): Parameters<typeof loadGuide> {
  if (!name.startsWith(`${DISCUSSIONS}/`)) return [GUIDES, name];
  const own = name.slice(DISCUSSIONS.length + 1);
  // loadGuide は、名前に問題があっても読み進めるので、「../」でフォルダの外を読む
  if (!NAME.test(own)) {
    throw new Stop(list([{ file: name, line: 1, message: `壁打ちの名前に${NAME_RULE}：${own}` }]));
  }
  return [DISCUSSIONS, own, [`${GUIDES}/shared`, `${DISCUSSIONS}/shared`]];
}

function load(name: string): Guide {
  const { guide, problems } = loadGuide(...sourceOf(name));
  if (guide) return guide;
  throw new Stop(list(problems));
}

/** 声があればその長さ、なければ見込みの pace 倍 */
const secondsOf =
  (guide: Guide, clips: ReturnType<typeof readClips>["clips"], pace = 1) =>
  (line: Line) => {
    const clip = clips.get(lineKey(guide, line));
    return clip ? webmSeconds(clip) : estimateSeconds(guide, line) * pace;
  };

/** 読めない所があっても、読めた所は検査する。問題があれば、すべて挙げて止まる */
function checked(name: string) {
  const { guide, readable, problems } = loadGuide(...sourceOf(name));
  const { clips, missing } = readClips(readable, cacheDir());
  // 声のない文は、長さが決まっていない。遅く話した場合にだけ出る問題も、声を作る前に見つける
  const lengths = (missing.length ? PACES : [1]).map((pace) => secondsOf(readable, clips, pace));
  const found = guide
    ? checkGuide(guide, ...lengths)
    : [...problems, ...checkReadable(readable, ...lengths)];
  return { guide: readable, problems: found, clips, missing, lengths };
}

/** 問題があれば、件数と一緒に挙げて止まる */
function refuse(problems: Problem[]) {
  if (problems.length) throw new Stop(`${list(problems)}\n${problems.length} 件の問題があります`);
}

const clockText = (seconds: number) =>
  `${Math.floor(Math.round(seconds) / 60)} 分 ${Math.round(seconds) % 60} 秒`;

// owldex-impl: check.length
/** 等倍で続けて見たときの長さ。lengths が 2 つ以上なら、短い見込みから長い見込みまで */
export function lengthText(guide: Guide, lengths: ReturnType<typeof secondsOf>[]) {
  const text = (items: string[]) => {
    const scenes = items.flatMap((item) => guide.items[item].scenes);
    const texts = lengths.map((seconds) =>
      // 間は場面と場面の間だけに入り、最後の場面の後には入らない
      clockText(
        scenes.reduce(
          (sum, scene) => sum + SCENE_GAP + compileScene(guide, scene, null, seconds).seconds,
          -SCENE_GAP,
        ),
      ),
    );
    return [...new Set([texts[0], texts[texts.length - 1]])].join("〜");
  };
  const about = lengths.length > 1 ? "の見込み" : "";
  const row = (label: string, items: string[]) =>
    `${label}：${text(items)}${about}（${items
      .map((item) => `${item} ${text([item])}`)
      .join("、")}）`;
  const deep = listedItems(guide).filter((item) => !guide.main.includes(item));
  return [row("本編", guide.main), ...(deep.length ? [row("深掘り", deep)] : [])].join("\n");
}

function check(name: string) {
  const { guide, problems, lengths } = checked(name);
  refuse(problems);
  console.log(`問題はありません\n${lengthText(guide, lengths)}`);
}

async function shot(name: string, dir: string, scenes: string[]) {
  const guide = load(name);
  if (existsSync(dir) && !statSync(dir).isDirectory()) {
    throw new Stop(`画像の置き場がフォルダではありません：${dir}`);
  }
  const browser = findBrowser();
  if (!browser) {
    throw new Stop(
      "見た目は確かめていません。画像を作るには、Chrome、Chromium、Edge、Brave のどれかを入れるか、" +
        "環境変数 OWLCAST_BROWSER にブラウザーの実行ファイルを書いてください。",
    );
  }
  const seconds = secondsOf(guide, readClips(guide, cacheDir()).clips);
  try {
    const [, guideName] = sourceOf(name);
    const { files, sheets } = await makeShots(guide, guideName, seconds, dir, scenes, (html) =>
      openBrowser(browser, html),
    );
    console.log(
      sheets.length
        ? `${sheets.join("\n")}\n文ごとの画像：${dir}（一覧に載せた ${files.length} 枚）`
        : "前に作ったときから変わった場面はありません",
    );
  } finally {
    // 起動用のスクリプト越しのブラウザーが固まると、接続を閉じきれずに残る。そのときだけ、ここで終わる
    setTimeout(() => process.exit(), 5_000).unref();
  }
}

async function setup(accepted: boolean) {
  await fetchVoicevox(accepted);
  console.log("準備はできています");
}

const openVoicevox = async () => openSynthesizer(await fetchVoicevox(false));

async function voice(name: string) {
  const made = await makeClips(load(name), cacheDir(), openVoicevox);
  console.log(`${made} 文の声を作りました`);
}

const textsOf = (lines: Line[]) => lines.map(({ text }) => `  ${text}`).join("\n");
const unwritable = (file: string) =>
  new Stop(`HTML を書けません。フォルダがあるか、書いてよい所かを確かめてください：${file}`);

function exportGuides(names: string[], file: string) {
  const guides = names.map((name) => ({ name, ...checked(name) }));
  // 共有のファイルの問題は、使う解説のすべてで見つかる
  const problems = new Map(
    guides.flatMap(({ problems }) => problems).map((problem) => [list([problem]), problem]),
  );
  const messages = problems.size ? [list([...problems.values()])] : [];
  for (const { name, missing } of guides) {
    if (!missing.length) continue;
    messages.push(
      `声のない文があります。先に owlcast voice ${name} を呼んでください。\n${textsOf(missing)}`,
    );
  }
  if (messages.length) throw new Stop(messages.join("\n"));
  const clips = new Map(guides.flatMap(({ clips }) => [...clips]));
  const html = exportHtml(
    guides.map(({ guide }) => guide),
    clips,
  );
  try {
    writeFileSync(file, html);
  } catch {
    throw unwritable(file);
  }
  console.log(`${file} に書きました`);
}

/** 壁打ちの置き場を用意し、コマンドに書いた名前を、ほかのコマンドに書く形にする */
function discussion(own: string) {
  const name = `${DISCUSSIONS}/${own}`;
  // 使えない名前なら、フォルダを作る前に止まる
  sourceOf(name);
  prepareFolder();
  return name;
}

// owldex-impl: discussion.checked-figures
// owldex-impl: discussion.voice-together
export async function update(own: string, open: Parameters<typeof makeClips>[2] = openVoicevox) {
  const name = discussion(own);
  const { guide, problems } = checked(name);
  refuse(problems);
  try {
    await makeClips(guide, cacheDir(), open);
  } catch (error) {
    const { missing } = readClips(guide, cacheDir());
    throw new Stop(`${(error as Error).message}\n声のない文：\n${textsOf(missing)}`);
  }
  // データを読み直すと、声を作る間に書き換わった文に、声がないことがある
  const { clips } = readClips(guide, cacheDir());
  refuse(checkGuide(guide, secondsOf(guide, clips)));
  const html = exportHtml([guide], clips, undefined, true);
  const file = `${name}/page.html`;
  // 書きかけのページを見せないよう、別の名前で書き終えてから替える
  const temporary = `${name}/.part-${randomUUID()}`;
  try {
    writeFileSync(temporary, html);
    renameSync(temporary, file);
  } catch {
    throw unwritable(file);
  } finally {
    rmSync(temporary, { force: true });
  }
  console.log(`図を届けました：${own}`);
}

// owldex-impl: discussion.growing-page
/**
 * 引数のコマンドを動かし、終わるか 2 秒たてば終わる。
 * serve から直に動かすと、Claude Code が serve を止めるときに、子のブラウザーも止める
 */
const LAUNCHER = `const [command, ...args] = process.argv.slice(1);
require("node:child_process")
  .spawn(command, args, { detached: true, stdio: "ignore", windowsHide: true })
  .on("error", () => process.exit(1))
  .on("exit", (code) => process.exit(code ? 1 : 0));
setTimeout(() => process.exit(), 2000);`;

/** ブラウザーで開く。開けなければ、URL を伝える */
export const openPage = (url: string, command = openCommand(url)) =>
  new Promise<void>((opened, failed) => {
    // 切り離さないと、端末で Ctrl-C を押したときに、ブラウザーも閉じる
    spawn(process.execPath, ["-e", LAUNCHER, ...command], {
      detached: true,
      stdio: "ignore",
      windowsHide: true,
    })
      .on("error", failed)
      .on("exit", (code) => (code ? failed() : opened()))
      .unref();
  }).catch(() => console.log(`ブラウザーで開いてください：${url}`));

// owldex-impl: discussion.stop
async function serve(own: string) {
  const file = `${discussion(own)}/page.html`;
  const { url, close } = await startServer(file);
  // サーバーを閉じると、待つものがなくなって終わる
  for (const signal of ["SIGINT", "SIGTERM"]) process.once(signal, close);
  stopWhenIdle(file, () => {
    console.log(
      `図が 2 時間届かなかったので、サーバーを止めました。続けるときは、もう一度 owlcast serve ${own} を動かしてください`,
    );
    close();
  });
  console.log(url);
  // ブラウザーが閉じるまで終わらないことがあるので、待たない
  openPage(url);
}

const OPTIONS = {
  "accept-voicevox-terms": { type: "boolean" },
  help: { type: "boolean", short: "h" },
  output: { type: "string", short: "o" },
} as const;
const COMMANDS = ["setup", "check", "shot", "voice", "export", "serve", "update"];

type Parsed = ReturnType<typeof parse>;
/** 使い方の誤りは英語で返るので、parseArgs には確かめさせず、mistake で調べる */
export const parse = (args: string[]) =>
  parseArgs({ args, allowPositionals: true, strict: false, tokens: true, options: OPTIONS });

/** 使い方の、違っている所。正しければ undefined */
export function mistake({
  tokens,
  positionals: [command, name, ...rest],
}: Parsed): string | undefined {
  let output = false;
  let accepted: string | undefined;
  for (const token of tokens) {
    if (token.kind !== "option") continue;
    const { name, rawName, value, inlineValue } = token;
    if (!Object.hasOwn(OPTIONS, name)) return `知らないオプションです：${rawName}`;
    if (name !== "output") {
      if (value !== undefined) return `${rawName} に値は付けられません`;
      if (name === "accept-voicevox-terms") accepted = rawName;
    } else {
      // -o の次が別のオプションなら、書き忘れている
      if (!value || (!inlineValue && value.startsWith("-"))) return MISSING_OUTPUT;
      output = true;
    }
  }
  if (!command) return "コマンドを書いてください";
  if (!COMMANDS.includes(command)) return `知らないコマンドです：${command}`;
  if (accepted && command !== "setup") return `${command} に ${accepted} は書けません`;
  if (command === "setup") {
    if (output) return "setup に -o は書けません";
    return name && "setup に解説の名前は書けません";
  }
  const kind = command === "serve" || command === "update" ? "壁打ち" : "解説";
  if (!name) return `${kind}の名前を書いてください`;
  if (command === "shot" || command === "export") return output ? undefined : MISSING_OUTPUT;
  if (output) return `${command} に -o は書けません`;
  if (rest.length) return `${command} に書ける${kind}は 1 つだけです：${rest.join("、")}`;
}
const MISSING_OUTPUT = "-o で、作ったものを置く所を書いてください";

export async function main(args: string[]) {
  const parsed = parse(args);
  const {
    values,
    positionals: [command, name, ...rest],
  } = parsed;
  if (values.help) return console.log(USAGE);
  const wrong = mistake(parsed);
  if (wrong) throw new Stop(`${wrong}\n\n${USAGE}`, 2);
  const output = `${values.output}`;
  if (command === "setup") await setup(!!values["accept-voicevox-terms"]);
  else if (command === "voice") await voice(name);
  else if (command === "check") check(name);
  else if (command === "shot") await shot(name, output, rest);
  else if (command === "serve") await serve(name);
  else if (command === "update") await update(name);
  else exportGuides([...new Set([name, ...rest])], output);
}
