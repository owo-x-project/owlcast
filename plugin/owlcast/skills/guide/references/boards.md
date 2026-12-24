# 比較表とグラフの書き方

比較表かグラフを描くときだけ読む。どれを使うかは [figures.md](figures.md#図表の選び方) で決め、ほかの書き方は [format.md](format.md) に従う。
例は、[format.md](format.md) の例の `main` に `compare` を足すと、そのまま `check` を通る。

## 比較表（`type: table`）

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

## グラフ（`type: chart`）

| キー | 必須 | 書くもの |
|---|---|---|
| `type` | 必須 | `chart` |
| `title` | 必須 | グラフの題 |
| `form` | 必須 | `bar`（棒）、`stacked`（積み上げ棒）、`line`（折れ線）。`bar` と `stacked` は 0 から始まる |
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

## 図に重ねるとき

```yaml
# docs/guides/order-flow/scripts/compare.yaml
title: 2 つの案を比べる
scenes:
  - id: compare
    figure: overview
    lines:
      - zundamon: それで、どっちがいいのだ？
        motion:
          - option: large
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
```

箱と線の図の上に、`show` で比較表やグラフを書くと、右に重なり、図は画面の左半分に縮む。`show` と同じ文に `focus` を書き、話に関わるノード 2 つほどに寄る。

| `focus` に書くノード（幅 240、間隔 80） | 重ねたときの倍率 |
|---|---|
| 横に並ぶ 2 つ | 0.7 倍 |
| 横に並ぶ 3 つ | 0.5 倍 |
| 横に並ぶ 4 つ（上下 2 段でも同じ） | 使えない（0.4 倍になり、名前が 10px より小さい） |

## 表とグラフの大きさ

画面に入る数は次のとおり。これより多いと止まる。

| 出し方 | 比較表の行 | 棒の数 |
|---|---|---|
| 単独 | 6 | 5 |
| 単独で、メモも出す場面 | 5 | 4 |
| 箱と線の図に重ねる | 6 | 5 |

文字が折り返すと、入る数は減る。2 列の表で折り返さないのは、単独ならセルが全角 20 文字、行の見出しが 15 文字まで。重ねると幅が半分以下になり、セルが 7 文字、行の見出しが 5 文字までになる。
重ねる表は 2 列、4 行、セルと行の見出しは全角 11 文字ほどまで（2 行に折り返す）を目安にする。それより多く比べるなら、重ねずに、場面の `figure` に表を書いて単独で出す。
折れ線グラフは、横の名前が隣と重ならない数にする。「10 月」ほどの長さなら、重ねるときは 6 つ、単独なら 12 までを目安にする。
