import { cpSync } from "node:fs";
import { loadGuide } from "../src/model/load.ts";
import type { Guide } from "../src/model/types.ts";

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

export function orderSystem(): Guide {
  const { guide, problems } = loadGuide(GUIDES, "order-system");
  if (!guide) throw new Error(JSON.stringify(problems));
  return guide;
}
