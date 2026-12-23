import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "vitest";
import {
  fetchVoicevox,
  KOFFI,
  type Package,
  VERSIONS,
  voicevoxPackages,
} from "../src/voice/fetch.ts";
import { serve } from "./server.ts";

const sha256 = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");

/** 手元の HTTP サーバーから、zip でも tar でもないファイル 1 つを配る */
async function withServer(
  respond: (count: number) => Response,
  run: (pack: Package, cache: string, count: () => number) => Promise<void>,
) {
  const server = await serve(respond);
  const cache = mkdtempSync(join(tmpdir(), "owlcast-test-"));
  const pack = {
    name: "model-1",
    url: `http://localhost:${server.port}/0.vvm`,
    sha256: sha256(BODY),
  };
  try {
    await run(pack, cache, server.count);
  } finally {
    server.close();
    rmSync(cache, { recursive: true });
  }
}

const BODY = new TextEncoder().encode("音声モデル");
const fileIn = (dir: string) => `${dir}/model-1/0.vvm`;

// owldex-test: distribution.voicevox-consent
test("同意がなければ取得せず、起動スクリプトと同じ案内を出す。規約は、取得する版のもの", async () => {
  const guide = readFileSync("../../plugin/owlcast/bin/voicevox.txt", "utf8");
  assert.ok(guide.includes(`/voicevox_vvm/releases/download/${VERSIONS.model}/TERMS.txt`));
  assert.ok(guide.includes(`/tag/voicevox_onnxruntime-${VERSIONS.onnxruntime}\n`));
  await withServer(
    () => new Response(BODY),
    async (pack, cache, count) => {
      await assert.rejects(fetchVoicevox(false, [pack], cache), { message: guide.trimEnd() });
      assert.equal(count(), 0);
    },
  );
});

// owldex-test: distribution.voicevox-consent
test("VOICEVOX があって koffi だけがなければ、同意なしで取得する", async () => {
  await withServer(
    () => new Response(BODY),
    async (pack, cache, count) => {
      await fetchVoicevox(true, [pack], cache);
      const koffi = { ...pack, name: "koffi-1", free: true as const };
      const dir = await fetchVoicevox(false, [pack, koffi], cache);
      assert.deepEqual(new Uint8Array(readFileSync(`${dir}/koffi-1/0.vvm`)), BODY);
      assert.equal(count(), 2);
    },
  );
});

// owldex-test: distribution.voicevox-consent
test("同意の要るものも足りなければ、koffi も取得せずに、同意を求めて止まる", async () => {
  await withServer(
    () => new Response(BODY),
    async (pack, cache, count) => {
      const koffi = { ...pack, name: "koffi-1", free: true as const };
      await assert.rejects(fetchVoicevox(false, [koffi, pack], cache), /規約/);
      assert.equal(count(), 0);
      assert.ok(!existsSync(`${cache}/voicevox`));
    },
  );
});

// owldex-test: distribution.platforms
test("glibc 2.34 より古い環境と、musl や、対応しない OS と CPU では、対応する環境を示して止まる", () => {
  const linux = { platform: "linux", arch: "x64" };
  const others = [
    { platform: "freebsd", arch: "x64" },
    { platform: "win32", arch: "arm64" },
  ];
  for (const on of [{ ...linux, glibc: "2.31" }, linux, ...others]) {
    assert.throws(() => voicevoxPackages(on), /対応していない[^]*glibc 2\.34[^]*macOS[^]*Windows/);
  }
  for (const glibc of ["2.34", "2.100"]) voicevoxPackages({ ...linux, glibc });
});

// owldex-test: distribution.platforms
test("5 つの環境のどれでも、koffi を含む 6 つを返す。同意の要らないものは koffi だけ", () => {
  for (const key of ["linux-x64", "linux-arm64", "darwin-x64", "darwin-arm64", "win32-x64"]) {
    const [platform, arch] = key.split("-");
    const packages = voicevoxPackages({ platform, arch, glibc: "2.34" });
    assert.equal(packages.length, 6);
    for (const { sha256 } of packages) assert.match(sha256, /^[0-9a-f]{64}$/);
    assert.deepEqual(
      packages.filter(({ free }) => free).map(({ name, url }) => [name, url]),
      [
        [
          `koffi-${KOFFI}`,
          `https://registry.npmjs.org/@koromix/koffi-${key}/-/koffi-${key}-${KOFFI}.tgz`,
        ],
      ],
    );
  }
});

// owldex-test: distribution.verified-download
test("取得したものを置き、次からは同意も通信もなしで使う", async () => {
  await withServer(
    () => new Response(BODY),
    async (pack, cache, count) => {
      const dir = await fetchVoicevox(true, [pack], cache);
      assert.deepEqual(new Uint8Array(readFileSync(fileIn(dir))), BODY);
      assert.equal(await fetchVoicevox(false, [pack], cache), dir);
      assert.equal(count(), 1);
    },
  );
});

test("チェックサムが違えば、消して止まり、何が合わなかったかを伝える", async () => {
  await withServer(
    () => new Response("書き換えられたもの"),
    async (pack, cache) => {
      await assert.rejects(fetchVoicevox(true, [pack], cache), /チェックサム[^]*0\.vvm/);
      const left = readdirSync(cache).flatMap((name) => readdirSync(`${cache}/${name}`));
      assert.deepEqual(left, []);
    },
  );
});

test("途中で切れた取得は、もう一度呼べばやり直せる", async () => {
  const cut = () =>
    new Response(
      new ReadableStream({
        start: (c) => c.enqueue(BODY.subarray(0, 4)),
        pull: (c) => c.error(new Error("切断")),
      }),
    );
  await withServer(
    (n) => (n === 1 ? cut() : new Response(BODY)),
    async (pack, cache) => {
      await assert.rejects(fetchVoicevox(true, [pack], cache));
      const dir = await fetchVoicevox(true, [pack], cache);
      assert.deepEqual(new Uint8Array(readFileSync(fileIn(dir))), BODY);
    },
  );
});

test("取得している間に、ほかの voice が先に置いていたら、それを使う", async () => {
  let placed = "";
  const respond = () => {
    mkdirSync(placed, { recursive: true });
    writeFileSync(`${placed}/0.vvm`, "先に置かれたもの");
    return new Response(BODY);
  };
  await withServer(respond, async (pack, cache) => {
    placed = `${cache}/voicevox/${pack.name}`;
    const dir = await fetchVoicevox(true, [pack], cache);
    assert.equal(readFileSync(fileIn(dir), "utf8"), "先に置かれたもの");
    assert.deepEqual(readdirSync(dir), [pack.name]);
  });
});

test("配布元が誤りを返したら、置かずに止まる", async () => {
  await withServer(
    () => new Response("ない", { status: 404 }),
    async (pack, cache) => {
      await assert.rejects(fetchVoicevox(true, [pack], cache), /404/);
      assert.ok(!existsSync(fileIn(`${cache}/voicevox`)));
    },
  );
});

test("つながらなければ、どこから取得できなかったかと、使える所を伝える", async () => {
  await withServer(
    () => new Response(BODY),
    async (pack, cache) => {
      // 誰も待っていないポート
      const url = "http://127.0.0.1:1/0.vvm";
      await assert.rejects(
        fetchVoicevox(true, [{ ...pack, url }], cache),
        /取得できませんでした[^]*127\.0\.0\.1:1\/0\.vvm[^]*check と shot/,
      );
    },
  );
});
