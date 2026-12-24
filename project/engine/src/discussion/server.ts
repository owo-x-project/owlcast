// owldex-impl: discussion.growing-page
// owldex-impl: discussion.this-computer-only
// owldex-impl: discussion.stop
import { createHash } from "node:crypto";
import { once } from "node:events";
import { readFileSync, statSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { SAVED, type Saved } from "../viewer/live.ts";

/** 図が届いたら自動で再生するよう、見終わって止まっていることにする */
const WAITED: Saved = {
  item: "",
  scene: "",
  time: 0,
  ended: true,
  switched: false,
  own: { zoom: 1, x: 0, y: 0 },
  all: false,
  rate: 1,
  options: {},
  seen: [],
  cards: [],
  opened: {},
};

/** 最初の図を待つページ。色と書体は DESIGN.md に従う */
const WAITING = `<!DOCTYPE html>
<html lang="ja">
<head>
<meta charset="utf-8">
<title>壁打ち</title>
<style>
body {
  display: grid;
  place-items: center;
  height: 100vh;
  margin: 0;
  background: #f1f4f9;
  color: #1b2540;
  font: 700 20px/32px "Hiragino Sans", "Noto Sans JP", "Noto Sans CJK JP", "BIZ UDPGothic", Meiryo,
    system-ui, sans-serif;
}
</style>
</head>
<body>
<p>最初の図を待っています</p>
<script>
async function ask() {
  try {
    const reply = await fetch("/version");
    if (!reply.ok || !(await reply.text()) || document.hidden) return;
  } catch {
    return; // サーバーが答えなければ、次にまた聞く
  }
  sessionStorage.setItem("${SAVED}", ${JSON.stringify(JSON.stringify(WAITED))});
  location.reload();
}
setInterval(ask, 1000);
document.addEventListener("visibilitychange", ask);
</script>
</body>
</html>
`;

/** ページと、その版。別々に読むと、間に書き換わったときに食い違う */
function read(file: string): { html: string; version: string } {
  try {
    const html = readFileSync(file, "utf8");
    return { html, version: createHash("sha256").update(html).digest("hex").slice(0, 16) };
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    return { html: "", version: "" };
  }
}

/** ページの中身から求める版。ファイルがなければ空の文字 */
export function versionOf(file: string): string {
  return read(file).version;
}

/** file は page.html のパス。なくてもよい */
export async function startServer(file: string): Promise<{ url: string; close(): Promise<void> }> {
  let host = "";
  const answer = (method?: string, path?: string, asked?: string): [number, string?, string?] => {
    // ほかの Web サイトが、名前の解決先を 127.0.0.1 に変えて読むのを防ぐ
    if (asked !== host) return [403];
    if (method !== "GET") return [405];
    if (path !== "/" && path !== "/version") return [404];
    try {
      const { html, version } = read(file);
      if (path === "/version") return [200, version, "text/plain"];
      const page = version ? html.replace("<html", `<html data-version="${version}"`) : WAITING;
      return [200, page, "text/html"];
    } catch {
      return [500];
    }
  };
  // Host のない要求も、Node.js に任せず 403 で断る
  const server = createServer({ requireHostHeader: false }, ({ method, url, headers }, reply) => {
    const [status, body = "", type = "text/plain"] = answer(method, url, headers.host);
    reply.writeHead(status, {
      "Cache-Control": "no-store",
      "Content-Type": `${type}; charset=utf-8`,
    });
    reply.end(body);
  });
  await once(server.listen(0, "127.0.0.1"), "listening");
  host = `127.0.0.1:${(server.address() as AddressInfo).port}`;
  return {
    url: `http://${host}/`,
    close: () =>
      new Promise((done) => {
        server.close(() => done());
        // 開いたままのページの接続を待つと、止まらない
        server.closeAllConnections();
      }),
  };
}

/** 図がこれだけ届かなければ、壁打ちは終わったと見なす */
const IDLE = 2 * 60 * 60_000;

/**
 * 始めてから、または最後の図が届いてから 2 時間たつと、stop を 1 度呼ぶ。file は page.html のパス。
 * 開いたままのページは版を聞き続けるので、要求が来ているかでは決めない
 */
export function stopWhenIdle(file: string, stop: () => void): void {
  const started = Date.now();
  const timer = setInterval(() => {
    const delivered = statSync(file, { throwIfNoEntry: false })?.mtimeMs ?? 0;
    if (Date.now() - Math.max(started, delivered) < IDLE) return;
    clearInterval(timer);
    stop();
  }, 60_000);
  // 先にサーバーが止まったら、待たずに終わる
  timer.unref();
}
