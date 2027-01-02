// Shows Python on the page, a line at a time, with its words told apart.
import { h } from "./dom";

const WORDS = /("""[^]*?"""|"[^"\n]*"|'[^'\n]*')|(#.*)|\b(def|for|in|if|else|not|and|or|return|while|import|from|None|True|False)\b|\b(\d+(?:\.\d+)?)\b|([A-Za-z_]\w*)(?=\()/g;
const KINDS = ["text", "note", "word", "number", "call"] as const;

/** The pieces of a line, each with what it is in Python. Anything else stays plain. */
function pieces(line: string): (Node | string)[] {
  const out: (Node | string)[] = [];
  let at = 0;
  for (const m of line.matchAll(WORDS)) {
    out.push(line.slice(at, m.index), h("span", { className: `py-${KINDS[m.slice(1).findIndex((x) => x !== undefined)]}` }, m[0]));
    at = m.index + m[0].length;
  }
  return [...out, line.slice(at)];
}
/** A box of Python. Each line is an element of its own, so that one can be lit up. One that's too long carries on below, further in.
 *  With `only`, counted from 0, the other lines step back. */
export const python = (source: string, label: string, id: string, only?: number) =>
  h("pre", { role: "group", "aria-label": label, id }, h("code", {}, ...source.trimEnd().split("\n").map((line, i) => h("span", { className: only === undefined || only === i ? "line" : "line aside", style: `--in:${line.search(/\S|$/) + 4}ch` }, ...pieces(line), "\n"))));
