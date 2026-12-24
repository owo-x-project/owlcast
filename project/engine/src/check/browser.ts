import { Buffer } from "node:buffer";
import { type ChildProcess, spawn } from "node:child_process";
import { existsSync, rmSync } from "node:fs";
import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import process from "node:process";
import { setTimeout as delay } from "node:timers/promises";
import { pathToFileURL } from "node:url";

/** 画像の大きさ。検査で見込む画面の幅に合わせる */
const [WIDTH, HEIGHT] = [1280, 720];
const START_SECONDS = 30;
const CLOSE_SECONDS = 5;
const MAX_SHOTS = 10;
/** これより長い一時フォルダでは、中に作るソケットのパスが Linux の上限を超え、ブラウザーが起動しない */
const MAX_TEMP_BYTES = 62;
/** 途中で止められたときも、ブラウザーと一時フォルダを片付ける */
const SIGNALS: NodeJS.Signals[] = process.platform === "win32" ? ["SIGINT"] : ["SIGINT", "SIGTERM"];

const APPS = {
  linux: [
    ["google-chrome", "google-chrome-stable"],
    ["chromium", "chromium-browser"],
    ["microsoft-edge", "microsoft-edge-stable"],
    ["brave", "brave-browser"],
  ].flat(),
  darwin: ["Google Chrome", "Chromium", "Microsoft Edge", "Brave Browser"],
  win32: [
    "Google\\Chrome\\Application\\chrome.exe",
    "Chromium\\Application\\chrome.exe",
    "Microsoft\\Edge\\Application\\msedge.exe",
    "BraveSoftware\\Brave-Browser\\Application\\brave.exe",
  ],
};

/** 入っている Chrome 系のブラウザー。なければ undefined */
export function findBrowser(
  os: NodeJS.Platform = process.platform,
  env: Record<string, string | undefined> = process.env,
  exists: (file: string) => boolean = existsSync,
): string | undefined {
  // Windows の環境変数は、ProgramFiles のように大文字と小文字が混ざった名前で返る
  if (os === "win32") {
    env = Object.fromEntries(Object.entries(env).map(([key, value]) => [key.toUpperCase(), value]));
  }
  const own = env.OWLCAST_BROWSER;
  if (own) {
    if (exists(own)) return own;
    throw new Error(`環境変数 OWLCAST_BROWSER のファイルが見つかりません：${own}`);
  }
  const files =
    os === "win32"
      ? APPS.win32.flatMap((app) =>
          [env.PROGRAMFILES, env["PROGRAMFILES(X86)"], env.LOCALAPPDATA].flatMap((dir) =>
            dir ? [`${dir}\\${app}`] : [],
          ),
        )
      : os === "darwin"
        ? APPS.darwin.flatMap((app) =>
            ["", env.HOME].map((dir) => `${dir}/Applications/${app}.app/Contents/MacOS/${app}`),
          )
        : APPS.linux.flatMap((app) =>
            (env.PATH ?? "")
              .split(":")
              .filter(Boolean)
              .map((dir) => `${dir}/${app}`),
          );
  return files.find(exists);
}

export type Browser = {
  /** 場面と時刻を指して、画像（PNG）にする */
  capture(scene: number, time: number, option: string | null): Promise<Uint8Array>;
  /** 別のページを開き、その全体を画像（PNG）にする。この後は capture を呼べない */
  sheet(html: string): Promise<Uint8Array>;
  close(): Promise<void>;
};

/** 続けて 2 枚が同じになるまで撮り直す */
export async function settled(shoot: () => Promise<Uint8Array>): Promise<Uint8Array> {
  let before = await shoot();
  for (let i = 1; i < MAX_SHOTS; i++) {
    const shot = await shoot();
    if (shot.length === before.length && shot.every((byte, at) => byte === before[at])) return shot;
    before = shot;
  }
  throw new Error(
    `画像が定まりません。${MAX_SHOTS} 枚撮っても、続けて同じ画像になりませんでした。もう一度試してください`,
  );
}

/**
 * Windows では、ブラウザーが終わった直後のファイルをまだ消せないことがあるので、消せるまで試す。
 */
export async function removeBusy(
  dir: string,
  remove = () => rmSync(dir, { recursive: true, force: true }),
  wait = 200,
) {
  let reason: unknown;
  for (let i = 0; i < 50; i++) {
    try {
      return remove();
    } catch (error) {
      reason = error;
      await delay(wait);
    }
  }
  // できた画像まで無駄にしないよう、失敗にはしない
  console.error(`一時フォルダを消せませんでした：${dir}（${(reason as Error).message}）`);
}

const notStarted = (reason: string) => new Error(`ブラウザーを起動できませんでした。\n${reason}`);

/** Windows の .cmd などは、error で届かず、spawn がその場で投げる */
function start(...args: Parameters<typeof spawn>): ChildProcess {
  try {
    return spawn(...args);
  } catch (error) {
    throw notStarted((error as Error).message);
  }
}

/** ヘッドレスのブラウザーを 1 つ起動し、エクスポートと同じページを開く。call は、ページへの命令を送る */
export async function openBrowser(
  file: string,
  html: string,
): Promise<Browser & { call(method: string, params?: object): Promise<Reply> }> {
  // ユーザーの使っているブラウザーの設定に触らないよう、設定の置き場も一時のものにする
  const dir = await mkdtemp(join(tmpdir(), "owlcast-shot-"));
  await writeFile(`${dir}/page.html`, html);
  const long =
    process.platform === "linux" && new TextEncoder().encode(tmpdir()).length > MAX_TEMP_BYTES;
  let child: ChildProcess | undefined;
  let ended: Promise<unknown> | undefined;
  let connecting: Promise<Send> | undefined;
  const close = async () => {
    // ファイルが起動用のスクリプトだと、それを止めても本体が残る。つながってから、本体に閉じさせる
    const closed = connecting?.then((send) => send("Browser.close")).then(() => ended);
    const limit = () => delay(CLOSE_SECONDS * 1000, null, { ref: false });
    // Ctrl+C はブラウザーにも届く。接続が切れても、自分の一時フォルダを片付け終えるのを待つ
    await Promise.race([closed?.catch(() => ended), limit()]);
    // 接続や標準エラーが残ると、owlcast が終われない
    connecting?.then(
      (send) => send.close(),
      () => {},
    );
    child?.stderr?.destroy();
    child?.kill();
    await Promise.race([ended, limit()]);
    child?.kill("SIGKILL");
    await ended;
    await removeBusy(dir);
  };
  let closing: Promise<void> | undefined;
  const quit = () => {
    for (const signal of SIGNALS) process.off(signal, stop);
    return (closing ??= close());
  };
  const stop = () => quit().finally(() => process.exit(1));
  for (const signal of SIGNALS) process.on(signal, stop);
  try {
    child = start(
      file,
      [
        "--headless=new",
        "--remote-debugging-port=0",
        `--user-data-dir=${dir}/profile`,
        "--no-first-run",
        "--no-default-browser-check",
        // 更新を取りに行き、一時フォルダに残していく
        "--disable-component-update",
        "--hide-scrollbars",
        "about:blank",
      ],
      {
        env: long ? { ...process.env, TMPDIR: "/tmp" } : process.env,
        stdio: ["ignore", "ignore", "pipe"],
      },
    );
    const listening = Promise.withResolvers<string>();
    const failed = (reason: string) => listening.reject(notStarted(reason));
    // 起動できなかったことは、例外ではなく error で届く
    child.on("error", ({ message }) => failed(message));
    // ブラウザーは、標準エラーに接続先の URL を出す。後の出力も、詰まらないよう読み続ける
    let text = "";
    child.stderr!.setEncoding("utf8").on("data", (part: string) => {
      text = (text + part).slice(-10_000);
      const address = text.match(/DevTools listening on (ws:\S+)\s/)?.[1];
      if (address) listening.resolve(address);
    });
    // close は、終わって、標準エラーも読み終えたときに届く
    ended = new Promise((done) => child!.once("close", done));
    ended.then(() => failed(text.trim()));
    const timer = setTimeout(
      () => listening.reject(new Error(`ブラウザーが ${START_SECONDS} 秒で起動しませんでした`)),
      START_SECONDS * 1000,
    );
    connecting = listening.promise.finally(() => clearTimeout(timer)).then(connect);
    const call = await connecting;
    // つながった直後は、まだページがないことがある
    const findPage = async () => {
      const { targetInfos } = await call("Target.getTargets");
      return targetInfos.find((target: { type: string }) => target.type === "page");
    };
    let page = await findPage();
    for (const end = Date.now() + START_SECONDS * 1000; !page && Date.now() < end; ) {
      await delay(50);
      page = await findPage();
    }
    const { sessionId } = await call("Target.attachToTarget", {
      targetId: page.targetId,
      flatten: true,
    });
    const inPage = async (expression: string) => {
      const { result, exceptionDetails } = await call(
        "Runtime.evaluate",
        { expression, awaitPromise: true, returnByValue: true },
        sessionId,
      );
      if (exceptionDetails) {
        throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text);
      }
      return result.value;
    };
    const resize = (width: number, height: number) =>
      call(
        "Emulation.setDeviceMetricsOverride",
        { width, height, deviceScaleFactor: 1, mobile: false },
        sessionId,
      );
    const navigate = (name: string) =>
      // 一緒に待つ。別々に待つと、途中で接続が切れたときに、片方の失敗でプロセスごと落ちる
      Promise.all([
        call.once("Page.loadEventFired"),
        call("Page.navigate", { url: pathToFileURL(`${dir}/${name}`).href }, sessionId),
      ]);
    // 描き終わる前に撮ると、大きい図の一部が描かれないまま写ることがある
    const drawn = () =>
      inPage(`new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))`);
    await resize(WIDTH, HEIGHT);
    // 動きを減らす設定のパソコンでも、同じ見た目で撮る
    await call(
      "Emulation.setEmulatedMedia",
      {
        features: [{ name: "prefers-reduced-motion", value: "no-preference" }],
      },
      sessionId,
    );
    await call("Page.enable", {}, sessionId);
    await navigate("page.html");
    const capture = async () => {
      const { data } = await call("Page.captureScreenshot", { format: "png" }, sessionId);
      return Buffer.from(data, "base64");
    };
    // 起動して最初の 1 枚は、画面の一部が並んだ壊れた画像になることがあるので、捨てる。
    // 負荷が高いと続けて壊れるので、背景の止まる show の後でも、始めの 1 枚は定まるまで撮り直す
    await capture();
    let first = true;
    return {
      async capture(scene, time, option) {
        const args = [scene, time, option ?? undefined].map((value) => JSON.stringify(value));
        await inPage(`owlcast.show(${args.join(",")})`);
        await drawn();
        const shot = await (first ? settled(capture) : capture());
        first = false;
        return shot;
      },
      async sheet(html) {
        await writeFile(`${dir}/sheet.html`, html);
        await navigate("sheet.html");
        await inPage("Promise.all([...document.images].map((image) => image.decode()))");
        const { width, height } = await inPage("document.body.getBoundingClientRect().toJSON()");
        await resize(Math.ceil(width), Math.ceil(height));
        await drawn();
        return settled(capture);
      },
      close: quit,
      call: (method, params) => call(method, params, sessionId),
    };
  } catch (error) {
    await quit();
    throw error;
  }
}

// biome-ignore lint/suspicious/noExplicitAny: 応答の形は、命令ごとに違う
type Reply = any;
type Send = {
  (method: string, params?: object, sessionId?: string): Promise<Reply>;
  once(event: string): Promise<void>;
  close(): void;
};

/** Chrome DevTools Protocol（ブラウザーを外から操作する決まり）でつなぐ */
async function connect(address: string): Promise<Send> {
  const socket = new WebSocket(address);
  const waiting = new Map<number | string, PromiseWithResolvers<Reply>>();
  const fail = () => {
    for (const { reject } of waiting.values()) reject(new Error("ブラウザーとの接続が切れました"));
    waiting.clear();
  };
  const opened = Promise.withResolvers<Reply>();
  waiting.set("open", opened);
  socket.onopen = () => opened.resolve(null);
  socket.onclose = fail;
  socket.onerror = fail;
  socket.onmessage = ({ data }) => {
    const { id, method, result, error } = JSON.parse(data);
    const key = id ?? method;
    if (error) waiting.get(key)?.reject(new Error(error.message));
    else waiting.get(key)?.resolve(result);
    waiting.delete(key);
  };
  await opened.promise;
  waiting.delete("open");
  let last = 0;
  const wait = (key: number | string) => {
    const reply = Promise.withResolvers<Reply>();
    waiting.set(key, reply);
    return reply.promise;
  };
  const send = (method: string, params: object = {}, sessionId?: string) => {
    if (socket.readyState !== WebSocket.OPEN) {
      return Promise.reject(new Error("ブラウザーとの接続が切れました"));
    }
    const reply = wait(++last);
    socket.send(JSON.stringify({ id: last, method, params, sessionId }));
    return reply;
  };
  return Object.assign(send, { once: wait, close: () => socket.close() });
}
