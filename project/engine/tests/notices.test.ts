// owldex-test: distribution.notices
import assert from "node:assert/strict";
import { test } from "vitest";
import { notices } from "../scripts/licenses.ts";

const dep = (name: string, license: string, ...texts: string[]) => ({
  name,
  license,
  source: `https://example.com/${name}`,
  texts,
});

test("一覧に、すべての依存の名前、ライセンス、ソースの場所を、名前の順に載せる", () => {
  const text = notices([dep("b@2", "MPL-2.0", "MPL の文面"), dep("a@1", "MIT", "MIT の文面")]);
  assert.match(
    text,
    /a@1 \| MIT \| https:\/\/example\.com\/a@1\nb@2 \| MPL-2\.0 \| https:\/\/example\.com\/b@2\n/,
  );
});

test("同じ文面は 1 度だけ、当てはまる依存を添えて載せる", () => {
  const text = notices([
    dep("b@2", "MIT", "MIT の文面\r\n\r\n", "NOTICE の文面"),
    dep("a@1", "MIT", "MIT の文面\n"),
  ]);
  assert.equal(text.match(/MIT の文面/g)?.length, 1);
  assert.match(text, /a@1、b@2\n-+\nMIT の文面\n/);
  assert.match(text, /\nb@2\n-+\nNOTICE の文面\n/);
});

test("文面のない依存があれば、名前を挙げて止まる", () => {
  assert.throws(() => notices([dep("a@1", "MIT", "文面"), dep("b@2", "MIT")]), /b@2/);
});
