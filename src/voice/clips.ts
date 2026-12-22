// owldex-impl: voice.two-speakers
// owldex-impl: voice.base-speed
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import type { Guide, Line, Speaker } from "../model/types.ts";
import { listedItems } from "../timeline/events.ts";
import { VERSIONS } from "./fetch.ts";
import { QUERY, STYLES, type Synthesizer } from "./synthesizer.ts";
import { BITRATE, encodeWebm } from "./webm.ts";

/** 声の出来上がりを決めるもの。どれかが変われば、クリップの名前が変わる */
export const VOICE = { styles: STYLES, query: QUERY, versions: VERSIONS, bitrate: BITRATE };

// owldex-impl: voice.readings
export function applyReadings(text: string, readings: Record<string, string>): string {
  const words = Object.keys(readings).sort((a, b) => b.length - a.length).map(RegExp.escape);
  if (!words.length) return text;
  return text.replace(new RegExp(words.join("|"), "g"), (word) => readings[word]);
}

// owldex-impl: voice.incremental
/** text は、spokenText の返す文 */
export function clipKey(text: string, speaker: Speaker, voice = VOICE): string {
  const { styles, ...rest } = voice;
  return createHash("sha256").update(JSON.stringify([text, styles[speaker], rest])).digest("hex");
}

/** 数字どうしと、英単語どうし。ほかの所の半角の空白では、声が止まり、「1 件」を「イチ、ケン」と読む */
const KEEPS_GAP = [/^\p{Nd}{2}$/u, /^[[\p{ASCII}\p{Script=Latin}]--\p{Nd}]{2}$/v];

/** 読み方は、空白を含む語にも当たるよう、空白を詰める前の文に当てる */
export const spokenText = (guide: Guide, line: Line) =>
  applyReadings(line.text, guide.readings).replace(
    /(\S) +(?=(\S))/gu,
    (gap, before, after) => KEEPS_GAP.some((kept) => kept.test(before + after)) ? gap : before,
  );

export const lineKey = (guide: Guide, line: Line) => clipKey(spokenText(guide, line), line.speaker);

/** 目次にある項目の、すべての文 */
export const spokenLines = (guide: Guide): Line[] =>
  listedItems(guide).flatMap((item) => guide.items[item].scenes.flatMap(({ lines }) => lines));

const clipFile = (cache: string, key: string) => `${cache}/clips/${key}.webm`;

/** キャッシュにないクリップだけを作り、作った数を返す。作るものがなければ、合成の用意もしない。 */
export async function makeClips(
  guide: Guide,
  cache: string,
  open: () => Promise<Synthesizer>,
): Promise<number> {
  const wanted = new Map(
    spokenLines(guide)
      .map((line) => [lineKey(guide, line), line] as const)
      .filter(([key]) => !existsSync(clipFile(cache, key))),
  );
  if (!wanted.size) return 0;
  await Deno.mkdir(`${cache}/clips`, { recursive: true });
  const synthesizer = await open();
  try {
    for (const [key, line] of wanted) {
      const webm = encodeWebm(synthesizer.speak(spokenText(guide, line), line.speaker));
      // 途中で止まっても、壊れたクリップを正しい名前で残さない
      const temporary = await Deno.makeTempFile({ dir: `${cache}/clips`, prefix: ".part-" });
      await Deno.writeFile(temporary, webm);
      await Deno.rename(temporary, clipFile(cache, key));
    }
  } finally {
    synthesizer.close();
  }
  return wanted.size;
}

/** キャッシュにあるクリップを、名前から引ける形で返す。missing は、まだ声のない文。 */
export function readClips(guide: Guide, cache: string) {
  const clips = new Map<string, Uint8Array<ArrayBuffer>>();
  const missing: Line[] = [];
  for (const line of spokenLines(guide)) {
    const key = lineKey(guide, line);
    if (existsSync(clipFile(cache, key))) clips.set(key, Deno.readFileSync(clipFile(cache, key)));
    else missing.push(line);
  }
  return { clips, missing };
}
