/**
 * A tiny display-only TikZ highlighter for the landing page. The editor uses CodeMirror with
 * the real lexer. Here we only need pretty, static colouring with no extra JS weight.
 */

export type TokKind = "command" | "option" | "number" | "name" | "math" | "comment" | "punct" | "text";

export interface Tok {
  kind: TokKind;
  text: string;
  start: number;
}

const OPTION_WORDS = new Set([
  "right",
  "left",
  "above",
  "below",
  "of",
  "and",
  "draw",
  "fill",
  "block",
  "rounded",
  "corners",
  "minimum",
  "width",
  "height",
  "at",
  "node",
  "distance",
  "style",
  "thick",
  "circle",
  "rectangle",
]);

export function highlightTikz(src: string): Tok[] {
  const out: Tok[] = [];
  let i = 0;
  let parenDepth = 0;
  const push = (kind: TokKind, start: number, end: number) => {
    const last = out[out.length - 1];
    if (last && last.kind === kind && kind === "text") last.text += src.slice(start, end);
    else out.push({ kind, text: src.slice(start, end), start });
  };
  while (i < src.length) {
    const c = src[i];
    if (c === "%") {
      let j = i;
      while (j < src.length && src[j] !== "\n") j++;
      push("comment", i, j);
      i = j;
    } else if (c === "\\") {
      let j = i + 1;
      while (j < src.length && /[a-zA-Z@]/.test(src[j])) j++;
      if (j === i + 1) j++;
      push("command", i, j);
      i = j;
    } else if (c === "$") {
      let j = i + 1;
      while (j < src.length && src[j] !== "$") j++;
      push("math", i, Math.min(j + 1, src.length));
      i = j + 1;
    } else if (/[0-9]/.test(c) || (c === "." && /[0-9]/.test(src[i + 1] ?? "")) || (c === "-" && /[0-9.]/.test(src[i + 1] ?? "") && !/[a-zA-Z]/.test(src[i - 1] ?? ""))) {
      let j = i + 1;
      while (j < src.length && /[0-9.]/.test(src[j])) j++;
      while (j < src.length && /[a-z]/.test(src[j]) && /^(cm|mm|pt|em|ex|in)/.test(src.slice(j, j + 2))) j += 2;
      push("number", i, j);
      i = j;
    } else if (/[a-zA-Z]/.test(c)) {
      let j = i;
      while (j < src.length && /[a-zA-Z]/.test(src[j])) j++;
      const word = src.slice(i, j);
      // Identifiers inside (...) are node names; bare words after "of" are too.
      const prev = out.length > 1 ? out[out.length - 2] : undefined;
      const kind: TokKind =
        parenDepth > 0 || (prev && prev.text === "of") ? "name" : OPTION_WORDS.has(word) ? "option" : "text";
      push(kind, i, j);
      i = j;
    } else if ("()[]{};,=".includes(c)) {
      if (c === "(") parenDepth++;
      if (c === ")") parenDepth = Math.max(0, parenDepth - 1);
      push("punct", i, i + 1);
      i++;
    } else {
      push("text", i, i + 1);
      i++;
    }
  }
  return out;
}

/** CSS colour for each kind, using the syntax tokens defined in globals.css. */
export const TOK_CLASS: Record<TokKind, string> = {
  command: "text-[var(--tok-command)]",
  option: "text-[var(--tok-option)]",
  number: "text-[var(--tok-number)]",
  name: "text-[var(--tok-name)]",
  math: "text-[var(--tok-math)]",
  comment: "text-[var(--tok-comment)] italic",
  punct: "text-muted",
  text: "text-ink",
};
