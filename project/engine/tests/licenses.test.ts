// owldex-test: distribution.permissive-only
import assert from "node:assert/strict";
import { test } from "vitest";
import { disallowed } from "../scripts/licenses.ts";

const names = (...licenses: string[]) =>
  disallowed(licenses.map((license) => ({ name: license || "(空)", license })));

test("制限の緩いライセンスは通る", () => {
  assert.deepEqual(
    names(
      "MIT",
      "ISC",
      "BSD-3-Clause",
      "Apache-2.0",
      "MIT OR GPL-3.0",
      "MIT/Apache-2.0",
      "Apache-2.0 WITH LLVM-exception",
      "(MIT OR GPL-3.0) AND ISC",
    ),
    [],
  );
});

test("制限のあるライセンスと、分からないものは名前を返す", () => {
  const bad = [
    "LGPL-3.0",
    "MPL-2.0",
    "MIT AND GPL-3.0",
    "MIT AND (ISC OR MIT) AND LGPL-2.1",
    "MIT OR",
  ];
  assert.deepEqual(names(...bad, ""), [...bad, "(空)"]);
});
