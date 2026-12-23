# 使える Node.js を選んで起動し、タグから届ける

## 開始時の指示

```text
develop ブランチで docs/plans/main/phase-13-auto-launcher-and-release.md を読み、作業を進めて、フェーズを閉じる。
```

## 目的と前提

**目的**：起動スクリプトが使える Node.js を選び、なければ公式のものを取得して、プラグインに入った `owlcast.mjs` を動かす。リリースを、1 回のビルドとタグだけで届ける形に替える。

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

- `mise x node@<版> -- deno test …` では、PATH の並びによって、指定と違う `node` が動くことがある。`OWLCAST_NODE` には `$(mise where node@<版>)/bin/node` を渡す。`executable_test.ts` は、動かした版を始めに出す
- `figure_test.ts` の「ホイールの拡大は、少しずつ進み、次の寄りが始まるとやめる」は、ファイル全体を流すと、ときどき失敗する（図が、台本の映し方に戻らない）。エンジンを Node.js に替える前から同じ

## 作業

### 作業 1：使える Node.js を選び、なければ取得する

**ファイル**
- 作る：`plugin/owlcast/bin/node.txt`
- 変える：`plugin/owlcast/bin/owlcast`、`plugin/owlcast/bin/owlcast.cmd`、`project/engine/tests/launcher_test.ts`
- 消す：`plugin/owlcast/bin/release.txt`

**決まり**
- 確かめ方は `node -p "process.versions.node + ' ' + process.arch"`。失敗したもの、出力が読めないもの、条件に合わないものは、黙って次へ進む
- PATH の `node` は、始めに見つかる 1 つだけを試す
- 取得した Node.js も、同じ確かめ方で使えることを確かめてから使う。壊れていれば、取得し直す
- Linux の公式の Node.js は、glibc 2.28 以降で動く。取得するときだけ glibc を調べ、2.28 より古いか glibc でなければ、対応する環境を示して止まる。声に要る 2.34 は、`voice` が調べる
- 展開するのは `node` の本体と `LICENSE` だけ。Windows では、sh でも cmd でも `%SystemRoot%\System32\tar.exe` を使う（sh では `cygpath -u` で直す）
- 取得した後、`<キャッシュ>/owlcast/node/` のほかの版の `node` と `LICENSE` を消す。`.part-*` は残す
- 起動のたびに、`<キャッシュ>/owlcast/bin/` があれば消す。消せなくても続ける
- `gh` での取得はやめる
- プラグインに `owlcast.mjs` がなければ、「まだリリースがありません」と伝えて、通信せずに止まる

- [ ] `launcher_test.ts` を書き替える。`withLauncher` は、見せかけの `node` を入れた `tar.gz`（Windows では zip）を手元の HTTP サーバーから配り、`node.txt` をその URL とチェックサムにする。見せかけの `node` は、`-p` には版と CPU を、それ以外には引数を 1 行ずつ返し、3 で終わる
- [ ] 次のテストを、sh と、Windows では cmd でも書く
  - 「PATH の Node.js が使えれば、通信せずに使う」
  - 「起動できない `node`、22.20.0、23.11.0、CPU の違う `node` は使わずに取得する」：22.21.0、24.0.0、26.0.0 は使う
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

### 作業 2：プロキシのある環境で、取得も画像もできるようにする

**ファイル**
- 変える：`plugin/owlcast/bin/owlcast`、`plugin/owlcast/bin/owlcast.cmd`
- テスト：`project/engine/tests/launcher_test.ts`、`project/engine/tests/executable_test.ts`

**決まり**
- `NODE_USE_ENV_PROXY=1` を付けて Node.js を動かす
- `NO_PROXY` が `*` ならそのまま渡す。そうでなければ、今の値（小文字の `no_proxy` を先に見る）に `127.0.0.1` を足し、`NO_PROXY` と `no_proxy` の両方に入れる

- [ ] 失敗するテストを書く
  - 「使う人の `NO_PROXY` を残して、127.0.0.1 を足す」：何もない、`example.com`、小文字だけ、`*` の 4 通り
  - 「`HTTP_PROXY` と `HTTPS_PROXY` に、つながらない宛先があっても、画像を作れる」：起動スクリプトを通して `shot` を呼ぶ
  - 「`HTTPS_PROXY` を通して取得する」：手元にプロキシの代わりのサーバーを立て、`CONNECT` が届くことを確かめる
- [ ] 実装し、通ることを確かめて、コミットする

### 作業 3：ライセンスの一覧を、エンジンに入っているものだけにする

**ファイル**
- 変える：`project/engine/scripts/licenses.ts`、`project/engine/tests/licenses_test.ts`、`project/engine/deno.json`

- [ ] 失敗するテストを足す。`disallowed` が `MPL-2.0` を例外なく挙げ、`notices` の結果に「Deno」と「実行ファイル」を含まない
- [ ] crate、V8、Deno、Rust に関わるもの（`denoCrates`、`crate`、`otherParts` の libopus のほか、`v8Parts`、`MPL_IN_DENO`、`READ`、`githubTree`、`inGithub`、`inGooglesource`）を消す。`npmDeps` と、`@evan/opus` の wasm に入っている libopus を残す
- [ ] koffi と Node.js は、owlcast が配らないので一覧に載せない。koffi が MIT であることは、`licenses` の検査で `registry.npmjs.org` の 5 つの配布物に問い合わせて確かめる
- [ ] `deno.json` の `licenses` の `--allow-net` を `registry.npmjs.org,raw.githubusercontent.com` に減らす
- [ ] `deno task licenses dist/THIRD-PARTY-LICENSES.txt` を動かし、中身を読んで確かめ、コミットする

### 作業 4：リリースを、1 回のビルドとタグで届ける形にする

**ファイル**
- 変える：`project/engine/scripts/release.ts`、`project/engine/tests/release_test.ts`、`project/engine/deno.json`（`compile` を消す）、`.github/workflows/release.yml`、`.gitignore`

**受け渡し**

```ts
/** marketplace.json の ref と、plugin.json のバージョンを書き換えた文面を返す。ほかは変えない */
export function withRef(marketplace: string, version: string): string;
export function withVersion(plugin: string, version: string): string;
```

- `deno task release <版>` は、`dist/` のエンジン、2 つの wasm、`THIRD-PARTY-LICENSES.txt` を `plugin/owlcast/` に写し、`plugin.json` のバージョンを上げる
- `deno task release <版> --deliver` は、`marketplace.json` の `ref` と `plugin.json` のバージョンだけを書き換える

- [ ] 失敗するテストを書く。`withRef` は `"ref": "v0.1.1"` だけを `"v1.2.3"` に替え、書き換える所がなければ投げる。`withVersion` も同じ
- [ ] 実装する。`releaseText` と `TARGETS` は消す
- [ ] `release.yml` を、次のジョブに書き替える

| ジョブ | すること |
|---|---|
| `build` | `develop` でなければ動かさない。`origin/main` が今のコミットの祖先でなければ止まる。1 回ビルドし、成果物として渡す。元のコミットの SHA を出力する |
| `try` | 同じ成果物で `executable_test.ts` を流す。5 つの環境（`ubuntu-22.04`、`ubuntu-22.04-arm`、`macos-15-intel`、`macos-15`、`windows-latest`）の Node 24 の最新と、`ubuntu-latest` の 22.21.0、24.0.0、22 と 26 の最新 |
| `publish` | 元のコミットの上に、エンジンの入ったコミットを `git add -f` で作り、タグだけをプッシュする。GitHub のリリースも作る（ファイルは添えない） |
| `fetch` | タグの `plugin/owlcast/` だけをリポジトリの外に写し、Linux、macOS、Windows で `check` を動かす。Node.js のある PATH と、ない PATH の両方。Windows は sh と cmd の両方 |
| `deliver` | 元のコミットの上に `--deliver` のコミットを作り、`main` にプッシュする（早送りだけ）。続けて `develop` に取り込んでプッシュする |

- [ ] `try` と `fetch` のうち、公開しなくても動かせる部分を、手元で同じコマンドにして確かめる。`fetch` は、`deno task release 9.9.9` の後の `plugin/owlcast/` をリポジトリの外に写して試し、終わったら戻す
- [ ] `actionlint` で `release.yml` と `ci.yml` を確かめる
- [ ] 作ったエンジンが `git status` に出ないことを確かめ、コミットする

`GITHUB_TOKEN` では、ワークフローのファイルが変わるプッシュを GitHub が断ることがある。`deliver` が断られたら、手元から同じ手順でプッシュする。この直し方を、作業 5 で手順に書く。

### 作業 5：文書を合わせて、閉じる

**ファイル**
- 変える：`README.md`、`.claude/CLAUDE.md`、`docs/wiki/release.adoc`、`docs/wiki/deno-compile.adoc`、`docs/wiki/voicevox-core.adoc`

- [ ] `README.md`：「対応する環境」「入れ方」の取得するものの表、「開発する」「ライセンス」を直す。Node.js があればそれを使い、なければ公式のものを取得すること（Linux と macOS は約 50〜64 MB、Windows は約 41 MB。大きさは配布元で確かめる）、koffi を取得することを書く
- [ ] `docs/wiki/release.adoc`：`develop` から動かす手順、`node.txt` を新しくする手順、`deliver` だけが失敗したときの直し方に書き替える
- [ ] `docs/wiki/deno-compile.adoc`：実行ファイルを作らなくなったので、今も使う知識（1 つの JavaScript、Node.js、koffi）だけを残し、題と置き場を中身に合わせる。取捨選択の記録の根拠になっている計測は消さない
- [ ] `figure_test.ts` のときどき失敗するテストの原因を調べて直す。ページの不具合なら、テストではなくページを直す
- [ ] `browser.ts` の `spawn` がその場で例外を投げたとき（Windows で `OWLCAST_BROWSER` に `.cmd` を書いたときなど）も、「ブラウザーを起動できませんでした」と伝える
- [ ] このフェーズの差分全体のレビューを、サブエージェントに 1 回だけ頼み、指摘を確かめて直す
- [ ] owldex の検査を通し、このファイルを消して、コミットしてプッシュする

## 受け持つ置き場

- `plugin/owlcast/bin/`、`.github/workflows/release.yml`、`.gitignore`
- `project/engine/scripts/` の `release.ts` と `licenses.ts`、`project/engine/tests/` の `launcher_test.ts`、`release_test.ts`、`licenses_test.ts`
- `README.md`、`.claude/CLAUDE.md`、`docs/wiki/`
- `project/engine/src/check/browser.ts`、`project/engine/tests/figure_test.ts` と、その原因になっているページのコード

## 完了条件

- Node.js のある環境では何も取得せずに、ない環境では公式の Node.js を取得して、3 つの OS で `check` が動く
- プロキシの設定があっても、取得と画像の両方ができる
- リポジトリに、`release.txt`、`deno compile`、実行ファイルの取得が残っていない
- `release.yml` を、バージョンを渡すだけで動かせる状態にしてある。まだ動かしていない
