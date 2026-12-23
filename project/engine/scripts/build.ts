// owldex-impl: distribution.one-build
// どの環境でも同じ、1 つの dist/owlcast.mjs にまとめる。声の圧縮に使う wasm は、隣に置く
const { success, stdout, stderr } = await new Deno.Command(Deno.execPath(), {
  args: ["bundle", "--quiet", "--platform=deno", "--minify"]
    .concat(`${import.meta.dirname}/../src/main.ts`),
}).output();
if (!success) throw new Error(new TextDecoder().decode(stderr));

const dist = new URL("../dist/", import.meta.url);
// @evan/opus は、wasm を __dirname から読む。ES モジュールにはないので、足す
await Deno.writeTextFile(
  new URL("owlcast.mjs", dist),
  "const __dirname = import.meta.dirname;\n" + new TextDecoder().decode(stdout),
);
for (const wasm of ["opus.wasm", "simd.wasm"]) {
  await Deno.copyFile(
    new URL(import.meta.resolve(`@evan/opus/wasm/${wasm}`)),
    new URL(wasm, dist),
  );
}
