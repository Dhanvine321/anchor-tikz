/**
 * Lightweight TikZ/LaTeX highlighting for CodeMirror (a StreamLanguage, not a
 * full grammar — the real parser lives in core/tikz and feeds diagnostics).
 */
import { HighlightStyle, StreamLanguage, syntaxHighlighting } from "@codemirror/language";
import { tags as t } from "@lezer/highlight";

interface State {
  inOptions: number;
  inMath: boolean;
  afterEq: boolean;
}

const PATH_WORDS = /^(node|coordinate|to|edge|circle|ellipse|rectangle|arc|grid|cycle|controls|and|at|of|in|plot|let|foreach)\b/;

export const tikzLanguage = StreamLanguage.define<State>({
  name: "tikz",
  startState: () => ({ inOptions: 0, inMath: false, afterEq: false }),
  copyState: (s) => ({ ...s }),
  token(stream, state) {
    if (stream.eatSpace()) return null;
    const ch = stream.peek();
    if (ch === "%") {
      stream.skipToEnd();
      return "comment";
    }
    if (state.inMath) {
      if (stream.match(/^\\[A-Za-z]+/) || stream.match(/^\\./)) return "string";
      if (ch === "$") {
        stream.next();
        state.inMath = false;
        return "string";
      }
      stream.next();
      return "string";
    }
    if (ch === "$") {
      stream.next();
      state.inMath = true;
      return "string";
    }
    if (stream.match(/^\\(begin|end)\b/)) return "keyword";
    if (stream.match(/^\\[A-Za-z@]+/)) return "keyword";
    if (stream.match(/^\\./)) return "keyword";
    if (ch === "[") {
      stream.next();
      state.inOptions++;
      state.afterEq = false;
      return "bracket";
    }
    if (ch === "]") {
      stream.next();
      state.inOptions = Math.max(0, state.inOptions - 1);
      return "bracket";
    }
    if (state.inOptions > 0) {
      if (ch === "=") {
        stream.next();
        state.afterEq = true;
        return "operator";
      }
      if (ch === ",") {
        stream.next();
        state.afterEq = false;
        return "punctuation";
      }
      if (stream.match(/^-?\d*\.?\d+(cm|mm|pt|em|ex|in)?/)) return "number";
      if (stream.match(/^of\b/)) return "keyword";
      if (stream.match(/^[A-Za-z][A-Za-z !<>'|-]*?(?=[=,\]]|\s+of\b|$)/)) return state.afterEq ? "atom" : "propertyName";
      stream.next();
      return state.afterEq ? "atom" : "propertyName";
    }
    if (ch === "(") {
      stream.next();
      if (stream.match(/^[A-Za-z][\w\- ]*(\.[\w ]+)?(?=\))/)) return "variableName";
      return "bracket";
    }
    if (stream.match(/^-?\d*\.?\d+(cm|mm|pt|em|ex|in)?/)) return "number";
    if (stream.match(/^(--|\|-|-\||\.\.|\+\+)/)) return "operator";
    if (stream.match(PATH_WORDS)) return "keyword";
    if (ch === "{" || ch === "}" || ch === ")" || ch === ";") {
      stream.next();
      return "bracket";
    }
    stream.next();
    return null;
  },
  languageData: { commentTokens: { line: "%" } },
});

export const tikzHighlight = syntaxHighlighting(
  HighlightStyle.define([
    { tag: t.comment, color: "var(--tok-comment)", fontStyle: "italic" },
    { tag: t.keyword, color: "var(--tok-command)" },
    { tag: t.number, color: "var(--tok-number)" },
    { tag: t.propertyName, color: "var(--tok-option)" },
    { tag: t.atom, color: "var(--ink-2)" },
    { tag: t.variableName, color: "var(--tok-name)" },
    { tag: t.string, color: "var(--tok-math)" },
    { tag: t.operator, color: "var(--muted)" },
    { tag: t.bracket, color: "var(--muted)" },
  ]),
);
