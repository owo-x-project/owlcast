// owldex-impl: distribution.permissive-only
import { untar } from "../src/voice/archive.ts";

type Dep = { name: string; license: string };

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

export function disallowed(deps: Dep[]): string[] {
  return deps.filter((dep) => !permissive(dep.license)).map((dep) => dep.name);
}

async function get(url: string): Promise<Response> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${response.status} ${url}`);
  return response;
}

async function npmDeps(): Promise<Dep[]> {
  const lock = JSON.parse(await Deno.readTextFile("deno.lock"));
  if (lock.jsr || lock.remote) throw new Error("npm 以外の依存のライセンスは調べられません");
  return await Promise.all(
    Object.keys(lock.npm).map(async (key) => {
      const [, name, version] = key.match(/^(@?[^@]+)@([^_]+)/)!;
      const { license } = await (await get(`https://registry.npmjs.org/${name}/${version}`)).json();
      return { name: key, license: license ?? "" };
    }),
  );
}

/** この実行に使っている Deno と同じバージョンの Cargo.lock にある crate。 */
async function denoCrates(): Promise<Dep[]> {
  const url = `https://raw.githubusercontent.com/denoland/deno/v${Deno.version.deno}/Cargo.lock`;
  // source のないものは Deno 自身の crate で、Deno と同じ MIT
  const names = [...(await (await get(url)).text()).matchAll(
    /^name = "(.+)"\nversion = "(.+)"\nsource = "(.+)"/gm,
  )];
  const deps: Dep[] = [];
  await Promise.all(Array.from({ length: 24 }, async () => {
    for (let next = names.pop(); next; next = names.pop()) {
      const [, name, version, source] = next;
      if (!source.startsWith("registry+")) throw new Error(`crates.io にない crate：${name}`);
      deps.push({ name: `${name}@${version}`, license: await crateLicense(name, version) });
    }
  }));
  return deps;
}

async function crateLicense(name: string, version: string): Promise<string> {
  const crate = await get(`https://static.crates.io/crates/${name}/${name}-${version}.crate`);
  for await (const file of untar(crate.body!)) {
    if (file.name !== `${name}-${version}/Cargo.toml`) continue;
    return new TextDecoder().decode(file.body).match(/^license = "(.*)"$/m)?.[1] ?? "";
  }
  throw new Error(`Cargo.toml のない crate：${name}@${version}`);
}

if (import.meta.main) {
  const crates = (await denoCrates())
    .filter((dep) =>
      !(dep.license.startsWith("MPL-2.0") && MPL_IN_DENO.includes(dep.name.split("@")[0]))
    )
    .map((dep) => ({ ...dep, license: dep.license || (READ.get(dep.name) ?? "") }));
  const deps = [...await npmDeps(), ...crates];
  const bad = new Set(disallowed(deps));
  for (const { name, license } of deps) {
    if (bad.has(name)) console.error(`${name}: ${license || "(ライセンスの記載なし)"}`);
  }
  console.log(
    `${deps.length} 件（Deno の MPL-2.0 の例外を除く）を調べ、${bad.size} 件が許可した一覧にありません`,
  );
  if (bad.size) Deno.exit(1);
}
