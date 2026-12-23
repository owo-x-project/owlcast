# 使える Node.js を選んで起動し、タグから届ける

## 開始時の指示

```text
develop ブランチで docs/plans/main/phase-13-auto-launcher-and-release.md を読み、作業を進めて、フェーズを閉じる。
```

## 目的と前提

**目的**：起動スクリプトが使える Node.js を選び、なければ同意を得て公式のものを取得して、プラグインに入った `owlcast.mjs` を動かす。リリースを、1 回のビルドとタグだけで届ける形に替える。

**従う正本**：[配布の要件](../../specs/distribution/requirements.adoc) と [配布の設計](../../specs/distribution/design.adoc) の「動くことを確かめた Node.js だけを使う」「プラグインは、リリースのタグから届ける」「依存のライセンスは、CI で許可した一覧と照らす」

**進め方**：`superpowers:executing-plans` で、メインのセッションが上から順に進める。このフェーズでは公開しない。リリースのワークフローは書くだけで、動かさない。

### 全体で守ること

- 使ってよい Node.js は、22.21 以降の 22 か、24 以降。23 は使わない
- sh と cmd は、同じ順に探し、同じ場所に置く。置き場は `<キャッシュ>/owlcast/node/<版>/`（中は `node` か `node.exe` と、`LICENSE`）。`<版>` は `v24.24.0` のように書く
- cmd では、日本語と、変数や引用符を、同じ行に書かない（[Windows のバッチファイルに日本語を書く](../../wiki/windows-batch.adoc)）
- エンジンと wasm、`THIRD-PARTY-LICENSES.txt` は、`develop` と `main` に入れない。`.gitignore` に書き、リリースのときだけ `git add -f` で入れる

### `node.txt` の中身

`https://nodejs.org/dist/v24.24.0/SHASUMS256.txt` から 2026-12-24 に写した。

```text
https://nodejs.org/dist/v24.24.0
dde10a3a9dc4b3a942ecd0aef322dd9ed3ad869eebe7988cfba8101efd6ea937  node-v24.24.0-linux-x64.tar.gz
b6f6681e3560e4d61ffbcd6686e25640624276f4b6b28015647bbeee0fb9a5a8  node-v24.24.0-linux-arm64.tar.gz
584e8ea7a28ae61bd74d550c23883026b6febf7c0def35588a0ff62128875272  node-v24.24.0-darwin-x64.tar.gz
a729e07b7a04780eaf657544ab0a6d6c25a64a06f835cbc4caf50d9fe4126e14  node-v24.24.0-darwin-arm64.tar.gz
97cde0e6f2bfc44422cdb37ea507ca06f257b8bd70852ee532d44684e46561fc  node-v24.24.0-win-x64.zip
```

### 見落としやすい失敗

どれも、下の作業のテストで確かめる。

1. バージョン管理のツールが置いた `node` が、起動できないのに PATH で先に見つかる（作業 1）
2. Git Bash の `tar` は GNU tar で、zip を展開できない（作業 1）
3. Windows の `node` がバッチファイル（`node.cmd`）だと、`call` を付けずに呼ぶと戻ってこない（作業 1）
4. 使う人が `NO_PROXY=*` や、小文字の `no_proxy` を設定している（作業 2）
5. リリースしている間に `develop` が進むと、まだ出していないものが `main` に入る（作業 4）

### 分かっていること

- `mise x node@<版> -- …` では、PATH の並びによって、指定と違う `node` が動くことがある。`$(mise where node@<版>)/bin/node` を直接呼ぶ
- ホイールで図を拡大している間に次の寄りが始まると、ときどき図が台本の映し方に戻らない。ブラウザーで続けて試すと起きた。原因は、ページにあるのか、試し方にあるのか分かっていない
- テストは単体だけにする（[owlcast の構成](../../specs/architecture.adoc)）。起動スクリプトは、見せかけの `node` と手元の HTTP サーバーだけで試す。通しの確認は、リリースのワークフローの中でコマンドを直接呼ぶ

## 作業

### 作業 1：使える Node.js を選び、なければ同意を得て取得する

**ファイル**
- 作る：`plugin/owlcast/bin/node.txt`、`plugin/owlcast/bin/install-node.txt`、`plugin/owlcast/bin/voicevox.txt`
- 変える：`plugin/owlcast/bin/owlcast`、`plugin/owlcast/bin/owlcast.cmd`、`project/engine/tests/launcher.test.ts`
- 消す：`plugin/owlcast/bin/release.txt`

**決まり**
- 使える Node.js がなければ、取得せずに、`install-node.txt` の案内を出して 1 で終わる。VOICEVOX を置くフォルダもなければ、`voicevox.txt` の案内も続ける。質問を 1 回にまとめるため
- 取得するのは、`owlcast install-node` と呼ばれたときと、前に取得した Node.js（版が違うものと、壊れたものを含む）がキャッシュにあるとき。後のほうは、前に同意を得ているため
- 対応しない環境では、同意を求めずに止まる
- 確かめ方は `node -p "process.versions.node + ' ' + process.arch"`。失敗したもの、出力が読めないもの、条件に合わないものは、黙って次へ進む
- PATH の `node` は、始めに見つかる 1 つだけを試す
- 取得した Node.js も、同じ確かめ方で使えることを確かめてから使う。壊れていれば、取得し直す
- Linux の公式の Node.js は、glibc 2.28 以降で動く。取得するときだけ glibc を調べ、2.28 より古いか glibc でなければ、対応する環境を示して止まる。声に要る 2.34 は、`voice` が調べる
- 展開するのは `node` の本体と `LICENSE` だけ。Windows では、sh でも cmd でも `%SystemRoot%\System32\tar.exe` を使う（sh では `cygpath -u` で直す）
- 取得した後、`<キャッシュ>/owlcast/node/` のほかの版の `node` と `LICENSE` を消す。`.part-*` は残す
- 起動のたびに、`<キャッシュ>/owlcast/bin/` があれば消す。消せなくても続ける
- `gh` での取得はやめる
- プラグインに `owlcast.mjs` がなければ、「まだリリースがありません」と伝えて、通信せずに止まる

- [ ] `launcher.test.ts` を書き替える。`withLauncher` は、見せかけの `node` を入れた `tar.gz`（Windows では zip）を手元の HTTP サーバーから配り、`node.txt` をその URL とチェックサムにする。見せかけの `node` は、`-p` には版と CPU を、それ以外には引数を 1 行ずつ返し、3 で終わる
- [ ] 次のテストを、sh と、Windows では cmd でも書く
  - 「PATH の Node.js が使えれば、通信せずに使う」
  - 「起動できない `node`、22.20.0、23.11.0、CPU の違う `node` は使わずに取得する」：22.21.0、24.0.0、26.0.0 は使う
  - 「同意がなければ、通信せずに、Node.js と VOICEVOX の案内を出して止まる。VOICEVOX があれば、その案内は出さない」
  - 「前の版の Node.js があれば、聞かずに取得する」
  - 「取得した Node.js は、次から通信せずに使う。引数と終了コードをそのまま渡す」：空白と日本語を含むパスで
  - 「同時に 2 つ起動しても、どちらも動く」
  - 「チェックサムが違えば、消して止まり、期待した値と実際の値を伝える」
  - 「途中で切れた取得は残さず、もう一度呼べばやり直せる」
  - 「新しい版を置けたら前の版を消し、取得中のものは残す」
  - 「前の実行ファイルのフォルダがあれば消す」
  - 「対応しない OS、CPU、glibc 2.27 では、対応する環境を示し、通信せずに止まる」
  - 「`owlcast.mjs` がなければ、まだリリースがないことを伝え、通信せずに止まる」
  - cmd だけ：「PATH の `node` がバッチファイルでも、終了コードを返す」
- [ ] 失敗することを確かめ、sh、cmd の順に実装し、通ることを確かめる。cmd は、手元に Wine があれば Wine で、なければ CI の Windows で確かめる
- [ ] リポジトリの中では、`dist/owlcast.mjs` を、同じ手順で選んだ Node.js で動かす
- [ ] コミットしてプッシュする。CI は `develop` へのプッシュでは動かない。3 つの OS では、PR を作ったときに確かめる

### 作業 1b：導入の案内を、スキルから `owlcast setup` の出力に移す

**ファイル**
- 変える：`project/engine/src/cli.ts`、`project/engine/src/voice/fetch.ts`、`project/engine/scripts/assets.ts`、`plugin/owlcast/skills/guide/` の `SKILL.md`、`policy.md`、`review.md`、`format.md`
- テスト：`cli.test.ts`、`voicevox.test.ts`、`format.test.ts`

**決まり**
- `owlcast setup` は、足りないものがなければ「準備はできています」と出す。VOICEVOX がなければ `voicevox.txt` の案内を出して 1 で終わる。`--accept-voicevox-terms` が付いていれば取得する
- `voice` の `--accept-voicevox-terms` はなくす。足りなければ、同じ案内を出して止まる
- スキルには、始めに `owlcast setup` を呼んで、出た案内に従うことだけを書く。取得するもの、規約、引数は書かない
- `format.md` のコマンドの節は `SKILL.md` と重なるので、そこにしかないことだけを残す

- [ ] 失敗するテストを書き、実装し、スキルを直す
- [ ] 正本、`docs/decisions/distribution.jsonl`、フェーズ 14 と 15 を合わせて、コミットする

### 作業 2：プロキシのある環境で、取得も画像もできるようにする

**ファイル**
- 変える：`plugin/owlcast/bin/owlcast`、`plugin/owlcast/bin/owlcast.cmd`
- テスト：`project/engine/tests/launcher.test.ts`

**決まり**
- `NODE_USE_ENV_PROXY=1` を付けて Node.js を動かす
- `NO_PROXY` が `*` ならそのまま渡す。そうでなければ、今の値（小文字の `no_proxy` を先に見る）に `127.0.0.1` を足し、`NO_PROXY` と `no_proxy` の両方に入れる

- [ ] 失敗するテストを書く
  - 「使う人の `NO_PROXY` を残して、127.0.0.1 を足す」：何もない、`example.com`、小文字だけ、`*` の 4 通り
  - 「`HTTPS_PROXY` を通して取得する」：手元にプロキシの代わりのサーバーを立て、`CONNECT` が届くことを確かめる
- [ ] 実装し、通ることを確かめる
- [ ] `HTTP_PROXY` と `HTTPS_PROXY` につながらない宛先があっても画像を作れることを、起動スクリプトを通して `shot` を呼び、手で 1 度確かめて、コミットする

### 作業 3：ライセンスの一覧を、エンジンに入っているものだけにする

- [x] `licenses.ts` は、`package-lock.json` のうち配る依存と libopus だけを一覧にし、koffi のライセンスも確かめる

### 作業 4：リリースを、1 回のビルドとタグで届ける形にする

**ファイル**
- 作る：`project/engine/scripts/release.ts`、`project/engine/tests/release.test.ts`
- 変える：`project/engine/package.json`（`release` を足す）、`.github/workflows/release.yml`、`.gitignore`

`release.yml` は、なくなった `deno task` を呼んでいるので、書き替えるまで動かない。

**受け渡し**

```ts
/** marketplace.json の ref と、plugin.json のバージョンを書き換えた文面を返す。ほかは変えない */
export function withRef(marketplace: string, version: string): string;
export function withVersion(plugin: string, version: string): string;
```

- `npm run release -- <版>` は、`dist/` のエンジン、2 つの wasm、`THIRD-PARTY-LICENSES.txt` を `plugin/owlcast/` に写し、`plugin.json` のバージョンを上げる
- `npm run release -- <版> --deliver` は、`marketplace.json` の `ref` と `plugin.json` のバージョンだけを書き換える

- [ ] 失敗するテストを書く。`withRef` は `"ref": "v0.1.1"` だけを `"v1.2.3"` に替え、書き換える所がなければ投げる。`withVersion` も同じ
- [ ] 実装する
- [ ] `release.yml` を、次のジョブに書き替える

| ジョブ | すること |
|---|---|
| `build` | `develop` でなければ動かさない。`origin/main` が今のコミットの祖先でなければ止まる。1 回ビルドし、成果物として渡す。元のコミットの SHA を出力する |
| `try` | 同じ成果物で、`check`、`setup --accept-voicevox-terms`、`voice`、`export` と、ブラウザーのある環境では `shot` を、`tests/fixtures/guides` の写しに対して直接呼ぶ。5 つの環境（`ubuntu-22.04`、`ubuntu-22.04-arm`、`macos-15-intel`、`macos-15`、`windows-latest`）の Node 24 の最新と、`ubuntu-latest` の 22.21.0、24.0.0、22 と 26 の最新 |
| `publish` | 元のコミットの上に、エンジンの入ったコミットを `git add -f` で作り、タグだけをプッシュする。GitHub のリリースも作る（ファイルは添えない） |
| `fetch` | タグの `plugin/owlcast/` だけをリポジトリの外に写し、Linux、macOS、Windows で `check` を動かす。Node.js のある PATH と、ない PATH の両方。ない方は、`install-node` の後に動かす。Windows は sh と cmd の両方 |
| `deliver` | 元のコミットの上に `--deliver` のコミットを作り、`main` にプッシュする（早送りだけ）。続けて `develop` に取り込んでプッシュする |

- [ ] `try` と `fetch` のうち、公開しなくても動かせる部分を、手元で同じコマンドにして確かめる。`fetch` は、`npm run release -- 9.9.9` の後の `plugin/owlcast/` をリポジトリの外に写して試し、終わったら戻す
- [ ] `actionlint` で `release.yml` と `ci.yml` を確かめる
- [ ] 作ったエンジンが `git status` に出ないことを確かめ、コミットする

`GITHUB_TOKEN` では、ワークフローのファイルが変わるプッシュを GitHub が断ることがある。`deliver` が断られたら、手元から同じ手順でプッシュする。この直し方を、作業 5 で手順に書く。

### 作業 5：文書を合わせて、閉じる

**ファイル**
- 変える：`README.md`、`.claude/CLAUDE.md`、`docs/wiki/release.adoc`、`docs/wiki/deno-compile.adoc`、`docs/wiki/voicevox-core.adoc`

- [ ] `README.md`：「対応する環境」「入れ方」の取得するものの表、「開発する」「ライセンス」を直す。Node.js があればそれを使い、なければ公式のものを同意を得て取得すること（Linux と macOS は約 53〜59 MB、Windows は約 38 MB）、koffi を取得することを書く
- [ ] `docs/wiki/release.adoc`：`develop` から動かす手順、`node.txt` を新しくする手順、`deliver` だけが失敗したときの直し方に書き替える
- [ ] `docs/wiki/deno-compile.adoc`：実行ファイルを作らなくなったので、今も使う知識（1 つの JavaScript、Node.js、koffi）だけを残し、題と置き場を中身に合わせる。取捨選択の記録の根拠になっている計測は消さない
- [ ] ホイールで拡大している間に次の寄りが始まると、図が台本の映し方に戻らないことがあるのを調べ、ページの不具合なら直す
- [ ] `browser.ts` の `spawn` がその場で例外を投げたとき（Windows で `OWLCAST_BROWSER` に `.cmd` を書いたときなど）も、「ブラウザーを起動できませんでした」と伝える
- [ ] このフェーズの差分全体のレビューを、サブエージェントに 1 回だけ頼み、指摘を確かめて直す
- [ ] owldex の検査を通し、このファイルを消して、コミットしてプッシュする

## 受け持つ置き場

- `plugin/owlcast/bin/`、`plugin/owlcast/skills/guide/`、`.github/workflows/release.yml`、`.gitignore`
- `project/engine/scripts/release.ts`、`project/engine/tests/` の `launcher.test.ts` と `release.test.ts`
- `README.md`、`.claude/CLAUDE.md`、`docs/wiki/`
- `project/engine/src/cli.ts`、`project/engine/src/voice/fetch.ts`、`project/engine/scripts/assets.ts` と、そのテスト
- `project/engine/src/check/browser.ts` と、図の拡大を受け持つページのコード（`project/engine/src/viewer/`）

## 完了条件

- Node.js のある環境では何も取得せずに、ない環境では同意を得てから公式の Node.js を取得して、3 つの OS で `check` が動く
- 導入と同意の案内が、スキルになく、足りないものがあるときだけコマンドの出力に出る
- プロキシの設定があっても、取得と画像の両方ができる
- リポジトリに、`release.txt`、`deno compile`、実行ファイルの取得が残っていない
- `release.yml` を、バージョンを渡すだけで動かせる状態にしてある。まだ動かしていない
