import assert from "node:assert/strict";
import { once } from "node:events";
import { mkdtempSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { request } from "node:http";
import { connect } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setImmediate } from "node:timers/promises";
import { runInNewContext } from "node:vm";
import { onTestFinished, test, vi } from "vitest";
import { openCommand } from "../src/discussion/open.ts";
import { startServer, stopWhenIdle, versionOf } from "../src/discussion/server.ts";
import { readSaved, resume } from "../src/viewer/live.ts";

const PAGE = '<!DOCTYPE html>\n<html lang="ja">\n<body>図</body>\n</html>\n';

/** 一時のフォルダの page.html を返すサーバー。page.html はまだない */
async function serving() {
  const dir = mkdtempSync(join(tmpdir(), "owlcast-test-"));
  const file = join(dir, "page.html");
  const server = await startServer(file);
  onTestFinished(async () => {
    await server.close();
    rmSync(dir, { recursive: true });
  });
  return { ...server, dir, file, port: Number(new URL(server.url).port) };
}

/** fetch と違い、パスを直さず、Host も変えられる */
async function ask(port: number, path: string, method = "GET", host = `127.0.0.1:${port}`) {
  const headers = host ? { host } : {};
  const sent = request({ host: "127.0.0.1", port, path, method, headers, setHost: false });
  const [reply] = await once(sent.end(), "response");
  let body = "";
  for await (const chunk of reply.setEncoding("utf8")) body += chunk;
  assert.equal(reply.headers["cache-control"], "no-store");
  return { status: reply.statusCode as number, body };
}

// owldex-test: discussion.growing-page
test("page.html がなければ待つページを、あればその中身を返す", async () => {
  const { port, file } = await serving();
  const waiting = await ask(port, "/");
  assert.equal(waiting.status, 200);
  assert.match(waiting.body, /<body>\s*<p>最初の図を待っています<\/p>/);
  assert.deepEqual(await ask(port, "/version"), { status: 200, body: "" });

  writeFileSync(file, PAGE);
  const { status, body } = await ask(port, "/");
  assert.equal(status, 200);
  assert.equal(body.replace(/ data-version="[^"]*"/, ""), PAGE);
});

// owldex-test: discussion.growing-page
test("page.html が変わると版が変わり、同じ中身なら変わらない", async () => {
  const { port, file } = await serving();
  const version = async () => {
    const { body } = await ask(port, "/version");
    assert.equal(body, versionOf(file));
    return body;
  };
  assert.equal(await version(), "");
  writeFileSync(file, PAGE);
  const first = await version();
  assert.match(first, /^\w+$/);
  writeFileSync(file, PAGE);
  assert.equal(await version(), first);
  writeFileSync(file, PAGE.replace("図", "表"));
  assert.notEqual(await version(), first);
});

// owldex-test: discussion.growing-page
test("返したページの data-version は、そのときの版と同じ", async () => {
  const { port, file } = await serving();
  writeFileSync(file, PAGE);
  const { body } = await ask(port, "/");
  assert.ok(body.includes(`<html data-version="${versionOf(file)}" lang="ja">`), body);
});

// owldex-test: discussion.this-computer-only
test("ほかのパス、ほかの Host、POST を断る", async () => {
  const { port, dir, file } = await serving();
  writeFileSync(file, PAGE);
  writeFileSync(join(dir, "guide.yaml"), "title: 秘密\n");
  const refused: [number, string, string?, string?][] = [
    [404, "/guide.yaml"],
    [404, "/../guide.yaml"],
    [404, "/page.html"],
    [405, "/", "POST"],
    [405, "/version", "POST"],
    [403, "/", "GET", "example.com"],
    [403, "/version", "GET", "example.com"],
    [403, "/", "GET", `example.com:${port}`],
    [403, "/", "GET", "127.0.0.1"],
    [403, "/", "GET", ""],
  ];
  for (const [status, ...args] of refused) {
    assert.deepEqual(await ask(port, ...args), { status, body: "" }, args.join(" "));
  }
});

// owldex-test: discussion.this-computer-only
test("127.0.0.1 のほかのアドレスでは、待ち受けない", async () => {
  const { port } = await serving();
  // すべてのアドレスで待ち受けていれば、127.0.0.2 でもつながる
  const socket = connect(port, "127.0.0.2");
  onTestFinished(() => void socket.destroy());
  await assert.rejects(once(socket, "connect"));
});

test("page.html を読めなくても、待つページにせず、サーバーも止めない", async () => {
  const dir = mkdtempSync(join(tmpdir(), "owlcast-test-"));
  // フォルダは、ファイルとして読めない
  const { url, close } = await startServer(dir);
  const port = Number(new URL(url).port);
  assert.deepEqual(await ask(port, "/"), { status: 500, body: "" });
  assert.deepEqual(await ask(port, "/version"), { status: 500, body: "" });
  await close();
  rmSync(dir, { recursive: true });
});

// owldex-test: discussion.stop
test("つながったままの相手がいても、サーバーを止められる", async () => {
  const { port, file, close } = await serving();
  writeFileSync(file, PAGE + "x".repeat(50_000_000));
  // 何も送らない、途中まで送った、返したものを読み終えない
  const sockets = [
    "",
    "GET / HTTP/1.1\r\n",
    `GET / HTTP/1.1\r\nHost: 127.0.0.1:${port}\r\n\r\n`,
  ].map((text) => {
    const socket = connect(port, "127.0.0.1").on("error", () => {});
    if (text) socket.write(text);
    return socket;
  });
  await Promise.all(sockets.slice(0, 2).map((socket) => once(socket, "connect")));
  await once(sockets[2], "readable");
  await close();
  for (const socket of sockets) socket.destroy();
  await assert.rejects(ask(port, "/"));
});

// owldex-test: discussion.stop
test("始めてから、または最後の図が届いてから 2 時間たつと、1 度だけ止める", () => {
  const dir = mkdtempSync(join(tmpdir(), "owlcast-test-"));
  onTestFinished(() => rmSync(dir, { recursive: true }));
  onTestFinished(() => void vi.useRealTimers());
  const file = join(dir, "page.html");
  const deliver = () => {
    writeFileSync(file, PAGE);
    utimesSync(file, new Date(), new Date());
  };
  const after = (minutes: number) => {
    vi.advanceTimersByTime(minutes * 60_000);
    return stops;
  };
  let stops = 0;
  vi.useFakeTimers({ toFake: ["Date", "setInterval", "clearInterval"] });

  // 図が 1 つも届かないとき
  stopWhenIdle(file, () => stops++);
  assert.equal(after(119), 0);
  assert.equal(after(1), 1);
  assert.equal(after(300), 1);

  // 前の日の図だけがあるときも、始めてから数える
  deliver();
  after(24 * 60);
  stops = 0;
  stopWhenIdle(file, () => stops++);
  assert.equal(after(119), 0);
  deliver();
  assert.equal(after(119), 0);
  assert.equal(after(1), 1);
});

// owldex-test: discussion.no-interruption
test("待つページは、画面に出ていて図が届いたら、見終わったことにして読み込み直す", async () => {
  const { port, url } = await serving();
  const [, script] = (await ask(port, "/")).body.match(/<script>(.*)<\/script>/s)!;
  const kept = new Map<string, string>();
  const reply = { ok: true, body: "" };
  let reloads = 0;
  let onVisible = () => {};
  let onSecond = () => {};
  const document = {
    hidden: false,
    addEventListener(type: string, listener: () => void) {
      assert.equal(type, "visibilitychange");
      onVisible = listener;
    },
  };
  runInNewContext(script, {
    document,
    sessionStorage: { setItem: (name: string, text: string) => kept.set(name, text) },
    location: { reload: () => reloads++ },
    setInterval(listener: () => void, wait: number) {
      assert.equal(wait, 1000);
      onSecond = listener;
    },
    async fetch(path: string) {
      assert.equal(new URL(path, url).pathname, "/version");
      if (reply.body === "切れた") throw new TypeError("Failed to fetch");
      return { ok: reply.ok, text: async () => reply.body };
    },
  });
  const after = async (event: () => void, change: Partial<typeof reply & typeof document>) => {
    Object.assign(reply, change);
    Object.assign(document, change);
    event();
    await setImmediate();
    return reloads;
  };
  assert.equal(await after(onSecond, { body: "" }), 0);
  assert.equal(await after(onSecond, { body: "切れた" }), 0);
  assert.equal(await after(onSecond, { body: "誤り", ok: false }), 0);
  assert.equal(await after(onSecond, { body: "1a", ok: true, hidden: true }), 0);
  assert.equal(kept.size, 0);
  assert.equal(await after(onVisible, { hidden: false }), 1);

  const saved = readSaved(kept.get("owlcast") ?? null);
  assert.ok(saved);
  const now = resume({ first: "1", second: "2" }, ["first", "second"], saved);
  assert.deepEqual([now.item, now.at, now.play], ["first", "start", true]);
});

// owldex-test: discussion.growing-page
test("OS ごとに、ブラウザーを開くコマンドが変わる", () => {
  const url = "http://127.0.0.1:4000/";
  assert.deepEqual(openCommand(url, "linux"), ["xdg-open", url]);
  assert.deepEqual(openCommand(url, "darwin"), ["open", url]);
  assert.deepEqual(openCommand(url, "win32"), ["cmd", "/c", "start", "", url]);
});
