// owldex-impl: viewer.single-file
// owldex-impl: viewer.no-internal-notes
// owldex-impl: distribution.notices
import { assets } from "../assets.ts";
import type { Guide, Speaker } from "../model/types.ts";
import type { Page } from "../viewer/page.ts";
import { lineKey } from "../voice/clips.ts";
import { webmSeconds } from "../voice/webm.ts";

// owldex-impl: viewer.voice-credit
const CREDITS: Record<Speaker, string> = {
  metan: "VOICEVOX:四国めたん",
  zundamon: "VOICEVOX:ずんだもん",
};

const UI_ICONS = ["play", "pause"];

/** clips は、クリップの名前（lineKey）から WebM を引く。本編の文のクリップがそろっていること。 */
export function exportHtml(guides: Guide[], clips: Map<string, Uint8Array<ArrayBuffer>>): string {
  const used: string[] = [];
  const page: Page = { figures: {}, scenes: [], icons: {} };
  for (const [number, guide] of guides.entries()) {
    for (const { id, figure, lines } of guide.main.flatMap((item) => guide.items[item].scenes)) {
      // 解説が違えば、同じ名前でも別の図になる
      const name = `${number}.${figure}`;
      page.figures[name] = guide.figures[figure];
      page.scenes.push({
        id,
        figure: name,
        lines: lines.map(({ speaker, text, motion }) => {
          const key = lineKey(guide, { speaker, text, motion });
          if (!used.includes(key)) used.push(key);
          return {
            speaker,
            text,
            motion,
            clip: used.indexOf(key),
            seconds: webmSeconds(clips.get(key)!),
          };
        }),
      });
    }
  }
  const nodeIcons = Object.values(page.figures).flatMap(({ nodes }) => nodes.map((n) => n.icon));
  for (const icon of [...UI_ICONS, ...nodeIcons]) page.icons[icon] = assets.icons[icon];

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
