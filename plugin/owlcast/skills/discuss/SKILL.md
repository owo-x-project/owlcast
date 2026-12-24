---
name: discuss
description: AI と話しながら、開いたままのブラウザーのページに、声の付いた動く図を増やしていく「壁打ち」をするときに使う。「図で壁打ちしよう」「話しながら図で見せて」「昨日の壁打ちの続き」と頼まれたとき、その壁打ちの間に「今のを図にして」「図はもういい」と言われたとき。ふつうの会話で図の話が出ただけでは使わない。人に渡す解説や、残す解説を作ってと頼まれたら、guide のスキルを使う。
---

# 図で壁打ちする

話の途中で、文章だけでは分かりにくいことを図 1 つにし、質問（ずんだもん）と答え（四国めたん）の声と動きで説明する。
人は、ブラウザーのページを開いたまま、端末で話を続ける。**早く出すことを、作り込むことより優先する。**

## コマンド

リポジトリのルートで動かす。`owlcast` が見つからなければ `"${CLAUDE_PLUGIN_ROOT}/bin/owlcast"` と書く。
**`serve` と `update` には名前を 1 つだけ、ほかのコマンドには `.owlcast/` を付けて書く。**

| コマンド | すること |
|---|---|
| `owlcast setup` | 足りないものを調べる |
| `owlcast serve <壁打ちの名前>` | ページを開く。止めるか、図が 2 時間届かなくなるまで動く |
| `owlcast update <壁打ちの名前>` | 検査し、声を作り、開いているページに図を届ける |
| `owlcast export .owlcast/<壁打ちの名前> -o <ファイル>` | 頼まれたときに、1 つの HTML にする |
| `owlcast check .owlcast/<壁打ちの名前>`、`owlcast voice .owlcast/<壁打ちの名前>`、`owlcast shot .owlcast/<壁打ちの名前> -o <フォルダ>` | 図を届けるには要らない。`update` が検査も声も済ませる |

## 始め方

1. `owlcast setup` を呼ぶ。「準備はできています」のほかが出たら、そのとおりに人の同意を得る。声の取得を断られたら、ページには図を出せないと伝え、文章で話を続ける
2. 続きを頼まれたら、`.owlcast/` の下から前の壁打ちを探し、同じ名前を使う。どれか分からなければ、題を挙げて聞く。新しく始めるなら、まだない名前を、小文字の英字、数字、ハイフンで付ける
3. `owlcast serve <壁打ちの名前>` を、Claude Code のバックグラウンドのコマンドとして動かす。終わるのを待たず、出力に出た URL を人に伝える。`.owlcast/` は、Git に入らない形で自動で作られる
4. [format.md](../guide/references/format.md) と [figures.md](../guide/references/figures.md) を読む。ほかは、要るときだけ読む
   - [motion.md](../guide/references/motion.md)：動きに迷ったとき、「途中で切れます」と出たとき
   - [boards.md](../guide/references/boards.md)：比較表かグラフを描くとき
   - [cloud.md](../guide/references/cloud.md)：クラウドの構成図を描くとき
5. 最初の図を、`guide.yaml` と一緒に書いて届ける

読んだ案内の `docs/guides/<解説の名前>/` は `.owlcast/<壁打ちの名前>/` と読み替える。`shot` の画像での見直しはしない。
用語、読み方、アイコンは、`docs/guides/shared/` のものも使える。足すときは `.owlcast/shared/` に書き、`docs/guides/shared/` は変えない。

始めに、人に次のことを伝える。

- 最初の図は、ページをまだ 1 度も押していないと、ブラウザーが音を止めるので、頭で止まる。再生を押すと、声と一緒に流れる
- 続きのときだけ：前の最後の図で止まって開く。続きで最初に届く図は自動では流れないので、目次から選んで再生を押す。それを見終われば、次の図からは自動で流れる

ページが開けず、サンドボックス（コマンドの動ける範囲を絞る Claude Code の設定）を使っているなら、設定は変えずに、次のことを伝える。

- Linux と WSL2：中で動かしたサーバーには、ブラウザーからつながらない。人が自分の端末で、リポジトリのルートから `owlcast serve <壁打ちの名前>` を動かせば開ける。`owlcast` は実際のパスで伝え、自分で動かした方は止める。`update` は今までどおり呼ぶ
- macOS：人が `sandbox.network.allowLocalBinding` を `true` にすれば開ける

## 描くときと、描かないとき

始めた後は、頼まれなくても、自分で決めて描く。

- 描く：構成、関係、比較、流れの話になり、図で見る方が早く分かるとき。「今のを図にして」と頼まれたとき
- 描かない：はい、いいえや、1 つの値で答えが済むとき。前に出した図で足りるとき

端末には、結論を 3 文までと、次の質問を 1 つだけ書く。図で話したことを繰り返さない。
条件や注意が多くて収まらなければ、次の図にするか、「ほかに〇〇の注意があります」と 1 文で知らせ、聞かれてから話す。
図を出せなかったときは、そのことを伝えて、文章で説明する。

## 図 1 つの作り方

図の前に調べるのは、その図で話すことだけにする。試作や、動かして確かめることは、図より先にしない。分からない所は `basis` を付けて先に届け、後で確かめて違っていたら図を直す。

1. 図 1 つを、1 項目、1 場面にする。`scripts/<項目>.yaml` と `figures/<図>.yaml` を書き、項目の名前を `guide.yaml` の `main` の最後に足す
2. 3〜5 文、20 秒ほど（文を合わせて 170 字まで）で話す。ずんだもんの質問で始め、めたんが答えて終える。長くなるなら、図を分ける
3. どの文にも、話していることを図で起こす動きを付ける
4. 確かめたことには根拠を付け、確かめていないことには `basis` を付ける
5. `owlcast update <壁打ちの名前>` を呼ぶ。先に `check` や `shot` を呼ばない。`update` は 1 つずつ、終わってから次を呼ぶ。重ねると、古い図に戻ることがある

| 話すこと | 付けるもの |
|---|---|
| コミットしたコードの、今の動き | `source: code`、`supports: current`。`place` の代わりに `commit`、`file`、`lines` を書く |
| コミットしていないファイルの、今の動き | `source: observation`、`supports: current`。`place` に、ファイル、行、コミットしていないことを書く |
| 仕様書や要件にあること | `source: agreement`、`supports: requirement` |
| 製品や技術の性質 | `source: official`、`supports: technology` |
| 根拠のないこと | 文の `basis`。決め事は `decision`、見込みやこれからの案は `estimate`、資料から分からないことは `unknown` |

案を見比べるなら、案は `guide.yaml` ではなく台本の `options` に書く。図では違いを話し、どれを勧めるかは端末の結論に書く。

### 例

このまま置くと、`owlcast update order-talk` が通る。`kind` は、いつも `planning` にする。`main` は空にできないので、`guide.yaml` は最初の図と一緒に書く。日付は、書いた日にする。

```yaml
# .owlcast/order-talk/guide.yaml
title: 注文の受け方の壁打ち
kind: planning
audience: 一緒に考えている人
goal: 注文が集中したときの受け方を決められる
as-of: 2026-12-24
main: [slow-payment]
```

```yaml
# .owlcast/order-talk/scripts/slow-payment.yaml
title: 注文が集中したとき
scenes:
  - id: slow-payment
    figure: order-path
    evidence: [reception-wait]
    lines:
      - zundamon: 注文が集中すると、受付はどうなるのだ？
        motion:
          - spotlight: reception
          - spawn: {at: reception, count: 3, icon: package}
      - metan: 今のコードでは、支払いの返事が来るまで、受付が次の注文を待たせているの。
        motion:
          - spotlight: [reception, payment]
          - flow: reception-payment
      - metan: だから、決済会社の返事が遅れると、受付も一緒に止まってしまう見込みよ。
        motion:
          - stop: reception
          - stamp: 受付が止まる
        basis: estimate
      - zundamon: 待たせずに注文を受ける方法はあるのだ？
        motion:
          - spotlight: user
      - metan: 先に注文を受けたと返事をして、支払いは後から進める案があるわ。
        motion:
          - clear: true
          - spotlight: [user, reception]
          - {flow: user-reception, reverse: true}
        basis: estimate
```

```yaml
# .owlcast/order-talk/figures/order-path.yaml
type: diagram
size: [960, 240]
nodes:
  - {id: user, at: [40, 80], icon: user, label: 利用者}
  - {id: reception, at: [360, 80], icon: monitor, label: 受付}
  - {id: payment, at: [680, 80], icon: credit-card, label: 支払い}
lines:
  - {id: user-reception, from: user, to: reception}
  - {id: reception-payment, from: reception, to: payment}
```

```yaml
# .owlcast/order-talk/evidence.yaml
reception-wait:
  title: 受付が支払いの返事を待つ処理
  source: observation
  supports: current
  checked: 2026-12-24
  place: src/reception.ts の 10〜42 行（コミットしていない）
```

## 問題が出たとき

`update` は、問題があれば図を届けずに止まり、ページは前の姿のまま残る。出た行と「直し方」のとおりに直して、もう一度呼ぶ。
2 回直しても残れば、図を簡単にするか、図をやめて文章で説明する。**やめた図を残すと、次の `update` も止まる。**

- 新しい図：`main` から外し、その図のために足したもの（台本、図、根拠、質問、動きなど）をすべて消す。最初の図なら、次の図を書くときに `main` ごと書き直す
- 直している図：直す前の中身に戻す。Git にないので、書き換える前に読んでおく

## 直すとき、やめるとき、残すとき

- **直す**：同じ項目のファイルを書き換えて `update` を呼ぶ。項目を増やさない。ページでは、同じ所の図が差し替わり、新しい図と同じように、前の図を見終わっていれば自動で流れる
- **やめる**：「図はもういい」と言われたら、描くのをやめ、自分で動かした `serve` のバックグラウンドのコマンドだけを止める。開いているページでは、それまでの図を見返せる
- **残す**：頼まれたら `owlcast export` で HTML にする。人に配るなら、クレジット「VOICEVOX:四国めたん」「VOICEVOX:ずんだもん」を消さないよう伝える
- **しばらく図がないとき**：図が 2 時間届かないと、`serve` は自分で止まる。止まったと分かっても、すぐには動かし直さず、人にも知らせない。次の図を届けるときに、同じ名前で `serve` を動かし、新しい URL と、続きのときの流れ方（[始め方](#始め方)）を伝える。人が自分の端末で動かしていたなら、動かし直すのも人に頼む
- **別の日に続ける**：Claude Code を終えると `serve` は止まり、`--resume` で同じ会話に戻っても動き直さない。`update` は止まっていても通るので、気づきにくい。同じ名前で `serve` を動かし、新しい URL を伝える。今ある `guide.yaml` は書き直さず、`main` の最後に足す
