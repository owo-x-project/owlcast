/** カードと図が、再生を動かすときに使う窓口。main.ts が作って渡す */
export type Player = {
  /** 開いている間、再生を止める。止める前に再生していたかは、main.ts が覚える */
  hold(): void;
  /** hold の前に再生していれば、続きから再生する */
  release(): void;
  /** 今の解説の、場面（「<項目>/<場面>」）の始めに移る */
  openScene(scene: string): void;
  /** 姿を描き直す。カードの幅が変わったときに呼ぶ */
  draw(): void;
};

/** 開くカード。id は、解説のデータの中の名前。根拠は、場面の根拠をまとめて出す */
export type Card =
  | { kind: "term" | "faq" | "reason" | "risk" | "open-item"; id: string }
  | { kind: "evidence"; ids: string[] }
  | { kind: "open-items" | "premises" };
