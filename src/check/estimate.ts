import type { Guide, Line } from "../model/types.ts";
import { spokenText } from "../voice/clips.ts";

/**
 * 声を作る前の、文の長さの見込み（秒）。
 * 実際より長く見込むと、声を作った後にだけ「途中で切れる動き」が見つかるので、短めにする。
 * 値は、四国めたんとずんだもんの声の長さを測って決めた。ずんだもんの方がゆっくり話す。
 */
export function estimateSeconds(guide: Guide, line: Line): number {
  const text = spokenText(guide, line);
  const count = (pattern: RegExp) => text.match(pattern)?.length ?? 0;
  const spoken = 0.072 * count(/[ぁ-んァ-ヶー]/g) - 0.072 * count(/[ゃゅょャュョ]/g) +
    0.13 * count(/\p{Script=Han}/gu) + 0.15 * count(/\d/g) + 0.1 * count(/[a-z]/gi) +
    0.1 * count(/[、。？！](?!$)/g) + 0.3 * count(/(?<=\S) (?=\S)/g);
  return 0.13 + spoken * (line.speaker === "zundamon" ? 1.13 : 1);
}
