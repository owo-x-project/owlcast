// owldex-impl: authoring.evidence-by-claim
// owldex-impl: authoring.evidence-by-kind
import type { Evidence } from "../model/types.ts";

/** 正本の表「根拠の種類と、裏付けられること」。裏付けるものごとの、使える根拠の種類 */
const SOURCES: Record<string, string[]> = {
  current: ["code", "observation"],
  reason: ["record", "official", "pricing", "observation"],
  technology: ["official"],
  requirement: ["agreement"],
  estimate: ["pricing", "observation", "calculation"],
};

export const KINDS = [...new Set(Object.values(SOURCES).flat())];

/** 合わない理由。合っていれば undefined */
export function mismatch({ source, supports }: Evidence, kind: string): string | undefined {
  if (!SOURCES[supports].includes(source)) {
    return `${source} は ${supports} を裏付けられません。使えるのは ${SOURCES[supports].join(
      "、",
    )} です`;
  }
  if (kind !== "introduction") return;
  if (source === "code") return "紹介の解説では、code を根拠にできません";
  if (supports === "requirement") {
    return "紹介の解説では、要件の根拠を載せられません。決め事として話してください";
  }
}
