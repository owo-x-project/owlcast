# 各 OS に届けるしくみを作る

## 開始時の指示

```text
docs/plans/main/phase-09-auto-distribution.md を読み、superpowers の executing-plans で作業を進めて、フェーズを閉じる。private のリポジトリの作成、プッシュ、リリースを行ってよい。
```

## 目的と前提

[配布とライセンスの要件](../../specs/distribution/requirements.adoc) を満たし、プラグインを入れるだけで使えるようにする。
使う GitHub のリポジトリは、前のフェーズで決めたものとする。公開はしない。

## 作業

- [ ] CI：テスト、型の検査、ライセンスの検査を、Linux、macOS、Windows で流す。VOICEVOX を使うテストは、キャッシュした配布物で 3 つの OS とも流す
- [ ] リリース：5 つの環境（Linux と macOS の x86_64 と arm64、Windows の x64）の実行ファイルを作り、チェックサムを起動スクリプトに書き、依存のライセンスの文面と一緒に GitHub Releases に置く
- [ ] 空白や日本語を含む場所と Windows でもビルドとテストができるよう、`scripts/assets.ts` と `tests/main_test.ts` の `URL.pathname` を `fromFileUrl` に当たるものに替える
- [ ] `shot` を macOS と Windows でも動かし、ブラウザーが見つかること、終わった後にブラウザーと一時フォルダが残らないことを確かめる。今は Linux の Brave だけで確かめてある
- [ ] 2 つの `voice` が同時に VOICEVOX を取得しても、どちらも成功するようにする。テスト：先に置かれていたら、それを使う
- [ ] 起動スクリプト `plugin/bin/owlcast`（sh）と `plugin/bin/owlcast.cmd`。テスト：対応しない OS と CPU、チェックサムの不一致、途中で切れた取得、空白と日本語を含むパス、取得済みのときに通信しないこと
- [ ] private の間は、手元の認証を使った取得で確かめる。公開した後に使う URL は変えない
- [ ] `README.md`：できること、対応する環境、入れ方、始め方、声のクレジットと規約、ライセンス。日本語で書き、例は架空の注文システムを使う
- [ ] エクスポートした HTML を、Chrome、Firefox、Safari で開くテストを CI に足し、声が読み込めて時計が進むことを確かめる

## 受け持つ置き場

`plugin/bin/`、`.github/`、`README.md`、`scripts/`。

## 完了条件

- 5 つの環境で実行ファイルが起動し、Linux、macOS、Windows で声を作れる
- Deno も VOICEVOX もないパソコンで、プラグインを入れるだけで解説を作れる
