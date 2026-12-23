# owlcast

仕様書や解説を、ボイスとアニメーション付きの 1 つの HTML にする [Claude Code](https://claude.com/claude-code) のプラグインです。

話している所を図の上で示しながら、質問（ずんだもん）と答え（四国めたん）の掛け合いで説明します。
新しく入る人に今のシステムを伝えるときや、見積もりの前に案を見比べるとき、MR の変更をレビューする人に説明するときに使えます。

## できること

- 仕様書、コード、要件の資料から、AI が台本、図、動きを書き、声を付けて HTML にします
- できた HTML は、オフラインでも Chrome で開くだけで見られます。再生速度は 0.25〜2.0 倍で変えられます
- 解説のデータは、リポジトリの `docs/guides/` に YAML で残ります。Git で差分を読めて、直した文の声だけを作り直せます
- 図のはみ出しや、途中で切れる動きなどを、再生せずに見つけます

## 対応する環境

| OS | CPU | 動作 |
|---|---|---|
| Linux（glibc 2.34 以降。声を作らず、検査と画像だけなら 2.28 以降） | x86_64、arm64 | リリースのたびに確かめています |
| macOS | x86_64、arm64 | 動くように作っていますが、確かめておらず、保証しません |
| Windows | x64 | 同上 |

- 入れておくものは Claude Code だけです。Python、Docker、ffmpeg は要りません
- Node.js（22.21 以降の 22 か、24 以降）が入っていれば、それを使います。なければ、確認してから、owlcast だけが使う場所に公式のものを取得します。今ある Node.js や PATH の設定は変えません
- 見た目を画像で確かめるときだけ、パソコンに入っている Chrome、Chromium、Edge、Brave のどれかを使います
- できた HTML は、PC の今の Chrome で再生できます。ほかのブラウザーでの再生は保証しません

## 入れ方

Claude Code で、次の 2 つを順に実行します。

```text
/plugin marketplace add owo-x-project/owlcast
/plugin install owlcast@owlcast
```

足りないものは、初めて使うときに、確認してから取得し、OS のキャッシュの場所に置きます。

| 取得するもの | 取得元 | 大きさ |
|---|---|---|
| Node.js（使えるものがないときだけ） | Node.js の公式の配布元 | Linux と macOS は約 53〜59 MB、Windows は約 38 MB |
| VOICEVOX のライブラリ、音声モデル、辞書 | それぞれの公式の配布元 | 約 92 MB |
| koffi（VOICEVOX を呼び出す部品） | npm | 4 MB 以下 |

VOICEVOX は、利用規約への同意も確かめます。同意しなくても、データの検査と、見た目の画像を作ることまではできます。

キャッシュの場所は次のとおりです。使うのをやめるときは、このフォルダを消してください。

- Linux：`~/.cache/owlcast`
- macOS：`~/Library/Caches/owlcast`
- Windows：`%LOCALAPPDATA%\owlcast`

## 始め方

解説を置きたいリポジトリで Claude Code を開き、作りたいものを頼みます。

```text
来月から注文システムの開発に加わる人に、注文が届いてから発送されるまでの流れを説明する解説を作って。
資料は docs/ の仕様書と src/ のコードを見て。
```

見る人、伝えること、見せてはいけないことなどを始めに 1 度だけ聞かれます。答えると、HTML ができるまで進みます。
直したい所は、「在庫を確かめる場面を、もう少し短くして」のように頼めます。

### MR の変更を説明する

MR のブランチで、次のように頼みます。レビューする人が差分を読む前に見る、3 分ほどの解説になります。

```text
この MR の対応内容を、レビューする人に説明する解説を作って。
```

GitLab の [glab](https://gitlab.com/gitlab-org/cli) が使えれば、MR の説明と議論も読みます。なければ、差分と、教えてもらった説明から作ります。
データはリポジトリに残しません。できた HTML は、自分で MR に添付してください。

## 開発する

[mise](https://mise.jdx.dev/)（開発に使うツールのバージョンをそろえるツール）を入れて、このリポジトリで次を実行すると、手元でビルドした owlcast とスキルを試せます。

```sh
mise run build
claude --plugin-dir plugin/owlcast
```

ソースを変えたら、もう一度ビルドしてください。古いビルドは動かず、作り直すよう伝えます。

## 声のクレジットと利用規約

声は [VOICEVOX](https://voicevox.hiroshiba.jp/) の四国めたんとずんだもんです。できた解説を人に渡すときは、次のことを守ってください。

- ページに出るクレジット「VOICEVOX:四国めたん」「VOICEVOX:ずんだもん」を消さない
- [四国めたんとずんだもんの声の利用規約](https://zunko.jp/con_ongen_kiyaku.html)と、[VOICEVOX の利用規約](https://voicevox.hiroshiba.jp/term/)に従う。渡した相手にも、同じ規約を守ってもらう
- キャラクターの絵や名前を宣伝などに使うときは、声の規約とは別の[キャラクター利用の手引き](https://zunko.jp/guideline.html)に従う。owlcast は、絵を使わない

## ライセンス

owlcast は、[MIT](LICENSE-MIT) と [Apache-2.0](LICENSE-APACHE) のどちらかを選んで使えます。
配るものに入っている依存の一覧とライセンスの文面は、リリースのプラグインの中に `THIRD-PARTY-LICENSES.txt` として入れています。
Node.js、koffi、VOICEVOX のライブラリ、音声モデル、辞書は、owlcast には含まれません。
