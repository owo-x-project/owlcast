import { parseArgs } from "node:util";
import { exportHtml } from "./export/html.ts";
import { loadGuide } from "./model/load.ts";
import type { Guide } from "./model/types.ts";
import { makeClips, readClips } from "./voice/clips.ts";
import { cacheDir, fetchVoicevox } from "./voice/fetch.ts";
import { openSynthesizer } from "./voice/synthesizer.ts";

const GUIDES = "docs/guides";

const USAGE = `使い方（解説は、${GUIDES}/ の下のフォルダの名前）
  owlcast voice <解説> [--accept-voicevox-terms]   声を作る
  owlcast export <解説> -o <ファイル>              1 つの HTML にする`;

/** 使う人に伝えて止まる。スタックトレースは出さない */
class Stop extends Error {
  constructor(message: string, readonly code = 1) {
    super(message);
  }
}

function load(name: string): Guide {
  const { guide, problems } = loadGuide(GUIDES, name);
  if (guide) return guide;
  throw new Stop(problems.map((p) => `${p.file}:${p.line}: ${p.message}`).join("\n"));
}

async function voice(name: string, accepted: boolean) {
  const open = async () => openSynthesizer(await fetchVoicevox(accepted));
  const made = await makeClips(load(name), cacheDir(), open);
  console.log(`${made} 文の声を作りました`);
}

function exportGuide(name: string, file: string) {
  const guide = load(name);
  const { clips, missing } = readClips(guide, cacheDir());
  if (missing.length) {
    const lines = missing.map(({ text }) => `  ${text}`).join("\n");
    throw new Stop(`声のない文があります。先に owlcast voice ${name} を呼んでください。\n${lines}`);
  }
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
  } else if (command === "export" && name && !rest.length && output) {
    exportGuide(name, output);
  } else {
    throw new Stop(USAGE, 2);
  }
} catch (error) {
  console.error((error as Error).message);
  Deno.exit(error instanceof Stop ? error.code : 1);
}
