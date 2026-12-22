# 各 OS に届けるしくみを、実際に動かして仕上げる

## 開始時の指示

```text
docs/plans/main/phase-09-auto-distribution.md を読み、superpowers の executing-plans で作業を進めて、フェーズを閉じる。private のリポジトリの作成、プッシュ、リリースを行ってよい。
```

## 目的と前提

[配布とライセンスの要件](../../specs/distribution/requirements.adoc) を満たし、プラグインを入れるだけで使えるようにする。
使う GitHub のリポジトリは `owo-x-project/owlcast` とする。公開はしない。

起動スクリプト、CI、リリースのワークフロー、ライセンスの一覧、`README.md` はできていて、Linux の手元で確かめてある。本物の macOS、Windows、Linux の arm64、GitHub Actions では、何も動かしていない。リリースの手順は [wiki](../../wiki/release.adoc) にある。

## 作業

- [ ] CI を動かし、Linux、macOS、Windows で通るまで直す。macOS では、既定の一時フォルダで `shot` が動くことも確かめる（ソースを読んだ限りでは動く見込み）
- [ ] リリースのワークフローを動かし、5 つの環境で実行ファイルが起動するまで直す
- [ ] 本物の Windows で `owlcast.cmd` を確かめる：初回の取得、2 回目、チェックサムの不一致、`gh` の認証を使う取得。手元では、Windows のプログラムを Linux で動かす Wine でしか試していない
- [ ] private のリリースから、本物の `gh` の認証で取得できることを確かめる
- [ ] GitHub の URL からマーケットプレイスを追加し、Deno も VOICEVOX もない環境で、プラグインを入れるだけで解説を作れることを確かめる
- [ ] 新しいバージョンを取得したら、前の実行ファイル（約 100 MB）をキャッシュから消す。使っている途中のものは消さない
- [ ] `shot` の画像の一部が、たまに描かれないまま写るのを直す。続けて 70 枚ほど作ったときに 2 枚あり、同じ場面を撮り直すと正しく写った。今は始めの 1 枚だけを、定まるまで撮り直している（`project/engine/src/check/browser.ts`）。どの画像でも撮り直すと時間が延びるので、かかる時間を測って決める

private の間は、CI の macOS と Windows の時間が、Linux より高く数えられる。何度も流すときは、Linux で通してからにする。

## 受け持つ置き場

`plugin/owlcast/bin/`、`.github/`、`README.md`、`project/engine/scripts/` と、見つかった直し。

## 完了条件

- 5 つの環境で実行ファイルが起動し、Linux、macOS、Windows で声を作れる
- Deno も VOICEVOX もないパソコンで、プラグインを入れるだけで解説を作れる
