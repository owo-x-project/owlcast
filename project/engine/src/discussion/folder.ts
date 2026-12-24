import { mkdirSync, writeFileSync } from "node:fs";

export const DISCUSSIONS = ".owlcast";

// owldex-impl: discussion.local-only
/** フォルダと、中身が「*」の 1 行の .gitignore を、なければ作る。今ある .gitignore は書き換えない */
export function prepareFolder(root = "."): void {
  const dir = `${root}/${DISCUSSIONS}`;
  mkdirSync(dir, { recursive: true });
  try {
    writeFileSync(`${dir}/.gitignore`, "*\n", { flag: "wx" });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
  }
}
