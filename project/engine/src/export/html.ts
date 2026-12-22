// owldex-impl: viewer.single-file
// owldex-impl: viewer.no-internal-notes
// owldex-impl: viewer.export-selection
// owldex-impl: distribution.notices
import { assets } from "../assets.ts";
import { usedIcons } from "../model/load.ts";
import type { Guide, Line, Speaker } from "../model/types.ts";
import { inside, listedItems, shownFigures } from "../timeline/events.ts";
import type { Mark, Page, PageGuide, PageLine } from "../viewer/page.ts";
import { lineKey, spokenLines } from "../voice/clips.ts";
import { webmSeconds } from "../voice/webm.ts";

// owldex-impl: viewer.voice-credit
const CREDITS: Record<Speaker, string> = {
  metan: "VOICEVOX:四国めたん",
  zundamon: "VOICEVOX:ずんだもん",
};

const RATES = ["0.25", "0.5", "0.75", "1.0", "1.25", "1.5", "1.75", "2.0"];
export const UI_ICONS = [
  ...["play", "pause", "ban", "key-round", "box"],
  // 目次と操作
  ...["skip-back", "skip-forward", "circle", "circle-check", "chevron-up", "chevron-down"],
  "volume-x",
  // カード
  ...["x", "book-open", "circle-question-mark", "link", "lightbulb"],
  ...["triangle-exclamation-point", "circle-dashed", "target"],
];

/** 図に付けるマーク。ページに出さない中身は入れない */
export const marksOf = (guide: Guide): Mark[] =>
  ([["reason", guide.reasons], ["risk", guide.risks], ["open-item", guide["open-items"]]] as const)
    .flatMap(([kind, items]) =>
      Object.entries(items).flatMap(([id, { at }]) => at ? [{ id, kind, at }] : [])
    );

/**
 * clips は、クリップの名前（lineKey）から WebM を引く。
 * 声のないページを作るときは、文の長さを渡す。
 */
export function exportHtml(
  guides: Guide[],
  clips: Map<string, Uint8Array<ArrayBuffer>>,
  seconds = (guide: Guide, line: Line) => webmSeconds(clips.get(lineKey(guide, line))!),
): string {
  const used: string[] = [];
  const pageLine = (guide: Guide, line: Line): PageLine => {
    const key = lineKey(guide, line);
    if (clips.has(key) && !used.includes(key)) used.push(key);
    return { ...line, clip: used.indexOf(key), seconds: seconds(guide, line) };
  };
  const page: Page = { guides: guides.map((guide) => pageGuide(guide, pageLine)), icons: {} };
  const names = [...UI_ICONS, ...page.guides.flatMap((guide) => [...usedIcons(guide)])];
  for (const icon of names) if (assets.icons[icon]) page.icons[icon] = assets.icons[icon];

  const speakers = guides.flatMap(spokenLines).map(({ speaker }) => speaker);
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
<nav id="toc" aria-label="目次"></nav>
<div id="top">
<button id="premises">目的と前提</button>
<div id="options" role="group" aria-label="案"></div>
<button id="open-items"></button>
</div>
<main id="figure"><div id="notes"></div></main>
<div id="bar">
<button id="all" aria-label="この場面のすべての文"></button>
<div id="subtitle"></div>
<span id="basis"></span>
<button id="ask" aria-label="質問">?</button>
<button id="proof">根拠</button>
</div>
<div id="controls">
<button id="previous" aria-label="前の場面"></button>
<button id="play"></button>
<button id="next" aria-label="次の場面"></button>
<div id="ticks" role="group" aria-label="場面"></div>
<button id="unmute" hidden>声を鳴らす</button>
<label id="speed">速さ<select id="rate" autocomplete="off">${
    RATES.map((rate) =>
      `<option value="${rate}"${rate === "1.0" ? " selected" : ""}>${rate}×</option>`
    )
      .join("")
  }</select></label>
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

/** ページで開けるものだけを、1 つずつ選んで入れる */
function pageGuide(guide: Guide, pageLine: (guide: Guide, line: Line) => PageLine): PageGuide {
  const { title, goal, premises, options, main, motions, faq } = guide;
  const items = Object.fromEntries(
    listedItems(guide).map((id) => {
      const { title, scenes } = guide.items[id];
      return [id, {
        title,
        scenes: scenes.map((scene) => ({
          ...scene,
          lines: scene.lines.map((line) => pageLine(guide, line)),
        })),
      }];
    }),
  );
  const scenes = Object.values(items).flatMap(({ scenes }) => scenes);
  const lines = scenes.flatMap(({ lines }) => lines);
  const shown = inside([...lines.flatMap(({ motion }) => motion), ...Object.values(motions).flat()])
    .flatMap((motion) => "show" in motion ? [motion.show] : []);
  const figures = pick(
    guide.figures,
    shownFigures(guide, [...scenes.map(({ figure }) => figure), ...shown]),
  );
  const reasons = marked(guide.reasons);
  const risks = marked(guide.risks);
  const proofs = [scenes, ...[reasons, risks, faq].map((items) => Object.values(items))].flat()
    .flatMap(({ evidence = [] }) => evidence);
  return {
    title,
    goal,
    "as-of": guide["as-of"],
    premises,
    options,
    main,
    "deep-dives": guide["deep-dives"],
    items,
    figures,
    motions,
    images: pick(guide.images, usedIcons({ figures, items, motions })),
    marks: marksOf(guide),
    evidence: without(pick(guide.evidence, proofs), "source", "supports"),
    reasons,
    risks,
    faq,
    "open-items": without(guide["open-items"], "source"),
    // 用語は、ほかの解説と共有しているので、この解説で使うものだけを入れる
    glossary: pick(guide.glossary, lines.flatMap(({ terms = [] }) => terms.map((t) => t.term))),
  };
}

function pick<T>(items: Record<string, T>, names: Iterable<string>): Record<string, T> {
  const wanted = new Set(names);
  return Object.fromEntries(Object.entries(items).filter(([name]) => wanted.has(name)));
}

/** 理由とリスクは、図のマークからしか開けない */
const marked = <T extends { at?: string[] }>(items: Record<string, T>) =>
  pick(items, Object.keys(items).filter((id) => items[id].at?.length));

const without = <T extends object, K extends keyof T>(items: Record<string, T>, ...keys: K[]) =>
  Object.fromEntries(
    Object.entries(items).map(([id, item]) => {
      const rest = { ...item };
      for (const key of keys) delete rest[key];
      return [id, rest as Omit<T, K>];
    }),
  );
