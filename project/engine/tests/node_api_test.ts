// owldex-test: distribution.node
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

/** Deno だけの API と、Node 22 にない API。手元の新しい Node.js や Deno では動くので、気付けない */
const BANNED =
  /\bDeno\.|\.(?:fromHex|toHex|fromBase64|toBase64|bytes)\(|\bRegExp\.escape\b|\bPromise\.try\b/;

Deno.test("エンジンのコードは、Node 22 にない API を使わない", () => {
  const files = readdirSync("src", { recursive: true, encoding: "utf8" })
    .filter((file) => file.endsWith(".ts")).map((file) => join("src", file));
  assert.ok(files.length > 20);
  const found = files.flatMap((file) =>
    readFileSync(file, "utf8").split("\n")
      .flatMap((line, i) => BANNED.test(line) ? [`${file}:${i + 1}: ${line.trim()}`] : [])
  );
  assert.deepEqual(found, []);
});
