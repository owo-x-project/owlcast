import { parseArgs } from "node:util";
import { checkGuide, checkReadable } from "./check/check.ts";
import { estimateSeconds } from "./check/estimate.ts";
import { exportHtml } from "./export/html.ts";
import { loadGuide } from "./model/load.ts";
import type { Guide, Line, Problem } from "./model/types.ts";
import { lineKey, makeClips, readClips } from "./voice/clips.ts";
import { cacheDir, fetchVoicevox } from "./voice/fetch.ts";
import { openSynthesizer } from "./voice/synthesizer.ts";
import { webmSeconds } from "./voice/webm.ts";

const GUIDES = "docs/guides";

const USAGE = `使い方（解説は、${GUIDES}/ の下のフォルダの名前）
  owlcast check <解説>                             問題を探す。声がなくてもよい
  owlcast voice <解説> [--accept-voicevox-terms]   声を作る
  owlcast export <解説> -o <ファイル>              1 つの HTML にする`;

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

/** 読めない所があっても、読めた所は検査する。問題があれば、すべて挙げて止まる */
function checked(name: string) {
  const { guide, readable, problems } = loadGuide(GUIDES, name);
  const { clips, missing } = readClips(readable, cacheDir());
  const seconds = (line: Line) => {
    const clip = clips.get(lineKey(readable, line));
    return clip ? webmSeconds(clip) : estimateSeconds(readable, line);
  };
  const found = guide
    ? checkGuide(guide, seconds)
    : [...problems, ...checkReadable(readable, seconds)];
  return { guide: readable, problems: found, clips, missing };
}

function check(name: string) {
  const { problems } = checked(name);
  if (problems.length) throw new Stop(`${list(problems)}\n${problems.length} 件の問題があります`);
  console.log("問題はありません");
}

async function voice(name: string, accepted: boolean) {
  const open = async () => openSynthesizer(await fetchVoicevox(accepted));
  const made = await makeClips(load(name), cacheDir(), open);
  console.log(`${made} 文の声を作りました`);
}

function exportGuide(name: string, file: string) {
  const { guide, problems, clips, missing } = checked(name);
  const messages = problems.length ? [list(problems)] : [];
  if (missing.length) {
    const lines = missing.map(({ text }) => `  ${text}`).join("\n");
    messages.push(
      `声のない文があります。先に owlcast voice ${name} を呼んでください。\n${lines}`,
    );
  }
  if (messages.length) throw new Stop(messages.join("\n"));
  Deno.writeTextFileSync(file, exportHtml([guide], clips));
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
  } else if (command === "export" && name && !rest.length && output) {
    exportGuide(name, output);
  } else {
    throw new Stop(USAGE, 2);
  }
} catch (error) {
  console.error((error as Error).message);
  Deno.exit(error instanceof Stop ? error.code : 1);
}
