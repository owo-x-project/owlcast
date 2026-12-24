import { readFileSync } from "node:fs";
import {
  type Alias,
  isMap,
  isScalar,
  isSeq,
  LineCounter,
  type Node,
  parseDocument,
  visit,
  type YAMLMap,
} from "yaml";
import type { Problem } from "./types.ts";

/** 読んだ値の書いてある所。値に持たせると HTML にまで入るので、値から引く表にする */
const places = new WeakMap<object, { file: string; line: number }>();

/** value は、ファイルから読んだ object（写したものからは引けない） */
export const problemAt = (value: object, message: string, fix?: string): Problem => ({
  ...places.get(value)!,
  message,
  ...(fix && { fix }),
});

/** フォルダや、読む権限のないもの。元のエラーには、直す所が分かる形でパスが付かない */
export const unreadable = (file: string, error: unknown): Problem => ({
  file,
  line: 1,
  message: `ファイルとして読めません：${(error as Error).message}`,
});

export const fileOf = (value: object) => places.get(value)!.file;

/** 読んでいるファイル。見つけた問題を、行を付けて problems に足す。 */
export class Source {
  #lines = new LineCounter();
  readonly file: string;
  readonly problems: Problem[];
  constructor(file: string, problems: Problem[]) {
    this.file = file;
    this.problems = problems;
  }

  /** ファイルを読んで確かめる。ファイルの問題か、YAML の書き間違いがあれば中身は見ない。 */
  read<T>(parse: Parse<T>): T | undefined {
    let text: string;
    try {
      text = readFileSync(this.file, "utf8");
    } catch (error) {
      this.problems.push(
        (error as NodeJS.ErrnoException).code === "ENOENT"
          ? { file: this.file, line: 1, message: "ファイルが見つかりません" }
          : unreadable(this.file, error),
      );
      return;
    }
    const doc = parseDocument(text, { lineCounter: this.#lines, prettyErrors: false });
    for (const { pos, message } of doc.errors) {
      const line = this.#lines.linePos(pos[0]).line;
      this.problems.push({ file: this.file, line, message: `YAML として読めません：${message}` });
    }
    const aliases: Alias[] = [];
    visit(doc, { Alias: (_, alias) => void aliases.push(alias) });
    for (const alias of aliases) {
      this.problem(alias, `YAML の別名（*${alias.source}）は使えません。同じ中身を書いてください`);
    }
    if (!doc.errors.length && !aliases.length) return parse(doc.contents, this);
  }

  place(value: object, node: Node) {
    places.set(value, { file: this.file, line: this.#line(node) });
  }

  #line(node: Node | null) {
    return node?.range ? this.#lines.linePos(node.range[0]).line : 1;
  }

  problem(node: Node | null, message: string): undefined {
    this.problems.push({ file: this.file, line: this.#line(node), message });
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
  isScalar(node) && node.type === "PLAIN" && node.comment
    ? source.problem(node, "「 #」から後ろが消えます。文を引用符で囲んでください")
    : text(node, source);

export const number: Parse<number> = (node, source) =>
  isScalar(node) && typeof node.value === "number" && Number.isFinite(node.value)
    ? node.value
    : source.problem(node, "数を書いてください");

/** 数のうち、ok に合うもの。rule は、合わないときに伝える決まり */
export const numberWhere =
  (rule: string, ok: (value: number) => boolean): Parse<number> =>
  (node, source) => {
    const value = number(node, source);
    return value === undefined || ok(value)
      ? value
      : source.problem(node, `${rule}で書いてください`);
  };

export const above = numberWhere("0 より大きい数", (n) => n > 0);

export const flag: Parse<boolean> = (node, source) =>
  isScalar(node) && typeof node.value === "boolean"
    ? node.value
    : source.problem(node, "true か false を書いてください");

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
  (what: string, known: Iterable<string> | undefined): Parse<string> =>
  (node, source) => {
    const value = text(node, source);
    return value === undefined || !known || [...known].includes(value)
      ? value
      : source.problem(node, `${what}が見つかりません：${value}`);
  };

export const list =
  <T>(item: Parse<T>, length?: number): Parse<T[]> =>
  (node, source) => {
    if (!isSeq(node)) return source.problem(node, "[ ] か - で並べて書いてください");
    if (length !== undefined && node.items.length !== length) {
      return source.problem(node, `${length} つ並べて書いてください`);
    }
    return complete(node.items.map((child) => item(child as Node, source)));
  };

export const filled =
  <T>(items: Parse<T[]>, least = 1): Parse<T[]> =>
  (node, source) => {
    const values = items(node, source);
    return values && values.length < least
      ? source.problem(node, `${least} つ以上書いてください`)
      : values;
  };

/** 並べた名前か、並べたものの id が重なっていないこと */
export const distinct =
  <T>(items: Parse<T[]>): Parse<T[]> =>
  (node, source) => {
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
export const oneOrMore =
  <T>(item: Parse<T>): Parse<T[]> =>
  (node, source) =>
    isSeq(node) ? list(item)(node, source) : complete([item(node, source)]);

function complete<T>(values: (T | undefined)[]): T[] | undefined {
  return values.includes(undefined) ? undefined : (values as T[]);
}

type Shape = Record<string, Parse<unknown>>;
type Values<S extends Shape> = { [K in keyof S]: S[K] extends Parse<infer T> ? T : never };

export const object =
  <R extends Shape, O extends Shape>(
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
    if (source.problems.length > before) return;
    source.place(out, node);
    return out as Values<R> & Partial<Values<O>>;
  };

/** キーを自由に書けるもの。中身がコメントだけのファイルは、空として読む */
export const record =
  <T>(item: Parse<T>, key: Parse<string> = word): Parse<Record<string, T>> =>
  (node, source) => {
    if (node === null) return {};
    if (!isMap(node)) return source.problem(node, "キーと値で書いてください");
    const all = entries(node).map(([name, valueNode, keyNode]) => {
      const value = item(valueNode, source);
      if (typeof value === "object" && value) source.place(value, keyNode);
      return [key(keyNode, source) ?? name, value] as const;
    });
    return Object.fromEntries(all.filter(([, value]) => value !== undefined)) as Record<string, T>;
  };

const word: Parse<string> = (node, source) =>
  isScalar(node) && `${node.source ?? node.value}`.trim()
    ? `${node.source ?? node.value}`
    : source.problem(node, "語が空です");

export function entries(map: YAMLMap): [string, Node | null, Node][] {
  return map.items.map((pair) => {
    const key = pair.key as Node;
    return [String(isScalar(key) ? (key.source ?? key.value) : key), pair.value as Node, key];
  });
}
