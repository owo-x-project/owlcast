// owldex-impl: viewer.single-file
// owldex-impl: viewer.no-internal-notes
// owldex-impl: distribution.notices
import { assets } from "../assets.ts";
import { usedIcons } from "../model/load.ts";
import type { Guide, Line, Speaker } from "../model/types.ts";
import type { Mark, Page } from "../viewer/page.ts";
import { lineKey } from "../voice/clips.ts";
import { webmSeconds } from "../voice/webm.ts";

// owldex-impl: viewer.voice-credit
const CREDITS: Record<Speaker, string> = {
  metan: "VOICEVOX:四国めたん",
  zundamon: "VOICEVOX:ずんだもん",
};

const UI_ICONS = ["play", "pause", "ban", "key-round", "box"];

/** 図に付けるマーク。ページに出さない中身は入れない */
export const marksOf = (guide: Guide): Mark[] =>
  ([["reason", guide.reasons], ["risk", guide.risks], ["open-item", guide["open-items"]]] as const)
    .flatMap(([kind, items]) =>
      Object.entries(items).flatMap(([id, { at }]) => at ? [{ id, kind, at }] : [])
    );

/**
 * clips は、クリップの名前（lineKey）から WebM を引く。
 * 声のないページを作るときは、出す項目と、文の長さを渡す。
 */
export function exportHtml(
  guides: Guide[],
  clips: Map<string, Uint8Array<ArrayBuffer>>,
  itemsOf = (guide: Guide) => guide.main,
  seconds = (guide: Guide, line: Line) => webmSeconds(clips.get(lineKey(guide, line))!),
): string {
  const used: string[] = [];
  const page: Page = { guides: [], scenes: [], icons: {} };
  const names = [...UI_ICONS, ...guides.flatMap((guide) => [...usedIcons(guide)])];
  for (const icon of names) if (assets.icons[icon]) page.icons[icon] = assets.icons[icon];
  for (const [number, guide] of guides.entries()) {
    const { figures, motions, images, options } = guide;
    page.guides.push({ figures, motions, images, options, marks: marksOf(guide) });
    for (
      const { id, figure, lines } of itemsOf(guide).flatMap((item) => guide.items[item].scenes)
    ) {
      page.scenes.push({
        guide: number,
        id,
        figure,
        lines: lines.map((line) => {
          const { speaker, text, motion } = line;
          const key = lineKey(guide, line);
          if (clips.has(key) && !used.includes(key)) used.push(key);
          const clip = used.indexOf(key);
          return { speaker, text, motion, clip, seconds: seconds(guide, line) };
        }),
      });
    }
  }

  const speakers = page.scenes.flatMap(({ lines }) => lines.map(({ speaker }) => speaker));
  const credits = (Object.keys(CREDITS) as Speaker[]).filter((s) => speakers.includes(s));
  const script = `globalThis.page=${JSON.stringify(page)};${assets.script}`;
  const audio = used.map((key) =>
    `<audio src="${dataUri("audio/webm", clips.get(key)!)}"></audio>`
  );
  return `<!DOCTYPE html>
<html lang="ja">
<head>
<meta charset="utf-8">
<title>${escape(guides.map(({ title }) => title).join("、"))}</title>
<!--
${assets.notices}
-->
<link rel="stylesheet" href="${dataUri("text/css;charset=utf-8", assets.style)}">
</head>
<body>
<main id="figure"><div id="notes"></div></main>
<div id="bar"><p id="subtitle"></p></div>
<div id="controls">
<button id="play"></button>
<label id="speed">速さ<input id="rate" type="range" min="0.25" max="2" step="0.05" value="1"><output id="rate-text">1.00×</output></label>
<div id="credits">${credits.map((speaker) => CREDITS[speaker]).join("<br>")}</div>
</div>
${audio.join("\n")}
<script src="${dataUri("text/javascript;charset=utf-8", script)}"></script>
</body>
</html>
`;
}

function dataUri(type: string, body: string | Uint8Array<ArrayBuffer>): string {
  const bytes = typeof body === "string" ? new TextEncoder().encode(body) : body;
  return `data:${type};base64,${bytes.toBase64()}`;
}

function escape(text: string): string {
  return text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
}
