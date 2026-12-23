// owldex-impl: voice.two-speakers
// owldex-impl: voice.base-speed
import { createHash, randomUUID } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { mkdir, rename, writeFile } from "node:fs/promises";
import type { Guide, Line, Speaker } from "../model/types.ts";
import { listedItems } from "../timeline/events.ts";
import { VERSIONS } from "./fetch.ts";
import { QUERY, STYLES, type Synthesizer } from "./synthesizer.ts";
import { BITRATE, encodeWebm } from "./webm.ts";

/** 声の出来上がりを決めるもの。どれかが変われば、クリップの名前が変わる */
export const VOICE = { styles: STYLES, query: QUERY, versions: VERSIONS, bitrate: BITRATE };

// owldex-impl: voice.readings
export function applyReadings(text: string, readings: Record<string, string>): string {
  const words = Object.keys(readings)
    .sort((a, b) => b.length - a.length)
    .map((word) => word.replace(/[\\^$.*+?()[\]{}|/]/g, "\\$&"));
  if (!words.length) return text;
  return text.replace(new RegExp(words.join("|"), "g"), (word) => readings[word]);
}

// owldex-impl: voice.incremental
/** text は、spokenText の返す文 */
export function clipKey(text: string, speaker: Speaker, voice = VOICE): string {
  const { styles, ...rest } = voice;
  return createHash("sha256")
    .update(JSON.stringify([text, styles[speaker], rest]))
    .digest("hex");
}

/** 半角の空白と、その両隣の、英字、数字、記号の続き。日本語に接する側は空になる */
const GAP =
  /([[\p{ASCII}\p{Script=Latin}\p{Nd}]--\s]*) +(?=([[\p{ASCII}\p{Script=Latin}\p{Nd}]--\s]*))/gv;
const isNumber = (word: string) => /\p{Nd}/u.test(word) && !/\p{L}/u.test(word);

/**
 * 英単語どうしと数字どうしの間を除いて、空白を詰める。声がそこで止まり、「1 件」を「イチ、ケン」と読むため。
 * 読み方は、空白を含む語にも当たるよう、詰める前の文に当てる
 */
export const spokenText = (guide: Guide, line: Line) =>
  applyReadings(line.text, guide.readings).replace(GAP, (gap, before, after) =>
    before && after && isNumber(before) === isNumber(after) ? gap : before,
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
  open: () => Promise<Pick<Synthesizer, "speak" | "close">>,
): Promise<number> {
  const wanted = new Map(
    spokenLines(guide)
      .map((line) => [lineKey(guide, line), line] as const)
      .filter(([key]) => !existsSync(clipFile(cache, key))),
  );
  if (!wanted.size) return 0;
  await mkdir(`${cache}/clips`, { recursive: true });
  const synthesizer = await open();
  try {
    for (const [key, line] of wanted) {
      const webm = encodeWebm(synthesizer.speak(spokenText(guide, line), line.speaker));
      // 途中で止まっても、壊れたクリップを正しい名前で残さない
      const temporary = `${cache}/clips/.part-${randomUUID()}`;
      await writeFile(temporary, webm);
      await rename(temporary, clipFile(cache, key));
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
    if (existsSync(clipFile(cache, key))) clips.set(key, readFileSync(clipFile(cache, key)));
    else missing.push(line);
  }
  return { clips, missing };
}
