// owldex-impl: guide.reusable-motions
import { isMap, type Node } from "yaml";
import { FLOW_SECONDS } from "../timeline/events.ts";
import {
  above,
  distinct,
  entries,
  filled,
  flag,
  list,
  name,
  number,
  numberWhere,
  object,
  oneOf,
  oneOrMore,
  type Parse,
  speech,
  text,
} from "./parse.ts";
import type { Item, Line, Motion, Option, Speaker } from "./types.ts";

/** 名前を指せるもの。読めていないものは undefined で、確かめない */
export type Names = {
  options: string[] | undefined;
  figures: string[];
  icons: string[];
  motions: string[] | undefined;
  /** 理由、リスク、未決事項 */
  marks: string[] | undefined;
  evidence: string[] | undefined;
  faq: string[] | undefined;
  openItems: string[] | undefined;
  glossary: string[] | undefined;
};

/** pulse で光らせられる、画面の部品 */
export const SCREEN_PARTS = ["options", "open-items", "premises"];

const whole = numberWhere("1 以上の整数", (n) => Number.isInteger(n) && n > 0);

// 図の中の名前（ノードや線など）は、その時に出ている図で決まるので、読み終えてから確かめる
export const motion =
  (names: Names, inSequence = false): Parse<Motion> =>
  (node, source) => {
    const ids = oneOrMore(name);
    const timed: Record<string, Parse<unknown>> = {
      focus: ids,
      spotlight: ids,
      highlight: ids,
      flow: filled(ids),
      stop: filled(ids),
      start: filled(ids),
      finish: filled(ids),
      spawn: object({ at: name, count: whole }, { icon: oneOf("アイコン", names.icons) }),
      remove: object({ at: name }, { count: whole }),
      count: object({ at: name, to: number }, { unit: text }),
      note: object({ title: text }, { text }),
      stamp: text,
      pulse: filled(
        oneOrMore(oneOf("マークか画面の部品", names.marks && [...names.marks, ...SCREEN_PARTS])),
      ),
    };
    const parts: Record<string, Parse<unknown>> = {
      ...timed,
      option: oneOf("案", names.options),
      show: oneOf("図", names.figures),
      clear: (node, source) => flag(node, source) || source.problem(node, "true を書いてください"),
      wait: above,
      run: oneOf("名前を付けた動き", names.motions),
      sequence: filled(list((node, source) => motion(names, true)(node, source))),
      together: filled(list((node, source) => motion(names)(node, source))),
    };
    const keys = isMap(node) ? entries(node).map(([key]) => key) : [];
    const [part, ...others] = keys.filter((key) => Object.hasOwn(parts, key));
    if (others.length) {
      return source.problem(node, "動きは、- の 1 つに部品を 1 つだけ書いてください");
    }
    if (part === undefined && keys.every((key) => key === "seconds")) {
      return source.problem(node, "動きの部品を書いてください");
    }
    if (part === "wait" && !inSequence) {
      return source.problem(node, "wait は sequence の中にだけ書けます");
    }
    if (part === undefined) return object({}, parts)(node, source) as undefined;
    const read = object(
      { [part]: parts[part] },
      {
        ...(Object.hasOwn(timed, part) ? { seconds: above } : {}),
        ...(part === "flow" ? { reverse: flag, token: oneOf("印の形", ["dot", "key"]) } : {}),
      },
    )(node, source) as Motion | undefined;
    if (read && "flow" in read && read.seconds! > read.flow.length * FLOW_SECONDS) {
      return source.problem(node, `flow の長さは、線 1 本に ${FLOW_SECONDS} 秒までにしてください`);
    }
    return read;
  };

const SPEAKERS = ["metan", "zundamon"];

const line =
  (names: Names): Parse<Line> =>
  (node, source) => {
    const term = oneOf("用語", names.glossary);
    const shape = {
      metan: speech,
      zundamon: speech,
      motion: list(motion(names)),
      terms: list<{ phrase: string; term: string }>((node, source) => {
        if (isMap(node)) return object({ phrase: text, term })(node, source);
        const value = term(node, source);
        return value === undefined ? value : { phrase: value, term: value };
      }),
      faq: oneOf("質問", names.faq),
      basis: oneOf("根拠のない理由", ["decision", "estimate", "unknown"]),
      "open-items": oneOrMore(oneOf("未決事項", names.openItems)),
    };
    const keys = isMap(node) ? entries(node).map(([key]) => key) : [];
    const speakers = keys.filter((key) => SPEAKERS.includes(key));
    // 知らないキーがあれば、話す人の書き間違いと見て、そちらだけを問題にする
    if (isMap(node) && speakers.length !== 1 && keys.every((key) => Object.hasOwn(shape, key))) {
      source.problem(node, "話す人（metan か zundamon）を、文ごとに 1 人書いてください");
    }
    const values = object({}, shape)(node, source);
    if (!values || speakers.length !== 1) return;
    const speaker = speakers[0] as Speaker;
    const { metan: _metan, zundamon: _zundamon, motion: motions = [], ...rest } = values;
    const read = { speaker, text: values[speaker]!, motion: motions, ...rest };
    source.place(read, node!);
    for (const { phrase } of read.terms ?? []) {
      if (!read.text.includes(phrase)) {
        const terms = isMap(node) ? (node.get("terms", true) as Node) : null;
        source.problem(terms, `文の中にない語句です：${phrase}`);
      }
    }
    return read;
  };

export const optionList: Parse<Option[]> = distinct(list(object({ id: name, name: text })));

/** 台本の options だけを読む。書いていなければ null */
export const scriptOptions: Parse<Option[] | null> = (node, source) =>
  isMap(node) && node.has("options")
    ? filled(optionList)(node.get("options", true) as Node, source)
    : null;

/** names.options は、この項目の案 */
export const script = (names: Names): Parse<Item> =>
  object(
    {
      title: text,
      scenes: filled(
        distinct(
          list(
            object(
              {
                id: name,
                figure: oneOf("図", names.figures),
                lines: filled(list(line(names))),
              },
              { evidence: distinct(list(oneOf("根拠", names.evidence))) },
            ),
          ),
        ),
      ),
    },
    { options: filled(optionList) },
  );
