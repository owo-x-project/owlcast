# Product

<!-- impeccable:product-schema 1 -->

見た目を決めるのに要ることだけを書く。目的と要件は [正本](../../docs/specs/index.adoc) にある。

## Platform

web

## Users

自席で 1 人で、PC のブラウザーで解説を見る人。

- 既存の案件に新しく入り、現状をつかみたい人
- 見積もりの前に、要件をどう実現できそうかを確かめたい人
- MR の差分を読む前に、変更をつかみたい人
- 端末で AI と話しながら、隣に開いたページで、増えていく図を見る人（壁打ち）
- 紹介の解説を見る、上長、ほかの部署、社外の人

## Product Purpose

文章だけでは伝わりにくい仕様や構成を、話している所を図の上で示しながら声で説明し、前提知識や集中力に差があっても速く理解できるようにする。
壁打ちでは、同じ図と声を、話の途中で 1 つずつ届ける。

## Capabilities and Constraints

- 画面が満たすこと：[解説のページの要件](../../docs/specs/viewer/requirements.adoc)
- 壁打ちのページが満たすこと：[壁打ちの要件](../../docs/specs/discussion/requirements.adoc)
- 図、表、グラフ、動きの種類：[解説のデータの設計](../../docs/specs/guide/design.adoc)
- 同梱できる書体とアイコン：[配布とライセンスの要件](../../docs/specs/distribution/requirements.adoc)
- オフラインで開ける 1 つの HTML。スマートフォンの画面には合わせない

## Product Principles

- 話している所が、いつも図の上で分かる
- 図も画面も、整頓されて見える
- 操作の説明を書かなくても使い方が分かる

## Accessibility & Inclusion

- 話す 2 人の色は、明るさの差でも見分けられる
- キーボードだけで再生、停止、場面の移動、カードの開閉ができる
