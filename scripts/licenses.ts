// 依存のライセンスが許可した一覧にあるかを調べる。ファイルの名前を渡すと、一覧と文面を書き出す。
// owldex-impl: distribution.permissive-only
// owldex-impl: distribution.notices
import { untar } from "../src/voice/archive.ts";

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

/** Deno に改変せずに入っている、MPL-2.0 の crate */
const MPL_IN_DENO = [
  "cooked-waker",
  "cssparser",
  "cssparser-macros",
  "dtoa-short",
  "smartstring",
];

/** Cargo.toml にライセンスの記載がなく、中の LICENSE を読んで確かめた crate */
const READ = new Map([
  // MIT。中の libuv のヘッダーは MIT、BSD-2-Clause、ISC
  ["libuv-sys-lite@1.48.4", "MIT AND BSD-2-Clause AND ISC"],
]);

/** ライセンスの式（SPDX）が、許可したものだけで満たせるか。読めない式は満たせないとする。 */
function permissive(expression: string): boolean {
  // 古い crate は OR を / と書いている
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
  const sorted = deps.toSorted((a, b) => a.name < b.name ? -1 : 1);
  const none = sorted.filter(({ texts }) => !texts.length).map(({ name }) => name);
  if (none.length) throw new Error(`ライセンスの文面がありません：${none.join("、")}`);
  const users = new Map<string, string[]>();
  for (const { name, texts } of sorted) {
    for (const text of new Set(texts.map((text) => text.replaceAll("\r\n", "\n").trim()))) {
      users.set(text, [...users.get(text) ?? [], name]);
    }
  }
  const line = "-".repeat(80);
  return `owlcast の実行ファイルに入っている依存の一覧と、ライセンスの文面

Deno の部品は、Deno のソースの Cargo.lock にあるものをすべて挙げる。ほかの OS 向けのものなど、入っていないものも含む。
MPL-2.0 の部品は、改変せずに使っている。ソースは、一覧の URL から手に入る。
VOICEVOX のライブラリ、音声モデル、辞書は入っていない。

== 一覧（名前 | ライセンス | ソース）

${sorted.map(({ name, license, source }) => `${name} | ${license} | ${source}\n`).join("")}
== 文面

${
    [...users].map(([text, names]) => `${line}\n${names.join("、")}\n${line}\n${text}\n`).join("\n")
  }`;
}

const decode = (bytes: Uint8Array) => new TextDecoder().decode(bytes);
const github = (repo: string, ref: string, path: string) =>
  `https://raw.githubusercontent.com/${repo}/${ref}/${path}`;

async function get(url: string): Promise<Response> {
  // 認証しない API の呼び出しは、CI のように IP アドレスを共有する所で上限に達しやすい
  const token = url.startsWith("https://api.github.com/") && Deno.env.get("GITHUB_TOKEN");
  const response = await fetch(url, token ? { headers: { authorization: `Bearer ${token}` } } : {});
  if (!response.ok) throw new Error(`${response.status} ${url}`);
  return response;
}
const getText = async (url: string) => await (await get(url)).text();

function isLicenseFile(path: string): boolean {
  const name = path.split("/").at(-1)!;
  return /^((un)?licen[sc]e|copying|copyright|notice|patents)([-_.]|$)/i.test(name) &&
    !/\.(rs|cc?|cpp|h|hpp|py|js|ts|pm|sh|html|toml|json)$/i.test(name) &&
    // liblzma-sys にある、実行ファイルに入らないコマンドとビルドのスクリプトのもの
    !/^COPYING\.L?GPL/.test(name);
}

/** npm と crates.io の配布物から、ライセンスの文面と、始めの 1 段にある manifest を取り出す */
async function readPackage(url: string, manifest: string) {
  const texts: string[] = [];
  let found: string | undefined;
  for await (const { name, body } of untar((await get(url)).body!)) {
    if (isLicenseFile(name)) texts.push(decode(body));
    if (name.replace(/^[^/]+\//, "") === manifest) found = decode(body);
  }
  if (found === undefined) throw new Error(`${manifest} のない配布物：${url}`);
  return { texts, manifest: found };
}

/** 配布物に文面のない依存のための、標準の文面。許可したものだけを、作者の名前と一緒に載せる */
async function standardTexts(license: string, authors: string): Promise<string[]> {
  const ids = license.split(/[\s()/]+/).filter((word) => ALLOWED.has(word));
  return await Promise.all(
    ids.map(async (id) =>
      `（配布物に文面がないため、${id} の標準の文面を載せる。作者：${authors || "記載なし"}）\n\n` +
      await getText(github("spdx/license-list-data", "v3.27.0", `text/${id}.txt`))
    ),
  );
}

async function npmDeps(): Promise<Dep[]> {
  const lock = JSON.parse(await Deno.readTextFile("deno.lock"));
  if (lock.jsr || lock.remote) throw new Error("npm 以外の依存のライセンスは調べられません");
  return await Promise.all(
    Object.keys(lock.npm).map(async (key) => {
      const [, name, version] = key.match(/^(@?[^@]+)@([^_]+)/)!;
      const { license = "", dist, author } = JSON.parse(
        await getText(`https://registry.npmjs.org/${name}/${version}`),
      );
      const { texts } = await readPackage(dist.tarball, "package.json");
      return {
        name: key,
        license,
        source: `https://www.npmjs.com/package/${name}/v/${version}`,
        texts: texts.length ? texts : await standardTexts(license, author?.name),
      };
    }),
  );
}

/** この実行に使っている Deno と同じバージョンの Cargo.lock にある crate。 */
async function denoCrates(): Promise<Dep[]> {
  // source のないものは Deno 自身の crate で、Deno と同じ MIT
  const names = [
    ...(await getText(github("denoland/deno", `v${Deno.version.deno}`, "Cargo.lock"))).matchAll(
      /^name = "(.+)"\nversion = "(.+)"\nsource = "(.+)"/gm,
    ),
  ];
  const deps: Dep[] = [];
  await Promise.all(Array.from({ length: 24 }, async () => {
    for (let next = names.pop(); next; next = names.pop()) {
      const [, name, version, source] = next;
      if (!source.startsWith("registry+")) throw new Error(`crates.io にない crate：${name}`);
      deps.push(await crate(name, version));
    }
  }));
  return deps;
}

async function crate(name: string, version: string): Promise<Dep> {
  const key = `${name}@${version}`;
  const url = `https://static.crates.io/crates/${name}/${name}-${version}.crate`;
  const { texts, manifest } = await readPackage(url, "Cargo.toml");
  const license = manifest.match(/^license = "(.*)"$/m)?.[1] || READ.get(key) || "";
  const authors = manifest.match(/^authors = \[([^\]]*)\]/m)?.[1] ?? "";
  return {
    name: key,
    license,
    source: `https://crates.io/crates/${name}/${version}`,
    texts: texts.length
      ? texts
      : await standardTexts(license, authors.replace(/[\s"]+/g, " ").replace(/^ |,? $/g, "")),
  };
}

/** npm と crates.io の配布物からは文面を取れない、実行ファイルの部品 */
async function otherParts(crates: Dep[]): Promise<Dep[]> {
  const deno = `v${Deno.version.deno}`;
  const toolchain = await getText(github("denoland/deno", deno, "rust-toolchain.toml"));
  const rust = toolchain.match(/channel = "(.+)"/)![1];
  const from = async (
    name: string,
    license: string,
    repo: string,
    ref: string,
    ...files: string[]
  ) => ({
    name,
    license,
    source: `https://github.com/${repo}/tree/${ref}`,
    texts: await Promise.all(files.map((file) => getText(github(repo, ref, file)))),
  });
  const v8 = crates.find(({ name }) => name.startsWith("v8@"))!.name.slice("v8@".length);
  return await Promise.all([
    from(`deno@${Deno.version.deno}`, "MIT", "denoland/deno", deno, "LICENSE.md"),
    from(
      `Rust の標準ライブラリ@${rust}`,
      "MIT OR Apache-2.0",
      "rust-lang/rust",
      rust,
      "COPYRIGHT",
      "LICENSE-MIT",
      "LICENSE-APACHE",
    ),
    // @evan/opus は、opus.wasm に入れた libopus のバージョンを書いていない
    from(
      "libopus（@evan/opus に入っている。バージョンは不明）",
      "BSD-3-Clause",
      "xiph/opus",
      "main",
      "COPYING",
    ),
    from(`rusty_v8@${v8}`, "MIT", "denoland/rusty_v8", `v${v8}`, "LICENSE"),
    ...await v8Parts(`v${v8}`),
  ]);
}

async function githubTree(repo: string, ref: string) {
  const url = `https://api.github.com/repos/${repo}/git/trees/${ref}?recursive=1`;
  const { tree, truncated } = JSON.parse(await getText(url));
  if (truncated) throw new Error(`ファイルが多すぎて、一覧が途中で切れています：${url}`);
  return tree as { path: string; type: string; sha: string }[];
}

const inGithub = async (repo: string, sha: string) => ({
  source: `https://github.com/${repo}/tree/${sha}`,
  files: (await githubTree(repo, sha)).map(({ path }) => path),
  read: (file: string) => getText(github(repo, sha, file)),
});

async function inGooglesource(url: string, sha: string) {
  const source = `${url}/+/${sha}`;
  // JSON の前に決まった 1 行を付け、ファイルは base64 で返す
  const list = await getText(`${source}/?format=JSON`);
  const { entries } = JSON.parse(list.slice(list.indexOf("\n")));
  return {
    source,
    files: entries.map(({ name }: { name: string }) => name) as string[],
    read: async (file: string) =>
      decode(Uint8Array.fromBase64(await getText(`${source}/${file}?format=TEXT`))),
  };
}

const CHROMIUM = "https://chromium.googlesource.com/chromium/src";

/** crate の v8 は、中の V8 と部品のライセンスのファイルを除いて配られている。元のリポジトリから集める */
async function v8Parts(tag: string): Promise<Promise<Dep>[]> {
  const urls = new Map(
    [...(await getText(github("denoland/rusty_v8", tag, ".gitmodules")))
      .matchAll(/path = (.+)\n\s*url = (.+)/g)].map(([, path, url]) => [
        path,
        url.replace(/\.git$/, ""),
      ]),
  );
  const modules = (await githubTree("denoland/rusty_v8", tag)).filter(({ type }) =>
    type === "commit"
  );
  return modules
    // ビルドにだけ使うもの。third_party/rust は、Cargo.lock にある crate をつなぐ設定だけを持つ
    .filter(({ path }) =>
      !/^(build|buildtools|tools\/.*|third_party\/(jinja2|markupsafe|rust))$/.test(path)
    )
    .map(async ({ path, sha }) => {
      const url = urls.get(path)!;
      const { source, files, read } = url.startsWith("https://github.com/")
        ? await inGithub(url.slice("https://github.com/".length), sha)
        : await inGooglesource(url, sha);
      const wanted = files.filter((file) => isLicenseFile(file) && !file.startsWith("test/"));
      return {
        name: `V8 の部品 ${path.replace(/^third_party\/|\/src$/g, "")}@${sha.slice(0, 12)}`,
        license: "文面のとおり",
        source,
        // Chromium の一部を切り出したものには、文面がない
        texts: wanted.length || !url.includes("/chromium/src/")
          ? await Promise.all(wanted.map(read))
          : [await (await inGooglesource(CHROMIUM, "main")).read("LICENSE")],
      };
    });
}

if (import.meta.main) {
  const [npm, crates] = await Promise.all([npmDeps(), denoCrates()]);
  const known = crates.filter(({ name, license }) =>
    license.startsWith("MPL-2.0") && MPL_IN_DENO.includes(name.split("@")[0])
  );
  const deps = [...npm, ...crates.filter((dep) => !known.includes(dep))];
  const bad = new Set(disallowed(deps));
  for (const { name, license } of deps) {
    if (bad.has(name)) console.error(`${name}: ${license || "(ライセンスの記載なし)"}`);
  }
  console.log(
    `${deps.length} 件（Deno の MPL-2.0 の例外を除く）を調べ、${bad.size} 件が許可した一覧にありません`,
  );
  if (bad.size) Deno.exit(1);
  const [file] = Deno.args;
  if (file) {
    Deno.writeTextFileSync(file, notices([...deps, ...known, ...await otherParts(crates)]));
    console.log(`${file} に書きました`);
  }
}
