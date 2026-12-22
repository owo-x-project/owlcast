import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { fetchVoicevox, type Package } from "../src/voice/fetch.ts";

const sha256 = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");

/** 手元の HTTP サーバーから、zip でも tar でもないファイル 1 つを配る */
async function withServer(
  respond: (count: number) => Response,
  run: (pack: Package, cache: string, count: () => number) => Promise<void>,
) {
  let count = 0;
  const server = Deno.serve(
    { port: 0, onListen: () => {}, onError: () => new Response(null, { status: 500 }) },
    () => respond(++count),
  );
  const cache = await Deno.makeTempDir();
  const pack = {
    name: "model-1",
    url: `http://localhost:${server.addr.port}/0.vvm`,
    sha256: sha256(BODY),
  };
  try {
    await run(pack, cache, () => count);
  } finally {
    await server.shutdown();
    await Deno.remove(cache, { recursive: true });
  }
}

const BODY = new TextEncoder().encode("音声モデル");
const fileIn = (dir: string) => `${dir}/model-1/0.vvm`;

// owldex-test: distribution.voicevox-consent
Deno.test("同意がなければ取得せず、規約の場所と大きさを伝える", async () => {
  await withServer(() => new Response(BODY), async (pack, cache, count) => {
    await assert.rejects(fetchVoicevox(false, [pack], cache), /規約[^]*https:[^]*MB/);
    assert.equal(count(), 0);
  });
});

// owldex-test: distribution.verified-download
Deno.test("取得したものを置き、次からは同意も通信もなしで使う", async () => {
  await withServer(() => new Response(BODY), async (pack, cache, count) => {
    const dir = await fetchVoicevox(true, [pack], cache);
    assert.deepEqual(await Deno.readFile(fileIn(dir)), BODY);
    assert.equal(await fetchVoicevox(false, [pack], cache), dir);
    assert.equal(count(), 1);
  });
});

Deno.test("チェックサムが違えば、消して止まり、何が合わなかったかを伝える", async () => {
  await withServer(() => new Response("書き換えられたもの"), async (pack, cache) => {
    await assert.rejects(fetchVoicevox(true, [pack], cache), /チェックサム[^]*0\.vvm/);
    const left = [...Deno.readDirSync(cache)].flatMap((
      e,
    ) => [...Deno.readDirSync(`${cache}/${e.name}`)]);
    assert.deepEqual(left, []);
  });
});

Deno.test("途中で切れた取得は、もう一度呼べばやり直せる", async () => {
  const cut = () =>
    new Response(
      new ReadableStream({
        start: (c) => c.enqueue(BODY.subarray(0, 4)),
        pull: (c) => c.error(new Error("切断")),
      }),
    );
  await withServer((n) => n === 1 ? cut() : new Response(BODY), async (pack, cache) => {
    await assert.rejects(fetchVoicevox(true, [pack], cache));
    const dir = await fetchVoicevox(true, [pack], cache);
    assert.deepEqual(await Deno.readFile(fileIn(dir)), BODY);
  });
});

Deno.test("取得している間に、ほかの voice が先に置いていたら、それを使う", async () => {
  let placed = "";
  const respond = () => {
    Deno.mkdirSync(placed, { recursive: true });
    Deno.writeTextFileSync(`${placed}/0.vvm`, "先に置かれたもの");
    return new Response(BODY);
  };
  await withServer(respond, async (pack, cache) => {
    placed = `${cache}/voicevox/${pack.name}`;
    const dir = await fetchVoicevox(true, [pack], cache);
    assert.equal(await Deno.readTextFile(fileIn(dir)), "先に置かれたもの");
    assert.deepEqual([...Deno.readDirSync(dir)].map(({ name }) => name), [pack.name]);
  });
});

Deno.test("配布元が誤りを返したら、置かずに止まる", async () => {
  await withServer(() => new Response("ない", { status: 404 }), async (pack, cache) => {
    await assert.rejects(fetchVoicevox(true, [pack], cache), /404/);
    assert.ok(!existsSync(fileIn(`${cache}/voicevox`)));
  });
});
