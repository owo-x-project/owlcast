import { cpSync } from "node:fs";
import { loadGuide } from "../src/model/load.ts";
import type { Guide, Problem } from "../src/model/types.ts";

export const GUIDES = "tests/fixtures/guides";

/** 架空の注文システムを写し、書き換えてから読む。問題のファイルは、解説の置き場からのパスにする。 */
export function loadChanged(changes: Record<string, (old: string) => string>) {
  const dir = Deno.makeTempDirSync();
  try {
    cpSync(GUIDES, dir, { recursive: true });
    for (const [file, change] of Object.entries(changes)) {
      const old = Deno.readTextFileSync(`${dir}/${file}`);
      const changed = change(old);
      if (changed === old) throw new Error(`書き換わっていません：${file}`);
      Deno.writeTextFileSync(`${dir}/${file}`, changed);
    }
    const { guide, problems } = loadGuide(dir, "order-system");
    return { guide, problems: problems.map((p) => ({ ...p, file: p.file.slice(dir.length + 1) })) };
  } finally {
    Deno.removeSync(dir, { recursive: true });
  }
}

/** 解説の置き場にある共有の用語に、読めない語を count 件足す */
export function addProblems(dir: string, count: number) {
  const words = Array.from({ length: count }, (_, i) => `読めない語${i}: 1\n`);
  Deno.writeTextFileSync(`${dir}/shared/glossary.yaml`, words.join(""), { append: true });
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

export function loadFiles(files: Record<string, string> = {}) {
  const dir = Deno.makeTempDirSync();
  try {
    for (const [file, text] of Object.entries({ ...SMALL, ...files })) {
      Deno.mkdirSync(`${dir}/${file}`.replace(/\/[^/]*$/, ""), { recursive: true });
      Deno.writeTextFileSync(`${dir}/${file}`, text);
    }
    const { guide, readable, problems } = loadGuide(dir, "demo");
    // 位置を持つ表は、読んだ値から引くので、解説は写さずに返す
    const local = (p: Problem) => ({ ...p, file: p.file.slice(dir.length + 1) });
    return { guide, readable, problems: problems.map(local), local };
  } finally {
    Deno.removeSync(dir, { recursive: true });
  }
}

export const small = (file: string) => SMALL[`demo/${file}`];

/** 場面 1 つの台本。lines は、文ごとの動きの YAML（1 行ずつ） */
export const script = (...lines: string[][]) =>
  `title: 項目\nscenes:\n  - id: one\n    figure: map\n    lines:\n` +
  lines.map((motions) =>
    `      - metan: 受付から処理へ、順番に届くのよ。\n` +
    (motions.length ? `        motion:\n` + motions.map((m) => `          - ${m}\n`).join("") : "")
  ).join("");
