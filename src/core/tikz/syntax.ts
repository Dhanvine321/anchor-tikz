/**
 * Syntax tree for TikZ source.
 *
 * Every node carries the exact [from, to) range it was parsed from. The tree is
 * *lossless with respect to the source string*: we never re-print it. Statements
 * tile their parent body, and the gaps between them are only whitespace/comments.
 * Edits are made by splicing the original text at these ranges (see core/ops),
 * which is why formatting and comments survive every canvas edit.
 */

export interface Range {
  from: number;
  to: number;
}

export interface Diagnostic extends Range {
  severity: "error" | "warning" | "info";
  message: string;
}

/* ── Options: `[draw, fill=blue!20, right=1.5cm of a]` ───────────────────── */

export interface OptionEntrySyntax extends Range {
  key: string;
  keyRange: Range;
  /** Raw value text, trimmed; outer braces kept (see valueInner). */
  value?: string;
  valueRange?: Range;
}

export interface OptionsSyntax extends Range {
  /** Range inside the brackets/braces. */
  inner: Range;
  entries: OptionEntrySyntax[];
}

/* ── Coordinates ───────────────────────────────────────────────────────────── */

export type CoordValue =
  | { kind: "xy"; x: string; y: string; xRange: Range; yRange: Range }
  | { kind: "polar"; angle: string; radius: string; angleRange: Range; radiusRange: Range }
  | { kind: "node"; name: string; anchor?: string; nameRange: Range }
  | { kind: "perp"; a: string; b: string; op: "|-" | "-|" } // (a |- b)
  | { kind: "calc"; expr: string; exprRange: Range }
  | { kind: "unknown"; text: string };

export interface CoordSyntax extends Range {
  /** '' for absolute, '+' / '++' for relative coordinates. */
  rel: "" | "+" | "++";
  inner: Range;
  value: CoordValue;
  /** Optional `[xshift=..]` prefix inside the parens. */
  options?: OptionsSyntax;
}

/* ── Path items ────────────────────────────────────────────────────────────── */

export interface NodeSpecSyntax extends Range {
  kind: "node";
  /** `coordinate` path op or `\coordinate` statement. */
  isCoordinate: boolean;
  options: OptionsSyntax[];
  name?: { text: string; range: Range; inner: Range };
  at?: CoordSyntax;
  /** Text inside the braces. Absent for coordinates. */
  text?: { value: string; range: Range; inner: Range };
}

export type PathItem =
  | ({ kind: "coord" } & CoordSyntax)
  | NodeSpecSyntax
  | ({ kind: "op"; op: "--" | "|-" | "-|" } & Range)
  | ({ kind: "controls"; c1: CoordSyntax; c2?: CoordSyntax } & Range)
  | ({ kind: "to"; via: "to" | "edge"; options?: OptionsSyntax } & Range)
  | ({ kind: "circle" | "ellipse"; options?: OptionsSyntax; arg?: Range } & Range)
  | ({ kind: "rectangle" | "grid"; options?: OptionsSyntax } & Range)
  | ({ kind: "arc"; options?: OptionsSyntax; arg?: Range } & Range)
  | ({ kind: "cycle" } & Range)
  | ({ kind: "options"; options: OptionsSyntax } & Range)
  | ({ kind: "unknown"; text: string } & Range);

export type PathCommand =
  | "draw"
  | "path"
  | "fill"
  | "filldraw"
  | "node"
  | "coordinate"
  | "clip"
  | "shade"
  | "shadedraw";

/* ── Statements ────────────────────────────────────────────────────────────── */

export interface PathStatement extends Range {
  kind: "path";
  command: PathCommand;
  commandRange: Range;
  options?: OptionsSyntax;
  items: PathItem[];
  /** Range of the terminating ';' (absent if missing → diagnostic). */
  semi?: Range;
}

export interface TikzsetStatement extends Range {
  kind: "tikzset";
  /** `\tikzset{...}` or legacy `\tikzstyle{name}=[...]` (then `legacyName`). */
  options: OptionsSyntax;
  legacyName?: { text: string; range: Range };
}

export interface ScopeStatement extends Range {
  kind: "scope";
  /** `\begin{scope}` vs a bare TeX group `{ ... }`. */
  form: "env" | "group";
  options?: OptionsSyntax;
  body: Statement[];
  /** Position where new statements can be inserted (just before `\end{scope}`). */
  bodyEnd: number;
}

export interface ForeachStatement extends Range {
  kind: "foreach";
  vars: string[];
  /** `[count=\i]` / `[count=\i from 0]` */
  count?: { name: string; from: number };
  list: { text: string; range: Range };
  bodyRange: Range;
  body: Statement[];
}

export interface OpaqueStatement extends Range {
  kind: "opaque";
  reason: string;
}

export type Statement =
  | PathStatement
  | TikzsetStatement
  | ScopeStatement
  | ForeachStatement
  | OpaqueStatement;

export interface Picture extends Range {
  /** `bare` = a snippet without \begin{tikzpicture} (e.g. pasted statements). */
  form: "env" | "bare";
  options?: OptionsSyntax;
  body: Statement[];
  /** Offset where new statements are inserted (start of the `\end{tikzpicture}` line). */
  bodyEnd: number;
  /** Offset right after `\begin{tikzpicture}[...]` (or 0 for bare). */
  bodyStart: number;
}

export interface SyntaxTree {
  source: string;
  pictures: Picture[];
  /** `\usetikzlibrary{...}` lines found anywhere in the source. */
  libraryLines: { range: Range; names: string[]; inner: Range }[];
  diagnostics: Diagnostic[];
}
