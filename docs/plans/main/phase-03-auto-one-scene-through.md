# 1 場面を、データから声付きの HTML まで通す

## 開始時の指示

```text
docs/plans/main/phase-03-auto-one-scene-through.md を読み、superpowers の executing-plans で作業を進めて、フェーズを閉じる。VOICEVOX の利用規約に同意するので、必要な配布物をこのパソコンのキャッシュに取得してよい。
```

## 目的と前提

架空の注文システムの 1 場面（ずんだもんの質問とめたんの答え、箱と線の図 1 枚、`focus`、`spotlight`、`flow`、`note`）を、`docs/guides/` の形のデータから、ブラウザーで再生できる 1 つの HTML にする。
この後のフェーズが載る土台（ファイルの分け方、時刻から姿を求めるコード、音声、エクスポート）を、狭い範囲で最後まで通す。

- 仕様：[構成](../../specs/architecture.adoc)、[データ](../../specs/guide/design.adoc)、[ページ](../../specs/viewer/design.adoc)、[音声](../../specs/voice/design.adoc)、[配布](../../specs/distribution/design.adoc)。見た目は `DESIGN.md`
- VOICEVOX CORE の呼び出し方と、試したバージョン：[wiki の調べ](../../wiki/voicevox-core.adoc)

全体に効く決まり

- TypeScript と Deno 2.9.9。npm の依存は `yaml`（ISC）、`@evan/opus`（MIT）、`webm-muxer`（MIT）、`lucide-static`（ISC、一部 MIT。アイコン）だけで始める。HTML には、使うアイコンだけを入れる
- コードとテストのデータは新しく書く。ほかのリポジトリのコード、台本、図を写さない
- テストは実際の時間を待たない

## 作業

ファイルの分け方

| 置き場 | 受け持ち |
|---|---|
| `src/model/` | データの型、読み込み、形の検査 |
| `src/timeline/` | 場面と時刻から姿を求める。DOM と Deno の API を使わない |
| `src/voice/` | 読み方、VOICEVOX の取得と合成、圧縮、キャッシュ |
| `src/export/` | HTML の組み立て |
| `src/viewer/` | ブラウザーで動く再生と描画 |
| `src/main.ts` | コマンドの入口 |
| `tests/`、`tests/fixtures/guides/order-system/` | テストと、架空の注文システムの解説 |

### 1. 土台とライセンスの検査

- [ ] `mise.toml`（Deno 2.9.9）、`deno.json`（タスク `test`、`check`、`licenses`、`build`）、`LICENSE-MIT`、`LICENSE-APACHE` を置く。著作権者は `owoDra`。ビルドした実行ファイル（約 114 MB）を置く `dist/` を `.gitignore` に入れる
- [ ] `scripts/licenses.ts` に `disallowed(deps: {name: string; license: string}[]): string[]` を作る。テスト：`MIT`、`ISC`、`BSD-3-Clause`、`Apache-2.0`、`MIT OR GPL-3.0` は通り、`LGPL-3.0`、`MPL-2.0`、空文字は名前を返す
- [ ] `mise run licenses` で、npm の依存と、Deno の同じバージョンの `Cargo.lock` にある crate を調べる。改変しない Deno の中の `MPL-2.0` だけを、名前を挙げた例外の一覧で通す。GPL、LGPL、AGPL が見つかったら、実際に実行ファイルに入るかを確かめる。入るなら、土台を自分で変えずにそこで止め、[Deno を選んだこと](../../specs/architecture.adoc) を見直す枝番の `discussion` のフェーズを挟んで、ユーザーに伝える
- [ ] コミット

### 2. データの読み込み

- [ ] 型：`Problem = {file: string; line: number; message: string}`、`Guide`、`Scene`、`Line = {speaker: 'metan' | 'zundamon'; text: string; motion: Motion[]; ...}`、`Figure`、`Motion`
- [ ] `loadGuide(guidesDir: string, name: string): {guide: Guide | null; problems: Problem[]}` を `src/model/load.ts` に作る。行番号は `yaml` の `LineCounter` で出す
- [ ] テスト：架空の注文システムを読める。知らないキー、見つからない図とノードの名前、話す人のない文が、それぞれファイルと行の付いた問題になる。問題が 3 つあれば 3 つ返る
- [ ] テスト：`guide.yaml` のないフォルダと Markdown だけのフォルダは、解説の一覧 `listGuides(guidesDir): string[]` に出ない
- [ ] コミット

### 3. 時刻から姿を求める

- [ ] `compileScene(guide: Guide, scene: Scene, option: string | null, seconds: (line: Line) => number): CompiledScene` と、`stateAt(scene: CompiledScene, t: number): State` を `src/timeline/` に作る。文の間は 0.32 秒、場面の間は 0.5 秒
- [ ] `State` は、話している文の番号、映す範囲、明るくする名前、印の位置、メモを持つ
- [ ] テスト：2 文目の始まりの時刻では 2 文目の字幕になる。`flow` の真ん中の時刻で、印が線の長さの半分の点にある。時刻を前後させて求めても、同じ時刻なら同じ姿になる。最後の文より長い動きがあると、場面の長さがその分延びる
- [ ] コミット

### 4. 声を作る

- [ ] `applyReadings(text: string, readings: Record<string, string>): string`。テスト：長い語を先に置き換える（`CI/CD` が `CI` より先）
- [ ] `clipKey(text: string, speaker: Speaker): string`。テスト：文、話す人、話速、バージョンのどれが変わっても名前が変わる
- [ ] `fetchVoicevox(accepted: boolean): Promise<string>` が、4 つの配布物を OS のキャッシュに取得し、チェックサムを確かめる。テスト（手元の HTTP サーバーを使う）：同意がなければ取得しない。チェックサムが違えば消して止まる。途中で切れた取得の後にやり直せる
- [ ] `openSynthesizer(dir: string)` が `speak(text, speaker): Int16Array` を返す。スタイルはめたん 2、ずんだもん 3、話速 1.5、抑揚 1.1、始めの無音 0.05、終わりの無音 0.08
- [ ] `encodeWebm(pcm: Int16Array): Uint8Array`（24 kHz モノラル、32 kbps の Opus）
- [ ] VOICEVOX がキャッシュにあるときだけ動くテスト：2 人の声で 1 文ずつ作り、長さが 0.5〜5 秒に収まり、2 回目は合成せずに同じクリップを返す
- [ ] コミット

### 5. ページとエクスポート

- [ ] `src/viewer/clock.ts` の `Clock`（`play`、`pause`、`seek`、`rate`、`now`）。時刻の元は引数で受け取る。テスト：速さ 2.0 で実際の 1 秒が 2 秒進む。途中で速さを変えても時刻が飛ばない。止めている間は進まない
- [ ] 図を SVG、字幕を HTML で描き、再生、一時停止、速さ（0.25〜2.0、0.05 刻み）を付ける。クリップは `playbackRate` を合わせ、`preservesPitch` を有効にする
- [ ] `exportHtml(guides: Guide[], clips: Map<string, Uint8Array>): string`。テスト：素の `<style>` と `<script>` がない。`http:` と `https:` の読み込みがない。`withhold` の文字が HTML にも、base64 を戻した中身にも出ない。文の中の `</script>` と絵文字がそのまま字幕に出る。クレジットに、使った声だけが出る。owlcast と、ページに入れた依存の著作権とライセンスの表示が HTML に入っている
- [ ] コマンド `voice <解説>`、`export <解説> -o <ファイル>`、`build` で作る単体の実行ファイルの 3 つを通す
- [ ] ブラウザーで開き、声、字幕、図の動きが 1.0 倍と 2.0 倍の両方でそろうことを、時計を動かして得た画像と、`audio` の位置で確かめる。解説を通しで再生して待つことはしない
- [ ] コミット

使う人が困りやすい所（上のテストで押さえる）：声の取得が途中で切れる、同意していないのに取得が始まる、見せてはいけない語が HTML に残る、再生中に速さを変えると声と図がずれる、`docs/guides/` の無関係な文書を解説と間違える。

## 受け持つ置き場

`src/`、`tests/`、`scripts/`、`deno.json`、`mise.toml`、ライセンスの文面。担当は 1 つなので、ほかのフェーズとはぶつからない。

## 完了条件

- 実行ファイル 1 つで、架空の注文システムの 1 場面を声付きの HTML にでき、ブラウザーで再生できる
- エクスポートした HTML を `box/out/` に置いてある
- テストとライセンスの検査が通る
