import assert from "node:assert/strict";
import { cpSync, existsSync } from "node:fs";
import { cacheDir } from "../src/voice/fetch.ts";
import type { Line } from "../src/model/types.ts";
import { listedItems } from "../src/timeline/events.ts";
import { compileScene, SCENE_GAP } from "../src/timeline/timeline.ts";
import { lineKey, makeClips, readClips } from "../src/voice/clips.ts";
import { webmSeconds } from "../src/voice/webm.ts";
import { addProblems, GUIDES, orderRenewal, orderSystem } from "./guides.ts";

/** 解説とキャッシュを一時の場所に置いて、コマンドを呼ぶ */
async function withProject(
  run: (
    owlcast: (...args: string[]) => Promise<{ code: number; text: string }>,
    dir: string,
    cache: string,
  ) => Promise<void>,
  more: Record<string, string> = {},
) {
  const dir = Deno.makeTempDirSync();
  cpSync(GUIDES, `${dir}/docs/guides`, { recursive: true });
  const env = { HOME: dir, LOCALAPPDATA: dir, XDG_CACHE_HOME: dir, NO_COLOR: "1", ...more };
  const cache = cacheDir(env);
  try {
    await run(
      async (...args) => {
        const output = await new Deno.Command(Deno.execPath(), {
          args: ["run", "-A", "--cached-only", `${import.meta.dirname}/../src/main.ts`]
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

/** どの文も同じ長さの、音のない声 */
const silent = (seconds = 3) => () =>
  Promise.resolve({ speak: () => new Int16Array(24000 * seconds), close: () => {} });

Deno.test("export は、声がそろっていれば HTML を書く", async () => {
  await withProject(async (owlcast, dir, cache) => {
    await makeClips(orderSystem(), cache, silent());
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

// owldex-test: viewer.export-selection
Deno.test("export に解説を並べると、1 つの HTML にまとめる", async () => {
  await withProject(async (owlcast, dir, cache) => {
    for (const guide of [orderSystem(), orderRenewal()]) await makeClips(guide, cache, silent());
    // 同じ解説を 2 度書いても、1 つだけ入れる
    const { code, text } = await owlcast(
      ...["export", "order-system", "order-renewal", "order-system", "-o", "out.html"],
    );
    assert.equal(code, 0, text);
    assert.match(
      Deno.readTextFileSync(`${dir}/out.html`),
      /<title>注文システムの現状、注文システムを作り直す計画<\/title>/,
    );
  });
});

Deno.test("まとめるときに 1 つでも問題があれば、すべての解説の問題を 1 度ずつ出して、HTML を書かない", async () => {
  await withProject(async (owlcast, dir, cache) => {
    await makeClips(orderSystem(), cache, silent());
    const change = (file: string, from: string, to: string) => {
      const path = `${dir}/docs/guides/${file}`;
      const old = Deno.readTextFileSync(path);
      assert.ok(old.includes(from));
      Deno.writeTextFileSync(path, old.replace(from, to));
    };
    const glossary = `${dir}/docs/guides/shared/glossary.yaml`;
    Deno.writeTextFileSync(glossary, Deno.readTextFileSync(glossary) + "空の語: 1\n");
    change("order-system/guide.yaml", "goal:", "gaol: x\ngoal:");
    change("order-renewal/figures/plan-base.yaml", "type: diagram", "type: diagram\nextra: 1");
    const { code, text } = await owlcast(
      ...["export", "order-system", "order-renewal", "-o", "out.html"],
    );
    assert.equal(code, 1);
    for (const file of ["order-system/guide.yaml", "order-renewal/figures/plan-base.yaml"]) {
      assert.ok(text.includes(`docs/guides/${file}:`), text);
    }
    assert.equal(text.match(/shared\/glossary\.yaml:3/g)?.length, 1, text);
    // 声のない解説も挙げる
    assert.match(text, /owlcast voice order-renewal/);
    assert.doesNotMatch(text, /owlcast voice order-system/);
    assert.ok(!existsSync(`${dir}/out.html`));
  });
});

// owldex-test: check.all-problems
Deno.test("check は、声がなくても検査し、読み込みと図と動きの問題を、ファイルと行の順にすべて出す", async () => {
  await withProject(async (owlcast, dir) => {
    const clean = await owlcast("check", "order-system");
    assert.equal(clean.code, 0, clean.text);
    assert.match(clean.text, /問題はありません/);

    const change = (file: string, from: string, to: string) => {
      const path = `${dir}/docs/guides/order-system/${file}`;
      const old = Deno.readTextFileSync(path);
      assert.ok(old.includes(from));
      Deno.writeTextFileSync(path, old.replace(from, to));
    };
    change("scripts/receive-order.yaml", "- flow: user-reception", "- clear: true");
    change("figures/overview.yaml", "[40, 300]", "[30, 300]");
    change("guide.yaml", "goal:", "gaol: x\ngoal:");
    const { code, text } = await owlcast("check", "order-system");
    assert.equal(code, 1);
    const at = (place: string) => text.indexOf(`docs/guides/order-system/${place}: `);
    const order = [
      at("figures/overview.yaml:8"),
      at("guide.yaml:4"),
      at("scripts/receive-order.yaml:10"),
    ];
    assert.ok(order[0] >= 0 && order[0] < order[1] && order[1] < order[2], text);
    assert.match(text, /3 件の問題/);
  });
});

// owldex-test: check.all-problems
Deno.test("問題がたくさんあっても、最後まで出してから止まる", async () => {
  await withProject(async (owlcast, dir) => {
    addProblems(`${dir}/docs/guides`, 3000);
    const { code, text } = await owlcast("check", "order-system");
    assert.equal(code, 1);
    assert.equal(text.trimEnd().split("\n").at(-1), "3000 件の問題があります");
  });
});

// owldex-test: check.length
Deno.test("check は、問題がなければ、本編と深掘りの長さを出す。声がなければ、見込みの幅で出す", async () => {
  await withProject(async (owlcast, _dir, cache) => {
    const before = await owlcast("check", "order-system");
    assert.match(before.text, /本編：\d+ 分 \d+ 秒〜\d+ 分 \d+ 秒の見込み（receive-order /);

    const guide = orderSystem();
    await makeClips(guide, cache, silent(6));
    const after = await owlcast("check", "order-system");
    assert.equal(after.code, 0, after.text);
    const [, minutes, seconds] = after.text.match(/本編：(\d+) 分 (\d+) 秒（/)!;
    const scenes = guide.main.flatMap((item) => guide.items[item].scenes);
    const lines = scenes.flatMap((scene) => scene.lines).length;
    const total = Number(minutes) * 60 + Number(seconds);
    // 声のほかに、文と場面の間が入る
    assert.ok(total > lines * 6 && total < lines * 7, after.text);
  });
});

Deno.test("項目の長さは、目次に出る長さと同じで、最後の場面の後の間を含まない", async () => {
  await withProject(async (owlcast, _dir, cache) => {
    const guide = orderRenewal();
    await makeClips(guide, cache, silent(5));
    const { text } = await owlcast("check", "order-renewal");
    const { clips } = readClips(guide, cache);
    const lengthOf = (line: Line) => webmSeconds(clips.get(lineKey(guide, line))!);
    for (const item of listedItems(guide)) {
      const lengths = guide.items[item].scenes
        .map((scene) => compileScene(guide, scene, null, lengthOf).seconds);
      const seconds = Math.round(lengths.reduce((sum, length) => sum + SCENE_GAP + length));
      const shown = `${item} ${Math.floor(seconds / 60)} 分 ${seconds % 60} 秒`;
      assert.ok(text.includes(shown), `${shown}\n${text}`);
    }
  });
});

Deno.test("check は、声があれば、その長さで検査する", async () => {
  await withProject(async (owlcast, _dir, cache) => {
    await makeClips(orderSystem(), cache, silent(0.2));
    const { code, text } = await owlcast("check", "order-system");
    assert.equal(code, 1);
    assert.match(text, /receive-order\.yaml:\d+: focus が途中で切れます/);
  });
});

Deno.test("export は、実際の声の長さで検査し、声のない文とほかの問題を一度に出して、HTML を書かない", async () => {
  await withProject(async (owlcast, dir, cache) => {
    await makeClips(orderSystem(), cache, silent(0.2));
    const script = `${dir}/docs/guides/order-system/scripts/receive-order.yaml`;
    const old = Deno.readTextFileSync(script);
    Deno.writeTextFileSync(script, old.replace("裏で何が起きるのだ", "裏で何が動くのだ"));
    const { code, text } = await owlcast("export", "order-system", "-o", "out.html");
    assert.equal(code, 1);
    assert.match(text, /途中で切れます/);
    assert.match(text, /声のない文[^]*裏で何が動くのだ/);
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

// owldex-test: check.screenshots
Deno.test({
  name: "shot は、ブラウザーがなければ、見た目を確かめていないことと、入れるものを伝える",
  ignore: Deno.build.os !== "linux",
  fn: async () => {
    await withProject(async (owlcast, dir) => {
      const { code, text } = await owlcast("shot", "order-system", "-o", "shots");
      assert.equal(code, 1);
      assert.match(text, /見た目は確かめていません[^]*Chrome[^]*OWLCAST_BROWSER/);
      assert.ok(!existsSync(`${dir}/shots`));
      assert.equal((await owlcast("check", "order-system")).code, 0);
    }, { PATH: "", OWLCAST_BROWSER: "" });
  },
});

Deno.test("使い方が違えば、何が違うかを日本語で伝え、使い方を示して止まる", async () => {
  await withProject(async (owlcast) => {
    const wrong: [string[], RegExp][] = [
      [[], /コマンドを書いて/],
      [["y"], /知らないコマンドです：y/],
      [["check"], /解説の名前を書いて/],
      [["voice"], /解説の名前を書いて/],
      [["check", "a", "b"], /1 つだけ.*：b/],
      [["check", "a", "-o", "b"], /check に -o は/],
      [["export", "order-system"], /-o で/],
      [["shot", "x"], /-o で/],
      [["export", "a", "-o"], /-o で/],
      [["export", "a", "-o", ""], /-o で/],
      [["export", "a", "-o", "--no"], /-o で/],
      [["voice", "x", "--no"], /知らないオプションです：--no/],
      [["voice", "x", "--accept-voicevox-terms=1"], /--accept-voicevox-terms に値は/],
    ];
    const results = await Promise.all(wrong.map(([args]) => owlcast(...args)));
    for (const [i, [args, pattern]] of wrong.entries()) {
      const { code, text } = results[i];
      assert.equal(code, 2, args.join(" "));
      assert.match(text.split("\n")[0], pattern, args.join(" "));
      assert.match(text, /使い方/);
    }
  });
});

Deno.test("--help と -h は、使い方を出して成功する", async () => {
  await withProject(async (owlcast) => {
    for (const args of [["--help"], ["-h"], ["export", "-h"]]) {
      const { code, text } = await owlcast(...args);
      assert.equal(code, 0, args.join(" "));
      assert.match(text, /^使い方/);
    }
  });
});

Deno.test("-o に書けない所を指すと、日本語で伝えて止まる", async () => {
  await withProject(async (owlcast, dir, cache) => {
    await makeClips(orderSystem(), cache, silent());
    const missing = await owlcast("export", "order-system", "-o", "none/a.html");
    assert.equal(missing.code, 1);
    assert.match(missing.text, /書けません.*none\/a\.html/);
    Deno.writeTextFileSync(`${dir}/file`, "");
    const file = await owlcast("shot", "order-system", "-o", "file");
    assert.equal(file.code, 1);
    assert.match(file.text, /フォルダではありません：file/);
  });
});
