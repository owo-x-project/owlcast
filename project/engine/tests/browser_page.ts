import { findBrowser, openBrowser } from "../src/check/browser.ts";

const KEYS: Record<string, { code: string; windowsVirtualKeyCode: number; text?: string }> = {
  Enter: { code: "Enter", windowsVirtualKeyCode: 13, text: "\r" },
  " ": { code: "Space", windowsVirtualKeyCode: 32, text: " " },
  Tab: { code: "Tab", windowsVirtualKeyCode: 9 },
};
type Point = [number, number];

/** ページを開き、人と同じようにマウスとキーで動かす */
export async function openPage(html: string) {
  const browser = await openBrowser(findBrowser()!, html);
  const { call } = browser;
  const run = async <T = unknown>(expression: string): Promise<T> => {
    const { result, exceptionDetails } = await call("Runtime.evaluate", {
      expression,
      awaitPromise: true,
      returnByValue: true,
    });
    if (exceptionDetails) {
      throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text);
    }
    return result.value;
  };
  const mouse = (type: string, [x, y]: Point, more = {}) =>
    call("Input.dispatchMouseEvent", { type, x, y, button: "left", clickCount: 1, ...more });
  /** 見えている枠の [左, 上, 右, 下] */
  const box = (selector: string) =>
    run<[number, number, number, number]>(
      `(({left, top, right, bottom}) => [left, top, right, bottom])(document.querySelector(${
        JSON.stringify(selector)
      }).getBoundingClientRect())`,
    );
  const center = async (selector: string): Promise<Point> => {
    const [left, top, right, bottom] = await box(selector);
    return [(left + right) / 2, (top + bottom) / 2];
  };
  const page = {
    call,
    run,
    box,
    center,
    capture: browser.capture,
    close: browser.close,
    async move(to: Point) {
      await mouse("mouseMoved", to, { button: "none" });
    },
    async click(target: string | Point) {
      const at = typeof target === "string" ? await center(target) : target;
      await page.move(at);
      await mouse("mousePressed", at, { buttons: 1 });
      await mouse("mouseReleased", at);
    },
    async drag(from: Point, to: Point) {
      await page.move(from);
      await mouse("mousePressed", from, { buttons: 1 });
      for (const p of [0.25, 0.5, 0.75, 1]) {
        const at: Point = [from[0] + (to[0] - from[0]) * p, from[1] + (to[1] - from[1]) * p];
        await mouse("mouseMoved", at, { buttons: 1 });
      }
      await mouse("mouseReleased", to);
    },
    async wheel(at: Point, deltaY: number) {
      // ヘッドレスでは、ホイールがページに届かないことがある。待たない聞き手を足すと、必ず届く
      await run(`addEventListener("wheel", () => {}, { passive: true })`);
      await mouse("mouseWheel", at, { button: "none", deltaX: 0, deltaY });
    },
    async key(key: string) {
      await call("Input.dispatchKeyEvent", { type: "keyDown", key, ...KEYS[key] });
      await call("Input.dispatchKeyEvent", { type: "keyUp", key, ...KEYS[key] });
    },
    /** 図とカードの動き（0.24 秒）が終わるまで待つ。遅いマシンでも足りるよう、ページの中で描き直しを待つ */
    async still() {
      await run(`(async () => {
        const frame = () => new Promise((done) => requestAnimationFrame(done));
        await new Promise((done) => setTimeout(done, 300));
        await frame();
        await frame();
        const moving = document.getAnimations().filter(({ effect, playState }) =>
          playState === "running" && effect.getComputedTiming().endTime !== Infinity);
        await Promise.allSettled(moving.map(({ finished }) => finished));
        await frame();
      })()`);
    },
    /** expression が真になるまで待つ */
    async until(expression: string) {
      for (let i = 0; i < 100; i++) {
        if (await run(`!!(${expression})`)) return;
        await new Promise((done) => setTimeout(done, 50));
      }
      throw new Error(`待っても真になりません：${expression}`);
    },
  };
  return page;
}
export type Page = Awaited<ReturnType<typeof openPage>>;

/** ブラウザーを使うテスト。失敗しても、ブラウザーを閉じる */
export function pageTest(name: string, html: () => string, test: (page: Page) => Promise<void>) {
  Deno.test({
    name,
    ignore: !findBrowser(),
    fn: async () => {
      const page = await openPage(html());
      try {
        await test(page);
      } finally {
        await page.close();
      }
    },
  });
}
