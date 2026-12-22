import assert from "node:assert/strict";
import { untar, unzip } from "../src/voice/archive.ts";

Deno.test("tar.gz から、フォルダの中のファイルを順に取り出す", async () => {
  const dir = await Deno.makeTempDir();
  // ustar の 100 文字に収まらない名前は、前半が別の欄に入る
  const long = `top/${"a".repeat(60)}/${"b".repeat(60)}`;
  await Deno.mkdir(`${dir}/${long}`, { recursive: true });
  const big = "あ".repeat(100_000);
  await Deno.writeTextFile(`${dir}/${long}/big.txt`, big);
  await Deno.writeTextFile(`${dir}/top/empty.txt`, "");
  await Deno.writeTextFile(`${dir}/top/z.txt`, "最後");
  const { success } = await new Deno.Command("tar", {
    args: ["--format=ustar", "-czf", "x.tgz", "top"],
    cwd: dir,
  }).output();
  assert.ok(success);

  const files: Record<string, string> = {};
  for await (const { name, body } of untar((await Deno.open(`${dir}/x.tgz`)).readable)) {
    files[name] = new TextDecoder().decode(body);
  }
  assert.deepEqual(files, {
    [`${long}/big.txt`]: big,
    "top/empty.txt": "",
    "top/z.txt": "最後",
  });
  await Deno.remove(dir, { recursive: true });
});

Deno.test("zip から、圧縮したファイルと、していないファイルを取り出す", () => {
  // Python の zipfile で作ったもの
  const zip = Uint8Array.fromBase64(
    "UEsDBBQAAAAAAAAAIQAAAAAAAAAAAAAAAAAEAAAAdG9wL1BLAwQUAAAACAAAACEAJaVosAsAAABYAgAADQAAAHRvcC9saWIvYS50eHR73Nj0eBSNImojAFBLAwQUAAAAAAAAACEAC/lDVgYAAAAGAAAACQAAAHRvcC9iLnR4dHN0b3JlZFBLAQIUAxQAAAAAAAAAIQAAAAAAAAAAAAAAAAAEAAAAAAAAAAAAAACAAQAAAAB0b3AvUEsBAhQDFAAAAAgAAAAhACWlaLALAAAAWAIAAA0AAAAAAAAAAAAAAIABIgAAAHRvcC9saWIvYS50eHRQSwECFAMUAAAAAAAAACEAC/lDVgYAAAAGAAAACQAAAAAAAAAAAAAAgAFYAAAAdG9wL2IudHh0UEsFBgAAAAADAAMApAAAAIUAAAAAAA==",
  );
  const files = [...unzip(zip)].map(({ name, body }) => [name, new TextDecoder().decode(body)]);
  assert.deepEqual(files, [["top/lib/a.txt", "あ".repeat(200)], ["top/b.txt", "stored"]]);
});
