// owldex-impl: guide.open-items
import { isMap, isScalar, type Node } from "yaml";
import { KINDS } from "../check/evidence.ts";
import { distinct, filled, list, object, oneOf, oneOrMore, type Parse, text } from "./parse.ts";
import type { Evidence, Faq, OpenItem, Reason, Risk } from "./types.ts";

const url: Parse<string> = (node, source) => {
  const value = text(node, source);
  return value === undefined || /^https?:\/\/\S+$/.test(value)
    ? value
    : source.problem(node, "http:// か https:// で始まる URL を書いてください");
};

/** 10 か 10-42。数だけなら YAML では文字にならない */
const lineRange: Parse<string> = (node, source) => {
  const value = isScalar(node) ? `${node.source ?? node.value}` : "";
  return /^\d+(-\d+)?$/.test(value)
    ? value
    : source.problem(node, "行を 10 か 10-42 の形で書いてください");
};

const value = (node: Node | null, key: string) => (isMap(node) ? node.get(key) : undefined);

export const evidence: Parse<Evidence> = (node, source) => {
  const required = {
    title: text,
    source: oneOf("根拠の種類", KINDS),
    supports: oneOf("裏付けるもの", ["current", "reason", "technology", "requirement", "estimate"]),
    checked: text,
  };
  const code = { commit: text, file: text, lines: lineRange };
  if (value(node, "source") === "code") {
    return object({ ...required, ...code }, { url })(node, source);
  }
  if (!KINDS.includes(`${value(node, "source")}`)) {
    return object(required, { ...code, url, place: text })(node, source);
  }
  if (isMap(node) && node.has("url") === node.has("place")) {
    source.problem(node, "url か place のどちらか 1 つを書いてください");
  }
  return object(required, { url, place: text })(node, source);
};

/** at は、マークを付ける所。「<図>.<ノード>」で書く */
export const annotations = (evidence: string[] | undefined, at: Parse<string>) => {
  const proof = { evidence: distinct(list(oneOf("根拠", evidence))) };
  // 理由とリスクは、マークからしか開けない
  const marked = { at: filled(oneOrMore(at)) };
  const reason: Parse<Reason> = object(
    { title: text, criteria: text, ...marked },
    {
      rejected: list(object({ name: text, why: text })),
      ...proof,
    },
  );
  const risk: Parse<Risk> = object({ title: text, text, ...marked }, proof);
  const faq: Parse<Faq> = object({ question: text, answer: text }, proof);
  const openItem: Parse<OpenItem> = (node, source) => {
    const common = { title: text, when: oneOf("決める時期の種類", ["blocking", "later"]) };
    const choice = { candidates: filled(list(text), 2), affects: text };
    const time = { "decide-by": text };
    const more = { at: oneOrMore(at), source: text };
    return value(node, "when") === "blocking"
      ? object({ ...common, ...choice }, { ...time, ...more })(node, source)
      : value(node, "when") === "later"
        ? object({ ...common, ...time }, { ...choice, ...more })(node, source)
        : object(common, { ...choice, ...time, ...more })(node, source);
  };
  return { reason, risk, faq, openItem };
};
