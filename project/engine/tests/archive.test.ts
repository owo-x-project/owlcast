import assert from "node:assert/strict";
import { Buffer } from "node:buffer";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "vitest";
import { untar, unzip } from "../src/voice/archive.ts";

test("tar.gz から、フォルダの中のファイルを順に取り出す", async () => {
  const dir = mkdtempSync(join(tmpdir(), "owlcast-test-"));
  // ustar の 100 文字に収まらない名前は、前半が別の欄に入る
  const long = `top/${"a".repeat(60)}/${"b".repeat(60)}`;
  mkdirSync(`${dir}/${long}`, { recursive: true });
  const big = "あ".repeat(100_000);
  writeFileSync(`${dir}/${long}/big.txt`, big);
  writeFileSync(`${dir}/top/empty.txt`, "");
  writeFileSync(`${dir}/top/z.txt`, "最後");
  execFileSync("tar", ["--format=ustar", "-czf", "x.tgz", "top"], { cwd: dir });

  const files: Record<string, string> = {};
  for await (const { name, body } of untar(new Blob([readFileSync(`${dir}/x.tgz`)]).stream())) {
    files[name] = new TextDecoder().decode(body);
  }
  assert.deepEqual(files, {
    [`${long}/big.txt`]: big,
    "top/empty.txt": "",
    "top/z.txt": "最後",
  });
  rmSync(dir, { recursive: true });
});

test("zip から、圧縮したファイルと、していないファイルを取り出す", () => {
  // Python の zipfile で作ったもの
  const zip = Buffer.from(
    "UEsDBBQAAAAAAAAAIQAAAAAAAAAAAAAAAAAEAAAAdG9wL1BLAwQUAAAACAAAACEAJaVosAsAAABYAgAADQAAAHRvcC9saWIvYS50eHR73Nj0eBSNImojAFBLAwQUAAAAAAAAACEAC/lDVgYAAAAGAAAACQAAAHRvcC9iLnR4dHN0b3JlZFBLAQIUAxQAAAAAAAAAIQAAAAAAAAAAAAAAAAAEAAAAAAAAAAAAAACAAQAAAAB0b3AvUEsBAhQDFAAAAAgAAAAhACWlaLALAAAAWAIAAA0AAAAAAAAAAAAAAIABIgAAAHRvcC9saWIvYS50eHRQSwECFAMUAAAAAAAAACEAC/lDVgYAAAAGAAAACQAAAAAAAAAAAAAAgAFYAAAAdG9wL2IudHh0UEsFBgAAAAADAAMApAAAAIUAAAAAAA==",
    "base64",
  );
  const files = [...unzip(zip)].map(({ name, body }) => [name, new TextDecoder().decode(body)]);
  assert.deepEqual(files, [
    ["top/lib/a.txt", "あ".repeat(200)],
    ["top/b.txt", "stored"],
  ]);
});
