# owlcast

仕様書や解説を、ボイスとアニメーション付きで作る Claude Code のプラグイン。仕様は [正本の入口](docs/specs/index.adoc) にある。

返答、文書、コミットメッセージは日本語で書く。識別子、コマンド、エラー、製品名は原文のまま書く。
ユーザーが知らないかもしれないツール、用語、判断には、1 文ほどの説明を添える。
言葉選びは次のスキルに従う。

@.claude/skills/japanese-wording/SKILL.md

## フォルダの分け方

- `project/engine/`: TypeScript のソース、テスト、ビルド。`npm run` はここで動かす（`mise run test` などは、どこからでも動き、依存も入れる）。画面の見た目の決まり（`DESIGN.md`、`PRODUCT.md`）もここに置き、impeccable もここで動かす。
- `plugin/owlcast/`: 配るプラグイン。スキルと起動スクリプト。
- ルートには、ルートになければ働かないものと、ライセンス、README だけを置く。

## ファイルの受け渡し

- ユーザーが AI に渡すファイルは `box/in/` に置く。
- AI がユーザーに渡すファイルは `box/out/` に置く。
- どちらも Git に入れない。

## 開発の進め方

- superpowers の進め方に従う。
- 仕様は owldex の正本（`docs/specs/`）に書く。あるべき状態だけを書き、経緯、日付、採らなかった案は書かない。仕様が変わったら、同じコミットで正本を書き換える。
- `brainstorming` で合意した設計は、正本に直接書く。superpowers 独自の仕様書と計画書（`docs/superpowers/`）は作らない。
- 計画は owldex の plan で `docs/plans/` に置く。`writing-plans` は、フェーズのファイルの「作業」の節にタスクを書く。
- フェーズは `executing-plans` で、メインのセッションが進める。実装はサブエージェントに分けない（`subagent-driven-development` と `dispatching-parallel-agents` は使わない）。大きい作業は、メインのセッションで進められる大きさのフェーズに分ける。レビューにはサブエージェントを使ってよい。
- 持ち越しとフェーズの完了は、superpowers より owldex の plan のルールに従う。
- 繰り返し使う手順と、調べて分かった外部の知識は、owldex の wiki で `docs/wiki/` に置く。
- 区切りごとにコミットする。
- ユーザーへの質問は、返答の本文に書く。質問のダイアログ（`AskUserQuestion`）は、開いている間それまでの本文が見えず読みにくいので使わない。
