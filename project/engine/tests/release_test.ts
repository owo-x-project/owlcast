// owldex-test: distribution.verified-download
import assert from "node:assert/strict";
import { releaseText } from "../scripts/release.ts";

Deno.test("release.txt は、リリースの場所を残して、バージョンとチェックサムだけを替える", () => {
  const old = `https://example.com/shop/orders/releases/download/v0.0.0\n${"0".repeat(64)}  old\n`;
  const files = [
    { name: "owlcast-a", bytes: new TextEncoder().encode("a") },
    { name: "owlcast-b.exe", bytes: new TextEncoder().encode("b") },
  ];
  assert.equal(
    releaseText(old, "1.2.3", files),
    `https://example.com/shop/orders/releases/download/v1.2.3
ca978112ca1bbdcafac231b39a23dc4da786eff8147c4e72b9807785afee48bb  owlcast-a
3e23e8160039594a33894f6564e1b1348bbd7a0088d42c4acb73eeaed59c009d  owlcast-b.exe
`,
  );
});
