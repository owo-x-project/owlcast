// owldex-test: distribution.same-version
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "vitest";
import { withRef, withVersion } from "../scripts/release.ts";

const read = (path: string) => readFileSync(`../../${path}`, "utf8");

test("marketplace.json の ref だけを、新しいタグに替える", () => {
  const old = read(".claude-plugin/marketplace.json");
  const line = /"ref": "v[\d.]+"/;
  assert.match(old, line);
  assert.equal(withRef(old, "1.2.3"), old.replace(line, '"ref": "v1.2.3"'));
  assert.throws(() => withRef('{ "path": "plugin/owlcast" }', "1.2.3"), /"ref"/);
});

test("plugin.json のバージョンだけを替える", () => {
  const old = read("plugin/owlcast/.claude-plugin/plugin.json");
  const line = /"version": "[\d.]+"/;
  assert.match(old, line);
  assert.equal(withVersion(old, "1.2.3"), old.replace(line, '"version": "1.2.3"'));
  assert.throws(() => withVersion('{ "name": "owlcast" }', "1.2.3"), /"version"/);
});
