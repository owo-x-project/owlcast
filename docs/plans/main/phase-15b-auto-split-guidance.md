# 手引きを、共通、種類ごと、使うときだけに分ける

## 開始時の指示

```text
develop ブランチで docs/plans/main/phase-15b-auto-split-guidance.md を読み、作業を進めて、フェーズを閉じる。
```

## 目的と前提

**目的**：解説を作る AI が、その解説に要らない案内を読まないようにする。

**従う正本**：[解説の作り方の案内の設計](../../specs/authoring/design.adoc) の「案内は、共通、種類ごと、使うときだけの 3 つに分ける」と「種類ごとの中身と細かさは、見る人が次にすることで決める」。

手引きは全部で約 56,000 字ある。変更のほかの種類では、`change.md` を除く約 49,500 字を読む。

**進め方**：`superpowers:executing-plans` で、メインのセッションが上から順に進める。スキルの文を書くので、`superpowers:writing-skills` にも従う。

### 全体で守ること

- 決まりを残すことを、短くすることより優先する。決まりを残すと 42,000 字に収まらなければ、テストの上限を測った字数にし、閉じるときにユーザーに伝える
- 決まりを弱めない。移すか、重なりをまとめるだけにし、消した決まりがないことを差分で確かめる
- 新しいファイルは、`references/` のすぐ下に置く。`format.test.ts` が、このフォルダのファイルをすべて読むため
- 架空の注文システムの例だけを使う

## 作業

### 作業 1：種類ごとの 1 枚に分ける

**ファイル**
- 作る：`plugin/owlcast/skills/guide/references/` の `kind-onboarding.md`、`kind-planning.md`、`kind-introduction.md`
- 名前を変える：`change.md` を `kind-change.md` にする
- 変える：`SKILL.md`、`policy.md`、`structure.md`、`script.md`、`annotations.md`、`review.md`
- テスト：`project/engine/tests/format.test.ts`

**決まり**
- 種類ごとの 1 枚には、見た後にすること、主に話すこと、話さないこと、本編の並びと長さ、深掘りの有無、コードを根拠にできる範囲、未決事項の載せ方、良い例と悪い例を 1 つずつ書く
- 共通のファイルから、種類で分かれる文と表の列を移す。`SKILL.md` の「種類ごとの違い」は、種類の選び方と、読むファイルだけの表にする
- `kind-planning.md` には、方針を決めるための解説も計画で作ること、1 時間の配分、案を公平に話すことを書く
- 段階 1 で種類を決めたらすぐに読む、と `SKILL.md` に書く

- [ ] テストを書く：「種類ごとの案内が、書ける種類のすべてにあり、`SKILL.md` から指されている」。種類は `kind` に書ける言葉から取る
- [ ] 分けて、`references/` の中のリンクが切れていないことを確かめ、コミットする

### 作業 2：クラウドの構成図と、比較表とグラフを、使うときだけ読む形にする

**ファイル**
- 作る：`references/cloud.md`、`references/boards.md`
- 変える：`references/figures.md`、`references/format.md`、`SKILL.md`
- テスト：`project/engine/tests/format.test.ts`

**決まり**
- `cloud.md` へ、「クラウドの構成図」の節、`node-shape: icon`、枠の `color`、`dashed`、`icon`、`deployment.yaml` の例を移す
- `boards.md` へ、`table` と `chart` のキー、`compare.yaml` と `cost.yaml` の例、「表とグラフの大きさ」、重ねたときの寄り方を移す
- `figures.md` の「図表の選び方」に、どちらを読むかを書く
- `format.md` の例は、`format.md` だけで 1 つの解説になり、検査を通るようにする。`cloud.md` と `boards.md` の例は、それぞれ台本を 1 つ持ち、`format.md` の例の `main` に足すと検査を通るようにする

- [ ] テストを直す：例を集める所を 3 つのファイルに広げ、「`format.md` だけ」「`cloud.md` を足す」「`boards.md` を足す」の 3 通りで、検査の問題が 0 件になることを確かめる。表の行と棒の数、書けるキーと言葉を照らすテストは、移した先のファイルを見る
- [ ] 分けて、コミットする

### 作業 3：検査が直し方を出すものと、重なりを消す

**ファイル**
- 変える：`references/figures.md`、`references/format.md`、`references/review.md`
- テスト：`project/engine/tests/format.test.ts`、`project/engine/tests/check.test.ts`

**決まり**
- `figures.md` の悪い例のうち、`# check:` の付いた 3 つ（線の突き抜け、曲げていない線、詰め込んだ文字）を消す。`check` で見つからない「間隔と余白がばらばら」は残す
- `format.md` の「部品の書き方」と「部品がすることと、いつまで残るか」を、1 つの表にまとめる
- `review.md` の「画像で見る所」から、検査が見つけるようになった、画面の外と小さい文字の行を消す

- [ ] `format.test.ts` が悪い例から確かめていた 3 つの問題が、`check.test.ts` でも確かめられていることを見て、なければ移す
- [ ] テストを書く：「現状整理で読む案内は 42,000 字以下」。`SKILL.md`、共通のファイル、`kind-onboarding.md` の文字数を足す。`cloud.md`、`boards.md`、ほかの種類のファイルは数えない
- [ ] まとめて、コミットする

### 作業 4：見直して閉じる

- [ ] 前の版の手引きの決まりを 1 つずつたどり、行き先があるか、検査が受け持つことを確かめる。サブエージェントに 1 回だけレビューを頼み、消えた決まりがないかを見てもらう
- [ ] すべてのテスト、`npm run check`、owldex の検査を通す
- [ ] このファイルを消して、コミットする

## 受け持つ置き場

- `plugin/owlcast/skills/guide/`
- `project/engine/tests/format.test.ts` と、移すテストの `project/engine/tests/check.test.ts`

## 完了条件

- クラウドの構成図と表を使わない現状整理では、読む案内が 42,000 字以下になる。収まらなければ、測った字数と理由をユーザーに伝えた
- どの種類でも、ほかの種類だけの決まりを読まずに作れる
- 前の手引きにあった決まりが、手引きか検査のどちらかに残っている
