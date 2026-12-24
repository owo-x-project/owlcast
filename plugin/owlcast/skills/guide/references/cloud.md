# クラウドの構成図の描き方

クラウドの上の構成を描くときだけ読む。置き方のほかの決まりは [figures.md](figures.md)、書き方は [format.md](format.md) に従う。

AWS などの上の構成は、クラウドの構成図の書き方で描く。箱を並べた図で代わりにしない。題材に構成図があれば、枠の入れ子と、部品の置き場所をそれに合わせる。

## 描き方

- `node-shape: icon` にし、部品を、クラウドの公式のアイコンと名前、補足で描く
- クラウド、リージョン、ネットワーク（VPC）、区画（AZ）、サブネットを、枠の入れ子で描く。**中が空でも省かない**。使わない区画や、別のリージョンの複製先も、題材にあれば描く。枠と、構成を見て取るのに要る部品は、話に出なくても描く
- 行を減らすために枠や部品を省かず、後の文で寄る
- ネットワークの中に置くものと、外のサービス（オブジェクトの保存、監視、認証など）を分けて置く
- 区画は、同じ幅の列か、同じ高さの行にして並べ、同じ役割の部品を、どの区画でも同じ場所に置く
- 案ごとに図が違うときは、枠と共通の部品だけの図を作り、どの案も `extends` で受け継ぐ。枠の位置は変えず、中の部品だけを替える
- 通信は実線、複製やバックアップは `dashed: true` の破線にする
- 始めの文で全体を見せ、後の文では、話している区画や部品に `focus` で寄る

[format.md](format.md#箱と線の図type-diagram) の図に、次のキーを足せる。

| キー | 必須 | 書くもの |
|---|---|---|
| `node-shape` | 省ける | ノードの形。`card`（札）か `icon`（アイコンの下に名前と補足を置く）。省けば `card`。`icon` でも、アイコンのないノードは札になる |
| `frames[].color` | 省ける | 枠の線と名前の色。下の表から選ぶ |
| `frames[].dashed` | 省ける | `true` なら、枠の線を破線にする。`color` のある枠にだけ書ける |
| `frames[].icon` | 省ける | 枠の左上の角に付けるアイコン。`color` のある枠にだけ書ける |

| 枠 | `color` | `dashed` |
|---|---|---|
| クラウド | `black` | 書かない |
| リージョン | `teal` | `true` |
| VPC | `purple` | 書かない |
| AZ | `blue` | `true` |
| パブリックサブネット | `green` | 書かない |
| プライベートサブネット | `teal` | 書かない |
| Auto Scaling グループ | `orange` | `true` |
| そのほかのまとまり | `gray` | `true` |

## 寸法

札の図と、次の所が違う。

- 高さは 120 で変えられない。線は、左右ならアイコンの縁、上下ならノードの縁に付く。線の付く高さは、札と同じ `at` + 40
- 名前と補足は、`node-width` いっぱいまで使える。160 なら、名前が全角 8 文字、補足が 10 文字まで
- ノードの間は、横 20 以上、縦 40 以上。線を通す所は、行の間を 40 空け、その真ん中を通す
- 枠と中のノードの間は、左右と下 20 以上、上 60 以上。入れ子の枠の間は、左右と下 20 以上、上 40 以上
- 線は、アイコンの横の空いた所は通れるが、名前と補足の上は通れない

## 例

[format.md](format.md) の例の `main` に `placement` を足すと、そのまま `check` を通る。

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

```yaml
# docs/guides/order-flow/scripts/placement.yaml
title: 注文の処理を置く所
scenes:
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
