// dist/assets.json は scripts/assets.ts が作る
import json from "../dist/assets.json" with { type: "json" };

/** SVG の要素の名前と属性の並び */
export type Icon = [string, Record<string, string>][];

export const assets = json as unknown as {
  script: string;
  style: string;
  icons: Record<string, Icon>;
  notices: string;
  /** VOICEVOX がないときの案内 */
  voicevox: string;
};
