// エクスポートした HTML を、実際のブラウザーで再生する。環境変数 OWLCAST_BROWSERS に挙げたものだけを試す。
// どのブラウザーも、WebDriver（ブラウザーを外から操作する標準の決まり）の小さなサーバーを通して操作する。
// owldex-test: viewer.single-file
import assert from "node:assert/strict";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { pathToFileURL } from "node:url";
import { exportHtml } from "../src/export/html.ts";
import { lineKey, spokenLines } from "../src/voice/clips.ts";
import { encodeWebm } from "../src/voice/webm.ts";
import { orderSystem } from "./guides.ts";

const SECONDS = 3;
const BROWSERS: Record<string, { driver: () => string; capabilities: object }> = {
  chrome: {
    driver: () => join(Deno.env.get("CHROMEWEBDRIVER")!, "chromedriver"),
    capabilities: { browserName: "chrome", "goog:chromeOptions": { args: ["--headless=new"] } },
  },
  firefox: {
    driver: () => join(Deno.env.get("GECKOWEBDRIVER")!, "geckodriver"),
    capabilities: { browserName: "firefox", "moz:firefoxOptions": { args: ["-headless"] } },
  },
  safari: {
    driver: () => "/usr/bin/safaridriver",
    capabilities: { browserName: "safari" },
  },
};
const wanted = Deno.env.get("OWLCAST_BROWSERS")?.split(",") ?? [];

/** ドライバーに命令を送る。応答の形は、命令ごとに違う */
// deno-lint-ignore no-explicit-any
async function send(url: string, body?: object): Promise<any> {
  const headers = { "content-type": "application/json" };
  const response = await fetch(
    url,
    body && { method: "POST", headers, body: JSON.stringify(body) },
  );
  const { value } = await response.json();
  assert.ok(response.ok, `${url}：${JSON.stringify(value)}`);
  return value;
}

/** 条件に合うまで待つ。合わなければ、最後の値を添えて失敗する */
async function until<T>(get: () => Promise<T>, ok: (value: T) => boolean): Promise<T> {
  let last: unknown;
  for (const end = Date.now() + 30_000; Date.now() < end; await delay(200)) {
    try {
      const value = await get();
      if (ok(value)) return value;
      last = value;
    } catch (error) {
      last = error;
    }
  }
  throw new Error(`30 秒待っても、条件に合いません：${Deno.inspect(last)}`);
}

type State = { clips: { seconds: number; error: string | null }[]; time: number };
const STATE = `return {
  clips: [...document.querySelectorAll("audio")].map((audio) => {
    audio.preload = "auto";
    return { seconds: audio.duration, error: audio.error && audio.error.message };
  }),
  time: owlcast.clock.now(),
}`;

for (const [name, { driver, capabilities }] of Object.entries(BROWSERS)) {
  Deno.test({
    name: `${name} で開くと、声をすべて読み込めて、再生すると時計が進む`,
    ignore: !wanted.includes(name),
    fn: async () => {
      const guide = orderSystem();
      const clip = encodeWebm(new Int16Array(24000 * SECONDS));
      const lines = spokenLines(guide);
      const html = exportHtml([guide], new Map(lines.map((line) => [lineKey(guide, line), clip])));
      const file = await Deno.makeTempFile({ suffix: ".html" });
      await Deno.writeTextFile(file, html);

      const listener = Deno.listen({ port: 0 });
      const { port } = listener.addr;
      listener.close();
      const process = new Deno.Command(driver(), {
        args: [`--port=${port}`],
        stdout: "null",
        stderr: "null",
      }).spawn();
      const root = `http://localhost:${port}`;
      try {
        await until(() => send(`${root}/status`), ({ ready }) => ready);
        const { sessionId } = await send(`${root}/session`, {
          capabilities: { alwaysMatch: capabilities },
        });
        const session = `${root}/session/${sessionId}`;
        try {
          await send(`${session}/url`, { url: pathToFileURL(file).href });
          const state = (): Promise<State> =>
            send(`${session}/execute/sync`, { script: STATE, args: [] });
          const { clips } = await until(
            state,
            ({ clips }) => clips.every(({ seconds, error }) => seconds || error),
          );
          assert.equal(clips.length, lines.length);
          for (const { seconds, error } of clips) {
            assert.equal(error, null);
            assert.ok(Math.abs(seconds - SECONDS) < 0.1, `長さが ${seconds} 秒`);
          }
          assert.equal((await state()).time, 0);
          const play = await send(`${session}/element`, { using: "css selector", value: "#play" });
          await send(`${session}/element/${Object.values(play)[0]}/click`, {});
          // 1 つ目の文を過ぎるまで進める
          await until(state, ({ time }) => time > SECONDS + 0.5);
        } finally {
          await fetch(session, { method: "DELETE" }).then((response) => response.body?.cancel());
        }
      } finally {
        process.kill();
        await process.status;
        await Deno.remove(file);
      }
    },
  });
}
