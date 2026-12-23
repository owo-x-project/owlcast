# エンジンを Node.js で動かす

## 開始時の指示

```text
develop ブランチで docs/plans/main/phase-12-auto-node-engine.md を読み、作業を進めて、フェーズを閉じる。
```

## 目的と前提

**目的**：OS と CPU ごとの実行ファイルをやめ、どの環境でも同じ `owlcast.mjs` を Node.js で動かし、検査、画像、声、HTML まで作れるようにする。

**従う正本**：[構成](../../specs/architecture.adoc) の「エンジンとページは TypeScript で書き、どの環境でも同じファイルを Node.js で動かす」、[配布の設計](../../specs/distribution/design.adoc) の「声に要るものは、初めて声を作るときに取得する」、[音声の設計](../../specs/voice/design.adoc)

**進め方**：`superpowers:executing-plans` で、メインのセッションが上から順に進める。実装の前に `owldex://guide/code` を読む。

**作り方**：`src/` の `Deno.*` を `node:` の API に替え、VOICEVOX CORE は koffi（Node.js から C の動的ライブラリを呼び出す部品）で呼び出す。`deno bundle` で 1 つの JavaScript にまとめる。型の検査、テスト、整形は Deno のままにする。

### 全体で守ること

- Node.js は、22.21 以降の 22 か、24 以降で動く
- koffi は 3.5.1。OS と CPU ごとの npm の `@koromix/koffi-<OS>-<CPU>` を取得し、`koffi.node` を直接読む。エンジンにも `deno.json` の依存にも入れない
- 声のクリップの名前を変えない。`clipKey` は `VERSIONS` を丸ごと使うので、**koffi のバージョンを `VERSIONS` に足さない**。足すと、使う人の声がすべて作り直しになる
- コミットは `develop` だけに入れ、作業ごとにプッシュする。リリースのワークフローは動かさない
- `scripts/release.ts`、`scripts/licenses.ts`、`release.yml`、`release.txt`、起動スクリプトの取得の部分は、次のフェーズで替える。それまで `develop` からはリリースできない

### 分かっていること

- Linux x64 では、Node 22.22.3 と koffi 3.5.1 で、声と HTML まで作れた。構造体を整数に詰め替える仮の書き方だったので、koffi の構造体での値渡しは確かめていない
- Deno 2.9.9 から `linux_x64/koffi.node` を `createRequire` で読み込み、`voicevox_get_version` が `0.17.1` を返した。合成までは試していない
- 配布物は、先頭の 1 段（`package/`）を外すと `linux_x64/koffi.node`、`win32_x64/koffi.node` のように置かれる。`${process.platform}_${process.arch}` と同じ名前になる。Linux の配布物には `musl_x64/` もあるが、使わない
- koffi の配布物の SHA-256（URL は `https://registry.npmjs.org/@koromix/koffi-<名前>/-/koffi-<名前>-3.5.1.tgz`）

```text
fd06114d060c7ad5856c12d7562787073d8ed56675c57dd485c87cfbaf2e0f25  linux-x64
b1686e32bafbcf58869c09bffec082accb4008621e881c84e505883f731a8c3a  linux-arm64
4851b1affc7b298b7366e653e3af42815930f68e2da5fc66ae63ab9fdd72dabb  darwin-x64
6ecf86348be5302bb2edc6c1defc03daffb392e7212ee0512715485ffaae2040  darwin-arm64
1261fef8911fd2507733bab0d1d3e4a975beb936e5b86f116fdd55630cdd2ecb  win32-x64
```

### 見落としやすい失敗

どれも、下の作業のテストで確かめる。

1. VOICEVOX を取得済みの人に、koffi だけのために同意を求め直す（作業 3）
2. 古い glibc や musl の環境で、約 90 MB を取得した後に落ちる（作業 3）
3. Node 22 にない API を使っていて、手元の新しい Node.js では気付かない（作業 4、6）
4. 問題が大量にあると、パイプへの出力が途中で切れる（作業 5）
5. `process.exitCode` に替えたことで、残った接続や子プロセスのために終わらなくなる（作業 5、6）

## 作業

### 作業 1：比べるための HTML を残し、5 つの環境で koffi から声が出ることを確かめる

**ファイル**
- 作る（このフェーズの中で消す）：`project/engine/scripts/koffi-probe.mjs`、`.github/workflows/koffi-probe.yml`
- 作る（Git に入らない）：`project/engine/dist/baseline/owlcast`、`project/engine/dist/baseline/order-system.html`、`project/engine/dist/baseline/order-renewal.html`

- [ ] コードを変える前に `deno task build` でビルドし、実行ファイルを `dist/baseline/owlcast` に写す
- [ ] 一時の場所に `tests/fixtures/guides` を写し、クリップのない新しいキャッシュ（`XDG_CACHE_HOME`）に、取得済みの `voicevox` だけをリンクする。2 つの解説を `voice`、`export` し、HTML を `dist/baseline/` に置く。クリップを使い回すと、koffi で合成したことの確かめにならない
- [ ] `koffi-probe.mjs <voicevox の場所> <koffi.node の場所>` を書く。ONNX Runtime、辞書、音声モデルを用意し、「テストです」をスタイル 2 で合成する。音の長さが 0.3 秒より長く、0 でない値を含めば 0 で、そうでなければ 1 で終わる。構造体は作業 2 の表のとおり koffi の値渡しで書く
- [ ] 手元の Node 22 と 24 で動かし、どちらも 0 で終わることを確かめる
- [ ] `koffi-probe.yml` を書く。`develop` へのプッシュで、このファイルか `koffi-probe.mjs` が変わったときに動かす（`workflow_dispatch` だけのワークフローは、既定のブランチにないと動かせない）。環境は `ubuntu-22.04`、`ubuntu-22.04-arm`、`macos-15-intel`、`macos-15`、`windows-latest`。VOICEVOX は、今の `fetchVoicevox(true)` を Deno から呼んで取得する。koffi は `curl` で取得し、上の SHA-256 と照らす。Node は `mise x node@22.21.0 -- node …` で動かす
- [ ] コミットしてプッシュし、5 つとも成功することを確かめる。`macos-15` が `cancelled` になったら koffi の失敗ではないので、[GitHub Actions の環境の違い](../../wiki/github-actions-runners.adoc) のとおり `gh run rerun <番号> --failed` でやり直す
- [ ] **1 つでも声が出なければ、ここで止まる**。分かったことを wiki に書き、話し合いのフェーズ（`phase-11a-discussion-…`）を前に足し、ユーザーに伝えて終わる
- [ ] 成功したら `koffi-probe.yml` を消し、結果を `docs/wiki/voicevox-core.adoc` に書いてコミットする。`koffi-probe.mjs` は作業 2 で消す

### 作業 2：声の合成を koffi に替える

**ファイル**
- 変える：`project/engine/src/voice/synthesizer.ts`、`project/engine/src/voice/fetch.ts`（場所を返す関数だけ）
- テスト：`project/engine/tests/clips_test.ts`

**受け渡し**
- 作るもの：`export const KOFFI = "3.5.1"`（`fetch.ts`。`VERSIONS` とは別の定数）、`openSynthesizer(dir: string): Synthesizer`（形は今のまま）
- koffi の場所：`${dir}/koffi-${KOFFI}/${process.platform}_${process.arch}/koffi.node`

**C の関数の宣言**（取得済みの `core-0.17.1/include/voicevox_core.h` で確かめた）

| 名前 | 形 |
|---|---|
| `LoadOptions` | `struct { const char *filename; }` |
| `InitOptions` | `struct { int32_t acceleration_mode; uint16_t cpu_num_threads; }` |
| `ModelOptions` | `struct { int32_t on_existing; }` |
| `SynthesisOptions` | `struct { bool enable_interrogative_upspeak; }` |
| ポインターを受け取る引数 | `_Out_ void **` |
| 音の大きさを受け取る引数 | `_Out_ uintptr_t *` |

- [ ] 失敗するテストを書く。クリップの名前が変わらないことを、今の値で固定する

```ts
Deno.test("声の設定が同じなら、前のバージョンで作ったクリップを使い続ける", () => {
  assert.equal(
    clipKey("注文を受け付けます", "metan"),
    "1b1dc11ebc92b122d16f64ffb3c1d3f4a9d05f4c62165bdc47001b4258caecb7",
  );
});
```

- [ ] このテストは今のコードでも通る。通ることを確かめてから、先へ進む
- [ ] `synthesizer.ts` を koffi に替える。`Deno.dlopen` と `Deno.UnsafePointer*` を消す。文字列は `koffi.decode(<ポインター>, "char", -1)` で読んでから解放する。音は、44 バイト目からを `int16_t` の `Typed` の配列として写し取ってから解放する。`close` では、合成器と辞書を消し、ライブラリは閉じない（直後にプロセスが終わるため）
- [ ] 手元のキャッシュに koffi を手で置き、`deno test --allow-all tests/clips_test.ts` を流す。実際に合成するテストも、飛ばさずに通ることを確かめる
- [ ] Deno から合成できなければ、合成するテストだけを `executable_test.ts` に移し、Node.js で確かめる
- [ ] `koffi-probe.mjs` を消して、コミットする

### 作業 3：koffi を、同意を求めずに取得する

**ファイル**
- 変える：`project/engine/src/voice/fetch.ts`
- テスト：`project/engine/tests/voicevox_test.ts`

**受け渡し**

```ts
export type Package = {
  name: string;
  url: string;
  sha256: string;
  /** 規約への同意なしで取得してよいもの */
  free?: true;
};
export type Host = { platform: string; arch: string; glibc?: string };
/** 今のパソコン。glibc は process.report から読み、Linux のほかと musl では undefined */
export function host(): Host;
/** 対応しない環境なら、対応する環境を示して投げる */
export function voicevoxPackages(on?: Host): Package[];
export function fetchVoicevox(accepted: boolean, packages?: Package[], cache?: string): Promise<string>;
export function cacheDir(env?: Record<string, string | undefined>): string;
```

- `PLATFORMS` のキーは `linux-x64`、`linux-arm64`、`darwin-x64`、`darwin-arm64`、`win32-x64` に替え、koffi の SHA-256 を足す
- `host()` の glibc は `process.report.getReport().header.glibcVersionRuntime`。先に `process.report.excludeNetwork = true` を付ける（付けないと、名前解決を待つことがある）

- [ ] 失敗するテストを書く
  - 「VOICEVOX があって koffi だけがなければ、同意なしで取得する」：`free: true` の配布物だけがないとき、`fetchVoicevox(false, …)` が成功し、通信は 1 回
  - 「同意の要るものも足りなければ、koffi も取得せずに、同意を求めて止まる」：通信は 0 回で、`/規約/` を含む
  - 「glibc 2.34 より古い環境と musl では、対応する環境を示して止まる」：`voicevoxPackages({ platform: "linux", arch: "x64", glibc: "2.31" })` と `glibc` なしが `/glibc 2\.34/` で投げ、`"2.34"` と `"2.100"` は投げない
  - 「5 つの環境のどれでも、koffi を含む 6 つを返す」：`free` は 1 つだけ
- [ ] `deno test --allow-all tests/voicevox_test.ts` が失敗することを確かめ、実装し、通ることを確かめる
- [ ] `response.bytes()` は `response.arrayBuffer()` に、ファイルの操作は `node:fs/promises` に替える
- [ ] コミットする

### 作業 4：残りの `Deno.*` を、`node:` の API に替える

**ファイル**
- 変える：`project/engine/src/model/parse.ts`、`model/load.ts`、`check/shot.ts`、`check/browser.ts`、`export/html.ts`、`voice/clips.ts`、`voice/webm.ts`
- 作る：`project/engine/tests/node_api_test.ts`
- テスト：`project/engine/tests/shot_test.ts`（`findBrowser` に渡す OS の名前を `"windows"` から `"win32"` に替える）

**受け渡し**
- `findBrowser(os?: NodeJS.Platform, env?: Record<string, string | undefined>, exists?: (file: string) => boolean): string | undefined`

- [ ] 失敗するテストを書く。`src/` のすべての `.ts` を読み、次のどれも含まないことを確かめる。見つけたら、ファイルと行を出す

```ts
/** Deno だけの API と、Node 22 にない API */
const BANNED =
  /\bDeno\.|\.(?:fromHex|toHex|fromBase64|toBase64|bytes)\(|\bRegExp\.escape\b/;
```

- [ ] 替える。`fromHex`、`toBase64`、`fromBase64` は `Buffer` で書く。`RegExp.escape` は `text.replace(/[\\^$.*+?()[\]{}|\/]/g, "\\$&")` で書く。`Buffer` は小さいものが 1 つの `ArrayBuffer` を分け合うので、`.buffer` をそのまま使っている所がないかを確かめる
- [ ] `browser.ts` は `node:child_process` の `spawn` と `process.on` に替える。シグナルで止められたときの `process.exit(1)` は残す
- [ ] `main.ts` を除いて新しいテストが通り、`deno task check` と `deno task test` が通ることを確かめる。`main.ts` は作業 5 で替えるので、コミットは作業 5 と一緒にする

### 作業 5：入口を替え、出力が切れず、終わるようにする

**ファイル**
- 変える：`project/engine/src/main.ts`
- テスト：`project/engine/tests/main_test.ts`

- [ ] 失敗するテストを書く。「問題がたくさんあっても、最後まで出してから止まる」：1 つの解説に 3,000 件の問題を作り、標準エラーをパイプで受ける。最後の行が `3000 件の問題があります` で、終了コードは 1
- [ ] `Deno.args` を `process.argv.slice(2)` に、`Deno.exit` を `process.exitCode` に替える。`--help` の後は `return` できる形にする
- [ ] 作業 4 のテストも含めて `deno task test` を流し、通ったら、作業 4 と合わせてコミットする

### 作業 6：1 つの `owlcast.mjs` をビルドし、Node.js で確かめる

**ファイル**
- 作る：`project/engine/scripts/build.ts`
- 変える：`project/engine/deno.json`、`project/engine/tests/executable_test.ts`、`.github/workflows/ci.yml`、`plugin/owlcast/bin/owlcast`、`project/engine/tests/launcher_test.ts`

**受け渡し**
- `deno task build` は `dist/owlcast.mjs`、`dist/opus.wasm`、`dist/simd.wasm` を作る
- `executable_test.ts` は、環境変数 `OWLCAST_NODE`（Node.js のコマンド）があるときだけ、`<OWLCAST_NODE> dist/owlcast.mjs` を動かす。`OWLCAST_EXE` は消す

- [ ] `executable_test.ts` を先に書き替え、`dist/owlcast.mjs` がなくて失敗することを確かめる。画像のテストには、60 秒以内に終わることも足す
- [ ] `build.ts` を書く。`deno bundle --platform deno --minify src/main.ts` の結果の先頭に `const __dirname = import.meta.dirname;` を足す（`@evan/opus` が wasm を `__dirname` から読むため）。`@evan/opus/wasm/` の 2 つの wasm を隣に写す
- [ ] `deno.json` の `build` を替える。`compile` は、`release` が使うので次のフェーズまで残す
- [ ] 手元で Node 22.21.0、24.0.0、26 の最新について、`OWLCAST_NODE=node mise x node@<版> -- deno test --allow-all tests/executable_test.ts` を流す
- [ ] 作業 1 と同じ手順（クリップのないキャッシュ）で 2 つの解説の HTML を作り、`dist/baseline/` のものと `cmp` で一致することを確かめる
- [ ] 起動スクリプトの sh を直す。`project/engine/src` があればリポジトリの中とみなし、`dist/owlcast.mjs` がないかソースより古ければ、`mise run build` を伝えて止まる。新しければ `exec node "$engine/dist/owlcast.mjs" "$@"`。`runInRepository` のテストも合わせ、「ビルドがなければ、伝えて止まる」を足す。Node.js を選ぶ処理は次のフェーズで足す
- [ ] `ci.yml` を替える。3 つの OS で Node 24 の最新、Linux ではさらに 22.21.0、24.0.0、22 の最新、26 の最新で `executable_test.ts` を流す。VOICEVOX のキャッシュのキーは今のままでよい（`fetch.ts` が変わるので作り直される）
- [ ] 検査にかかる時間を、`dist/baseline/owlcast` と同じ解説で 5 回ずつ測って比べる
- [ ] コミットしてプッシュし、CI が 3 つの OS で通ることを確かめる

### 作業 7：見直して、閉じる

- [ ] このフェーズの差分全体のレビューを、サブエージェントに 1 回だけ頼む（`superpowers:requesting-code-review`）。指摘を確かめて直す
- [ ] `docs/wiki/deno-compile.adoc` の「Linux x64 のほかでは試していない」を、分かった結果に替える
- [ ] owldex の検査を通し、このファイルを消して、コミットしてプッシュする。残ったことは次のフェーズに書き足す

## 受け持つ置き場

- `project/engine/` の `src/`、`tests/`、`scripts/build.ts`、`deno.json`
- `.github/workflows/ci.yml`、`plugin/owlcast/bin/owlcast` のうち手元のビルドを動かす部分
- 起動スクリプトの取得の部分と、リリースに関わるものは、次のフェーズが受け持つ

## 完了条件

- 2 つの架空の解説で、`owlcast.mjs` を Node.js で動かして作った HTML が、前の実行ファイルで作ったものと一致する
- 画像も作れ、終わった後にブラウザーと一時フォルダが残らない
- CI が、3 つの OS の Node 24 と、Linux の Node 22.21.0、24.0.0、22 と 26 の最新で通る
- 5 つの環境のすべてで、koffi から声が出ることを確かめてある
- 検査にかかる時間が、前の実行ファイルと同じか短い。長くなったなら、その差をユーザーに伝える
