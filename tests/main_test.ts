import assert from "node:assert/strict";
import { cpSync, existsSync } from "node:fs";
import { cacheDir } from "../src/voice/fetch.ts";
import { makeClips } from "../src/voice/clips.ts";
import { GUIDES, orderSystem } from "./guides.ts";

/** 解説とキャッシュを一時の場所に置いて、コマンドを呼ぶ */
async function withProject(
  run: (
    owlcast: (...args: string[]) => Promise<{ code: number; text: string }>,
    dir: string,
    cache: string,
  ) => Promise<void>,
) {
  const dir = Deno.makeTempDirSync();
  cpSync(GUIDES, `${dir}/docs/guides`, { recursive: true });
  const env = { HOME: dir, LOCALAPPDATA: dir, XDG_CACHE_HOME: dir, NO_COLOR: "1" };
  const cache = cacheDir(env);
  try {
    await run(
      async (...args) => {
        const output = await new Deno.Command(Deno.execPath(), {
          args: ["run", "-A", "--cached-only", new URL("../src/main.ts", import.meta.url).pathname]
            .concat(args),
          cwd: dir,
          env: { ...env, DENO_DIR: Deno.env.get("DENO_DIR") ?? DENO_DIR },
        }).output();
        const text = new TextDecoder().decode(output.stderr) +
          new TextDecoder().decode(output.stdout);
        return { code: output.code, text };
      },
      dir,
      cache,
    );
  } finally {
    Deno.removeSync(dir, { recursive: true });
  }
}
/** HOME を替えても、取得済みの依存を使う */
const DENO_DIR = JSON.parse(
  new TextDecoder().decode(
    new Deno.Command(Deno.execPath(), { args: ["info", "--json"] }).outputSync().stdout,
  ),
).denoDir;

const silent = () => Promise.resolve({ speak: () => new Int16Array(24000), close: () => {} });

Deno.test("export は、声がそろっていれば HTML を書く", async () => {
  await withProject(async (owlcast, dir, cache) => {
    await makeClips(orderSystem(), cache, silent);
    const { code, text } = await owlcast("export", "order-system", "-o", "out.html");
    assert.equal(code, 0, text);
    assert.match(Deno.readTextFileSync(`${dir}/out.html`), /^<!DOCTYPE html>/);
  });
});

Deno.test("export は、声のない文があれば、すべて挙げて、HTML を書かない", async () => {
  await withProject(async (owlcast, dir) => {
    const { code, text } = await owlcast("export", "order-system", "-o", "out.html");
    assert.equal(code, 1);
    assert.match(text, /注文のボタンを[^]*受付が注文を[^]*そのあと注文処理が/);
    assert.ok(!existsSync(`${dir}/out.html`));
  });
});

Deno.test("データの問題は、ファイルと行を付けて、すべて出す", async () => {
  await withProject(async (owlcast, dir) => {
    const file = `docs/guides/order-system/guide.yaml`;
    const old = Deno.readTextFileSync(`${dir}/${file}`);
    Deno.writeTextFileSync(`${dir}/${file}`, old.replace("kind: onboarding", "kind: x\nextra: 1"));
    for (const args of [["export", "order-system", "-o", "out.html"], ["voice", "order-system"]]) {
      const { code, text } = await owlcast(...args);
      assert.equal(code, 1);
      assert.ok(text.includes(`${file}:2: `) && text.includes(`${file}:3: `), text);
    }
  });
});

Deno.test("voice は、同意の引数がなければ、VOICEVOX を取得せずに規約を示す", async () => {
  await withProject(async (owlcast, _dir, cache) => {
    const { code, text } = await owlcast("voice", "order-system");
    assert.equal(code, 1);
    assert.match(text, /利用規約[^]*--accept-voicevox-terms/);
    assert.ok(!existsSync(`${cache}/voicevox`));
  });
});

Deno.test("使い方が違えば、使い方を示して止まる", async () => {
  await withProject(async (owlcast) => {
    for (const args of [[], ["export", "order-system"], ["voice"], ["voice", "x", "--no"], ["y"]]) {
      const { code, text } = await owlcast(...args);
      assert.equal(code, 2, args.join(" "));
      assert.match(text, /使い方/);
    }
  });
});
