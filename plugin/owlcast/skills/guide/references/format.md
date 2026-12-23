# データの書き方

解説は、リポジトリの `docs/guides/` の下に YAML のファイルで置く。
この文書の YAML の例は、1 行目のパスに置くと、合わせて 1 つの解説（`order-flow`）になり、そのまま `owlcast check` を通る。

## フォルダの構成

```text
docs/guides/
  shared/                  どの解説からも使うもの
    glossary.yaml          用語と説明
    readings.yaml          字幕の書き方と、読み上げの読み方
    icons/                 アイコンの画像と、取得元と利用条件を書いた README.md
  <解説の名前>/
    guide.yaml             方針、案、目次
    scripts/<項目>.yaml     項目ごとの台本
    figures/<図>.yaml       図、表、グラフを 1 枚ずつ
    motions.yaml           名前を付けた動き
    evidence.yaml          根拠
    reasons.yaml           選んだ理由
    risks.yaml             残っているリスク
    faq.yaml               よくある質問
    open-items.yaml        決まっていないこと
```

- 要るのは `guide.yaml`、台本、図だけ。ほかは、使わなければ置かない
- 拡張子は `.yaml` にする。`.yml` は読まれない

## 名前の付け方と、参照の仕方

- 解説、項目、場面、案、図、ノード、線、根拠などの名前は、小文字の英字、数字、ハイフンで書く（`order-flow`）。用語（`待ち行列`）と、`shared/icons/` の画像の名前は、この決まりの外
- 同じ並びの中で、名前を重ねない。ノードと、同じ図の枠や帯にも、同じ名前を付けない
- 参照は、次の表のとおりに名前だけを書く。拡張子やフォルダの名前は付けない

| 書く所 | 書く名前 |
|---|---|
| `guide.yaml` の `main` と `deep-dives` | `scripts/` のファイルの名前 |
| 場面の `figure`、動きの `show` | `figures/` のファイルの名前。案の付いた `overview.large` も `overview` と書く |
| 図の `extends` | `figures/` のファイルの名前。案の付いた名前は、そのまま書く |
| `evidence`、`faq`、`open-items` | それぞれのファイルのキー |
| 理由、リスク、未決事項の `at` | `<図>.<ノード>`（`overview.queue`）。図は案の名前を除いて書く |
| 動きの `run` | `motions.yaml` のキー |
| 動きの `pulse` | 理由、リスク、未決事項のキーか、`options`、`open-items`、`premises` |
| ほかの動き | その時に出ている図の、ノードや線などの `id` |
| 文の `terms` | `shared/glossary.yaml` のキー |

## YAML で止まりやすい所

- 知らないキーがあると止まる
- 文字を書く所に、数や `true` だけを書かない。`cells: ["3"]` のように引用符で囲む
- `commit` は、いつも引用符で囲む。`1234567` のように数字だけのものと、`02046e5` のように数字の間に `e` が 1 つだけ入るものは、数として読まれて止まる
- 文に「半角の空白と `#`」か「`:` と空白」があるときは、文の全体を引用符で囲む
- `{ }` の中の文字に、半角の `,` を書かない。書くなら引用符で囲む
- 別名（`*名前`）は使えない
- 名前が 1 つなら並べずに書けるのは、動きが指す名前、理由などの `at`、文の `open-items` だけ。`terms`、`motion`、`main`、場面と理由などの `evidence` は、1 つでも `[ ]` か `-` で並べる

## `guide.yaml`

| キー | 必須 | 書くもの |
|---|---|---|
| `title` | 必須 | 解説の題 |
| `kind` | 必須 | `onboarding`（現状整理）、`planning`（計画）、`introduction`（紹介）、`change`（変更） |
| `audience` | 必須 | 見る人 |
| `goal` | 必須 | 見た人ができるようになること |
| `withhold` | 省ける | 見せてはいけないこと。画面には出ない |
| `as-of` | 必須 | 中身が正しいことを最後に確かめた日 |
| `premises` | 省ける | 「目的と前提」に出す文を並べる |
| `options` | 省ける | 見比べる案。最初のものを、見る人が選ぶまで出す |
| `options[].id` | 必須 | 案の名前。図のファイルの名前に付ける |
| `options[].name` | 必須 | 画面に出す案の名前 |
| `main` | 必須 | 本編の項目。話す順に並べる |
| `deep-dives` | 省ける | 深掘りの項目。まとまりごとに並べる |
| `deep-dives[].group` | 必須 | まとまりの見出し |
| `deep-dives[].items` | 必須 | そのまとまりの項目 |

```yaml
# docs/guides/order-flow/guide.yaml
title: 注文の受け方の計画
kind: planning
audience: 受け方を選ぶ人
goal: 2 つの案の違いを知り、どちらにするかを決められる
withhold: 取引先の名前と、契約の金額
as-of: 2026-12-22
premises:
  - 国内の注文だけを扱う
options:
  - {id: small, name: まとめて置く}
  - {id: large, name: 分けて置く}
main: [two-plans]
deep-dives:
  - group: 進め方
    items: [steps]
```

`scripts/` に置いた台本は、すべて `main` か `deep-dives` に書く。書いていない台本があると、`check` が止める。同じ項目は 1 度だけ書く。`main` と `deep-dives` の両方に書いても止まる。

## `scripts/<項目>.yaml`

| キー | 必須 | 書くもの |
|---|---|---|
| `title` | 必須 | 目次に出す項目の名前 |
| `scenes` | 必須 | 場面を、話す順に並べる |

### 場面（`scenes`）

| キー | 必須 | 書くもの |
|---|---|---|
| `id` | 必須 | 場面の名前 |
| `figure` | 必須 | 場面の始めに出す図。比較表やグラフも書ける。途中で替えるときは、動きの `show` を使う |
| `lines` | 必須 | 文を、話す順に並べる |
| `evidence` | 省ける | 場面で話すことの根拠 |

### 文（`lines`）

| キー | 必須 | 書くもの |
|---|---|---|
| `metan` | どちらか 1 つが必須 | めたんが話す文 |
| `zundamon` | どちらか 1 つが必須 | ずんだもんが話す文 |
| `motion` | 省ける | 文に合わせて起こす [動き](#動き) を並べる |
| `terms` | 省ける | 文の中の、説明を開けるようにする用語。文の語句と用語の名前が同じなら、名前だけを書く |
| `terms[].phrase` | 必須 | 用語と違う書き方をした、文の中の語句 |
| `terms[].term` | 必須 | その語句が指す用語 |
| `faq` | 省ける | 文に関わる質問を 1 つ |
| `basis` | 省ける | 根拠を付けられない文に付ける。`decision`（決め事）、`estimate`（見込み）。場面の `evidence` で裏付けられる文には要らない。付け忘れても `check` では見つからない |
| `open-items` | 省ける | その文で話す未決事項 |

```yaml
# docs/guides/order-flow/scripts/two-plans.yaml
title: 2 つの案の違い
scenes:
  - id: queue
    figure: overview
    evidence: [queue-order, reception-code]
    lines:
      - zundamon: 注文が集中したら、止まっちゃうのだ？
        motion:
          - option: small
          - spotlight: reception
          - count: {at: reception, to: 12, unit: 秒}
      - metan: 分けて置けば、待ち行列にためて、順番に処理できるの。
        motion:
          - option: large
          - focus: [reception, queue]
          - spotlight: queue
          - flow: [user-reception, reception-queue]
          - spawn: {at: queue, count: 3}
          - note: {title: 止めずにためる, text: 受付はすぐに返事をする}
        terms: [待ち行列]
        faq: queue-limit
      - metan: ためた注文は、注文処理が 1 件ずつ取り出すのよ。
        motion:
          - focus: [queue, worker]
          - sequence:
              - start: worker
              - run: take-one
          - pulse: split-worker
        terms:
          - {phrase: 注文処理, term: ワーカー}
  - id: compare
    figure: overview
    lines:
      - zundamon: それで、どっちがいいのだ？
        motion:
          - show: compare
          - focus: [reception, queue]
          - start: worker
      - metan: 混んだときに強いのは、分けて置く方よ。
        motion:
          - highlight: busy
      - metan: その代わり、費用は月に 3 万円ほど増える見込みね。
        motion:
          - show: cost
          - focus: [reception, queue]
          - highlight: large
        basis: estimate
        open-items: overseas
```

```yaml
# docs/guides/order-flow/scripts/steps.yaml
title: 注文の流れ
scenes:
  - id: accept
    figure: order-steps
    lines:
      - zundamon: 注文したら、次に何が起きるのだ？
        motion:
          - spotlight: order
      - metan: 注文サイトが中身を確かめて、受け付けるわ。
        motion:
          - spotlight: [order, accept]
          - flow: order-accept
        basis: decision
  - id: placement
    figure: deployment
    lines:
      - zundamon: 注文の処理は、どこで動くのだ？
        motion:
          - spotlight: [orders-a, orders-c]
      - metan: 2 つの区画に 1 台ずつ置いて、入口が振り分けるの。
        motion:
          - focus: [balancer, orders-a, orders-c]
          - flow: balancer-orders-a
          - flow: balancer-orders-c
        basis: decision
```

## `figures/<図>.yaml`

`type` で、箱と線の図（`diagram`）、比較表（`table`）、グラフ（`chart`）を分ける。座標の決め方は [figures.md](figures.md) に従う。

案ごとに姿の違う図は、`overview.large.yaml` のように、図の名前の後に案の名前を付けて 1 枚ずつ書く。
案の名前の付いていない `overview.yaml` は、自分のファイルがない案で出す。どの案にも、出す図がなければならない。
受け継いだノードや線は消せないので、片方の案にしかないものがあるときは、共通のものだけの図を別に作り、両方の案がそれを `extends` で受け継ぐ。

### 箱と線の図（`type: diagram`）

| キー | 必須 | 書くもの |
|---|---|---|
| `type` | 必須 | `diagram` |
| `extends` | 省ける | 受け継ぐ図。同じ `id` のものは丸ごと置き換え、書かないものはそのまま残る。受け継いだものは消せない |
| `size` | 必須（`extends` があれば省ける） | 図の `[<幅>, <高さ>]` |
| `node-width` | 省ける | すべてのノードの幅。省けば 240。高さは、札が 80、アイコンの形が 120 で変えられない |
| `node-shape` | 省ける | ノードの形。`card`（札）か `icon`（アイコンの下に名前と補足を置く。クラウドの構成図に使う）。省けば `card`。`icon` でも、アイコンのないノードは札になる |
| `lanes` | 省ける | 帯。上から順に高さ 160 ずつ、図の幅いっぱいに積む |
| `lanes[].id` | 必須 | 帯の名前 |
| `lanes[].label` | 必須 | 帯の左の、幅 160 の所に出す文字 |
| `frames` | 省ける | 枠 |
| `frames[].id` | 必須 | 枠の名前 |
| `frames[].box` | 必須 | `[<左>, <上>, <幅>, <高さ>]` |
| `frames[].label` | 必須 | 枠の左上に出す文字 |
| `frames[].in` | 省ける | 外側の枠 |
| `frames[].color` | 省ける | 枠の線と名前の色。`black`、`gray`、`teal`、`purple`、`blue`、`green`、`orange`。クラウドの構成図の枠に使う |
| `frames[].dashed` | 省ける | `true` なら、枠の線を破線にする。`color` のある枠にだけ書ける |
| `frames[].icon` | 省ける | 枠の左上の角に付けるアイコン。`color` のある枠にだけ書ける |
| `nodes` | 必須（`extends` があれば省ける） | [ノード](#ノードnodes) |
| `lines` | 省ける | [線](#線lines) |

### ノード（`nodes`）

| キー | 必須 | 書くもの |
|---|---|---|
| `id` | 必須 | ノードの名前 |
| `at` | 必須 | 左上の `[<横>, <縦>]` |
| `label` | 必須 | 名前 |
| `icon` | 省ける | 同梱の Lucide か、`shared/icons/` のアイコン。省くと、文字だけの箱になる |
| `note` | 省ける | 名前の下の、小さい字の補足 |
| `in` | 省ける | 入っている枠か帯 |
| `hidden` | 省ける | `true` なら、動きの `start` で出すまで隠す。つながる線も隠れる |

### 線（`lines`）

| キー | 必須 | 書くもの |
|---|---|---|
| `id` | 必須 | 線の名前。`<from>-<to>` にすると、動きから指しやすい |
| `from` | 必須 | 始まりのノード |
| `to` | 必須 | 終わりのノード。矢じりが付く |
| `via` | 省ける | 曲がる点を `[[<横>, <縦>], …]` で、通る順に書く |
| `label` | 省ける | いちばん長い区間に添える文字 |
| `dashed` | 省ける | `true` なら破線にする。複製やバックアップなど、通信とは別のつながりに使う |

```yaml
# docs/guides/order-flow/figures/overview.yaml
type: diagram
size: [680, 400]
frames:
  - {id: site, box: [320, 80, 320, 240], label: 注文サイト}
nodes:
  - {id: user, at: [40, 180], icon: user, label: 利用者, note: 注文する人}
  - {id: reception, at: [360, 180], icon: monitor, label: 受付, note: 注文を受け取る, in: site}
lines:
  - {id: user-reception, from: user, to: reception}
```

```yaml
# docs/guides/order-flow/figures/overview.large.yaml
type: diagram
extends: overview
size: [1320, 400]
frames:
  - {id: site, box: [320, 80, 960, 240], label: 注文サイト}
  - {id: backstage, box: [660, 120, 600, 180], label: 裏の処理, in: site}
nodes:
  - {id: queue, at: [680, 180], icon: inbox, label: 待ち行列, note: 順番にためる, in: backstage}
  - {id: worker, at: [1000, 180], icon: server, label: 注文処理, note: 1 件ずつ進める, in: backstage, hidden: true}
lines:
  - {id: reception-queue, from: reception, to: queue}
  - {id: queue-worker, from: queue, to: worker}
```

```yaml
# docs/guides/order-flow/figures/order-steps.yaml
type: diagram
size: [720, 320]
node-width: 200
lanes:
  - {id: customer, label: 利用者}
  - {id: shop, label: 注文サイト}
nodes:
  - {id: order, at: [200, 40], label: 注文する, in: customer}
  - {id: accept, at: [480, 200], label: 受け付ける, in: shop}
lines:
  - {id: order-accept, from: order, to: accept, via: [[580, 80]], label: 注文の中身}
```

```yaml
# docs/guides/order-flow/figures/deployment.yaml（クラウドの構成図）
type: diagram
size: [1200, 560]
node-shape: icon
node-width: 160
frames:
  - {id: cloud, box: [240, 40, 920, 480], label: AWS Cloud, color: black}
  - {id: region, box: [260, 80, 880, 420], label: リージョン, color: teal, dashed: true, in: cloud}
  - {id: network, box: [280, 120, 640, 360], label: VPC, color: purple, icon: network, in: region}
  - {id: zone-a, box: [480, 160, 200, 300], label: AZ a, color: blue, dashed: true, in: network}
  - {id: private-a, box: [500, 200, 160, 240], label: サブネット, color: teal, in: zone-a}
  - {id: zone-c, box: [700, 160, 200, 300], label: AZ c, color: blue, dashed: true, in: network}
  - {id: private-c, box: [720, 200, 160, 240], label: サブネット, color: teal, in: zone-c}
nodes:
  - {id: user, at: [40, 260], icon: user, label: 利用者, note: 注文する人}
  - {id: balancer, at: [300, 260], icon: network, label: 入口, note: 振り分ける, in: network}
  - {id: orders-a, at: [500, 260], icon: server, label: 注文の処理, note: 1 台目, in: private-a}
  - {id: orders-c, at: [720, 260], icon: server, label: 注文の処理, note: 2 台目, in: private-c}
  - {id: files, at: [940, 260], icon: archive, label: 控えの保存, note: 毎日, in: region}
lines:
  - {id: user-balancer, from: user, to: balancer}
  - {id: balancer-orders-a, from: balancer, to: orders-a}
  - {id: balancer-orders-c, from: balancer, to: orders-c, via: [[380, 250], [800, 250]]}
  - {id: orders-c-files, from: orders-c, to: files, dashed: true}
```

### 比較表（`type: table`）

| キー | 必須 | 書くもの |
|---|---|---|
| `type` | 必須 | `table` |
| `title` | 必須 | 表の題 |
| `columns` | 必須 | 列を、左から並べる。行の名前の列は書かない |
| `columns[].id` | 必須 | 列の名前 |
| `columns[].label` | 必須 | 列の見出し |
| `columns[].option` | 省ける | 列が表す案。その案を見ている間、見出しが目立つ。どの案にも寄せずに見比べる表では書かない |
| `rows` | 必須 | 行を、上から並べる |
| `rows[].id` | 必須 | 行の名前。動きの `highlight` で指す |
| `rows[].label` | 必須 | 行の見出し |
| `rows[].cells` | 必須 | セルの文字を、`columns` と同じ数だけ並べる |

```yaml
# docs/guides/order-flow/figures/compare.yaml
type: table
title: 2 つの案の違い
columns:
  - {id: small, label: まとめて置く, option: small}
  - {id: large, label: 分けて置く, option: large}
rows:
  - {id: busy, label: 混んだとき, cells: [受付も遅くなる, 受付は遅くならない]}
  - {id: people, label: 覚えること, cells: [少ない, 待ち行列の見方が増える]}
```

### グラフ（`type: chart`）

| キー | 必須 | 書くもの |
|---|---|---|
| `type` | 必須 | `chart` |
| `title` | 必須 | グラフの題 |
| `form` | 必須 | `bar`（棒）、`stacked`（積み上げ棒）、`line`（折れ線） |
| `unit` | 必須 | 値の単位 |
| `series` | 省ける（`stacked` では必須。`bar` には書けない） | 系列を 3 つまで。残りは「ほか」にまとめる |
| `series[].id` | 必須 | 系列の名前 |
| `series[].label` | 必須 | 凡例に出す文字 |
| `items` | 必須 | 棒か、折れ線の横の点を並べる |
| `items[].id` | 必須 | 項目の名前。動きの `highlight` で指す |
| `items[].label` | 必須 | 項目に添える文字 |
| `items[].values` | 必須 | 数を、`series` と同じ順、同じ数だけ並べる。`series` がなければ 1 つだけ。`bar` と `stacked` では 0 以上 |

```yaml
# docs/guides/order-flow/figures/cost.yaml
type: chart
title: 1 か月の費用の見込み
form: stacked
unit: 万円
series:
  - {id: server, label: サーバー}
  - {id: database, label: データベース}
items:
  - {id: small, label: まとめて置く, values: [3, 2]}
  - {id: large, label: 分けて置く, values: [5, 3]}
```

## 動き

文の `motion` に部品を並べる。`-` の 1 つに、部品は 1 つだけ書く。

- 並べた部品は、文を話し始めるときに同時に始まる。順番に進めるときは `sequence` に入れ、その中で同時に進めるものは `together` に入れる
- 動きは、文が終わっても続き、次の文の動きと重なってよい。ただし、同じ部品が次の文で始まるなどして途中で切れると、`check` が止める。場面の最後の動きは、終わるまで場面が待つので切れない
- 場面が替わると、すべて元に戻る。前の場面で出したメモ、寄り、隠しノードは、要るなら次の場面でも書く
- `wait` は、`sequence` のすぐ下にだけ書ける。`together` の中には書けない

### 部品の書き方

例は、書けるキーをすべて使っている。秒数は等倍で再生したときのもので、`{focus: [queue], seconds: 1}` のように、部品と並べて `seconds` に書くと変えられる。`flow` の `seconds` は、並べた線をすべて通る長さ。
`focus: []` と `spotlight: []` は、空で書くと元に戻す。ほかの名前は、1 つ以上書く。

| 部品 | 書き方 | 省けるキー | 既定の秒数 | 指せる名前 |
|---|---|---|---|---|
| `focus` | `focus: [reception, queue]` | — | 0.7 | ノード |
| `spotlight` | `spotlight: [reception, queue]` | — | 0.24 | ノード |
| `highlight` | `highlight: [queue-worker]` | — | 0.24 | 線、表の行、グラフの項目 |
| `flow` | `{flow: [user-reception, reception-queue], reverse: true, token: key}` | `reverse`、`token` | 1.3（線 1 本あたり。`seconds` は、線の数 × 1.3 まで） | 線 |
| `stop` | `stop: [queue]` | — | 0.24 | ノードか枠 |
| `start` | `start: [worker]` | — | 0.24 | ノードか枠 |
| `spawn` | `spawn: {at: queue, count: 3, icon: package}` | `spawn.icon` | 0.24 | ノード |
| `remove` | `remove: {at: queue, count: 1}` | `remove.count` | 0.24 | ノード |
| `count` | `count: {at: reception, to: 12, unit: 秒}` | `count.unit` | 1.6 | ノード |
| `note` | `note: {title: 止めずにためる, text: 受付はすぐに返事をする}` | `note.text` | 0.24 | — |
| `stamp` | `stamp: 受付が止まる` | — | 0.24 | — |
| `pulse` | `pulse: [split-worker, options]` | — | 3 | 理由、リスク、未決事項か、画面の部品 |
| `option` | `option: large` | — | 書けない | 案 |
| `show` | `show: compare` | — | 書けない | 図 |
| `clear` | `clear: true` | — | 書けない | — |
| `wait` | `wait: 0.5` | — | 書けない | — |
| `run` | `run: take-one` | — | 書けない | 名前を付けた動き |
| `sequence` | `sequence: [{stop: queue}, {start: queue}]` | — | 書けない | — |
| `together` | `together: [{stop: queue}, {stamp: 受付が止まる}]` | — | 書けない | — |

### 部品がすることと、いつまで残るか

| 部品 | すること | いつまで残るか |
|---|---|---|
| `focus` | 書いたノードが収まるように寄る。空なら全体を映す | 次の `focus` か `show` まで |
| `spotlight` | 書いたノードを明るくし、ほかの色を引く。空なら戻す | 次の `spotlight` か `show` まで |
| `highlight` | 線、表の行、グラフの項目を強調する | 次の `highlight` か `clear` まで |
| `flow` | 線の上に印を流す。続けて通る線を順に書く。つながらない線は、`flow` を分ける。`reverse: true` で、道のりを終わりから始めへ戻る。`token` は印の形で、`dot`（丸）か `key`（鍵）。省けば `dot` | 流れ終わるまで |
| `stop`、`start` | ノードを止まった姿、動いている姿にする。隠したノードは `start` で出る。`start` したノードには「稼働」の札が付くので、`stop` の印を消すだけなら `clear` を使う。枠を書くと、中のノードをまとめて変える | 同じノードへの次の `stop` か `start`、または `clear` まで |
| `spawn`、`remove` | ノードの下の縁に、小さな部品を増やす、減らす。続けて `spawn` すると積み上がる。`icon` を省けばノードのアイコン、`count` を省いた `remove` はすべて消す | `remove` か `clear` まで |
| `count` | ノードの上の縁で、0 から `to` まで数え上げる | `clear` まで |
| `note` | 図の下に、短いメモを左から並べる | `clear` まで。`stamp` と合わせて 4 つを超えたら、古いものから消える |
| `stamp` | 悪い結果を、赤い縁と禁止の印の付いた短い文字で出す。よい結果には `note` を使う | `note` と同じ |
| `pulse` | 理由、リスク、未決事項のマークを光らせる。`options` は案の切り替え、`open-items` は未決事項の一覧、`premises` は「目的と前提」を光らせる。案や未決事項のない解説では、その部品が出ないので書けない | 光り終わるまで |
| `option` | 見せる案を切り替える。寄りと明るさは残る | 次の `option` か、場面の終わりまで |
| `show` | 図を替える。箱と線の図の上に、比較表かグラフを書くと、替えずに右へ重ねる。重ねたものは、下の図の名前を書くと閉じる。どの `show` でも、寄りと明るさは元に戻るので、要るなら同じ文に書き直す | 次の `show` か、場面の終わりまで |
| `clear` | `highlight`、`stop`、`start`、`spawn`、`count`、`note`、`stamp` で変えた姿を戻す。`start` で出した隠しノードは、また隠れる。寄り、明るさ、案、図は変えない | — |
| `wait` | 書いた秒だけ待つ | — |
| `run` | `motions.yaml` の組み合わせを使う | 中の部品ごと |

同時に始まるときは、`clear`、`option`、`show` の順に先に当てる。書く順で結果は変わらない。

動きが指す名前は、出ている図の、少なくとも 1 つの案になければならない。見ている案の図にない名前は、除いて動く。理由などの `at` も同じで、片方の案の図にしかないノードを書ける。

### `motions.yaml`

名前ごとに、同時に始める部品を並べる。順番に進めるなら `sequence` を書く。何度も使う組み合わせに名前を付ける。中から `run` で、別の組み合わせも使える。

```yaml
# docs/guides/order-flow/motions.yaml
take-one:
  - flow: queue-worker
  - remove: {at: queue, count: 1}
```

## `evidence.yaml`

ここから下のファイルは、どれも名前をキーにして並べる。

| キー | 必須 | 書くもの |
|---|---|---|
| `title` | 必須 | 根拠の題 |
| `source` | 必須 | 根拠の種類。下の表から選ぶ |
| `supports` | 必須 | 裏付けるもの。下の表から選ぶ |
| `checked` | 必須 | 開いて確かめた日 |
| `url` | 省ける（`source: code` 以外では、`place` とどちらか 1 つだけが必須） | 見る人が開ける `http` か `https` の URL |
| `place` | 省ける（`source: code` には書けない） | URL がないときの、置き場所の説明 |
| `commit` | 省ける（`source: code` では必須。ほかには書けない） | 確かめたコミット |
| `file` | 省ける（`source: code` では必須。ほかには書けない） | ファイルのパス |
| `lines` | 省ける（`source: code` では必須。ほかには書けない） | 行。`10` か `10-42` |

```yaml
# docs/guides/order-flow/evidence.yaml
queue-order:
  title: 待ち行列の順序の保証
  source: official
  supports: technology
  checked: 2026-12-22
  url: https://example.com/queue
reception-code:
  title: 今の受付の処理
  source: code
  supports: current
  checked: 2026-12-22
  commit: "3f2a9c1"
  file: src/reception.ts
  lines: 10-42
split-meeting:
  title: 受け方を決めた打ち合わせ
  source: record
  supports: reason
  checked: 2026-12-22
  place: 社内の議事録
```

### 根拠の種類と、裏付けられること

| `supports` | 使える `source` | 紹介（`introduction`）では使えない `source` |
|---|---|---|
| `current`（今の動き。`code` なら、示したコミットの時点の動き） | `code`（コードと設定）、`observation`（実際の動作や計測） | `code` |
| `reason`（選んだ理由） | `record`（判断の記録、議事録）、`official`（提供元の公式の文書）、`pricing`（料金表）、`observation` | — |
| `technology`（製品や技術の性質） | `official` | — |
| `requirement`（これから作るもの、要件） | `agreement`（要件の資料、合意、仕様書） | `agreement` |
| `estimate`（費用、時間の見込み） | `pricing`、`observation`、`calculation`（計算の前提） | — |

## `reasons.yaml`

| キー | 必須 | 書くもの |
|---|---|---|
| `title` | 必須 | 決めたこと |
| `criteria` | 必須 | 判断の基準 |
| `rejected` | 省ける | 採らなかった案 |
| `rejected[].name` | 必須 | 採らなかった案の名前 |
| `rejected[].why` | 必須 | 採らなかった理由 |
| `evidence` | 省ける | 根拠 |
| `at` | 必須 | マークを付ける `<図>.<ノード>`。1 つ以上。マークからだけ開けるので、1 つは場面に出す図を指す |

```yaml
# docs/guides/order-flow/reasons.yaml
split-worker:
  title: 注文処理を受付から分ける
  criteria: 受付が混んでも、注文を取りこぼさないこと
  rejected:
    - {name: 受付の中で処理まで済ませる, why: 混んだときに受付の画面ごと遅くなる}
  evidence: [split-meeting]
  at: overview.worker
```

## `risks.yaml`

| キー | 必須 | 書くもの |
|---|---|---|
| `title` | 必須 | 起こりうること |
| `text` | 必須 | いつ起き、どうなるか |
| `evidence` | 省ける | 根拠 |
| `at` | 必須 | マークを付ける `<図>.<ノード>`。1 つ以上。マークからだけ開けるので、1 つは場面に出す図を指す |

```yaml
# docs/guides/order-flow/risks.yaml
double-order:
  title: 同じ注文を 2 回処理することがある
  text: 処理の途中で止まると、同じ注文がもう一度渡される
  at: overview.worker
```

## `faq.yaml`

| キー | 必須 | 書くもの |
|---|---|---|
| `question` | 必須 | 質問 |
| `answer` | 必須 | 答え |
| `evidence` | 省ける | 根拠 |

```yaml
# docs/guides/order-flow/faq.yaml
queue-limit:
  question: 待ち行列がいっぱいになったら？
  answer: 受付が新しい注文を断り、時間をおくよう画面で伝える
```

## `open-items.yaml`

| キー | 必須 | 書くもの |
|---|---|---|
| `title` | 必須 | 決まっていないこと |
| `when` | 必須 | `blocking`（決めないと進めない）、`later`（後で決める） |
| `candidates` | 省ける（`blocking` では必須） | 候補を 2 つ以上 |
| `affects` | 省ける（`blocking` では必須） | 影響する所を、1 つの文字で書く |
| `decide-by` | 省ける（`later` では必須） | 決める時期か、きっかけ |
| `at` | 省ける | マークを付ける `<図>.<ノード>` |
| `source` | 省ける | 元になる仕様書や計画の場所。画面には出ない |

```yaml
# docs/guides/order-flow/open-items.yaml
stock-timing:
  title: 在庫の更新は即時か、毎晩か
  when: blocking
  candidates: [即時, 毎晩]
  affects: 費用、注文の流れ
  at: overview.reception
  source: docs/requirements.md
overseas:
  title: 海外からの注文への対応
  when: later
  decide-by: 国内版の公開後
```

## `shared/` のファイル

`shared/` は、同じリポジトリのほかの解説も使っている。すでにあれば読んでから足し、ほかの解説のために書いたものは変えない。

用語（`glossary.yaml`）は、用語をキー、説明を値にする。

```yaml
# docs/guides/shared/glossary.yaml
待ち行列: 届いた注文を順番にためておき、後ろの処理が 1 件ずつ取り出す仕組み
ワーカー: 待ち行列から注文を取り出して、処理を進めるプログラム
```

読み方（`readings.yaml`）は、字幕の書き方をキー、読み上げの読み方を値にする。英字の略語、製品名、数と単位、読み違えやすい漢字のうち、読み間違えそうな語だけを書く。キーは、空白も含めて字幕のとおりに書く（`"EC 2": イーシーツー`）。
字幕では、英単語や数字の前後に半角の空白を置いてよい。声にするときに詰めるので、そこで声は止まらない。

```yaml
# docs/guides/shared/readings.yaml
API: エーピーアイ
```

`icons/` の画像は、`.svg`、`.png`、`.jpg`（`.jpeg`）、`.webp` を使う。拡張子を除いた名前を `icon` に書く。同梱の Lucide と同じ名前なら、こちらを使う。

## `check` が見つけること

書く前に知っておくと、`check` を一度で通せる。図の座標の決まりは [figures.md](figures.md) に書いてある。

### 文字の長さ

全角の文字数で数える。半角は 0.6 文字分、半角の大文字は 0.75 文字分とする。

| 書くもの | 上限 |
|---|---|
| 字幕 | 64 |
| メモの題 | 13 |
| メモの行 | 15 |
| スタンプ | 9 |

### 動き

- 文をまたいで続く動きの途中で図を替えると、次の文の動きが指す名前が、声の長さによって見つからなくなることがある。「声の長さによっては、今の図に…」と出たら、`show` を文の始めに置く
- 書いても姿の変わらない動きは止まる。前と同じノードを `spotlight` に書く、寄る範囲の変わらない `focus` を書く、全体が映っているのに `focus: []` と書く、出ている図を `show` に書くなど（重ねた表を閉じるために、下の図を書くのはよい）。`[a, b]` の次に `[a]` と狭めるのは、`b` の色が引くのでよい。案があるときは、どれか 1 つの案で変わればよい
- 終わる前に切れる動きは止まる。よくあるのは、短い文に長い `flow` や `count` を付け、次の文で図を替えたり `clear` したりするもの。1 文は、10 文字で 1 秒ほどと見込む。動きの方が長ければ、`seconds` で縮めるか、文を延ばすか、次の動きを後ろの文へ移す
- 案があるときは、どの案を選んでいても、上の決まりを満たすこと。片方の案の図にしかないノードだけを動かす文が続くと、もう片方の案では図が止まる。先に `option` で案を選んでおくと防げる

### 図の変わらない文

図の変わった文の後に続けてよい数は、次のとおり。これより続けると止まる。

| 文 | 続けてよい数 |
|---|---|
| 何も変わらない文 | 1 |
| `note` と `stamp` のほかに何も変わらない文 | 2 |

どの文にも、`note` と `stamp` でない動きを 1 つは付けると止まらない。`flow`、`count`、`pulse` のように、出てから消える動きも、変わったと数える。

### 使われていないもの

目次にない台本、どの場面でも使わず、`extends` でも受け継がれない図（どの案にも専用の図があるときの、案の名前の付いていない図も含む）、どこからも指さない根拠、質問、名前を付けた動きは止まる。`at` の指す図がどれも場面に出ない理由とリスクも、ページのどこからも開けないので止まる（`extends` で受け継ぐだけの図は、場面に出ることに数えない）。消すか、使う。

### 表とグラフの大きさ

画面に入る数は次のとおり。これより多いと止まる。

| 出し方 | 比較表の行 | 棒の数 |
|---|---|---|
| 単独 | 6 | 5 |
| 単独で、メモも出す場面 | 5 | 4 |
| 箱と線の図に重ねる | 6 | 5 |

文字が折り返すと、入る数は減る。2 列の表で折り返さないのは、単独ならセルが全角 20 文字、行の見出しが 15 文字まで。重ねると幅が半分以下になり、セルが 7 文字、行の見出しが 5 文字までになる。
重ねる表は 2 列、4 行、セルと行の見出しは全角 11 文字ほどまで（2 行に折り返す）を目安にする。それより多く比べるなら、重ねずに、場面の `figure` に表を書いて単独で出す。
折れ線グラフは、横の名前が隣と重ならない数にする。「10 月」ほどの長さなら、重ねるときは 6 つ、単独なら 12 までを目安にする。

## コマンド

`docs/guides/` のあるリポジトリのルートで呼ぶ。`<解説>` は、`docs/guides/` の下のフォルダの名前。
問題があれば終了コードが 1、引数の誤りなら 2 になる。

| コマンド | すること |
|---|---|
| `owlcast check <解説>` | データを読み、問題を `<ファイル>:<行>: <問題>` の形で一度にすべて出す。なければ、本編と深掘りの長さを出す。声を作る前でも使える |
| `owlcast shot <解説> -o <フォルダ> [<項目>/<場面> …]` | 文ごとに、話し終えたときの見た目を PNG にする。場面を書かなければ、前に作ったときから変わった場面だけを作る |
| `owlcast voice <解説> [--accept-voicevox-terms]` | まだ声のない文の声を作る |
| `owlcast export <解説> [<解説> …] -o <ファイル>` | 検査をしてから、1 つの HTML にする。並べた解説は 1 つにまとめる。問題か、声のない文があれば、書かずに止まる |

- 進める順は、`check`、`shot`、`voice`、`export`。台本を直したら、`check` からやり直す
- `shot` の画像の名前は `<解説>.<項目>.<場面>.<文の番号>.png`。案によって姿が変わる場面は、`<場面>` の後に案の名前が付く。画像は Git に入れない場所に置く
- `shot` には Chrome、Chromium、Edge、Brave のどれかが要る。別の場所にあれば、環境変数 `OWLCAST_BROWSER` に実行ファイルのパスを書く。どれもなければ、見た目を確かめていないことを人に伝える
- `voice` は、初めて使うときに、声を作る VOICEVOX を約 92 MB 取得する。`--accept-voicevox-terms` は、人が利用規約に同意したときにだけ付ける
- 声を作ると、文の長さが見込みから実際の長さに変わる。`voice` の後に、もう一度 `check` を通す
- 並べた解説は、書いた順に目次の上に名前が並び、始めの解説が開く。目次、案、未決事項は、解説ごとに分かれる
