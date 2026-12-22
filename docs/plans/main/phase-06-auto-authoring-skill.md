# 解説の作り方を導くスキルを書く

## 開始時の指示

```text
docs/plans/main/phase-06-auto-authoring-skill.md を読み、superpowers の executing-plans で作業を進めて、フェーズを閉じる。
```

## 目的と前提

[作り方の案内の要件](../../specs/authoring/requirements.adoc) と [設計](../../specs/authoring/design.adoc) のとおりに、AI が良い解説を作れるように導くスキルを書く。
superpowers の `writing-skills` に従い、スキルなしで作らせたときの失敗を見てから書く。

## 作業

- [ ] `plugin/.claude-plugin/plugin.json` と、リポジトリのルートの `.claude-plugin/marketplace.json` を置き、手元のプラグインとして読み込めるようにする。コマンドは、ビルドした実行ファイルを `plugin/bin/owlcast` から起動する
- [ ] 試す題材を 2 つ、架空の資料として `tests/fixtures/sources/` に作る。1 つはコードと仕様書のある現状整理、もう 1 つは要件だけの計画。どちらにも、判断が分かれた所、根拠にしてはいけないコード、未決事項を仕込む
- [ ] スキルなしのサブエージェントに 2 つの解説を作らせ、どこで基準を外すかを記録する
- [ ] `plugin/skills/guide/SKILL.md` に、7 つの段階の順序、次へ進む条件、VOICEVOX の同意の取り方、渡すときに伝えること（クレジットと声の規約、見た目を確かめたか）を書く
- [ ] 段階ごとのファイルを `plugin/skills/guide/references/` に分ける：`policy.md`、`structure.md`、`script.md`、`figures.md`、`motion.md`、`annotations.md`、`review.md`。それぞれに、判断の基準、架空の注文システムでの良い例と悪い例、確かめることを書く。良い例は `tests/fixtures/guides/order-renewal` から取る
- [ ] `motion.md` に、`stamp` は赤と禁止の印で出るので、よい結果には `note` を使うことを書く。`review.md` に、`check` と `shot` の使い方と、画像で見る所を書く
- [ ] `figures.md` に、`DESIGN.md` の図の置き方を写す（使う側のリポジトリには `DESIGN.md` がないため）。20 の倍数の座標、札の大きさと `node-width` の決め方、札の間隔、枠の余白、帯の高さ、線の出入りする所、マークの付く所、同梱のアイコン（Lucide）の名前の選び方を含める
- [ ] データの書き方は、`references/format.md` に部品と項目の一覧としてまとめ、コードの型と食い違わないことをテストで確かめる
- [ ] スキルありで 2 つの解説を作らせ直し、仕込んだ所がすべて正しく扱われるまで直す。計画の解説は、かかった時間が 1 時間以内かも測る
- [ ] 例と説明に、特定の案件、クラウドの構成、ほかのリポジトリの文章が入っていないことを確かめる

## 受け持つ置き場

`plugin/`、`.claude-plugin/`、`tests/fixtures/sources/`。

## 完了条件

- 2 つの題材で、検査を通り、仕込んだ判断が正しい解説ができる
- 計画の解説が、方針を渡してから 1 時間以内にできる
- できた 2 つの HTML を `box/out/` に置いてある
