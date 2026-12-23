// owldex-test: viewer.current-spot
// owldex-test: viewer.annotations
import assert from "node:assert/strict";
import { exportHtml } from "../src/export/html.ts";
import { type Page, pageTest } from "./browser_page.ts";
import { loadFiles, orderRenewal, script, small } from "./guides.ts";

const html = () => exportHtml([orderRenewal()], new Map(), () => 3);
/** two-plans/large と outage/stop の、目次での番号 */
const [LARGE, STOP] = [1, 6];
const show = (page: Page, scene: number, time: number) =>
  page.run(`owlcast.show(${scene}, ${time}, "large")`);
const text = (page: Page, selector: string) =>
  page.run<string>(`document.querySelector(${JSON.stringify(selector)})?.textContent ?? ""`);
/** 時計だけを進めて描き直す */
const seek = (page: Page, time: number) =>
  page.run(`owlcast.clock.seek(${time}); dispatchEvent(new Event("resize"))`);
const node = (name: string) => `.hit[aria-label^="${name}"]`;
const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1.5, `${a} と ${b}`);

pageTest(
  "マークを押すと中身が出て、閉じるとマークにフォーカスが戻り、開いた印が付く",
  html,
  async (page) => {
    await show(page, LARGE, 9.3);
    assert.equal(await text(page, ".mark.opened"), "");
    await page.click(".mark.reason");
    assert.ok((await text(page, ".card")).includes("注文処理を受付から分ける"));
    assert.equal(await text(page, ".mark.opened"), "理由");
    await page.until(`document.querySelector(".card")`);
    await page.click(`.card [aria-label="閉じる"]`);
    assert.equal(await text(page, ".card"), "");
    // マウスで開いたときは、次のスペースが再生に効くよう、フォーカスを残さない
    const focused = () => page.run(`document.activeElement.matches(".mark.reason")`);
    assert.equal(await focused(), false);
    await page.run(`document.querySelector(".mark.reason").focus()`);
    await page.key("Enter");
    await page.click(`.card [aria-label="閉じる"]`);
    assert.equal(await focused(), true);
    // 場面を替えて図を作り直しても、開いた印は残る
    await show(page, STOP, 1);
    await show(page, LARGE, 9.3);
    assert.equal(await text(page, ".mark.opened"), "理由");
  },
);

pageTest("マークとノードを、Enter とスペースで押せる", html, async (page) => {
  await show(page, LARGE, 9.3);
  for (const key of ["Enter", " "]) {
    await page.run(`document.querySelector(".mark.risk").focus()`);
    await page.key(key);
    assert.notEqual(await text(page, ".card"), "", `「${key}」で開かない`);
    await page.click(`.card [aria-label="閉じる"]`);
  }
  await page.run(`document.querySelector('${node("決済会社")}').focus()`);
  await page.key("Enter");
  assert.ok((await text(page, "#subtitle")).includes("何を決めればいいのだ"));
});

pageTest("再生中にマークを押すと止まり、閉じると続きから再生する", html, async (page) => {
  await show(page, LARGE, 6.8);
  const playing = () => page.run<boolean>("owlcast.clock.playing");
  await page.click("#play");
  assert.equal(await playing(), true);
  await page.click(".mark.reason");
  assert.equal(await playing(), false);
  const stopped = await page.run<number>("owlcast.clock.now()");
  await page.click(`.card [aria-label="閉じる"]`);
  assert.equal(await playing(), true);
  assert.ok(await page.run<number>("owlcast.clock.now()") - stopped < 1);
});

pageTest(
  "ノードを押すと、話している最初の場面へ移る。話さないノードは押せない",
  html,
  async (page) => {
    await show(page, STOP, 5);
    await page.click(node("待ち行列"));
    assert.ok((await text(page, "#subtitle")).includes("分けて置くと、混んだときは"));
    assert.equal(await page.run(`document.querySelector('${node("利用者")}')`), null);
  },
);

pageTest("まだ出していないノードは、押せず、Tab でも止まらない", html, async (page) => {
  const hidden = `getComputedStyle(document.querySelector('${node("予備")}')).visibility`;
  const mark = `getComputedStyle(document.querySelector(".mark.open-item")).visibility`;
  await show(page, STOP, 1);
  assert.deepEqual([await page.run(hidden), await page.run(mark)], ["hidden", "hidden"]);
  await show(page, STOP, 5);
  assert.deepEqual([await page.run(hidden), await page.run(mark)], ["visible", "visible"]);
});

pageTest("図をドラッグで動かし、ホイールで拡大と縮小ができる", html, async (page) => {
  await show(page, LARGE, 9.3);
  const before = await page.box(node("待ち行列"));
  await page.drag([500, 100], [600, 150]);
  const moved = await page.box(node("待ち行列"));
  near(moved[0] - before[0], 100);
  near(moved[1] - before[1], 50);
  // 指している所は動かない
  const at = await page.center(node("待ち行列"));
  await page.wheel(at, -200);
  await page.until(
    `document.querySelector('${node("待ち行列")}').getBoundingClientRect().width > ${
      moved[2] - moved[0] + 10
    }`,
  );
  const center = await page.center(node("待ち行列"));
  near(center[0], at[0]);
  near(center[1], at[1]);
  await page.wheel(at, 200);
  await page.until(
    `document.querySelector('${node("待ち行列")}').getBoundingClientRect().width < ${
      moved[2] - moved[0] + 2
    }`,
  );
});

pageTest("ホイールの拡大は、少しずつ進み、次の寄りが始まるとやめる", html, async (page) => {
  await show(page, LARGE, 9.3);
  const width = `document.querySelector('${node("待ち行列")}').getBoundingClientRect().width`;
  const before = await page.run<number>(width);
  const at = await page.center(node("待ち行列"));
  await page.run(`{
    globalThis.widths = [];
    const watch = () => { widths.push(${width}); requestAnimationFrame(watch); };
    requestAnimationFrame(watch);
  }`);
  await page.wheel(at, -200);
  await page.until(`${width} > ${before * 1.349}`);
  const widths = await page.run<number[]>("widths");
  assert.ok(widths.some((w) => w > before * 1.01 && w < before * 1.33), "途中の大きさがない");
  assert.ok(widths.every((w, i) => !i || w >= widths[i - 1] - 0.01), "大きさが戻った");
  // 4 文目の寄りが終わった所では、台本の映し方に戻っている
  await show(page, LARGE, 12.3);
  const target = await page.box(node("待ち行列"));
  await show(page, LARGE, 9.3);
  await page.wheel(at, -200);
  await seek(page, 12.3);
  await page.still();
  (await page.box(node("待ち行列"))).forEach((side, i) => near(side, target[i]));
});

pageTest("ピンチの動きは、そのままの倍率で図に伝わる", html, async (page) => {
  await show(page, LARGE, 9.3);
  const width = `document.querySelector('${node("待ち行列")}').getBoundingClientRect().width`;
  const before = await page.run<number>(width);
  const pinch = (deltaY: number) =>
    page.run(`document.querySelector("#map").dispatchEvent(new WheelEvent("wheel",
      { deltaY: ${deltaY}, ctrlKey: true, clientX: 600, clientY: 300, cancelable: true }))`);
  // Chrome は、1.2 倍に広げる動きを -100 × ln(1.2) で送る
  await pinch(-100 * Math.log(1.2));
  await page.still();
  near(await page.run<number>(width), before * 1.2);
});

pageTest("マークやノードの上からドラッグしても、押したことにしない", html, async (page) => {
  await show(page, LARGE, 9.3);
  const line = await text(page, "#subtitle");
  for (const target of [".mark.reason", node("受付")]) {
    const from = await page.center(target);
    // 離す所も同じノードの上
    await page.drag(from, [from[0] + 12, from[1] + 6]);
  }
  assert.equal(await text(page, ".card"), "");
  assert.equal(await text(page, "#subtitle"), line);
  // その後のクリックは効く
  await page.click(".mark.reason");
  assert.notEqual(await text(page, ".card"), "");
});

pageTest("動かした図は、次の寄りが始まると、台本の映し方に戻る", html, async (page) => {
  // 4 文目（9.96 秒）で寄る
  await show(page, LARGE, 12.3);
  const target = await page.box(node("待ち行列"));
  await show(page, LARGE, 8.3);
  const before = await page.box(node("待ち行列"));
  await page.drag([500, 100], [560, 200]);
  await seek(page, 9.3);
  near((await page.box(node("待ち行列")))[0], before[0] + 60);
  await seek(page, 12.3);
  const after = await page.box(node("待ち行列"));
  after.forEach((side, i) => near(side, target[i]));
  // 寄りの途中で動かしたら、次の寄りまでそのままにする
  await show(page, LARGE, 10.1);
  await page.drag([500, 100], [560, 200]);
  await seek(page, 12.3);
  near((await page.box(node("待ち行列")))[0], target[0] + 60);
});

const TABLE =
  "type: table\ntitle: 表\ncolumns:\n  - {id: x, label: 列}\nrows:\n  - {id: r, label: 行, cells: [値]}\n";

/** 表とメモを重ね、ノードを明るくする解説。リスクのマークからカードを開く */
function covered(...first: string[]) {
  const { guide, problems } = loadFiles({
    "demo/scripts/item.yaml": script([...first, "focus: [a, b]", "spotlight: [a, b]"], []),
    "demo/risks.yaml": "down:\n  title: 止まる\n  text: 代わりがない\n  at: [map.a]\n",
    "demo/figures/list.yaml": TABLE,
  });
  assert.deepEqual(problems, []);
  return exportHtml([guide!], new Map(), () => 3);
}
const notes = ["note: {title: 題}", "note: {title: 題}", "note: {title: 題}"];
for (
  const [name, first] of [
    ["カードだけ", []],
    ["メモとカード", notes],
    ["表とカード", ["show: list"]],
    ["表とメモとカード", ["show: list", ...notes]],
  ] as const
) {
  pageTest(
    `話しているノードは、重ねたものの下に入らない：${name}`,
    () => covered(...first),
    async (page) => {
      await show(page, 0, 2);
      const wide = await page.box(node("受付"));
      await page.click(".mark.risk");
      await page.still();
      const over = ["card", "board", "note"].map((name) =>
        `document.getElementsByClassName("${name}")`
      );
      const found = await page.run(`(() => {
      const box = (e) => e.getBoundingClientRect();
      const covers = [${over.map((e) => `...${e}`).join(",")}];
      const lit = [...document.querySelectorAll(".node.lit")].filter((e) =>
        e.closest("[opacity]").getAttribute("opacity") > 0).map((e) => e.querySelector("rect"));
      if (lit.length !== 2) return "明るいノードが " + lit.length;
      const hits = lit.flatMap((e) => covers.filter((c) =>
        box(e).right > box(c).left && box(e).left < box(c).right &&
        box(e).bottom > box(c).top && box(e).top < box(c).bottom).map((c) => c.className));
      const [card] = document.getElementsByClassName("card");
      const under = [...document.getElementsByClassName("note")].filter((e) =>
        box(e).right > box(card).left);
      return [...hits, ...under.map(() => "メモがカードに隠れる")].join();
    })()`);
      assert.equal(found, "");
      await page.run(`document.querySelector('.card [aria-label="閉じる"]').click()`);
      await page.still();
      (await page.box(node("受付"))).forEach((side, i) => near(side, wide[i]));
    },
  );
}

// owldex-test: viewer.boards
pageTest("表の行を話しているときにカードを開いても、表とメモを隠さない", () => {
  const { guide } = loadFiles({
    "demo/scripts/item.yaml": script(
      ["show: list", "highlight: r", ...notes],
      [],
    ),
    "demo/risks.yaml": "down:\n  title: 止まる\n  text: 代わりがない\n  at: [map.a]\n",
    "demo/figures/list.yaml": TABLE,
  });
  // 2 つ目の場面は、単独の表
  const [scene] = guide!.items.item.scenes;
  guide!.items.item.scenes.push({ ...scene, id: "two", figure: "list" });
  scene.lines.pop();
  return exportHtml([guide!], new Map(), () => 3);
}, async (page) => {
  const covered = () =>
    page.run(`(() => {
      const box = (e) => e.getBoundingClientRect();
      const meets = (a, b) => box(a).right > box(b).left && box(a).left < box(b).right &&
        box(a).bottom > box(b).top && box(a).top < box(b).bottom;
      const [board, card] = [".board", ".card"].map((name) => document.querySelector(name));
      return [
        ...meets(board, card) ? ["表がカードに"] : [],
        ...[...document.querySelectorAll(".note")].filter((e) => meets(e, board) || meets(e, card))
          .map(() => "メモが"),
      ].join();
    })()`);
  await show(page, 0, 2);
  const before = await page.box(".board");
  await page.click(".mark.risk");
  await page.still();
  assert.equal(await covered(), "");
  await show(page, 1, 2);
  assert.equal(await covered(), "");
  await page.click(`.card [aria-label="閉じる"]`);
  await show(page, 0, 2);
  await page.still();
  assert.deepEqual(await page.box(".board"), before);
});

const common = () => {
  const rename = (text: string) =>
    text.replaceAll("id: b,", "id: constructor,").replaceAll("to: b}", "to: constructor}")
      .replaceAll("from: b,", "from: constructor,");
  const { guide, problems } = loadFiles({
    "demo/scripts/item.yaml": script(["focus: [a, constructor]"], ["show: list"]),
    "demo/figures/map.yaml": rename(small("figures/map.yaml")),
    "demo/figures/list.yaml": TABLE.replace("id: r,", "id: constructor,"),
  });
  assert.deepEqual(problems, []);
  return exportHtml([guide!], new Map(), () => 3);
};
pageTest("constructor という名前のノードと行も、ほかと同じように描く", common, async (page) => {
  await show(page, 0, 2);
  const look = (selector: string) =>
    page.run<string>(`[...document.querySelectorAll('${selector}')].map((e) =>
      e.closest("[opacity]").getAttribute("opacity")).join()`);
  assert.equal(await look(".node:not(.lit, .running, .stopped)"), "1,1,1");
  assert.equal(await look(".node.stopped"), "0,0,0");
  assert.equal(await page.run(`document.querySelectorAll(".badge, .spawned").length`), 0);
  await show(page, 0, 5);
  const on = `document.querySelector(".board tbody tr").style.getPropertyValue("--on")`;
  assert.equal(await page.run(on), "0");
});

// owldex-test: viewer.reduced-motion
pageTest("動きを減らす設定では、印を流さず、メモと表を動かさずに出す", html, async (page) => {
  const tokens = `document.querySelectorAll(".token").length`;
  await show(page, LARGE, 3.8);
  assert.equal(await page.run(tokens), 1);
  await page.call("Emulation.setEmulatedMedia", {
    features: [{ name: "prefers-reduced-motion", value: "reduce" }],
  });
  await show(page, LARGE, 3.8);
  assert.equal(await page.run(tokens), 0);
  assert.equal(
    await page.run(`[...document.querySelectorAll(".line.on")].filter((e) =>
      e.getAttribute("opacity") === "1").length`),
    2,
  );
  await page.run(`document.querySelector(".note").style.translate = "0 8px"`);
  assert.equal(
    await page.run(`getComputedStyle(document.querySelector(".note")).translate`),
    "none",
  );
});

// owldex-test: viewer.living-background
pageTest(
  "話していない所は色を引き、どの文字もコントラスト比を 4.5 以上に保つ",
  html,
  async (page) => {
    await show(page, LARGE, 9.3);
    const found = await page.run<[string, number][]>(`(() => {
      const paint = document.createElement("canvas").getContext("2d", { willReadFrequently: true });
      const rgb = (...colors) => {
        paint.clearRect(0, 0, 1, 1);
        for (const color of colors) {
          paint.fillStyle = color;
          paint.fillRect(0, 0, 1, 1);
        }
        return [...paint.getImageData(0, 0, 1, 1).data].slice(0, 3);
      };
      const light = (color) => {
        const [r, g, b] = color.map((c) => c / 255)
          .map((c) => c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
        return 0.2126 * r + 0.7152 * g + 0.0722 * b;
      };
      const ratio = (a, b) => {
        const [low, high] = [light(a), light(b)].sort((x, y) => x - y);
        return (high + 0.05) / (low + 0.05);
      };
      const fill = (e) => getComputedStyle(e).fill;
      const theme = (name) => getComputedStyle(document.documentElement).getPropertyValue(name);
      const veil = getComputedStyle(document.querySelector("#figure")).backgroundColor;
      const drifts = ["--ground", "--drift-blue", "--drift-violet"].map((n) => rgb(theme(n), veil));
      const all = (selector) => [...document.querySelectorAll(selector)];
      return [
        ...all(".node:not(.lit) text").map((e) =>
          [e.textContent, ratio(rgb(fill(e)), rgb(fill(e.parentElement.querySelector("rect"))))]),
        ...all(".frame").map((e) =>
          [e.textContent, ratio(rgb(fill(e.lastChild)), rgb(fill(e.firstChild)))]),
        ...all(".line-label").flatMap((e) =>
          drifts.map((under) => [e.textContent, ratio(rgb(fill(e)), under)])),
      ];
    })()`);
    assert.ok(found.length > 20);
    for (const [name, ratio] of found) assert.ok(ratio >= 4.5, `${name}：${ratio}`);
    // 話している札だけが白い
    const fills = (kind: string) =>
      page.run<string[]>(`[...new Set([...document.querySelectorAll("${kind} > rect")]
        .map((e) => getComputedStyle(e).fill))]`);
    const white = (fill: string) => /^(rgb\(255, 255, 255\)|color\(srgb 1 1 1\))$/.test(fill);
    assert.ok((await fills(".node.lit")).every(white));
    assert.ok(!(await fills(".node:not(.lit, .stopped)")).some(white));
  },
);

/** 右の端の知らせに、リスクのマークが付いた解説 */
const marked = (at: string, ...motions: string[]) => () => {
  const { guide, problems } = loadFiles({
    "demo/scripts/item.yaml": script(motions, []),
    "demo/risks.yaml": `down:\n  title: 止まる\n  text: 代わりがない\n  at: [map.${at}]\n`,
  });
  assert.deepEqual(problems, []);
  return exportHtml([guide!], new Map(), () => 3);
};
const openRisk = async (page: Page) => {
  await page.click(".mark.risk");
  await page.still();
};

// owldex-test: viewer.current-spot
pageTest(
  "カードを開いても、話しているノードが残りの幅に収まるなら、図を小さくしない",
  marked("c", "spotlight: [c]"),
  async (page) => {
    await show(page, 0, 2);
    const [left, , right] = await page.box(node("知らせ"));
    await openRisk(page);
    const moved = await page.box(node("知らせ"));
    near(moved[2] - moved[0], right - left);
    assert.ok(moved[2] < (await page.box(".card"))[0]);
  },
);

pageTest(
  "マークからカードを開くと、話していないノードでも、マークの付いた所が隠れない",
  marked("c", "spotlight: [b]"),
  async (page) => {
    await show(page, 0, 2);
    await openRisk(page);
    const [card] = await page.box(".card");
    // 処理と知らせ。話さないノードは押せないので、札の順で探す
    for (const at of [2, 3]) {
      const [left, , right] = await page.box(`.node:nth-child(${at}) > rect`);
      assert.ok(left >= 296 && right < card, `${at} つ目の札`);
    }
  },
);

pageTest("カードには、枠全体のフォーカスの輪を付けない", html, async (page) => {
  await show(page, LARGE, 9.3);
  await page.run(`document.querySelector("#premises").focus()`);
  await page.key("Enter");
  assert.equal(await page.run(`document.activeElement.className`), "card");
  assert.equal(await page.run(`getComputedStyle(document.activeElement).outlineStyle`), "none");
  await page.key("Tab");
  assert.equal(await page.run(`getComputedStyle(document.activeElement).outlineStyle`), "solid");
});

// owldex-test: viewer.boards
pageTest("折れ線の値の文字に、線を重ねない", () => {
  const values = [[1, 9], [9, 2], [3, 6], [12, 4], [12, 8], [5, 1]];
  const chart = `type: chart\ntitle: 長さ\nform: line\nunit: 秒\nseries:\n` +
    `  - {id: x, label: 前}\n  - {id: y, label: 後}\nitems:\n` +
    values.map((v, i) => `  - {id: r-${i}, label: ${i} 時, values: [${v.join(", ")}]}\n`).join("");
  const { guide, problems } = loadFiles({
    "demo/scripts/item.yaml": script(["highlight: [r-0, r-1, r-2, r-3, r-4, r-5]"], [])
      .replace("figure: map", "figure: list"),
    "demo/figures/list.yaml": chart,
  });
  assert.deepEqual(problems, []);
  return exportHtml([guide!], new Map(), () => 3);
}, async (page) => {
  await show(page, 0, 2);
  const found = await page.run<string>(`(() => {
    const count = document.querySelectorAll(".line-chart polyline").length;
    return [...document.querySelectorAll(".point .value")].filter((text, i) => {
      const { x, y, width, height } = text.getBBox();
      const line = document.querySelectorAll(".line-chart polyline")[i % count];
      return Array.from({ length: 500 }, (_, k) => line.getPointAtLength(line.getTotalLength() * k / 499))
        .some((p) => p.x > x && p.x < x + width && p.y > y + 3 && p.y < y + height - 3);
    }).map((text) => text.textContent).join();
  })()`);
  assert.equal(found, "");
});

const iconMap = () => {
  const { guide, problems } = loadFiles({
    "demo/scripts/item.yaml": script(["spotlight: [a, b]"]),
    "demo/figures/map.yaml": `node-shape: icon\n${small("figures/map.yaml")}`,
  });
  assert.deepEqual(problems, []);
  return exportHtml([guide!], new Map(), () => 3);
};
pageTest(
  "アイコンの形では、後ろに出す面が、アイコンに入る矢じりを隠さない",
  iconMap,
  async (page) => {
    await show(page, 0, 2);
    const order = (above: string, below: string) =>
      page.run<boolean>(`[...document.querySelectorAll('${above}')].every((a) =>
      [...document.querySelectorAll('${below}')].every((b) =>
        b.compareDocumentPosition(a) & Node.DOCUMENT_POSITION_FOLLOWING))`);
    assert.ok(await page.run(`document.querySelectorAll(".node.lit.bare, .line").length > 1`));
    assert.ok(await order(".line", ".node"));
    assert.ok(await order(".hit", ".line"));
  },
);
