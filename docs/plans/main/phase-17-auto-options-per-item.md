# 話題ごとに、比べる案を持てるようにする

## 開始時の指示

```text
develop ブランチで docs/plans/main/phase-17-auto-options-per-item.md を読み、作業を進めて、フェーズを閉じる。
```

## 目的と前提

**目的**：1 つの解説の中で、項目ごとに違う案を見比べられるようにする。壁打ちでは、話題ごとに比べる案が変わるため、次のフェーズの前に要る。

**従う正本**

- [解説のデータの設計](../../specs/guide/design.adoc) の「案ごとの図は 1 枚ずつ別のファイルにする」と「話題ごとに比べる案が違えば、台本に案を書く」
- [解説のページの要件](../../specs/viewer/requirements.adoc) の「案を切り替えると、図、表、グラフがその案のものに替わる」と、[設計](../../specs/viewer/design.adoc) の「見る人が選んだ案を、案を決めた単位で覚え、場面の始めに当て直す」

**今の動き**：案は `guide.yaml` の 1 組だけで、`optionsOf(guide)` が返す。2 つの項目が別の案を持つと、`図のない案があります` で止まる。

**進め方**：`superpowers:executing-plans` で、メインのセッションが上から順に進める。作業ごとに、失敗するテストを書き、落ちることを確かめ、実装し、通ることを確かめて、コミットする。

### 全体で守ること

- 台本に `options` のない解説は、検査の結果も、HTML の動きも変えない
- テストは `project/engine/` で `npx vitest run tests/<ファイル>`、型と整形は `npm run check`
- データの書き方を変えるので、書き方の案内（`references/format.md`）も同じコミットで直す。`format.test.ts` が照らしている

### 見落としやすい失敗

どれも、持ち主の作業のテストで確かめる。

1. 2 つの項目が、同じ名前の案（`before` など）を別の意味で使う（作業 2）
2. 案のある項目から案のない項目へ移ると、前の案のボタンが残る（作業 2）
3. 同じ図を、案の違う 2 つの項目で出す（作業 1）
4. `motions.yaml` の動きが、使う項目にない案へ切り替える（作業 1）
5. 台本の `options` が書き間違っているときに、図のファイルの名前まで問題になる（作業 1）

## 作業

### 作業 1：台本の案を読み、項目ごとに検査する

**ファイル**
- 変える：`project/engine/src/model/types.ts`、`model/script.ts`、`model/load.ts`、`timeline/events.ts`、`timeline/scenes.ts`、`check/names.ts`、`check/motion.ts`、`check/board.ts`、`check/shot.ts`、`export/html.ts`、`cli.ts`、`plugin/owlcast/skills/guide/references/format.md`
- テスト：`project/engine/tests/load.test.ts`、`check.test.ts`、`shot.test.ts`

**受け渡し**

```ts
// types.ts
export type Option = { id: string; name: string };
// Item に options?: Option[] を足す

// events.ts。item に案があれば、guide の案の代わりに使う
export const optionsOf = (guide: Pick<Guide, "options">, item?: Pick<Item, "options">): (string | null)[];
export const shownFigures = (guide: Pick<Guide, "figures" | "options">, names: string[], item?: Pick<Item, "options">): Set<string>;
```

**決まり**
- 場面だけを受け取っている検査の関数には、その場面の項目も渡す。`optionsOf(guide)` を項目なしで呼ぶ所を、`src/` に残さない
- `optionsOf` を通さずに `guide.options` を直接読む所も、項目の案に替える。`check/motion.ts` の `mergeOptions` と `glows`、`check/shot.ts` の `everywhere`、`viewer/main.ts` の案のボタンがある
- 読む順は、方針、台本の `options` だけ、図、台本の全体とする。`options` だけを先に読むときの問題は捨てる。台本の全体を読むときに、もう一度見つかるため
- 図のファイルの名前、表の列の `option`、`motions.yaml` の `option`、マークの `at` は、`guide.yaml` とすべての台本の案を合わせたもので確かめる。読めない `options` が 1 つでもあれば、図のファイルの名前の案は確かめない
- 「図のない案があります」は、項目ごとに、その項目が出す図だけで確かめる。文と、問題を出すファイルは今のままにする
- 台本の `option` は、その項目の案で確かめる。`motions.yaml` の中の `option` は、使う項目の案になければ `この項目にない案です：<名前>` を、`run` の行に出す

- [ ] テストを書く
  - `load.test.ts`「項目ごとに違う案を持てる」：`queue` に `one` と `two`、`notice` に `mail` と `chat` を書き、それぞれの図を 2 枚ずつ置いて、問題が 0 件
  - 「同じ図を案の違う項目で出すと、足りない案を項目ごとに見つける」
  - 「台本の動きで、ほかの項目の案へは切り替えられない」
  - 「使う項目にない案へ切り替える run は問題になる」
  - 「台本の options を書き間違えても、図のファイルの名前は問題にしない」
  - `check.test.ts`「図の姿が変わらない問題に付く案の名前は、項目の案の名前になる」：`mergeOptions` が `guide.options!` を読んでいる所
  - `check.test.ts`「項目にだけ案があるとき、`pulse: options` は、姿の変わらない動きにならない」。案のない項目では、問題になる
  - `shot.test.ts`「案のある項目だけ、案ごとに画像を作る」
  - `shot.test.ts`「項目の案の名前を変えると、その項目の画像だけを作り直す」
- [ ] 実装する
- [ ] `format.md` に、台本の `options` と例を 1 つ足し、コミットする

### 作業 2：ページで、見ている項目の案だけを出す

**ファイル**
- 変える：`project/engine/src/viewer/playback.ts`、`viewer/main.ts`、`export/html.ts`
- テスト：`project/engine/tests/playback.test.ts`、`export.test.ts`

**決まり**
- `Playback` は、選んだ案を、案のある項目では `<解説の番号>/<項目>`、ほかでは `<解説の番号>` で覚える
- 案のボタンは、項目を移って案が変わったときに作り直す。案のない項目では隠す
- `pageGuide` は、項目の `options` も入れる

- [ ] テストを書く
  - 「項目の案は項目ごとに覚え、案の名前が同じでも混ざらない」：2 つの項目がどちらも `before` と `after` を持つ
  - 「解説の案は、案のない項目どうしで引き継ぐ」
  - `export.test.ts`「項目ごとの案の図が、すべて HTML に入る」
- [ ] 実装する
- [ ] 案の違う 2 つの項目と、案のない項目を持つ解説を一時の場所で HTML にし、ブラウザーで項目を移って、ボタンが替わり、消えることを目で確かめて、コミットする

### 作業 3：見直して閉じる

- [ ] すべてのテスト、`npm run check`、owldex の検査を通す
- [ ] このフェーズの差分全体のレビューを、サブエージェントに 1 回だけ頼み、指摘を確かめて直す
- [ ] このファイルを消して、コミットする

## 受け持つ置き場

- `project/engine/src/` と `project/engine/tests/`
- `plugin/owlcast/skills/guide/references/format.md`

## 完了条件

- 項目ごとに違う案を持つ解説を、検査からエクスポートまで通せる
- 今ある解説の検査の結果が変わっていない
