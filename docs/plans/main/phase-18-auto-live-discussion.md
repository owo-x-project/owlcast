# 壁打ちのサーバー、ページ、スキルを作る

## 開始時の指示

```text
develop ブランチで docs/plans/main/phase-18-auto-live-discussion.md を読み、作業を進めて、フェーズを閉じる。
```

## 目的と前提

**目的**：「図で壁打ちしよう」と頼むとページが開き、話が進むたびに、声の付いた動く図が増えるようにする。

**従う正本**

- [壁打ちの要件](../../specs/discussion/requirements.adoc) と [設計](../../specs/discussion/design.adoc) のすべて
- [解説のデータの要件](../../specs/guide/requirements.adoc) の「解説は docs/guides/ に置き、製品名の付いたものを Git に入れさせない」

**分かっていること**
- 図 1 枚と 4 文では、検査が 0.08 秒、声が 2.1 秒、HTML が 0.08 秒だった
- 外のツールの癖は、[ブラウザーの自動再生](../../wiki/browser-autoplay.adoc) と [Claude Code のバックグラウンドのコマンド](../../wiki/claude-code-background.adoc) にある

**進め方**：`superpowers:executing-plans` で、メインのセッションが上から順に進める。作業ごとに、失敗するテストを書き、落ちることを確かめ、実装し、通ることを確かめて、コミットする。スキルの文を書く作業では、`superpowers:writing-skills` にも従う。

### 全体で守ること

- 依存を足さない。サーバーは `node:http` で書く
- ブラウザーや声の本体が要るテストを置かない。手で動かして確かめる
- ふつうの解説の HTML は、サーバーへ何も聞かず、今と同じに動く

### 見落としやすい失敗

どれも、持ち主の作業のテストで確かめる。

1. `update` が途中で失敗し、前のページが壊れる（作業 2）
2. 図を 1 つ足しただけで、前の図まで「まだ開いていない」に戻る（作業 3）
3. 見ている図が、読み込み直した後の目次にない（作業 4）
4. 別の日に開くと、前の図が初めから流れる（作業 4）
5. ほかの Web サイトのページが、サーバーの中身を読む（作業 2）

### 済んだ所

新しいファイルだけを、先に作った。コマンドとページへのつなぎ込みは、まだしていない。

- 作業 2 のうち、`server.ts`、`open.ts` と、`discussion.test.ts`
- 作業 4 のうち、`live.ts` と `live.test.ts`。受け渡しに書いたもののほかに、`sessionStorage` の名前 `SAVED` と、置いたものを読む `readSaved` がある

つなぎ込むときに守ること

- 図を画面に出すたびに、`opened` に、その図の今の版を入れる。`resume` が入れるのは、読み込み直した直後に出す図だけ
- `Saved.seen` と `nextFigure` の図は項目の名前だけで持つ。`Playback` は、解説の番号を付けた名前で持つ
- `/version` が空の文字を返したら（`page.html` が消えた）、変わったとみなさない

## 作業

### 作業 1：`.owlcast/` のデータを読めるようにする

**ファイル**
- 作る：`project/engine/src/discussion/folder.ts`
- 変える：`project/engine/src/model/load.ts`、`project/engine/src/cli.ts`
- テスト：`project/engine/tests/load.test.ts`、`cli.test.ts`

**受け渡し**

```ts
// folder.ts
export const DISCUSSIONS = ".owlcast";
/** フォルダと、中身が「*」の 1 行の .gitignore を、なければ作る。今ある .gitignore は書き換えない */
export function prepareFolder(root?: string): void;

// load.ts。shared は、後ろのものほど優先する
export function loadGuide(guidesDir: string, guideName: string, shared?: string[]): …;   // 省けば [`${guidesDir}/shared`]
```

**決まり**
- `check`、`voice`、`shot`、`export` の名前が `.owlcast/` で始まれば、`.owlcast` の下を、`shared` を `docs/guides/shared`、`.owlcast/shared` の順にして読む
- 同じフォルダの中で同じ名前のアイコンが 2 つあるのは、今と同じく問題にする。2 つの `shared` で同じ名前なら、`.owlcast/shared` を使い、問題にしない
- `shot` の画像の名前には、`.owlcast/` を除いた名前を使う

- [ ] テストを書く：「壁打ちは、2 つの shared の用語、読み方、アイコンを使え、同じ名前なら壁打ちの方を使う」「解説は、.owlcast/shared を読まない」「今ある .gitignore を書き換えない」
- [ ] 実装して、コミットする

### 作業 2：`serve` と `update` を作る

**ファイル**
- 作る：`project/engine/src/discussion/server.ts`、`project/engine/src/discussion/open.ts`
- 変える：`project/engine/src/cli.ts`、`plugin/owlcast/skills/guide/SKILL.md`（コマンドの表を照らすテストに合わせる）
- テスト：`project/engine/tests/discussion.test.ts`、`cli.test.ts`

**受け渡し**

```ts
// server.ts。file は page.html のパス。なくてもよい
export function startServer(file: string): Promise<{ url: string; close(): Promise<void> }>;
/** ページの中身から求める版。ファイルがなければ空の文字 */
export function versionOf(file: string): string;

// open.ts
export function openCommand(url: string, os?: NodeJS.Platform): string[];
```

**決まり**
- 返すのは、`GET /`（ページ。なければ待つページ）と `GET /version`（版の文字）だけ。ほかは 404、`GET` のほかは 405、`Host` が `127.0.0.1:<ポート>` でなければ 403。どれにも `Cache-Control: no-store` を付ける
- ページを返すときは、同じ読み取りから求めた版を、`<html>` に `data-version` として書き足す。版を別に読むと、間に書き換わったときに食い違うため
- 待つページは「最初の図を待っています」とだけ出し、1 秒ごとに版を聞く。版が空でなくなったら、見終わって止まっている状態を `sessionStorage` に置いて、読み込み直す。隠れている間は読み込み直さず、`visibilitychange` で出たときにすぐ版を聞く
- `openCommand` は、Linux で `xdg-open`、macOS で `open`、Windows で `cmd /c start "" <URL>`。開けなければ `ブラウザーで開いてください：<URL>` と出し、サーバーは止めない
- `update` は、検査、`makeClips`、本当の長さでの検査、書き出しの順に進める。`page.html` は同じフォルダに別の名前で書いてから、名前を替える
- `update` の出力は `図を届けました：<壁打ちの名前>` の 1 行、問題があれば `check` と同じ並びにする

- [ ] テストを書く
  - 「page.html がなければ待つページを、あればその中身を返す」
  - 「page.html が変わると版が変わり、同じ中身なら変わらない」
  - 「返したページの data-version は、そのときの版と同じ」
  - 「ほかのパス、ほかの Host、POST を断る」：`Host: example.com` は 403、`/guide.yaml` と `/../guide.yaml` は 404
  - 「OS ごとに、ブラウザーを開くコマンドが変わる」
  - `cli.test.ts`「serve と update に書ける名前は 1 つだけで、-o は書けない」
- [ ] 実装する
- [ ] 一時の場所で、`serve` を動かしたまま `update` を 2 回呼び、問題のあるデータでは `page.html` が変わらないことを確かめて、コミットする

### 作業 3：壁打ち用のページに、図ごとの版を入れる

**ファイル**
- 変える：`project/engine/src/export/html.ts`、`project/engine/src/viewer/page.ts`、`project/engine/src/viewer/playback.ts`
- テスト：`project/engine/tests/export.test.ts`、`playback.test.ts`

**受け渡し**

```ts
// page.ts の Page に足す。項目の名前から、図の版を引く。ふつうの解説にはない
live?: Record<string, string>;

// html.ts。seconds の後に足す
export function exportHtml(guides, clips, seconds?, live?: boolean): string;
```

**決まり**
- `live` の版は、項目の台本（声の番号を除く）、出す図の中身、名前を付けた動きから求めた SHA-256 とする
- ページ全体の版は入れない。サーバーは HTML の中身から求めるので、中に書けないため。サーバーが返すときに、`<html>` の `data-version` に書き足す
- 壁打ちでは、`Playback` の「本編は次の項目へ続ける」を切る。最後まで流した後に再生を押すと、その項目の頭から流れる

- [ ] テストを書く：「図を足しても、前の図の版は変わらない」「台本、図、動きのどれかを変えると、使っている項目の版だけが変わる」「ふつうの HTML には live がない」「壁打ちでは、1 つの図で止まり、もう一度押すとその図の頭から流れる」
- [ ] 実装して、コミットする

### 作業 4：ページが、切りのよい所で読み込み直す

**ファイル**
- 作る：`project/engine/src/viewer/live.ts`（DOM を使わない）
- 変える：`project/engine/src/viewer/main.ts`、`viewer/figure.ts`、`viewer/cards.ts`、`viewer/voice.ts`、`viewer/playback.ts`
- テスト：`project/engine/tests/live.test.ts`

**受け渡し**

```ts
// live.ts
export type Saved = {
  item: string; scene: string; time: number;
  /** 場面の終わりまで再生して止まっているか */
  ended: boolean;
  own: { zoom: number; x: number; y: number }; all: boolean; rate: number;
  options: Record<string, string>; seen: string[]; cards: string[];
  /** 開いたことのある図と、そのときの版 */
  opened: Record<string, string>;
};
/** 目次でいちばん前の、まだ開いていないか、版の変わった図 */
export function nextFigure(items: Record<string, string>, order: string[], opened: Saved["opened"]): string | null;
/** 開いたページで、どこを、どう出すか。kept は、時刻、位置、大きさも当て直す */
export function resume(items: Record<string, string>, order: string[], saved: Saved | null):
  { item: string; at: "kept" | "start"; play: boolean; opened: Saved["opened"]; seen: string[] };
export function mayReload(now: { playing: boolean; card: boolean; hidden: boolean }): boolean;
```

**決まり**
- `resume` の結果

| 前の状態 | 出す所 |
|---|---|
| 置いたものがない | 最後の図の頭で止める。すべての図を、開いたことのあるものにする |
| 見終わって止まっていて、まだ開いていない図がある | その図を頭から再生する |
| 見終わって止まっていて、ほかにない | 前の所のまま |
| 途中で止めていて、その図の版が同じ | 前の所のまま |
| 途中で止めていて、その図の版が変わった | その図の頭で止める |
| 見ていた図が目次にない | 最後の図の頭で止める |

- 待つページが置く状態は、`ended: true` で、`item` を空、`opened` を空にする。最初の図が、上から 2 行目に当たる
- 図を終えたときは、版が変わっていれば読み込み直し、変わっていなければ `nextFigure` の図を再生する。ページが隠れていれば、`visibilitychange` で出たときに同じことをする
- `Voice` に、最後の声が `NotAllowedError` で断られたかを足す。自動で始めた図で断られたら、止めて頭に戻す。人が押して始めたときは、今と同じ
- 今の版は `<html>` の `data-version` から読み、聞いた版と違えば変わったとみなす
- 版を聞けないときは、何も示さず 1 秒後にまた聞く
- 印は `sessionStorage` の `owlcast` に置き、読み終えたら消す。読めない中身なら、置いたものがないとして扱う

- [ ] テストを書く：表の 6 行を 1 つずつ、「差し替えた図は見終わった印が外れる」「続きを見終えても、画面に出した差し替え後の図は、もう一度流れない」「カードを開いているとき、再生中、隠れているときは読み込み直さない」
- [ ] 実装する
- [ ] 一時の場所で `serve` を動かし、Brave で、次を目と耳で確かめて、コミットする：見終わった後に届く、再生中に届く、途中で止めて拡大しているときに届く、カードを開いているときに届く、差し替える、ページを押さずに最初の図が届く、ページが裏にあるときに最初の図と 2 つ目の図が届く

### 作業 5：壁打ちのスキルを書く

**ファイル**
- 作る：`plugin/owlcast/skills/discuss/SKILL.md`
- 変える：`README.md`、`project/engine/PRODUCT.md`
- テスト：`project/engine/tests/format.test.ts`

**決まり**
- 説明（`description`）には「図で壁打ちしよう」「話しながら図で見せて」「昨日の壁打ちの続き」を入れる。ふつうの会話で図の話が出ただけでは使わないことも書く
- 書くこと：始め方（`setup`、`serve` をバックグラウンドで動かす、`guide.yaml` のひな型）、描くときと描かないとき、図 1 つの作り方、`update` で問題が出たときの直し方、端末に書くこと、直すとき、やめるとき、残すとき、別の日の続き
- 全体を 6,000 字以下にする。データの書き方、図、動きは、解説を作るスキルの `references/` を指し、写さない。始めに読むのは `format.md` と `figures.md` だけにし、`motion.md` は動きに迷ったときだけ読む
- 2 回直しても問題が残る図は、簡単にするか、文章で説明する。人を待たせ続けないため
- サンドボックス（コマンドの動ける範囲を絞る Claude Code の設定）でページが開けないときに、人に伝えることを書く
- 例は、架空の注文システムを使う

- [ ] テストを書く：「壁打ちのスキルの例が、検査を通る」「指しているファイルがすべてある」「コマンドの表が、使い方と合っている」「6,000 字以下」
- [ ] 書いて、`README.md` の「できること」と「始め方」に足す
- [ ] 新しいサブエージェントに、架空の題材でスキルだけを読ませ、図を 2 つ届けられるかを 1 回確かめて、つまずいた所を直し、コミットする

### 作業 6：見直して閉じる

- [ ] すべてのテスト、`npm run check`、`npm run build`、owldex の検査を通す
- [ ] このフェーズの差分全体のレビューを、サブエージェントに 1 回だけ頼み、指摘を確かめて直す
- [ ] このファイルを消して、コミットする

## 受け持つ置き場

- `project/engine/`、`plugin/owlcast/`、`README.md`

## 完了条件

- 開いたままのページに、`owlcast update` だけで図が増え、差し替わる
- 作業 4 で確かめる 7 つの場面が、正本のとおりに動く
- ふつうの解説の HTML の動きが変わっていない
