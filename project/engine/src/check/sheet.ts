// owldex-impl: check.screenshots
import { Buffer } from "node:buffer";

/** 一覧に載せる 1 文。label は、直すデータの場所が分かる名前 */
export type Cell = { label: string; image: Uint8Array };
export const CELLS = 12;

const COLUMNS = 3;
/** 1280×720 の画像から切り取る所。目次と再生の段は、どの文でも同じなので入れない */
const [LEFT, RIGHT, BOTTOM] = [280, 1280, 660];
const CELL_WIDTH = 660;
const SCALE = CELL_WIDTH / (RIGHT - LEFT);

/** 12 文までを、横 3 列に並べたページ */
export function sheetHtml(cells: Cell[]): string {
  const figures = cells.map(
    ({ label, image }) =>
      `<figure><figcaption>${escapeHtml(label)}</figcaption>` +
      `<div><img alt="" src="data:image/png;base64,${Buffer.from(image).toString("base64")}"></div></figure>`,
  );
  return `<!DOCTYPE html>
<html lang="ja">
<head>
<meta charset="utf-8">
<style>
body {
  display: grid;
  grid-template-columns: repeat(${COLUMNS}, ${CELL_WIDTH}px);
  gap: 16px;
  width: max-content;
  margin: 0;
  padding: 16px;
  background: #fff;
  color: #1b2540;
  font: 700 18px/28px "Hiragino Sans", "Noto Sans JP", "Noto Sans CJK JP", "BIZ UDPGothic", Meiryo,
    system-ui, sans-serif;
}
figure { margin: 0; }
figcaption { overflow-wrap: anywhere; }
div { height: ${BOTTOM * SCALE}px; overflow: hidden; }
img { display: block; width: ${RIGHT * SCALE}px; margin-left: ${-LEFT * SCALE}px; }
</style>
</head>
<body>
${figures.join("\n")}
</body>
</html>
`;
}

function escapeHtml(text: string): string {
  return text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
}
