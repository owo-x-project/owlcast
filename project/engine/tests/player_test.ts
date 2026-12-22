import assert from "node:assert/strict";
import { exportHtml } from "../src/export/html.ts";
import type { Guide } from "../src/model/types.ts";
import { lineKey, spokenLines } from "../src/voice/clips.ts";
import { encodeWebm } from "../src/voice/webm.ts";
import { type Page, pageTest } from "./browser_page.ts";
import { orderRenewal, orderSystem } from "./guides.ts";

/**
 * 時計を手で動かすページ。advance(秒) で進める。
 * どの文も 1 秒で、ブラウザーは、自動再生を止めるときと同じように声を断る
 */
function htmlOf(...guides: Guide[]) {
  // 文より短いと、読み込みが終わったときに再生の位置が縮み、時計が戻る
  const second = encodeWebm(new Int16Array(24000));
  const clips = new Map(
    guides.flatMap((guide) => spokenLines(guide).map((line) => [lineKey(guide, line), second])),
  );
  const probe = `<script>{
    let now = 1000;
    performance.now = () => now;
    HTMLMediaElement.prototype.play = () =>
      Promise.reject(new DOMException("", "NotAllowedError"));
    const frame = () => new Promise((done) => requestAnimationFrame(done));
    globalThis.advance = async (seconds) => {
      now += seconds * 1000;
      await frame();
      await frame();
    };
    globalThis.subtitle = () => document.querySelector("#subtitle").textContent;
    globalThis.current = () => document.querySelector("#toc [aria-current=true]").textContent;
    globalThis.focused = () => {
      const { activeElement: on, body } = document;
      return on === body ? "" : on.textContent || on.ariaLabel || "";
    };
  }</script>`;
  return exportHtml(guides, clips, () => 1).replace("<head>", `<head>${probe}`);
}
const renewal = () => htmlOf(orderRenewal());
const texts = (guide: Guide, item: string) =>
  guide.items[item].scenes.flatMap(({ lines }) => lines.map(({ text }) => text));
const playing = (page: Page) => page.run<boolean>("owlcast.clock.playing");
const subtitle = (page: Page) => page.run<string>("subtitle()");
const current = (page: Page) => page.run<string>("current()");
const option = (page: Page) =>
  page.run<string>("document.querySelector('#options [aria-pressed=true]').textContent");
/** 止まるまで進め、通った字幕を順に返す */
const playOut = (page: Page) =>
  page.run<string[]>(`(async () => {
    const seen = [subtitle()];
    for (let i = 0; i < 2000 && owlcast.clock.playing; i++) {
      await advance(0.3);
      if (seen.at(-1) !== subtitle()) seen.push(subtitle());
    }
    return seen;
  })()`);
/** 名前の部品にフォーカスが移るまで Tab を押す */
async function tabTo(page: Page, name: string) {
  for (let i = 0; i < 60; i++) {
    await page.key("Tab");
    if ((await page.run<string>("focused()")).includes(name)) return;
  }
  assert.fail(`Tab で「${name}」に届かない`);
}

// owldex-test: viewer.silent-voice
pageTest("声が鳴らないと印が出て、押すとその文の頭から鳴らし直す", renewal, async (page) => {
  const shown = () => page.run<boolean>(`!!document.querySelector("#unmute").offsetWidth`);
  /** 次からの再生の結果。name がなければ鳴る */
  const answer = (name?: string) =>
    page.run(
      `HTMLMediaElement.prototype.play = () => ${
        name ? `Promise.reject(new DOMException("", "${name}"))` : "Promise.resolve()"
      }`,
    );
  assert.equal(await shown(), false);
  // 鳴り始める前に止めただけなら、出さない
  await answer("AbortError");
  await page.click("#play");
  await page.run("advance(0.1)");
  assert.equal(await shown(), false);
  await page.click("#play");
  await answer("NotAllowedError");
  await page.click("#play");
  await page.run("advance(1.3)"); // 2 文目の途中
  assert.equal(await shown(), true);
  const [line, before] = [await subtitle(page), await page.run<number>("owlcast.clock.now()")];
  await page.run("advance(0.4)");
  await answer();
  await page.click("#unmute");
  assert.equal(await subtitle(page), line);
  assert.equal(await playing(page), true);
  assert.ok(Math.abs(await page.run<number>("owlcast.clock.now()") - 1.32) < 0.01, `${before}`);
  await page.run("advance(0.1)");
  assert.equal(await shown(), false);
  // 声の形が読めないときも出す
  await answer("NotSupportedError");
  await page.key("ArrowRight");
  await page.run("advance(0.1)");
  assert.equal(await shown(), true);
});

// owldex-test: viewer.subtitle
pageTest(
  "声を止めるブラウザーでも、本編の字幕が最後まで順に進み、項目に見終わった印が付く",
  renewal,
  async (page) => {
    const guide = orderRenewal();
    await page.click("#play");
    assert.deepEqual(await playOut(page), guide.main.flatMap((item) => texts(guide, item)));
    assert.deepEqual(
      await page.run(`[...document.querySelectorAll("#toc [data-look]")].map((row) =>
        [row.dataset.look, row.ariaDescription])`),
      [
        ["circle-check", "見終わった項目"],
        ["circle-check", "見終わった項目"],
        ["play", "見終わった項目"],
        ["circle", ""],
      ],
    );
  },
);

// owldex-test: viewer.main-and-deep-dives
pageTest("深掘りは、目次から選んだ項目だけを流す", renewal, async (page) => {
  const guide = orderRenewal();
  // 本編 3 つの次
  await page.run(`document.querySelectorAll("#toc li button")[3].scrollIntoView()`);
  await page.click(`#toc ul:last-child button`);
  assert.match(await current(page), /処理が止まったら0:\d\d/);
  assert.equal(await playing(page), false);
  await page.click("#play");
  assert.deepEqual(await playOut(page), texts(guide, "outage"));
});

pageTest("画面の並びは、検査が見込む大きさと同じになる", renewal, async (page) => {
  const [left, top, right, bottom] = await page.box("#figure");
  assert.deepEqual([right - left, bottom - top], [968, 480]);
  // 字幕の 1 行に 35 文字入る
  assert.ok(await page.run("document.querySelector('#subtitle').clientWidth >= 700"));
});

// owldex-test: viewer.self-evident
pageTest("キーボードだけで、目次を選び、再生と停止、場面の移動ができる", renewal, async (page) => {
  await tabTo(page, "切り替えの進め方");
  await page.key("Enter");
  assert.match(await current(page), /切り替えの進め方/);
  await tabTo(page, "再生");
  // ボタンの上のスペースが二重に働くと、再生してすぐ止まる
  await page.key(" ");
  assert.equal(await playing(page), true);
  await page.key(" ");
  assert.equal(await playing(page), false);
  await page.key("ArrowRight");
  assert.match(await current(page), /残っていること/);
  await page.key("ArrowLeft");
  await page.key("ArrowLeft");
  assert.match(await current(page), /2 つの案の違い/);
  assert.equal(
    await page.run("document.querySelector('#ticks [aria-current=step]').ariaLabel"),
    "場面 3 / 3",
  );
});

pageTest("マウスで押した後のスペースは、再生と停止になる", renewal, async (page) => {
  await page.click("#toc li:last-child button");
  const before = await current(page);
  await page.key(" ");
  assert.equal(await playing(page), true);
  await page.run("advance(0.5)");
  await page.key(" ");
  assert.equal(await playing(page), false);
  assert.equal(await current(page), before);
});

// owldex-test: viewer.speed
pageTest(
  "速さは 8 つから選び、選んだ後のスペースと左右の矢印は再生と場面に効く",
  renewal,
  async (page) => {
    const rate = () => page.run<number>("owlcast.clock.rate");
    const shown = () =>
      page.run<string>("document.querySelector('#rate').selectedOptions[0].textContent");
    assert.deepEqual(
      await page.run("[...document.querySelector('#rate').options].map((o) => o.textContent)"),
      ["0.25×", "0.5×", "0.75×", "1.0×", "1.25×", "1.5×", "1.75×", "2.0×"],
    );
    assert.deepEqual([await rate(), await shown()], [1, "1.0×"]);

    // 選択欄を開くキーは、OS で違う。選んだ後と同じく、フォーカスを残したまま値を変える
    await page.run(`(() => {
      const rate = document.querySelector("#rate");
      rate.focus();
      rate.value = "1.25";
      rate.dispatchEvent(new Event("change"));
    })()`);
    assert.deepEqual([await rate(), await shown()], [1.25, "1.25×"]);
    await page.key(" ");
    assert.equal(await playing(page), true);
    await page.key(" ");
    assert.equal(await playing(page), false);
    const before = await current(page);
    const scene = () =>
      page.run<number>(
        "[...document.querySelectorAll('#ticks button')].findIndex((t) => t.ariaCurrent === 'step')",
      );
    const from = await scene();
    await page.key("ArrowRight");
    assert.notDeepEqual([await current(page), await scene()], [before, from]);
    assert.equal(await rate(), 1.25);
  },
);

/** 背景の動き。[秒, 動かす値, くり返し, 24 等分した時刻の位置] */
const drifts = (page: Page) =>
  page.run<[number, string[], boolean, [number, number][]][]>(`document.getAnimations()
    .filter(({ effect }) => effect.target === document.body && effect.pseudoElement)
    .map((animation) => {
      const { effect } = animation;
      const frames = effect.getKeyframes().map(
        ({ offset, computedOffset, easing, composite, ...values }) => values);
      const { duration, iterations } = effect.getTiming();
      return [
        duration / 1000,
        [...new Set(frames.flatMap(Object.keys))],
        iterations === Infinity,
        Array.from({ length: 25 }, (_, i) => {
          // 最後の 1 つは、くり返す直前
          animation.currentTime = duration * Math.min(i / 24, 0.9999);
          const style = getComputedStyle(document.body, effect.pseudoElement);
          const { e, f } = new DOMMatrix(style.transform);
          return [e, f];
        }),
      ];
    })`);

// owldex-test: viewer.living-background
pageTest(
  "背景は、位置だけを止まらずにゆっくり動かし、継ぎ目なくくり返す",
  renewal,
  async (page) => {
    const found = await drifts(page);
    assert.ok(found.length);
    for (const [seconds, moved, endless, places] of found) {
      assert.ok(seconds >= 20 && seconds <= 40, `${seconds} 秒`);
      assert.deepEqual(moved, ["transform"]);
      assert.ok(endless);
      const far = (a: number[], b: number[]) => Math.hypot(a[0] - b[0], a[1] - b[1]);
      assert.ok(far(places[0], places[24]) < 1, "始めと終わりがずれる");
      const steps = places.slice(1).map((place, i) => far(places[i], place));
      assert.ok(Math.min(...steps) > Math.max(...steps) / 2, `途中で止まる：${steps}`);
    }
  },
);

// owldex-test: viewer.living-background
pageTest("動きを減らす設定と、画像にするときは、背景を止める", renewal, async (page) => {
  await page.call("Emulation.setEmulatedMedia", {
    features: [{ name: "prefers-reduced-motion", value: "reduce" }],
  });
  assert.deepEqual(await drifts(page), []);
  await page.call("Emulation.setEmulatedMedia", {
    features: [{ name: "prefers-reduced-motion", value: "no-preference" }],
  });
  assert.ok((await drifts(page)).length);
  await page.run("owlcast.show(0, 0, null)");
  assert.deepEqual(await drifts(page), []);
});

// owldex-test: viewer.options
pageTest("案を切り替えると、場面と時刻は変わらず、図がその案になる", renewal, async (page) => {
  const labels = () =>
    page.run<string>(
      "[...document.querySelectorAll('#map .name')].map((e) => e.textContent).join()",
    );
  const before = [await subtitle(page), await labels()];
  assert.equal(await option(page), "まとめて置く");
  await page.click("#options button:last-child");
  assert.equal(await option(page), "分けて置く");
  // 押した直後はカーソルが上にある。それでも、選んだ姿に見える
  assert.equal(
    await page.run(
      `getComputedStyle(document.querySelector("#options [aria-pressed=true]")).backgroundColor`,
    ),
    "rgb(27, 37, 64)",
  );
  assert.equal(await subtitle(page), before[0]);
  assert.notEqual(await labels(), before[1]);
  // 2 文目の台詞が「まとめて置く」を見せてから「分けて置く」に替える
  await page.click("#options button");
  await page.click("#play");
  await page.run("advance(1.4)");
  await page.run("advance(1.3)");
  assert.equal(await option(page), "分けて置く");
  await page.key("ArrowRight");
  await page.key("ArrowLeft");
  assert.equal(await option(page), "まとめて置く");
});

// owldex-test: viewer.annotations
pageTest("上の段と字幕の横のボタンでカードが開き、閉じると続きから進む", renewal, async (page) => {
  const card = () => page.run<string | null>("document.querySelector('.card')?.textContent");
  await page.key(" ");
  await page.run("advance(0.5)");
  await page.click("#premises");
  assert.match((await card())!, /国内の注文だけを扱う/);
  assert.equal(await playing(page), false);
  await page.key("Escape");
  assert.equal(await card(), undefined);
  assert.equal(await playing(page), true);
  // 開いているときの再生のボタンは、閉じて再生する
  await page.click("#open-items");
  assert.match((await card())!, /海外からの注文/);
  await page.click("#play");
  assert.equal(await card(), undefined);
  assert.equal(await playing(page), true);
  await page.key(" ");
  await page.click("#proof");
  assert.match((await card())!, /作り直しの要件/);
  await page.key("Escape");
  assert.equal(await playing(page), false);

  // 分けて置く案の場面。2 文目に用語、3 文目に質問
  await page.key("ArrowRight");
  await page.key(" ");
  await page.run("advance(1.4)");
  await page.key(" ");
  assert.equal(
    await page.run("getComputedStyle(document.querySelector('#ask')).visibility"),
    "hidden",
  );
  await page.click(".term");
  assert.match((await card())!, /届いた注文を順番に/);
  assert.equal(await page.run("document.querySelector('#bar').className"), "", "すべての文も出た");
  await page.key("Escape");
  await page.key(" ");
  await page.run("advance(1.4)");
  await page.key(" ");
  await page.click("#ask");
  assert.match((await card())!, /待ち行列がいっぱいになったら/);
});

pageTest("キーボードだけで、カードを開いて閉じられる", renewal, async (page) => {
  await tabTo(page, "目的と前提");
  await page.key(" ");
  assert.ok(await page.run("!!document.querySelector('.card')"));
  assert.equal(await playing(page), false);
  await page.key("Escape");
  assert.ok(await page.run("!document.querySelector('.card')"));
  assert.match(await page.run<string>("focused()"), /目的と前提/);
});

pageTest(
  "カードの中にフォーカスがあっても、スペースと左右の矢印は、カードを閉じて再生と場面の移動をする",
  renewal,
  async (page) => {
    const card = () => page.run<boolean>(`!!document.querySelector(".card")`);
    const inside = () => page.run(`!!document.activeElement.closest(".card")`);
    const scene = () => page.run(`document.querySelector("#ticks [aria-current=step]").ariaLabel`);
    await page.click("#premises");
    assert.ok(await inside());
    await page.key(" ");
    assert.deepEqual([await card(), await playing(page)], [false, true]);
    await page.key(" ");
    const before = await scene();
    for (const [key, moved] of [["ArrowRight", true], ["ArrowLeft", false]] as const) {
      await page.click("#premises");
      await page.key("Tab"); // ボタンの上でも、矢印は場面の移動
      await page.key(key);
      assert.equal(await card(), false);
      assert.equal(await scene() !== before, moved);
    }
    // ボタンの上のスペースは、そのボタンを押すだけで、再生しない
    await page.click("#premises");
    await page.key("Tab");
    await page.key(" ");
    assert.deepEqual([await card(), await playing(page)], [false, false]);
  },
);

pageTest("根拠のない決め事と見込みを、字幕の横に示す", renewal, async (page) => {
  const basis = () => page.run<string>("document.querySelector('#basis').textContent");
  assert.equal(await basis(), "");
  await page.click("#toc ul li:nth-child(2) button");
  await page.key(" ");
  await page.run("advance(1.4)");
  assert.equal(await basis(), "決め事");
});

pageTest(
  "止めているときに字幕を押すと、場面のすべての文を話す人の色で出し、再生すると戻る",
  renewal,
  async (page) => {
    const lines = () => page.run<number>("document.querySelectorAll('#subtitle p').length");
    const [, , , bottom] = await page.box("#bar");
    // 押せることを、印で示す
    const sign = () =>
      page.run<string>(`getComputedStyle(document.querySelector("#all .icon")).visibility`);
    assert.equal(await sign(), "visible");
    await page.click([600, 620]);
    assert.equal(await lines(), 5);
    const box = await page.box("#bar");
    assert.equal(box[3], bottom);
    assert.ok(box[1] >= 0 && box[1] < 560, "上に伸びていない");
    assert.deepEqual(
      await page.run(
        "[...new Set([...document.querySelectorAll('#subtitle p')].map((p) => getComputedStyle(p).color))]",
      ),
      ["rgb(213, 242, 176)", "rgb(244, 146, 184)"],
    );
    await page.key(" ");
    assert.equal(await lines(), 1);
    assert.equal(await sign(), "hidden");
    // 再生している間は、押しても出ない
    await page.click([600, 620]);
    assert.equal(await lines(), 1);
  },
);

// owldex-test: viewer.current-spot
pageTest("動きの pulse で、上の段のボタンに輪が出る", renewal, async (page) => {
  const ring = (id: string) =>
    page.run<string>(`getComputedStyle(document.querySelector("${id}"), "::after").opacity`);
  assert.deepEqual([await ring("#options"), await ring("#premises")], ["1", "1"]);
  assert.equal(await ring("#open-items"), "0");
  // 並んだ 2 つを同時に光らせても、輪は重ならず、図にも掛からない
  const [ring1, ring2] = await page.run<{ right: number; left: number; bottom: number }[]>(
    `["#premises", "#options"].map((id) => {
      const box = document.querySelector(id).getBoundingClientRect();
      const out = -parseFloat(getComputedStyle(document.querySelector(id), "::after").left);
      return { left: box.left - out, right: box.right + out, bottom: box.bottom + out };
    })`,
  );
  assert.ok(ring1.right < ring2.left, `${ring1.right} と ${ring2.left}`);
  assert.ok(ring1.bottom <= (await page.box("#figure"))[1]);
});

// owldex-test: viewer.export-selection
pageTest(
  "まとめると、解説の名前から選んだ解説の目次と案だけが出る",
  () => htmlOf(orderRenewal(), orderSystem()),
  async (page) => {
    const rows = () =>
      page.run<string[]>(
        "[...document.querySelectorAll('#toc [data-look]')].map((e) => e.textContent)",
      );
    assert.equal((await rows()).length, 4);
    await page.click("#play");
    await page.click("#toc .guides li:last-child button");
    assert.equal(await playing(page), false);
    assert.equal((await rows()).length, 1);
    assert.match(await current(page), /注文が届いたとき/);
    // 案も未決事項もない解説
    for (const id of ["#options", "#open-items"]) {
      assert.equal(
        await page.run(`getComputedStyle(document.querySelector("${id}")).display`),
        "none",
      );
    }
    await page.key("ArrowLeft");
    assert.match(await current(page), /注文が届いたとき/, "前の解説へ移った");
    await page.key(" "); // マウスで選んだ後なので、再生になる
    assert.deepEqual(await playOut(page), texts(orderSystem(), "receive-order"));
    // キーボードで選ぶと、目次を作り直しても、フォーカスは選んだ解説に残る
    await tabTo(page, "作り直す計画");
    await page.key("Enter");
    assert.match(await page.run<string>("focused()"), /作り直す計画/);
    assert.equal((await rows()).length, 4);
    assert.equal(await option(page), "まとめて置く");
  },
);

pageTest("長い目次でも、今の項目が見える所まで送る", () => {
  const guide = orderRenewal();
  const items = Array.from({ length: 30 }, (_, i) => `more-${i}`);
  for (const item of items) guide.items[item] = guide.items.release;
  guide["deep-dives"] = [{ group: "ほか", items }];
  return htmlOf(guide);
}, async (page) => {
  for (let i = 0; i < 25; i++) await page.key("ArrowRight");
  const [, top, , bottom] = await page.box("#toc [aria-current=true]");
  assert.ok(top >= 0 && bottom <= 720, `${top} から ${bottom}`);
});
