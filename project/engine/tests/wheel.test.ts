// owldex-test: viewer.current-spot
import assert from "node:assert/strict";
import { test } from "vitest";
import { Wheeling } from "../src/viewer/figure.ts";

test("寄りの前から続いているホイールは、間が空くまで効かない", () => {
  const wheeling = new Wheeling();
  assert.ok(wheeling.takes(1000));
  assert.ok(wheeling.takes(1016));
  wheeling.cut();
  assert.ok(!wheeling.takes(1032));
  assert.ok(!wheeling.takes(1150));
  assert.ok(wheeling.takes(1400));
  assert.ok(wheeling.takes(1416));
});

test("寄りが始まった後に回し始めたホイールは、すぐに効く", () => {
  const wheeling = new Wheeling();
  wheeling.cut();
  assert.ok(wheeling.takes(1000));
  assert.ok(wheeling.takes(1016));
});
