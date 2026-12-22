# 図の選び方と置き方

図は自動で配置されない。ノード、枠、線の座標を自分で決め、目盛りに揃えて置く。
項目の書き方は [format.md](format.md) に従う。

`check` は、目盛りからのずれ、重なり、斜めの線、交差、はみ出し、収まらない文字を見つける。
**間隔のばらつき、余白の不足、列の不揃い、マークと線の重なりは見つけない。** この文書のとおりに置き、`shot` の画像で確かめる。

## 図表の選び方

伝えたいことの形で選ぶ。

| 伝えたいこと | 図表 | 描き方 |
|---|---|---|
| 何がどこにあり、どうつながるか | 構成図 | 枠を入れ子にし、役割の同じものを同じ高さに揃える |
| 誰が、どの順に、何をするか | 流れの図 | 登場するものごとに帯（`lanes`）を分け、手順を左から右へ並べる。列は 4 つまで |
| 何がきっかけで、どの状態に変わるか | 状態の図 | 状態を箱、きっかけを線の `label` にする |
| データがどう結び付くか | 関係の図 | 結び付きの中心を中央に置き、話に出るものだけを描く |
| 画面で何をするか | 画面の見取り図 | 操作する所だけをノードにし、ほかは枠だけにする |
| 案のどこが違うか | 比較表（`table`）と、案ごとの図 | 同じ項目を同じ順に並べ、どの案にも寄せない |
| どれだけ多いか | 棒グラフ（`bar`） | 0 から始まる。単位を付ける |
| 何が占めるか | 積み上げ棒グラフ（`stacked`） | 系列は 3 つまで。残りは「ほか」にまとめる |
| 時間とともにどう変わるか | 折れ線グラフ（`line`） | 変わり目に、話す出来事を合わせる |

- 1 つの項目では同じ図を使い続け、寄る所（`focus`）を変えて話す
- 話が構成から手順に移るときのように、伝えたいことの形が変わったら図を替える
- 話に出ないものは描かない

## 置く順序

1. 話に出るものを書き出し、アイコンと、名前、補足を決める
2. いちばん長い文字から `node-width` を決める
3. 主な流れを左から右へ 1 行に並べ、枝分かれしたものを上下の行に置く
4. 枠を、中のノードから余白を取って決める
5. 線を引き、斜めになる所と、ほかのノードを通る所に `via` を足す
6. いちばん右と下のものから 40 空けて、`size` を決める

## 座標

- 図の左上が `[0, 0]`。`at`、`box`、`size`、`node-width` は、すべて 20 の倍数で書く。`via` だけは 10 の倍数でよい
- ノードの `at` は左上の角。高さは 80、幅は `node-width`。真ん中は、横が `at` + 幅の半分、縦が `at` + 40
- 画面の図の所は、横が縦の 2 倍ほど。図もこの形に近いと、大きく映る。行は 2 つまでを目安にし、3 つになるなら、後の文で必ず寄る
- 幅が 1400、高さが 500 を超える図は、全体を映すと字が小さい。全体を見せるのは始めの文だけにし、後の文では、話すノード 2 つか 3 つに `focus` で寄る
- 比較表やグラフを右に重ねると、図は画面の左半分に縮む。`show` と同じ文に `focus` を書き、話に関わるノード 2 つほどに寄る
- 隠したノード（`hidden`）の場所は、出すまで空いて見える。大半の場面で出すものは隠さない。出すと「稼働」の札が付くので、手順や状態の箱ではなく、動き出すもの（予備の機械など）に使う

## ノードの大きさ（`node-width`）

同じ図の中では、すべて同じ大きさになる。名前（字の大きさ 20）と補足（16）の、いちばん長いものが収まる幅を選ぶ。収まる全角の文字数は次のとおり。

| `node-width` | アイコンあり：名前 | アイコンあり：補足 | 文字だけ：名前 | 文字だけ：補足 |
|---|---|---|---|---|
| 200 | 5 | 7 | 8 | 10 |
| 240（既定） | 7 | 9 | 10 | 13 |
| 280 | 9 | 12 | 12 | 15 |
| 320 | 11 | 14 | 14 | 18 |

- 半角は 0.6 文字分、半角の大文字は 0.75 文字分と数える
- ぎりぎりまで詰めない。見る人のパソコンの書体で、字の幅は変わる
- 1 つだけ長い名前があるときは、幅を広げずに、名前を短くして残りを補足か台本に回す
- 物や人にはアイコンを付け、手順や状態は文字だけの箱にする。1 枚の図の中で、役割の同じノードの形を揃える

## 間隔と余白

| 所 | 空ける長さ |
|---|---|
| ノードとノードの間 | 横 40 以上、縦 80 以上。同じ図の中では、横どうし、縦どうしを同じ長さにする。迷ったら、どちらも 80。枠の外と中の間だけは、広くてよい |
| 枠と、中のノードの間 | 左右 20 以上、下 40 以上、上 60 以上（上には枠の名前が入る） |
| 外の枠と、入れ子の枠の間 | 左右と下 20 以上、上 40 以上 |
| 枠の縁と、外のノードの間 | 40 以上 |
| 図の端と、ノードや枠の間 | 40。帯の図の右の端は 80 まで空けてよい |

- ノードは、縦横の列に揃える。同じ行の `at` の縦、同じ列の `at` の横を、同じ数にする
- 枠の名前は全角（枠の幅 - 40）÷ 18 文字まで

### 計算の例

`node-width` が 240 で、枠の中に 2 つを横に並べるとき。

- 1 つめのノードを `[360, 160]` に置く
- 2 つめは、横が 360 + 240 + 80 = 680 なので `[680, 160]`
- 枠は、左が 360 - 40 = 320、上が 160 - 80 = 80、右が 680 + 240 + 40 = 960、下が 160 + 80 + 40 = 280。`box: [320, 80, 640, 200]` になる

## 帯（`lanes`）

- 上から順に高さ 160 ずつ積む。1 本目は縦の 0 から 160、2 本目は 160 から 320
- 左の 160 は名前の場所なので、ノードは横の 200 から右に置く。帯の名前は全角 8 文字まで
- ノードは帯の上下の真ん中に置く。縦は、1 本目が 40、2 本目が 200、3 本目が 360
- `size` の高さは、帯の数 × 160
- 手順は、帯が違っても列をずらし、左から右へ進める。手順が 5 つ以上なら、別の帯の手順を同じ列に置いて縦に結ぶか、図を 2 枚に分ける

## 線

線は、ノードの縁の真ん中から出て、縁の真ん中に入る。縦と横だけで結び、斜めにはならない。

- 同じ行か同じ列の隣どうしは、`via` なしで真っすぐ結べる
- 行も列も違うときは、`via` で曲げる
  - 1 回曲げる：`via: [[<to の真ん中の横>, <from の真ん中の縦>]]`。横から出て、上か下に入る
  - 2 回曲げる：間の横の位置を決め、`via: [[<間の横>, <from の真ん中の縦>], [<間の横>, <to の真ん中の縦>]]`。横から出て、横に入る
  - 上下の行の間を通す：`via: [[<from の真ん中の横>, <間の縦>], [<to の真ん中の横>, <間の縦>]]`。上下から出て、上下に入る
- 1 つめの `via` が横に離れていれば左右の縁から、縦に離れていれば上下の縁から出る。最後の `via` と `to` の間も同じ
- ほかのノード、枠の名前、線のラベルの上を通さない。間に別のノードがあれば、行の間を通して回り込む
- 同じノードにつながる線どうしは、重ねてから分けてよい。それ以外の線は、交わっても触れてもいけない
- 枠の縁は、横切ってよい

線の `label` は、いちばん長い区間の真ん中に付く。横の区間なら上、縦の区間なら右。
1 文字が 16 なので、間隔 80 の横の線には全角 4 文字まで。長いときは、間隔を広げるか、縦の長い区間に付くようにする。

## ノードに付くもの

ノードの縁には、動きやマークが次の場所に付く。文字とアイコンには重ならないが、線とは重なることがある。

| 場所 | 付くもの |
|---|---|
| 上の縁の左 | `stop`、`start` の「停止」「稼働」、`count` の数 |
| 上の縁の右 | 理由、リスク、未決事項のマーク。右端から、未決、リスク、理由の順 |
| 下の縁の左 | `spawn` で増やした部品。1 つが 28 の幅を取る |

- マークが 3 つ付くノードには、線を上から入れない。`node-width` が 200 なら、理由と未決の 2 つでも入れない
- 線が上から入るノードに、「停止」と数を同時に出さない
- 線が下から出るノードに `spawn` するのは、`node-width` が 240 なら 4 つ、200 なら 3 つまで

## アイコンの選び方

アイコンは、同梱の [Lucide](https://lucide.dev/) の名前か、`shared/icons/` の画像の名前を書く。絵文字や文字で代わりにしない。

| 表すもの | 名前 |
|---|---|
| 人、組織 | `user`、`users`、`building`、`store`、`factory`、`headset` |
| 使う端末と画面 | `monitor`、`laptop`、`smartphone`、`globe`、`printer`、`scan-barcode` |
| 動くもの | `server`、`cpu`、`container`、`cloud`、`bot`、`workflow`、`settings`、`zap` |
| ためるもの | `database`、`hard-drive`、`inbox`、`archive`、`folder`、`list-ordered` |
| 通すもの、つなぐもの | `network`、`router`、`webhook`、`funnel` |
| 知らせ | `mail`、`bell`、`message-square` |
| 注文、支払い、物 | `shopping-cart`、`credit-card`、`receipt`、`package`、`truck`、`warehouse` |
| 書類と記録 | `file-text`、`clipboard-list`、`table-2`、`chart-column`、`chart-line` |
| 時間と繰り返し | `clock`、`calendar-days`、`refresh-cw` |
| 守るもの、確かめるもの | `lock`、`key-round`、`shield-check`、`id-card`、`search`、`eye`、`circle-check` |
| 作るもの、出すもの | `code`、`git-branch`、`flask-conical`、`wrench`、`rocket` |

- まず、この表から選ぶ。Lucide は名前が変わることがあり、表にない名前は、見つからないと `check` が止める
- 同じ役割のノードには、同じアイコンを使う。違う役割には、違うアイコンを使う
- 製品のロゴは同梱されていない。要るときは、利用条件を確かめて `shared/icons/` に置き、取得元と条件を `shared/icons/README.md` に書く

## 良い例

### 構成図を、案ごとに分ける

2 つの案に共通のものを `plan-base` に置き、案ごとの図で受け継ぐ。

```yaml
# plan-base.yaml
type: diagram
size: [1360, 600]
node-width: 240
nodes:
  - {id: user, at: [40, 280], icon: user, label: 利用者, note: 注文する人}
  - {id: reception, at: [360, 280], icon: monitor, label: 受付, note: 注文を受け取る, in: site}
frames:
  - {id: site, box: [320, 40, 640, 520], label: 注文サイト}
lines:
  - {id: user-reception, from: user, to: reception}
```

```yaml
# plan.small.yaml
type: diagram
extends: plan-base
nodes:
  - {id: reception, at: [360, 280], icon: monitor, label: 受付と処理, note: 1 台ですべて行う, in: site}
  - {id: orders, at: [680, 280], icon: database, label: 注文データ, note: 注文の記録, in: site}
  - {id: standby, at: [680, 120], icon: database, label: 予備, note: 記録の写し, in: site, hidden: true}
  - {id: payment, at: [1080, 440], icon: credit-card, label: 決済会社, note: 支払いを確かめる}
lines:
  - {id: reception-orders, from: reception, to: orders}
  - {id: reception-payment, from: reception, to: payment, via: [[480, 480]], label: 支払いの確認}
  - {id: orders-standby, from: orders, to: standby}
```

- 枠の中で横に並ぶノードは、どれも間が 80。上下の行の間も 80。枠の外の `payment` だけは、枠から離すために広く空けた
- `via: [[480, 480]]` は、`reception` の真ん中の横（360 + 120）と、`payment` の真ん中の縦（440 + 40）。下から出て、左に入る
- `standby` は隠しておき、話に出たときに `start: standby` で出す。出る場所は、始めから空けてある
- ほかの案でノードが増えて広がるときは、その案の図に `size` と `frames` を書いて置き換える

### 流れの図を、帯で分ける

```yaml
# release-steps.yaml
type: diagram
size: [1320, 480]
node-width: 200
lanes:
  - {id: developer, label: 作る人}
  - {id: checker, label: 確かめる人}
  - {id: operator, label: 動かす人}
nodes:
  - {id: build, at: [200, 40], label: 作る, in: developer}
  - {id: test, at: [480, 200], label: 試す, in: checker}
  - {id: switch, at: [760, 360], label: 1 割だけ替える, in: operator}
  - {id: finish, at: [1040, 360], label: すべて替える, in: operator}
lines:
  - {id: build-test, from: build, to: test, via: [[440, 80], [440, 240]]}
  - {id: test-build, from: test, to: build, via: [[580, 300], [300, 300]], label: 直す}
  - {id: test-switch, from: test, to: switch, via: [[720, 240], [720, 400]]}
  - {id: switch-finish, from: switch, to: finish}
```

- 列は 4 つ。横の間は、どれも 80
- 進む線は、列の間の真ん中（440、720）で曲げ、横から出て横に入る
- 戻る線は下を回し、進む線と重ねない。いちばん長い横の区間に「直す」が付く

## 悪い例

`# check:` の行は、`check` が出す問題。

### 間隔と余白がばらばら

`check` は通るが、揃っていないので見づらい。

```yaml
# bad/uneven.yaml
type: diagram
size: [1060, 300]
frames:
  - {id: site, box: [340, 100, 680, 120], label: 注文サイト}
nodes:
  - {id: user, at: [40, 140], icon: user, label: 利用者}
  - {id: reception, at: [340, 140], icon: monitor, label: 受付, in: site}
  - {id: worker, at: [720, 140], icon: server, label: 注文処理, in: site}
lines:
  - {id: user-reception, from: user, to: reception}
  - {id: reception-worker, from: reception, to: worker}
```

- ノードの間が 60 と 140 で違う。どちらも 80 にし、`reception` を `[360, 140]`、`worker` を `[680, 140]` に置く
- `reception` の左の縁が、枠の縁に重なっている。枠の左を 320 にする
- 枠の上の余白が 40、下が 0 しかない。`box: [320, 60, 640, 200]` にし、`size` の幅を 1000 にする

### 間にあるノードを、線が突き抜ける

```yaml
# bad/through.yaml
# check: 線 reception-orders が「待ち行列」を横切っています
type: diagram
size: [1000, 280]
nodes:
  - {id: reception, at: [40, 100], icon: monitor, label: 受付}
  - {id: queue, at: [360, 100], icon: inbox, label: 待ち行列}
  - {id: orders, at: [680, 100], icon: database, label: 注文データ}
lines:
  - {id: reception-orders, from: reception, to: orders}
```

`orders` を下の行の `[360, 260]` に移し、`via: [[160, 300]]` で下から回す。`size` は `[640, 380]` にする。同じ行のままなら、`via: [[160, 40], [800, 40]]` で上を回す。

### 行も列も違うのに、曲げていない

```yaml
# bad/slanted.yaml
# check: 線が斜めになっています。縦と横だけで結んでください：order-accept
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
  - {id: order-accept, from: order, to: accept}
```

`via: [[580, 80]]` を足す。`accept` の真ん中の横（480 + 100）と、`order` の真ん中の縦（40 + 40）。

### 文字を詰め込み、目盛りから外す

```yaml
# bad/cramped.yaml
# check: 20 の倍数で書いてください：310
# check: 文字が幅に収まりません（およそ全角 7 文字まで）：注文受付サーバー
# check: 文字が幅に収まりません（およそ全角 9 文字まで）：注文を受けて記録し返事をする
type: diagram
size: [600, 160]
nodes:
  - {id: user, at: [40, 40], icon: user, label: 利用者}
  - {id: reception, at: [310, 40], icon: server, label: 注文受付サーバー, note: 注文を受けて記録し返事をする}
lines:
  - {id: user-reception, from: user, to: reception}
```

名前は「受付」、補足は「注文を受け取る」にし、残りは台本で話す。位置は `[360, 40]` にし、`size` の幅を 640 に広げる。

## 確かめること

`check` を通した後、`shot` の画像で次を見る。

- 同じ行、同じ列のノードが揃い、間隔が同じか
- 枠の名前と、中のノードやマークが重なっていないか
- 線が、マーク、「停止」や数の札、`spawn` で増えた部品に重なっていないか
- 話しているノードが画面の中にあり、名前を読めるか。比較表やグラフを重ねても見えるか
- 話に出ないノードが残っていないか
