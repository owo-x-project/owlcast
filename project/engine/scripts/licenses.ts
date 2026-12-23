// 依存のライセンスが許可した一覧にあるかを調べる。ファイルの名前を渡すと、一覧と文面を書き出す。
// owldex-impl: distribution.permissive-only
// owldex-impl: distribution.notices
import { readFileSync, writeFileSync } from "node:fs";
import process from "node:process";
import { untar } from "../src/voice/archive.ts";
import { KOFFI } from "../src/voice/fetch.ts";

type Dep = {
  /** 「<名前>@<バージョン>」 */
  name: string;
  license: string;
  /** ソースを手に入れられる場所 */
  source: string;
  texts: string[];
};

const ALLOWED = new Set([
  "0BSD",
  "Apache-2.0",
  "BSD-2-Clause",
  "BSD-3-Clause",
  "BSL-1.0",
  "bzip2-1.0.6",
  "CC0-1.0",
  "CDLA-Permissive-2.0",
  "ISC",
  "MIT",
  "MIT-0",
  "Unicode-3.0",
  "Unlicense",
  "Zlib",
]);

/** ライセンスの式（SPDX）が、許可したものだけで満たせるか。読めない式は満たせないとする。 */
function permissive(expression: string): boolean {
  // 古い書き方では、OR を / と書く
  const words = expression.replaceAll("/", " OR ").match(/[()]|[^\s()]+/g) ?? [];
  const word = () => words.shift() ?? "";
  function one(): boolean {
    const first = word();
    if (first === "(") {
      const inside = any();
      return word() === ")" && inside;
    }
    if (words[0] === "WITH") words.splice(0, 2); // 例外は許可を広げるだけなので、元のライセンスで決める
    return ALLOWED.has(first);
  }
  function all(): boolean {
    let ok = one();
    while (words[0] === "AND") {
      word();
      ok = one() && ok;
    }
    return ok;
  }
  function any(): boolean {
    let ok = all();
    while (words[0] === "OR") {
      word();
      if (!words.length) return false;
      ok = all() || ok;
    }
    return ok;
  }
  return any() && words.length === 0;
}

export function disallowed(deps: Pick<Dep, "name" | "license">[]): string[] {
  return deps.filter((dep) => !permissive(dep.license)).map((dep) => dep.name);
}

/** 依存の一覧と、ライセンスの文面。同じ文面は 1 度だけ載せる */
export function notices(deps: Dep[]): string {
  const sorted = deps.toSorted((a, b) => (a.name < b.name ? -1 : 1));
  const none = sorted.filter(({ texts }) => !texts.length).map(({ name }) => name);
  if (none.length) throw new Error(`ライセンスの文面がありません：${none.join("、")}`);
  const users = new Map<string, string[]>();
  for (const { name, texts } of sorted) {
    for (const text of new Set(texts.map((text) => text.replaceAll("\r\n", "\n").trim()))) {
      users.set(text, [...(users.get(text) ?? []), name]);
    }
  }
  const line = "-".repeat(80);
  return `owlcast のエンジンに入っている依存の一覧と、ライセンスの文面

Node.js、koffi、VOICEVOX は入っていない。要るときに、それぞれの公式の配布元から取得する。

== 一覧（名前 | ライセンス | ソース）

${sorted.map(({ name, license, source }) => `${name} | ${license} | ${source}\n`).join("")}
== 文面

${[...users]
  .map(([text, names]) => `${line}\n${names.join("、")}\n${line}\n${text}\n`)
  .join("\n")}`;
}

const github = (repo: string, ref: string, path: string) =>
  `https://raw.githubusercontent.com/${repo}/${ref}/${path}`;

async function get(url: string): Promise<Response> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${response.status} ${url}`);
  return response;
}
const getText = async (url: string) => await (await get(url)).text();

function isLicenseFile(path: string): boolean {
  const name = path.split("/").at(-1)!;
  return (
    /^((un)?licen[sc]e|copying|copyright|notice|patents)([-_.]|$)/i.test(name) &&
    !/\.(js|ts|html|json)$/i.test(name)
  );
}

/** npm の配布物から、ライセンスの文面を取り出す */
async function licenseTexts(url: string): Promise<string[]> {
  const texts: string[] = [];
  for await (const { name, body } of untar((await get(url)).body!)) {
    if (isLicenseFile(name)) texts.push(new TextDecoder().decode(body));
  }
  return texts;
}

/** 配布物に文面のない依存のための、標準の文面。許可したものだけを、作者の名前と一緒に載せる */
async function standardTexts(license: string, authors: string): Promise<string[]> {
  const ids = license.split(/[\s()/]+/).filter((word) => ALLOWED.has(word));
  return await Promise.all(
    ids.map(
      async (id) =>
        `（配布物に文面がないため、${id} の標準の文面を載せる。作者：${authors || "記載なし"}）\n\n` +
        (await getText(github("spdx/license-list-data", "v3.27.0", `text/${id}.txt`))),
    ),
  );
}

const manifest = async (name: string, version: string) =>
  JSON.parse(await getText(`https://registry.npmjs.org/${name}/${version}`));

/** エンジンに入る依存。開発のツールは配らないので除く */
async function npmDeps(): Promise<Dep[]> {
  const lock = JSON.parse(readFileSync("package-lock.json", "utf8"));
  const packages = Object.entries<{ version: string; dev?: boolean }>(lock.packages).filter(
    ([path, { dev }]) => path && !dev,
  );
  return await Promise.all(
    packages.map(async ([path, { version }]) => {
      const name = path.split("node_modules/").at(-1)!;
      const { license = "", dist, author } = await manifest(name, version);
      const texts = await licenseTexts(dist.tarball);
      return {
        name: `${name}@${version}`,
        license,
        source: `https://www.npmjs.com/package/${name}/v/${version}`,
        texts: texts.length ? texts : await standardTexts(license, author?.name),
      };
    }),
  );
}

/** @evan/opus は、opus.wasm に入れた libopus のバージョンを書いていない */
const libopus = async (): Promise<Dep> => ({
  name: "libopus（@evan/opus に入っている。バージョンは不明）",
  license: "BSD-3-Clause",
  source: "https://github.com/xiph/opus/tree/main",
  texts: [await getText(github("xiph/opus", "main", "COPYING"))],
});

/** 声を作るときに取得させる koffi。配らないので一覧には載せず、ライセンスだけを確かめる */
const koffi = () =>
  Promise.all(
    ["linux-x64", "linux-arm64", "darwin-x64", "darwin-arm64", "win32-x64"].map(async (key) => {
      const name = `@koromix/koffi-${key}`;
      const { license = "" } = await manifest(name, KOFFI);
      return { name: `${name}@${KOFFI}`, license };
    }),
  );

if (process.argv[1] === import.meta.filename) {
  const deps = [...(await npmDeps()), await libopus()];
  const all = [...deps, ...(await koffi())];
  const bad = new Set(disallowed(all));
  for (const { name, license } of all) {
    if (bad.has(name)) console.error(`${name}: ${license || "(ライセンスの記載なし)"}`);
  }
  console.log(`${all.length} 件を調べ、${bad.size} 件が許可した一覧にありません`);
  if (bad.size) process.exit(1);
  const [, , file] = process.argv;
  if (file) {
    writeFileSync(file, notices(deps));
    console.log(`${file} に書きました`);
  }
}
