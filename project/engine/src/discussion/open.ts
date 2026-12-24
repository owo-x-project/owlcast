import process from "node:process";

// owldex-impl: discussion.growing-page
/** ブラウザーで url を開くコマンドと、その引数 */
export function openCommand(url: string, os: NodeJS.Platform = process.platform): string[] {
  if (os === "darwin") return ["open", url];
  // start は、引用符の付いた始めの引数を、ウィンドウのタイトルとして読む
  if (os === "win32") return ["cmd", "/c", "start", "", url];
  return ["xdg-open", url];
}
