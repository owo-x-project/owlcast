import { isMap, isScalar, isSeq, LineCounter, type Node, parseDocument, type YAMLMap } from "yaml";
import type { Problem } from "./types.ts";

/** 読んでいるファイル。見つけた問題を、行を付けて problems に足す。 */
export class Source {
  #lines = new LineCounter();
  constructor(readonly file: string, readonly problems: Problem[]) {}

  /** ファイルを読んで確かめる。ファイルの問題か、YAML の書き間違いがあれば中身は見ない。 */
  read<T>(parse: Parse<T>): T | undefined {
    let text: string;
    try {
      text = Deno.readTextFileSync(this.file);
    } catch (error) {
      if (!(error instanceof Deno.errors.NotFound)) throw error;
      this.problems.push({ file: this.file, line: 1, message: "ファイルが見つかりません" });
      return;
    }
    const doc = parseDocument(text, { lineCounter: this.#lines, prettyErrors: false });
    for (const { pos, message } of doc.errors) {
      const line = this.#lines.linePos(pos[0]).line;
      this.problems.push({ file: this.file, line, message: `YAML として読めません：${message}` });
    }
    if (!doc.errors.length) return parse(doc.contents, this);
  }

  problem(node: Node | null, message: string): undefined {
    const line = node?.range ? this.#lines.linePos(node.range[0]).line : 1;
    this.problems.push({ file: this.file, line, message });
  }
}

/** 値を確かめて取り出す。合わなければ問題を足して undefined を返す。 */
export type Parse<T> = (node: Node | null, source: Source) => T | undefined;

export const text: Parse<string> = (node, source) =>
  isScalar(node) && typeof node.value === "string" && node.value.trim()
    ? node.value
    : source.problem(node, "文字を書いてください（数や true を文字にするときは引用符で囲む）");

/** 台本の文。引用符のない「 #」から後ろは YAML のコメントになり、黙って消えるので止める */
export const speech: Parse<string> = (node, source) =>
  isScalar(node) && node.comment
    ? source.problem(node, "「 #」から後ろが消えます。文を引用符で囲んでください")
    : text(node, source);

export const number: Parse<number> = (node, source) =>
  isScalar(node) && typeof node.value === "number" && Number.isFinite(node.value)
    ? node.value
    : source.problem(node, "数を書いてください");

export const NAME = /^[a-z0-9]+(-[a-z0-9]+)*$/;
export const NAME_RULE = "使えるのは、小文字の英字、数字、ハイフンだけです";

export const name: Parse<string> = (node, source) => {
  const value = text(node, source);
  return value === undefined || NAME.test(value)
    ? value
    : source.problem(node, `名前に${NAME_RULE}：${value}`);
};

/** 決まった名前のどれか。known がなければ（指す先が読めていなければ）確かめない。 */
export const oneOf =
  (what: string, known: Iterable<string> | undefined): Parse<string> => (node, source) => {
    const value = text(node, source);
    return value === undefined || !known || [...known].includes(value)
      ? value
      : source.problem(node, `${what}が見つかりません：${value}`);
  };

export const list = <T>(item: Parse<T>, length?: number): Parse<T[]> => (node, source) => {
  if (!isSeq(node)) return source.problem(node, "[ ] か - で並べて書いてください");
  if (length !== undefined && node.items.length !== length) {
    return source.problem(node, `${length} つ並べて書いてください`);
  }
  return complete(node.items.map((child) => item(child as Node, source)));
};

export const filled = <T>(items: Parse<T[]>): Parse<T[]> => (node, source) => {
  const values = items(node, source);
  return values?.length === 0 ? source.problem(node, "1 つ以上書いてください") : values;
};

/** 並べた名前か、並べたものの id が重なっていないこと */
export const distinct = <T>(items: Parse<T[]>): Parse<T[]> => (node, source) => {
  const seen = new Set<unknown>();
  for (const item of isSeq(node) ? node.items : []) {
    const key = isMap(item) ? item.get("id") : isScalar(item) ? item.value : undefined;
    if (key !== undefined && seen.has(key)) {
      source.problem(item as Node, `名前が重なっています：${key}`);
    }
    seen.add(key);
  }
  return items(node, source);
};

/** 1 つだけのときは、並べずに書ける */
export const oneOrMore = <T>(item: Parse<T>): Parse<T[]> => (node, source) =>
  isSeq(node) ? list(item)(node, source) : complete([item(node, source)]);

function complete<T>(values: (T | undefined)[]): T[] | undefined {
  return values.includes(undefined) ? undefined : values as T[];
}

type Shape = Record<string, Parse<unknown>>;
type Values<S extends Shape> = { [K in keyof S]: S[K] extends Parse<infer T> ? T : never };

export const object = <R extends Shape, O extends Shape>(
  required: R,
  optional: O = {} as O,
): Parse<Values<R> & Partial<Values<O>>> =>
(node, source) => {
  if (!isMap(node)) return source.problem(node, "キーと値で書いてください");
  const shape: Shape = { ...required, ...optional };
  const out: Record<string, unknown> = {};
  const before = source.problems.length;
  for (const [key, value, keyNode] of entries(node)) {
    if (Object.hasOwn(shape, key)) out[key] = shape[key](value, source);
    else source.problem(keyNode, `知らないキーです：${key}`);
  }
  for (const key of Object.keys(required)) {
    if (!node.has(key)) source.problem(node, `${key} がありません`);
  }
  if (source.problems.length === before) return out as Values<R> & Partial<Values<O>>;
};

export const record = <T>(item: Parse<T>): Parse<Record<string, T>> => (node, source) => {
  if (!isMap(node)) return source.problem(node, "キーと値で書いてください");
  const all = entries(node).map(([key, value]) => [key, item(value, source)] as const);
  if (all.every(([, value]) => value !== undefined)) {
    return Object.fromEntries(all) as Record<string, T>;
  }
};

export function entries(map: YAMLMap): [string, Node | null, Node][] {
  return map.items.map((pair) => {
    const key = pair.key as Node;
    return [String(isScalar(key) ? key.source ?? key.value : key), pair.value as Node, key];
  });
}
