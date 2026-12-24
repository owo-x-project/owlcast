# 画像の一覧、見た目の検査、「完了」と「資料なし」を作る

## 開始時の指示

```text
develop ブランチで docs/plans/main/phase-15a-auto-shot-sheets-and-checks.md を読み、作業を進めて、フェーズを閉じる。
```

## 目的と前提

**目的**：AI が画像を並べるスクリプトを書かなくて済むようにし、見た目の問題のうち計算で分かるものを検査で見つける。あわせて、正常に片付く姿と、資料から分からないことの印を足す。

**従う正本**

- [検査の要件](../../specs/check/requirements.adoc) の「図の問題には、直し方も出す」「話している部品が画面の外にある所と、名前が 10px より小さい所を見つける」「ブラウザーがあれば、選んだ場面の見た目を画像にできる」
- [検査の設計](../../specs/check/design.adoc) の「一覧は、その回に作った画像を 12 文ずつ並べる」と「図の姿は、ブラウザーを開かずに計算で求める」
- [解説のデータの設計](../../specs/guide/design.adoc) の `basis: unknown` と、動きの `finish`
- 見た目は `project/engine/DESIGN.md` の「正常に終わった」の行と、「資料なし」の札

**進め方**：`superpowers:executing-plans` で、メインのセッションが上から順に進める。作業ごとに、失敗するテストを書き、落ちることを確かめ、実装し、通ることを確かめて、コミットする。

### 全体で守ること

- 依存を足さない。画像を並べるのも、画像を作るときに開いたブラウザーで行う
- ブラウザーや声の本体が要るテストを置かない。手で 1 度動かして確かめる
- `format.test.ts` が、`format.md` とコードを照らしている。データの書き方を変える作業では、`format.md` も同じコミットで直す
- テストは `project/engine/` で `npx vitest run tests/<ファイル>`、型と整形は `npm run check`

### 見落としやすい失敗

どれも、持ち主の作業のテストで確かめる。

1. 前の回が画像を作っている途中で止まり、一覧だけがない（作業 1）
2. 同じフォルダに、別の解説の一覧がある（作業 1）
3. 案の切り替えや比較表の重ねで、同じ文でも映る範囲が違う（作業 2）
4. まだ出していないノードの名前が、文に出る（作業 2）
5. `finish` したノードを `stop` や `clear` で変えると、前の姿が残る（作業 3）

## 作業

### 作業 1：画像の一覧を作る

**ファイル**
- 作る：`project/engine/src/check/sheet.ts`
- 変える：`project/engine/src/check/shot.ts`、`project/engine/src/check/browser.ts`、`project/engine/src/cli.ts`、`plugin/owlcast/skills/guide/SKILL.md`、`plugin/owlcast/skills/guide/references/review.md`
- テスト：`project/engine/tests/shot.test.ts`

**受け渡し**

```ts
// sheet.ts
export type Cell = { label: string; image: Uint8Array };
export const CELLS = 12;
/** 12 文までを、横 3 列に並べたページ */
export function sheetHtml(cells: Cell[]): string;

// browser.ts の Browser に足す。ページの全体を画像にする
sheet(html: string): Promise<Uint8Array>;

// shot.ts。files は文ごとの画像、sheets は一覧
export function makeShots(…): Promise<{ files: string[]; sheets: string[] }>;
```

**決まり**
- 切り取るのは、1280×720 の画像の、横 280 から 1280、縦 0 から 660。幅 660 に縮める
- `label` は `<項目>/<場面> <文の番号>` とし、案ごとの画像では後ろに案の名前を付ける。HTML に入れる文字はエスケープする
- 一覧も `shots.json` に `<解説>.sheet` の名前で残す。なくなった場面を消す処理が、一覧を消さないようにする
- 前の一覧とその記録は、画像を作り始める前に消す。一覧の記録がないときは、場面を選んでいなければ、作り済みの画像も含めてすべての文を載せる
- コマンドの出力は、一覧のパスと、文ごとの画像の置き場と枚数だけにする。文ごとのファイルは並べない

- [ ] テストを書く
  - 「12 文ごとに 1 枚の一覧にし、目次の順に並べる」：13 文で `demo.sheet.1.png` と `demo.sheet.2.png` ができ、`sheet` に渡る HTML の `label` が目次の順になる
  - 「直した場面だけを、新しい一覧に載せ、前の一覧を消す」：2 枚あった一覧が 1 枚になり、`demo.sheet.2.png` がない
  - 「変わった場面がなければ、前の一覧を残し、ブラウザーを開かない」
  - 「一覧がないまま止まっていたら、すべての文を載せて作る」：`shots.json` から `demo.sheet` を消して呼ぶ
  - 「別の解説の一覧を消さない」
  - 「案の名前の記号は、一覧のページでも文字として出る」：案の名前 `A<B`
- [ ] 実装する
- [ ] `review.md` の「順序」と「画像で見る所」を、一覧を見て、気になる文だけ文ごとの画像を開く形に直す。`SKILL.md` のコマンドの表も直す
- [ ] `tests/fixtures/guides` の `order-renewal` を一時の場所に写して `owlcast shot` を動かし、一覧の字幕、図の文字、場面の名前を読めることを目で確かめて、コミットする

### 作業 2：画面の外の部品と小さすぎる文字を見つけ、直し方を出す

**ファイル**
- 作る：`project/engine/src/check/view.ts`
- 変える：`project/engine/src/timeline/geometry.ts`、`project/engine/src/viewer/figure.ts`、`project/engine/src/check/check.ts`、`project/engine/src/check/figure.ts`、`project/engine/src/model/parse.ts`、`project/engine/src/model/types.ts`、`project/engine/src/cli.ts`、`plugin/owlcast/skills/guide/references/figures.md`
- テスト：`project/engine/tests/check.test.ts`、`project/engine/tests/cli.test.ts`

**受け渡し**

```ts
// geometry.ts へ、viewer/figure.ts の fit と、映せる幅と高さの計算を移し、両方で使う
export type Placing = [zoom: number, left: number, top: number];
export function fit(view: Box, room: Point): Placing;
/** right は右に空ける幅、stacked はメモを 2 段に積む割合 */
export function roomFor(width: number, height: number, hasNotes: boolean, right: number, stacked: number): Point;

// view.ts
export function viewProblems(guide: Guide, scenes: Scene[], seconds: (line: Line) => number): Problem[];

// types.ts の Problem に、省ける fix（直し方）を足す。problemAt の 3 つ目の引数で渡す
```

**決まり**
- 図を置く所の大きさは、幅 968、高さ 480。文を話し終える時刻（始まり + 長さ）の姿を、案ごとに見る
- 画面の外：`話している部品が画面の外にあります：<名前>`。小さい文字：`話している部品の名前が小さすぎます（およそ <数>px）：<名前>`。どちらも文の行を指す
- 直し方は次のとおり。`list` が、問題の並びの後に、同じ文を 1 度だけ `直し方：` を付けて出す

| 問題 | 直し方 |
|---|---|
| 画面の外 | `focus` に、文に出る部品をすべて書く。文字が小さくなりすぎるなら、文を分けて、部品を 2 つか 3 つずつ話す |
| 小さすぎる | `focus` で、話す部品 2 つか 3 つに寄る。文に出る部品が多いなら文を分け、表を重ねているなら、表を出す文と部品を話す文を分ける |
| 斜めの線 | `via: [[<to の真ん中の横>, <from の真ん中の縦>]]` を足して曲げる |
| 横切り | 間のノードを別の行に移すか、`via` を 2 点書いて行の間を通す |
| 収まらない文字 | 名前を短くして残りを台本で話すか、`node-width` を広げる |
| 目盛りからのずれ | いちばん近い倍数に直し、同じ行と列のノードもそろえる |

- [ ] テストを書く
  - 「名前が文に出るのに画面の外にあるノードを見つける」：アイコンのないノードと、まだ隠しているノードは問題にしない
  - 「照らしたノードの名前が 10px より小さければ、始めの文のほかで見つける」：ちょうど 10px（倍率 0.5）は問題にしない
  - 「比較表を重ねて画面の外に出たノードを見つける」
  - 「一部の案だけで画面の外にあるときは、案の名前を付ける」：`mergeOptions` を使う
  - 「同じ種類の問題が 2 つあっても、直し方は 1 度だけ出す」
- [ ] 実装する。ページの映し方が変わっていないことを、既存のテストと、作業 1 で作った画像の作り直しで確かめる
- [ ] `tests/fixtures/guides` の解説と `format.md` の例で新しい問題が出たら、データの方を直す
- [ ] `figures.md` の倍率の表から、名前が 10px より小さくなる「4 つ、表を重ねて 0.4 倍」を使えないと分かるようにし、検査が見つける 2 つのことを書く
- [ ] 場面 100、文 600 の検査が 10 秒以内に終わることを、既存のテストで確かめて、コミットする

### 作業 3：正常に終わった姿 `finish` を足す

**ファイル**
- 変える：`project/engine/src/model/types.ts`、`project/engine/src/model/script.ts`、`project/engine/src/timeline/events.ts`、`project/engine/src/timeline/timeline.ts`、`project/engine/src/check/motion.ts`、`project/engine/src/viewer/figure.ts`、`project/engine/src/viewer/style.css`、`plugin/owlcast/skills/guide/references/format.md`、`plugin/owlcast/skills/guide/references/motion.md`
- テスト：`project/engine/tests/timeline.test.ts`、`project/engine/tests/check.test.ts`

**受け渡し**：動きは `{ finish: string[] }`、姿は `State` の `finished: Record<string, number>`。長さの既定は `stop` と同じ 0.24 秒。

- [ ] テストを書く
  - 「finish したノードは完了の姿になり、stop、start、clear で変わる」：`stopped`、`running`、`finished` のうち、変わり終えた後に残るのは 1 つだけ
  - 「finish に枠を書くと、中のノードがすべて完了の姿になる」
  - 「隠したノードへの finish は、姿が変わらない動きとして見つける」
  - 「finish の途中で、同じノードの stop が始まれば、途中で切れる動きとして見つける」
- [ ] 実装する。見た目は `DESIGN.md` のとおりにする
- [ ] `format.md` の動きの 2 つの表と、`motion.md` の「文の動詞を、図で起こす」に足す。`stop` は故障と中断、`finish` は正常に片付くときと書き分ける
- [ ] 画像で、「停止」と「完了」を並べて見て、色がなくても見分けられることを確かめて、コミットする

### 作業 4：資料から分からないことの印を足す

**ファイル**
- 変える：`project/engine/src/model/script.ts`（`basis` に `unknown`）、`project/engine/src/viewer/main.ts`（`BASIS` に `unknown: "資料なし"`）、`plugin/owlcast/skills/guide/references/format.md`、`script.md`、`annotations.md`
- テスト：`project/engine/tests/load.test.ts`

- [ ] テストを書く：「basis には decision、estimate、unknown を書ける」
- [ ] 実装する。「資料なし」が 72px の札に 1 行で収まることを、画像で確かめる
- [ ] `script.md` の確かさの表に行を足す。言い方は「〜は、資料には書かれていないの」、印は `basis: unknown`。資料に決まっていないと書いてあるものは `open-items` にする
- [ ] コミットする

### 作業 5：見直して閉じる

- [ ] すべてのテスト、`npm run check`、owldex の検査を通す
- [ ] このフェーズの差分全体のレビューを、サブエージェントに 1 回だけ頼み、指摘を確かめて直す
- [ ] このファイルを消して、コミットする

## 受け持つ置き場

- `project/engine/src/` と `project/engine/tests/`
- `plugin/owlcast/skills/guide/` のうち、変えたコマンドとデータの書き方に関わる所。手引きの分割は次のフェーズで行い、ここでは分けない

## 完了条件

- `owlcast shot` だけで、すべての文を 12 文ずつの一覧で見られる
- 画面の外の部品と小さすぎる文字が `check` に出て、図の問題に直し方が付く
- `finish` と `basis: unknown` を書いた解説を、検査からエクスポートまで通せる
