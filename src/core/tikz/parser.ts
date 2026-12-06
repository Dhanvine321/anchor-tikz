/**
 * Fault-tolerant recursive-descent parser for the TikZ subset Anchor understands.
 *
 * Design notes (see docs/ARCHITECTURE.md §4):
 * - It scans the string directly (lexing is fused into small `read*` helpers)
 *   and records exact ranges for everything it recognises.
 * - It NEVER throws. Anything it can't make sense of becomes an `opaque`
 *   statement spanning exactly the text it covered, so no user code is lost.
 * - Recovery point for statements is the next `;` at brace depth 0, but we
 *   also stop early at a line that starts with a known statement command, so a
 *   macro without a trailing `;` (e.g. `\def\x{1}`) doesn't swallow the
 *   statements that follow it.
 */
import type {
  CoordSyntax,
  CoordValue,
  Diagnostic,
  ForeachStatement,
  NodeSpecSyntax,
  OptionEntrySyntax,
  OptionsSyntax,
  PathCommand,
  PathItem,
  PathStatement,
  Picture,
  Range,
  ScopeStatement,
  Statement,
  SyntaxTree,
  TikzsetStatement,
} from "./syntax";

const PATH_COMMANDS: Record<string, PathCommand> = {
  draw: "draw",
  path: "path",
  fill: "fill",
  filldraw: "filldraw",
  node: "node",
  coordinate: "coordinate",
  clip: "clip",
  shade: "shade",
  shadedraw: "shadedraw",
};

/** Commands that start a statement; used to stop opaque-block recovery early. */
const STATEMENT_STARTERS = new Set([
  ...Object.keys(PATH_COMMANDS),
  "tikzset",
  "tikzstyle",
  "foreach",
  "begin",
  "end",
  "pic",
  "matrix",
  "graph",
]);

/** Macros that take brace arguments and no `;`. Consumed as a whole. */
const ARG_MACROS: Record<string, number> = {
  def: 1,
  edef: 1,
  gdef: 1,
  newcommand: 2,
  renewcommand: 2,
  pgfmathsetmacro: 2,
  pgfmathtruncatemacro: 2,
  colorlet: 2,
  definecolor: 3,
  usetikzlibrary: 1,
  pgfdeclarelayer: 1,
  pgfsetlayers: 1,
  let: 0,
};

export function parse(source: string): SyntaxTree {
  return new Parser(source).parseDocument();
}

class Parser {
  readonly src: string;
  readonly diagnostics: Diagnostic[] = [];
  readonly libraryLines: SyntaxTree["libraryLines"] = [];

  constructor(src: string) {
    this.src = src;
  }

  /* ── low-level scanning ──────────────────────────────────────────────── */

  skipTrivia(pos: number, end = this.src.length): number {
    const s = this.src;
    while (pos < end) {
      const c = s[pos];
      if (c === " " || c === "\t" || c === "\n" || c === "\r") pos++;
      else if (c === "%") {
        while (pos < end && s[pos] !== "\n") pos++;
      } else break;
    }
    return pos;
  }

  /** Reads `\name` (letters, plus `@`) or `\<char>`. Returns name and end. */
  readCommand(pos: number): { name: string; end: number } | null {
    const s = this.src;
    if (s[pos] !== "\\") return null;
    let i = pos + 1;
    if (i >= s.length) return { name: "", end: i };
    if (/[A-Za-z@]/.test(s[i])) {
      while (i < s.length && /[A-Za-z@]/.test(s[i])) i++;
      return { name: s.slice(pos + 1, i), end: i };
    }
    return { name: s[i], end: i + 1 };
  }

  /**
   * Index of the bracket matching the one at `pos` (which must be `open`),
   * honouring nested `{}` and escapes and skipping comments. -1 if unbalanced.
   * For `[`/`(` we track only same-kind nesting plus braces, because TikZ
   * option values like `{[red]above:x}` hide brackets inside braces.
   */
  findMatching(pos: number, open: string, close: string, limit = this.src.length): number {
    const s = this.src;
    let depth = 0;
    let braces = 0;
    for (let i = pos; i < limit; i++) {
      const c = s[i];
      if (c === "\\") {
        i++;
        continue;
      }
      if (c === "%") {
        while (i < limit && s[i] !== "\n") i++;
        continue;
      }
      if (open !== "{") {
        if (c === "{") braces++;
        else if (c === "}") {
          if (braces === 0) return -1; // closing an outer group: unbalanced here
          braces--;
        }
        if (braces > 0) continue;
      }
      if (c === open) depth++;
      else if (c === close) {
        depth--;
        if (depth === 0) return i;
      }
    }
    return -1;
  }

  startsWithWord(pos: number, word: string): boolean {
    const s = this.src;
    if (!s.startsWith(word, pos)) return false;
    const next = s[pos + word.length];
    return next === undefined || !/[A-Za-z]/.test(next);
  }

  diag(range: Range, message: string, severity: Diagnostic["severity"] = "error") {
    this.diagnostics.push({ ...range, message, severity });
  }

  /* ── document ─────────────────────────────────────────────────────────── */

  parseDocument(): SyntaxTree {
    const s = this.src;
    const pictures: Picture[] = [];
    this.collectLibraryLines();

    let pos = 0;
    let found = false;
    while (pos < s.length) {
      const idx = this.findBegin(pos, "tikzpicture");
      if (idx < 0) break;
      found = true;
      const pic = this.parsePictureEnv(idx);
      pictures.push(pic);
      pos = pic.to;
    }
    if (!found) {
      // A bare snippet: treat the whole input as a picture body. This is what
      // makes pasting `\node ...; \draw ...;` onto the canvas work.
      const body = this.parseStatements(0, s.length, "picture");
      pictures.push({
        form: "bare",
        from: 0,
        to: s.length,
        body: body.statements,
        bodyStart: 0,
        bodyEnd: s.length,
      });
    }
    return { source: s, pictures, libraryLines: this.libraryLines, diagnostics: this.diagnostics };
  }

  collectLibraryLines() {
    const re = /\\usetikzlibrary\s*\{([^}]*)\}/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(this.src))) {
      if (this.isInComment(m.index)) continue;
      const innerFrom = m.index + m[0].indexOf("{") + 1;
      this.libraryLines.push({
        range: { from: m.index, to: m.index + m[0].length },
        inner: { from: innerFrom, to: innerFrom + m[1].length },
        names: m[1]
          .split(",")
          .map((x) => x.replace(/%.*$/gm, "").trim())
          .filter(Boolean),
      });
    }
  }

  isInComment(pos: number): boolean {
    const lineStart = this.src.lastIndexOf("\n", pos - 1) + 1;
    for (let i = lineStart; i < pos; i++) {
      if (this.src[i] === "\\") i++;
      else if (this.src[i] === "%") return true;
    }
    return false;
  }

  /** Finds `\begin{env}` at or after pos, skipping comments. */
  findBegin(pos: number, env: string): number {
    const needle = `\\begin{${env}}`;
    let i = pos;
    while (true) {
      const idx = this.src.indexOf(needle, i);
      if (idx < 0) return -1;
      if (!this.isInComment(idx)) return idx;
      i = idx + needle.length;
    }
  }

  parsePictureEnv(start: number): Picture {
    const s = this.src;
    let pos = start + "\\begin{tikzpicture}".length;
    let options: OptionsSyntax | undefined;
    const afterTrivia = this.skipTrivia(pos);
    if (s[afterTrivia] === "[") {
      const opt = this.readOptions(afterTrivia);
      if (opt) {
        options = opt;
        pos = opt.to;
      }
    }
    const bodyStart = pos;
    const endIdx = this.findEnd(pos, "tikzpicture");
    const bodyLimit = endIdx < 0 ? s.length : endIdx;
    if (endIdx < 0) this.diag({ from: start, to: pos }, "Missing \\end{tikzpicture}");
    const { statements } = this.parseStatements(pos, bodyLimit, "picture");
    const to = endIdx < 0 ? s.length : endIdx + "\\end{tikzpicture}".length;
    return {
      form: "env",
      from: start,
      to,
      options,
      body: statements,
      bodyStart,
      bodyEnd: lineStartOf(s, bodyLimit),
    };
  }

  /** Finds the `\end{env}` matching nesting of the same env. */
  findEnd(pos: number, env: string): number {
    const begin = `\\begin{${env}}`;
    const end = `\\end{${env}}`;
    let depth = 1;
    let i = pos;
    while (i < this.src.length) {
      const b = this.src.indexOf(begin, i);
      const e = this.src.indexOf(end, i);
      if (e < 0) return -1;
      if (b >= 0 && b < e) {
        if (!this.isInComment(b)) depth++;
        i = b + begin.length;
        continue;
      }
      if (!this.isInComment(e)) {
        depth--;
        if (depth === 0) return e;
      }
      i = e + end.length;
    }
    return -1;
  }

  /* ── statements ───────────────────────────────────────────────────────── */

  // The context argument documents the caller (picture, scope, loop body); parsing is identical.
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  parseStatements(from: number, to: number, _ctx: "picture" | "scope" | "foreach"): { statements: Statement[] } {
    const statements: Statement[] = [];
    let pos = from;
    while (true) {
      pos = this.skipTrivia(pos, to);
      if (pos >= to) break;
      const before = pos;
      const stmt = this.parseStatement(pos, to);
      statements.push(stmt);
      pos = Math.max(stmt.to, before + 1); // guarantee progress
    }
    return { statements };
  }

  parseStatement(pos: number, limit: number): Statement {
    const s = this.src;
    if (s[pos] === "{") {
      const close = this.findMatching(pos, "{", "}", limit);
      if (close >= 0) {
        const { statements } = this.parseStatements(pos + 1, close, "scope");
        return {
          kind: "scope",
          form: "group",
          from: pos,
          to: close + 1,
          body: statements,
          bodyEnd: close,
        } satisfies ScopeStatement;
      }
    }
    const cmd = this.readCommand(pos);
    if (cmd) {
      if (cmd.name in PATH_COMMANDS) return this.parsePathStatement(pos, cmd.end, PATH_COMMANDS[cmd.name], limit);
      if (cmd.name === "tikzset") return this.parseTikzset(pos, cmd.end, limit);
      if (cmd.name === "tikzstyle") return this.parseTikzstyle(pos, cmd.end, limit);
      if (cmd.name === "foreach") return this.parseForeach(pos, cmd.end, limit);
      if (cmd.name === "begin" && s.startsWith("{scope}", cmd.end)) return this.parseScopeEnv(pos, limit);
      if (cmd.name in ARG_MACROS) return this.parseArgMacro(pos, cmd.end, ARG_MACROS[cmd.name], limit, cmd.name);
      return this.opaqueUntilSemicolon(pos, limit, `\\${cmd.name} is not supported by the visual editor yet`);
    }
    return this.opaqueUntilSemicolon(pos, limit, "Unrecognised text");
  }

  /** Consumes to the next `;` at depth 0, or to the start of a line beginning a new statement. */
  opaqueUntilSemicolon(pos: number, limit: number, reason: string): Statement {
    const s = this.src;
    let i = pos;
    let depth = 0;
    let lineStart = false;
    let end = limit;
    for (; i < limit; i++) {
      const c = s[i];
      if (c === "\\") {
        if (lineStart && depth === 0 && i > pos) {
          const cmd = this.readCommand(i);
          if (cmd && STATEMENT_STARTERS.has(cmd.name)) {
            end = trimEndTrivia(s, pos, i);
            break;
          }
        }
        i++;
        lineStart = false;
        continue;
      }
      if (c === "%") {
        while (i < limit && s[i] !== "\n") i++;
        lineStart = true;
        continue;
      }
      if (c === "\n") {
        lineStart = true;
        continue;
      }
      if (c === " " || c === "\t" || c === "\r") continue;
      lineStart = false;
      if (c === "{" || c === "[" || c === "(") depth++;
      else if (c === "}" || c === "]" || c === ")") depth = Math.max(0, depth - 1);
      else if (c === ";" && depth === 0) {
        end = i + 1;
        break;
      }
    }
    const to = Math.max(end, pos + 1);
    return { kind: "opaque", from: pos, to: Math.min(to, limit), reason };
  }

  parseArgMacro(pos: number, afterCmd: number, nArgs: number, limit: number, name: string): Statement {
    const s = this.src;
    let i = afterCmd;
    // \def\name, \let\a\b: skip the macro-name argument(s).
    if (name === "def" || name === "edef" || name === "gdef") {
      const c = this.readCommand(this.skipTrivia(i, limit));
      if (c) i = c.end;
      // parameter text like #1#2
      while (i < limit && s[i] !== "{") i++;
    }
    if (name === "let") {
      for (let k = 0; k < 2; k++) {
        const c = this.readCommand(this.skipTrivia(i, limit));
        if (c) i = c.end;
      }
    }
    for (let k = 0; k < nArgs; k++) {
      let j = this.skipTrivia(i, limit);
      if (s[j] === "[") {
        const close = this.findMatching(j, "[", "]", limit);
        if (close >= 0) j = this.skipTrivia(close + 1, limit);
      }
      if (s[j] === "{") {
        const close = this.findMatching(j, "{", "}", limit);
        if (close < 0) break;
        i = close + 1;
      } else if (s[j] === "\\") {
        const c = this.readCommand(j);
        if (c) i = c.end;
      } else break;
    }
    // Optional trailing ';' (harmless in TikZ).
    const j = this.skipTrivia(i, limit);
    if (s[j] === ";" && !s.slice(i, j).includes("\n")) i = j + 1;
    return { kind: "opaque", from: pos, to: Math.min(Math.max(i, afterCmd), limit), reason: `\\${name} (macro definition)` };
  }

  parseScopeEnv(pos: number, limit: number): Statement {
    const s = this.src;
    let i = pos + "\\begin{scope}".length;
    let options: OptionsSyntax | undefined;
    const t = this.skipTrivia(i, limit);
    if (s[t] === "[") {
      const o = this.readOptions(t, limit);
      if (o) {
        options = o;
        i = o.to;
      }
    }
    const endIdx = this.findEnd(i, "scope");
    if (endIdx < 0 || endIdx >= limit) {
      this.diag({ from: pos, to: i }, "Missing \\end{scope}");
      const { statements } = this.parseStatements(i, limit, "scope");
      return { kind: "scope", form: "env", from: pos, to: limit, options, body: statements, bodyEnd: limit };
    }
    const { statements } = this.parseStatements(i, endIdx, "scope");
    return {
      kind: "scope",
      form: "env",
      from: pos,
      to: endIdx + "\\end{scope}".length,
      options,
      body: statements,
      bodyEnd: lineStartOf(s, endIdx),
    };
  }

  parseTikzset(pos: number, afterCmd: number, limit: number): Statement {
    const s = this.src;
    const open = this.skipTrivia(afterCmd, limit);
    if (s[open] !== "{") return this.opaqueUntilSemicolon(pos, limit, "\\tikzset without braces");
    const close = this.findMatching(open, "{", "}", limit);
    if (close < 0) {
      this.diag({ from: pos, to: afterCmd }, "Unbalanced braces in \\tikzset");
      return this.opaqueUntilSemicolon(pos, limit, "Unbalanced \\tikzset");
    }
    const options = this.parseOptionList(open, close + 1);
    let to = close + 1;
    const j = this.skipTrivia(to, limit);
    if (s[j] === ";" && !s.slice(to, j).includes("\n")) to = j + 1;
    return { kind: "tikzset", from: pos, to, options } satisfies TikzsetStatement;
  }

  /** Legacy `\tikzstyle{name}=[opts]` (still common in older documents). */
  parseTikzstyle(pos: number, afterCmd: number, limit: number): Statement {
    const s = this.src;
    const open = this.skipTrivia(afterCmd, limit);
    if (s[open] !== "{") return this.opaqueUntilSemicolon(pos, limit, "Malformed \\tikzstyle");
    const close = this.findMatching(open, "{", "}", limit);
    if (close < 0) return this.opaqueUntilSemicolon(pos, limit, "Malformed \\tikzstyle");
    let j = this.skipTrivia(close + 1, limit);
    if (s[j] === "+") j++;
    if (s[j] !== "=") return this.opaqueUntilSemicolon(pos, limit, "Malformed \\tikzstyle");
    j = this.skipTrivia(j + 1, limit);
    const opts = s[j] === "[" ? this.readOptions(j, limit) : null;
    if (!opts) return this.opaqueUntilSemicolon(pos, limit, "Malformed \\tikzstyle");
    let to = opts.to;
    const k = this.skipTrivia(to, limit);
    if (s[k] === ";" && !s.slice(to, k).includes("\n")) to = k + 1;
    return {
      kind: "tikzset",
      from: pos,
      to,
      options: opts,
      legacyName: { text: s.slice(open + 1, close).trim(), range: { from: open + 1, to: close } },
    };
  }

  parseForeach(pos: number, afterCmd: number, limit: number): Statement {
    const s = this.src;
    // \foreach \x/\y [count=\i] in {list} body
    const inMatch = /\sin\s*\{/.exec(s.slice(afterCmd, limit));
    if (!inMatch) return this.opaqueUntilSemicolon(pos, limit, "Malformed \\foreach");
    const inIdx = afterCmd + inMatch.index;
    let head = s.slice(afterCmd, inIdx);
    let count: ForeachStatement["count"];
    const optM = /\[([^\]]*)\]/.exec(head);
    if (optM) {
      const cm = /count\s*=\s*\\([A-Za-z]+)(?:\s+from\s+(-?\d+))?/.exec(optM[1]);
      if (cm) count = { name: cm[1], from: cm[2] ? Number(cm[2]) : 1 };
      head = head.replace(optM[0], "");
    }
    const vars = [...head.matchAll(/\\([A-Za-z]+)/g)].map((m) => m[1]);
    if (!vars.length) return this.opaqueUntilSemicolon(pos, limit, "Malformed \\foreach");
    let i = inIdx + inMatch[0].length - 1;
    const listClose = this.findMatching(i, "{", "}", limit);
    if (listClose < 0) return this.opaqueUntilSemicolon(pos, limit, "Malformed \\foreach list");
    const list = { text: s.slice(i + 1, listClose), range: { from: i + 1, to: listClose } };
    i = this.skipTrivia(listClose + 1, limit);
    let body: Statement[];
    let to: number;
    let bodyRange: Range;
    if (s[i] === "{") {
      const close = this.findMatching(i, "{", "}", limit);
      if (close < 0) return this.opaqueUntilSemicolon(pos, limit, "Unbalanced \\foreach body");
      body = this.parseStatements(i + 1, close, "foreach").statements;
      to = close + 1;
      bodyRange = { from: i + 1, to: close };
    } else {
      const st = this.parseStatement(i, limit);
      body = [st];
      to = st.to;
      bodyRange = { from: i, to };
    }
    return { kind: "foreach", from: pos, to, vars, count, list, body, bodyRange } satisfies ForeachStatement;
  }

  /* ── path statements ──────────────────────────────────────────────────── */

  parsePathStatement(pos: number, afterCmd: number, command: PathCommand, limit: number): Statement {
    const s = this.src;
    const items: PathItem[] = [];
    let options: OptionsSyntax | undefined;
    let i = afterCmd;
    let semi: Range | undefined;

    // `\node ...` / `\coordinate ...` = `\path node ...`: parse the implicit spec first.
    if (command === "node" || command === "coordinate") {
      const spec = this.readNodeSpec(i, limit, command === "coordinate", true);
      // Statement-level options of \node live on the node spec, not the path.
      items.push(spec);
      i = spec.to;
    } else {
      const t = this.skipTrivia(i, limit);
      if (s[t] === "[") {
        const o = this.readOptions(t, limit);
        if (o) {
          options = o;
          i = o.to;
        }
      }
    }

    while (true) {
      const t = this.skipTrivia(i, limit);
      if (t >= limit) {
        this.diag({ from: pos, to: afterCmd }, "Missing ';' at end of path");
        i = trimEndTrivia(s, pos, limit);
        break;
      }
      const c = s[t];
      if (c === ";") {
        semi = { from: t, to: t + 1 };
        i = t + 1;
        break;
      }
      // A new statement starting on its own line means the ';' was forgotten.
      if (c === "\\") {
        const cmd = this.readCommand(t);
        if (cmd && STATEMENT_STARTERS.has(cmd.name)) {
          this.diag({ from: pos, to: afterCmd }, "Missing ';' at end of path");
          i = trimEndTrivia(s, pos, t);
          break;
        }
      }
      const item = this.readPathItem(t, limit);
      items.push(item);
      i = Math.max(item.to, t + 1);
    }
    return { kind: "path", command, commandRange: { from: pos, to: afterCmd }, from: pos, to: i, options, items, semi } satisfies PathStatement;
  }

  readPathItem(t: number, limit: number): PathItem {
    const s = this.src;
    const c = s[t];
    if (c === "[") {
      const o = this.readOptions(t, limit);
      if (o) return { kind: "options", from: o.from, to: o.to, options: o };
    }
    if (c === "(" || (c === "+" && (s[t + 1] === "(" || (s[t + 1] === "+" && s[t + 2] === "(")))) {
      const co = this.readCoord(t, limit);
      if (co) return { kind: "coord", ...co };
    }
    if (s.startsWith("--", t)) return { kind: "op", op: "--", from: t, to: t + 2 };
    if (s.startsWith("|-", t)) return { kind: "op", op: "|-", from: t, to: t + 2 };
    if (s.startsWith("-|", t)) return { kind: "op", op: "-|", from: t, to: t + 2 };
    if (s.startsWith("..", t)) {
      // `.. controls (c1) and (c2) ..`
      let j = this.skipTrivia(t + 2, limit);
      if (this.startsWithWord(j, "controls")) {
        j = this.skipTrivia(j + "controls".length, limit);
        const c1 = this.readCoord(j, limit);
        if (c1) {
          j = this.skipTrivia(c1.to, limit);
          let c2: CoordSyntax | undefined;
          if (this.startsWithWord(j, "and")) {
            j = this.skipTrivia(j + 3, limit);
            c2 = this.readCoord(j, limit) ?? undefined;
            if (c2) j = this.skipTrivia(c2.to, limit);
          }
          if (s.startsWith("..", j)) return { kind: "controls", c1, c2, from: t, to: j + 2 };
        }
      }
      return { kind: "unknown", text: "..", from: t, to: t + 2 };
    }
    if (/[A-Za-z]/.test(c)) {
      const m = /^[A-Za-z]+/.exec(s.slice(t, t + 32))!;
      const word = m[0];
      const after = t + word.length;
      switch (word) {
        case "node":
          return this.readNodeSpec(after, limit, false, false, t);
        case "coordinate":
          return this.readNodeSpec(after, limit, true, false, t);
        case "to":
        case "edge": {
          const j = this.skipTrivia(after, limit);
          const o = s[j] === "[" ? this.readOptions(j, limit) : null;
          return { kind: "to", via: word, options: o ?? undefined, from: t, to: o ? o.to : after };
        }
        case "circle":
        case "ellipse":
        case "arc": {
          let j = this.skipTrivia(after, limit);
          let end = after;
          let o: OptionsSyntax | null = null;
          if (s[j] === "[") {
            o = this.readOptions(j, limit);
            if (o) {
              end = o.to;
              j = this.skipTrivia(end, limit);
            }
          }
          let arg: Range | undefined;
          if (s[j] === "(") {
            const close = this.findMatching(j, "(", ")", limit);
            if (close >= 0) {
              arg = { from: j + 1, to: close };
              end = close + 1;
            }
          }
          return { kind: word, options: o ?? undefined, arg, from: t, to: end };
        }
        case "rectangle":
        case "grid": {
          const j = this.skipTrivia(after, limit);
          const o = s[j] === "[" ? this.readOptions(j, limit) : null;
          return { kind: word, options: o ?? undefined, from: t, to: o ? o.to : after };
        }
        case "cycle":
          return { kind: "cycle", from: t, to: after };
        default:
          // plot, sin, cos, let, pic, decorate, foreach, ... (not supported)
          return { kind: "unknown", text: word, from: t, to: after };
      }
    }
    if (c === "{") {
      const close = this.findMatching(t, "{", "}", limit);
      const to = close >= 0 ? close + 1 : t + 1;
      return { kind: "unknown", text: s.slice(t, to), from: t, to };
    }
    return { kind: "unknown", text: c, from: t, to: t + 1 };
  }

  /**
   * `node[opts] (name) at (x,y) {text}`. TikZ accepts options, name and `at`
   * in any order before the text, and repeated option lists.
   */
  readNodeSpec(pos: number, limit: number, isCoordinate: boolean, isStatement: boolean, start = pos): NodeSpecSyntax {
    const s = this.src;
    const spec: NodeSpecSyntax = { kind: "node", isCoordinate, options: [], from: start, to: pos };
    let i = pos;
    for (let guard = 0; guard < 16; guard++) {
      const t = this.skipTrivia(i, limit);
      const c = s[t];
      if (c === "[") {
        const o = this.readOptions(t, limit);
        if (!o) break;
        spec.options.push(o);
        i = o.to;
      } else if (c === "(" && !spec.name) {
        const close = this.findMatching(t, "(", ")", limit);
        if (close < 0) break;
        const raw = s.slice(t + 1, close);
        const trimmedFrom = t + 1 + (raw.length - raw.trimStart().length);
        spec.name = { text: raw.trim(), range: { from: t, to: close + 1 }, inner: { from: trimmedFrom, to: trimmedFrom + raw.trim().length } };
        i = close + 1;
      } else if (this.startsWithWord(t, "at")) {
        const j = this.skipTrivia(t + 2, limit);
        const co = this.readCoord(j, limit);
        if (!co) break;
        spec.at = co;
        i = co.to;
      } else if (c === "{" && !isCoordinate) {
        const close = this.findMatching(t, "{", "}", limit);
        if (close < 0) {
          this.diag({ from: t, to: t + 1 }, "Unbalanced braces in node text");
          break;
        }
        spec.text = { value: s.slice(t + 1, close), range: { from: t, to: close + 1 }, inner: { from: t + 1, to: close } };
        i = close + 1;
        break;
      } else break;
    }
    if (!isCoordinate && !spec.text) {
      this.diag({ from: start, to: Math.max(i, start + 1) }, "Node is missing its {text}", isStatement ? "error" : "warning");
    }
    spec.to = i;
    return spec;
  }

  readOptions(pos: number, limit = this.src.length): OptionsSyntax | null {
    if (this.src[pos] !== "[") return null;
    const close = this.findMatching(pos, "[", "]", limit);
    if (close < 0) {
      this.diag({ from: pos, to: pos + 1 }, "Unclosed option list '['");
      return null;
    }
    return this.parseOptionList(pos, close + 1);
  }

  /** Parses `[...]` or `{...}` spanning [from, to) into entries. */
  parseOptionList(from: number, to: number): OptionsSyntax {
    return parseOptionEntries(this.src, from, to);
  }

  readCoord(pos: number, limit: number): CoordSyntax | null {
    const s = this.src;
    let rel: CoordSyntax["rel"] = "";
    let i = pos;
    if (s.startsWith("++", i)) {
      rel = "++";
      i += 2;
    } else if (s[i] === "+") {
      rel = "+";
      i += 1;
    }
    i = this.skipTrivia(i, limit);
    if (s[i] !== "(") return null;
    const close = this.findMatching(i, "(", ")", limit);
    if (close < 0) {
      this.diag({ from: i, to: i + 1 }, "Unclosed coordinate '('");
      return null;
    }
    let innerFrom = i + 1;
    let options: OptionsSyntax | undefined;
    const t = this.skipTrivia(innerFrom, close);
    if (s[t] === "[") {
      const oc = this.findMatching(t, "[", "]", close);
      if (oc >= 0) {
        options = this.parseOptionList(t, oc + 1);
        innerFrom = oc + 1;
      }
    }
    return { from: pos, to: close + 1, rel, inner: { from: i + 1, to: close }, value: parseCoordValue(s, innerFrom, close), options };
  }
}

/* ── shared helpers (exported for ops/tests) ──────────────────────────────── */

export function lineStartOf(s: string, pos: number): number {
  const ls = s.lastIndexOf("\n", pos - 1) + 1;
  return /^[ \t]*$/.test(s.slice(ls, pos)) ? ls : pos;
}

function trimEndTrivia(s: string, from: number, to: number): number {
  let i = to;
  while (i > from && /\s/.test(s[i - 1])) i--;
  return i;
}

/** Splits an option list `[a, b=c, d={x,y}]` (range includes the delimiters). */
export function parseOptionEntries(s: string, from: number, to: number): OptionsSyntax {
  const inner = { from: from + 1, to: to - 1 };
  const entries: OptionEntrySyntax[] = [];
  let depth = 0;
  let segStart = inner.from;
  const flush = (segEnd: number) => {
    const e = trimRange(s, segStart, segEnd);
    if (e.from < e.to) entries.push(makeEntry(s, e.from, e.to));
  };
  for (let i = inner.from; i < inner.to; i++) {
    const c = s[i];
    if (c === "\\") {
      i++;
      continue;
    }
    if (c === "%") {
      while (i < inner.to && s[i] !== "\n") i++;
      continue;
    }
    if (c === "{" || c === "(") depth++;
    else if (c === "}" || c === ")") depth = Math.max(0, depth - 1);
    else if (c === "," && depth === 0) {
      flush(i);
      segStart = i + 1;
    }
  }
  flush(inner.to);
  return { from, to, inner, entries };
}

/** Trims whitespace and %-comments from both ends of [from, to). */
export function trimRange(s: string, from: number, to: number): Range {
  let a = from;
  let b = to;
  for (;;) {
    while (a < b && /\s/.test(s[a])) a++;
    if (s[a] === "%") {
      while (a < b && s[a] !== "\n") a++;
      continue;
    }
    break;
  }
  // Trailing comment: find a '%' on the last line that isn't escaped.
  for (;;) {
    while (b > a && /\s/.test(s[b - 1])) b--;
    const ls = s.lastIndexOf("\n", b - 1) + 1;
    let pct = -1;
    for (let i = Math.max(ls, a); i < b; i++) {
      if (s[i] === "\\") i++;
      else if (s[i] === "%") {
        pct = i;
        break;
      }
    }
    if (pct >= 0 && pct >= a) {
      b = pct;
      continue;
    }
    break;
  }
  return { from: a, to: b };
}

function makeEntry(s: string, from: number, to: number): OptionEntrySyntax {
  let depth = 0;
  for (let i = from; i < to; i++) {
    const c = s[i];
    if (c === "\\") {
      i++;
      continue;
    }
    if (c === "{" || c === "(" || c === "[") depth++;
    else if (c === "}" || c === ")" || c === "]") depth--;
    else if (c === "=" && depth === 0) {
      const k = trimRange(s, from, i);
      const v = trimRange(s, i + 1, to);
      return {
        from,
        to,
        key: s.slice(k.from, k.to),
        keyRange: k,
        value: s.slice(v.from, v.to),
        valueRange: v,
      };
    }
  }
  return { from, to, key: s.slice(from, to), keyRange: { from, to } };
}

/** Interprets the text inside `( ... )`. */
export function parseCoordValue(s: string, from: number, to: number): CoordValue {
  const r = trimRange(s, from, to);
  const text = s.slice(r.from, r.to);
  if (text.startsWith("$") && text.endsWith("$") && text.length >= 2) {
    return { kind: "calc", expr: text.slice(1, -1), exprRange: { from: r.from + 1, to: r.to - 1 } };
  }
  // Top-level separators (not inside braces).
  let depth = 0;
  let comma = -1;
  let colon = -1;
  let commas = 0;
  for (let i = r.from; i < r.to; i++) {
    const c = s[i];
    if (c === "{") depth++;
    else if (c === "}") depth--;
    else if (depth === 0 && c === ",") {
      commas++;
      if (comma < 0) comma = i;
    } else if (depth === 0 && c === ":" && colon < 0) colon = i;
  }
  if (commas === 1) {
    const x = trimRange(s, r.from, comma);
    const y = trimRange(s, comma + 1, r.to);
    return { kind: "xy", x: s.slice(x.from, x.to), y: s.slice(y.from, y.to), xRange: x, yRange: y };
  }
  if (commas > 1) return { kind: "unknown", text };
  if (colon >= 0) {
    const a = trimRange(s, r.from, colon);
    const rr = trimRange(s, colon + 1, r.to);
    return { kind: "polar", angle: s.slice(a.from, a.to), radius: s.slice(rr.from, rr.to), angleRange: a, radiusRange: rr };
  }
  const perp = /^(.+?)\s*(\|-|-\|)\s*(.+)$/.exec(text);
  if (perp) return { kind: "perp", a: perp[1].trim(), b: perp[3].trim(), op: perp[2] as "|-" | "-|" };
  if (/^[^()[\]{}$]+$/.test(text) && text.length > 0) {
    // name or name.anchor; the anchor split is validated during lowering.
    const dot = text.lastIndexOf(".");
    if (dot > 0) {
      const anchor = text.slice(dot + 1).trim();
      if (isAnchorName(anchor)) {
        return { kind: "node", name: text.slice(0, dot).trim(), anchor, nameRange: { from: r.from, to: r.from + dot } };
      }
    }
    return { kind: "node", name: text, nameRange: r };
  }
  return { kind: "unknown", text };
}

const ANCHOR_NAMES = new Set([
  "center",
  "north",
  "south",
  "east",
  "west",
  "north east",
  "north west",
  "south east",
  "south west",
  "base",
  "base east",
  "base west",
  "mid",
  "mid east",
  "mid west",
  "text",
]);

export function isAnchorName(a: string): boolean {
  return ANCHOR_NAMES.has(a) || /^-?\d+(\.\d+)?$/.test(a);
}
