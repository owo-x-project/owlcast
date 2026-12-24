import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { loadGuide } from "../src/model/load.ts";
import type { Guide, Problem } from "../src/model/types.ts";

export const GUIDES = "tests/fixtures/guides";

/** 架空の注文システムを写し、書き換えてから読む。問題のファイルは、解説の置き場からのパスにする。 */
export function loadChanged(changes: Record<string, (old: string) => string>) {
  const dir = mkdtempSync(join(tmpdir(), "owlcast-test-"));
  try {
    cpSync(GUIDES, dir, { recursive: true });
    for (const [file, change] of Object.entries(changes)) {
      const old = readFileSync(`${dir}/${file}`, "utf8");
      const changed = change(old);
      if (changed === old) throw new Error(`書き換わっていません：${file}`);
      writeFileSync(`${dir}/${file}`, changed);
    }
    const { guide, problems } = loadGuide(dir, "order-system");
    return { guide, problems: problems.map((p) => ({ ...p, file: p.file.slice(dir.length + 1) })) };
  } finally {
    rmSync(dir, { recursive: true });
  }
}

function fixture(name: string): Guide {
  const { guide, problems } = loadGuide(GUIDES, name);
  if (!guide) throw new Error(JSON.stringify(problems));
  return guide;
}
export const orderSystem = () => fixture("order-system");
/** 案を見比べる計画。図の種類と動きの部品を、すべて使う */
export const orderRenewal = () => fixture("order-renewal");

/** 問題のない、いちばん小さい解説。files で、足すか置き換える（解説の置き場は demo/、共有は shared/）。 */
const SMALL: Record<string, string> = {
  "demo/guide.yaml": `title: 小さい解説
kind: planning
audience: 開発する人
goal: 動きを説明できる
as-of: 2026-12-22
main: [item]
`,
  "demo/figures/map.yaml": `type: diagram
size: [1200, 600]
frames:
  - {id: site, box: [40, 40, 760, 400], label: サイト}
nodes:
  - {id: a, at: [80, 200], icon: user, label: 受付, in: site}
  - {id: b, at: [480, 200], icon: server, label: 処理, in: site}
  - {id: c, at: [880, 200], icon: mail, label: 知らせ}
lines:
  - {id: a-b, from: a, to: b}
  - {id: b-c, from: b, to: c}
`,
  "demo/scripts/item.yaml": `title: 項目
scenes:
  - id: one
    figure: map
    lines:
      - zundamon: どう動くのだ？
        motion:
          - focus: [a, b]
      - metan: 受付から処理へ、順番に届くのよ。
        motion:
          - flow: a-b
`,
};

/** shared は、共有のフォルダを替えるときの、解説の置き場からのパス */
export function loadFiles(files: Record<string, string> = {}, shared?: string[]) {
  const dir = mkdtempSync(join(tmpdir(), "owlcast-test-"));
  try {
    for (const [file, text] of Object.entries({ ...SMALL, ...files })) {
      mkdirSync(`${dir}/${file}`.replace(/\/[^/]*$/, ""), { recursive: true });
      writeFileSync(`${dir}/${file}`, text);
    }
    const { guide, readable, problems } = loadGuide(
      dir,
      "demo",
      shared?.map((folder) => `${dir}/${folder}`),
    );
    // 位置を持つ表は、読んだ値から引くので、解説は写さずに返す
    const local = (p: Problem) => ({ ...p, file: p.file.slice(dir.length + 1) });
    return { guide, readable, problems: problems.map(local), local };
  } finally {
    rmSync(dir, { recursive: true });
  }
}

export const small = (file: string) => SMALL[`demo/${file}`];

/** 場面 1 つの台本。lines は、文ごとの動きの YAML（1 行ずつ） */
export const script = (...lines: string[][]) =>
  `title: 項目\nscenes:\n  - id: one\n    figure: map\n    lines:\n` +
  lines
    .map(
      (motions) =>
        `      - metan: 受付から処理へ、順番に届くのよ。\n` +
        (motions.length
          ? `        motion:\n` + motions.map((m) => `          - ${m}\n`).join("")
          : ""),
    )
    .join("");
