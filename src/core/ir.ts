/**
 * The scene IR: a typed, *symbolic* model of a tikzpicture.
 *
 * Symbolic means placements stay as relationships (`right=1.5cm of a`), not
 * resolved coordinates; `core/layout` resolves them into a Scene. Every IR
 * object also carries `src` ranges pointing at the exact characters it came
 * from, which is what lets `core/ops` make minimal text edits (patch mode).
 *
 * The IR is derived from the source text on every change (text is the stored
 * truth, see ARCHITECTURE §3), so it never has to be kept in sync by hand.
 */
import type { CoordSyntax, Diagnostic, OptionEntrySyntax, OptionsSyntax, PathCommand, Range } from "./tikz/syntax";
import type { Length } from "./tikz/units";

export type Id = string;

/** Options inherited from an enclosing context, tagged so layout can apply TikZ's
 * inheritance rules (e.g. a node on `\draw[red]` gets the colour but not `draw`). */
export interface Inherited {
  level: "global" | "picture" | "scope" | "path";
  options: OptionEntry[];
}

export interface OptionEntry {
  key: string;
  value?: string;
  /** Absent for options synthesised during lowering (e.g. foreach expansion). */
  src?: OptionEntrySyntax;
}

export type Direction =
  | "right"
  | "left"
  | "above"
  | "below"
  | "above right"
  | "above left"
  | "below right"
  | "below left";

export const DIRECTIONS: Direction[] = [
  "right",
  "left",
  "above",
  "below",
  "above right",
  "above left",
  "below right",
  "below left",
];

export interface AnchorRef {
  node: Id;
  /** 'north east', 'west', '30', ... absent = border point toward the other end. */
  anchor?: string;
}

/** A point as written in the source; resolved to pt by layout. */
export type PointExpr =
  | { kind: "xy"; x: Length; y: Length; src?: CoordSyntax }
  | { kind: "polar"; angle: number; radius: Length; src?: CoordSyntax }
  | { kind: "node"; ref: AnchorRef; src?: CoordSyntax }
  /** `($(a.east)+(dx,dy)$)` — anchored with an offset; dx/dy ranges are patchable. */
  | { kind: "offset"; ref: AnchorRef; dx: Length; dy: Length; src?: CoordSyntax; dxRange?: Range; dyRange?: Range }
  /** `($(a)!t!(b)$)` */
  | { kind: "partway"; a: PointExpr; b: PointExpr; t: number; src?: CoordSyntax }
  | { kind: "sum"; terms: { sign: 1 | -1; scale: number; p: PointExpr }[]; src?: CoordSyntax }
  | { kind: "perp"; a: AnchorRef; b: AnchorRef; op: "|-" | "-|"; src?: CoordSyntax }
  /** `+(…)` / `++(…)`: relative to the previous point on the path. */
  | { kind: "rel"; rel: "+" | "++"; delta: PointExpr; src?: CoordSyntax }
  | { kind: "shift"; base: PointExpr; dx: Length; dy: Length; src?: CoordSyntax }
  | { kind: "unknown"; text: string; src?: CoordSyntax };

export type Placement =
  /** `at (…)` or no `at` at all (origin / current point). */
  | { kind: "at"; point: PointExpr | null }
  /** positioning library: `right=1.5cm of a`, `above right=1 and 2 of b`. */
  | {
      kind: "relative";
      direction: Direction;
      /** [d] or [vertical, horizontal] (as written: `<v> and <h>`). Absent → node distance. */
      distance?: Length[];
      of: AnchorRef;
      onGrid: boolean;
      /** Legacy `below of=a`: centre-to-centre at node distance (pre-positioning syntax). */
      legacy?: boolean;
      /** Range of the whole `right=1.5cm of a` entry, its key, and its value. */
      entry?: OptionEntrySyntax;
    }
  /** A node placed on a path, e.g. `-- node[above] {x} (b)` or `(0,0) node {A}`. */
  | { kind: "onPath"; owner: Id; pos: number; point?: PointExpr };

export type ShapeName = "rectangle" | "circle" | "ellipse" | "diamond" | "coordinate" | "trapezium" | "regular polygon";

export interface IRNode {
  type: "node";
  id: Id;
  name?: string;
  /** Raw label text (LaTeX), e.g. `Hidden $\sigma(Wx+b)$`. */
  text: string;
  isCoordinate: boolean;
  /** The node's own options, in order (all option lists of the spec). */
  options: OptionEntry[];
  /** Options inherited from the enclosing path/scopes/picture, outermost first. */
  inherited: Inherited[];
  styleRefs: string[];
  placement: Placement;
  /** Why this node can't be moved by dragging (foreach-generated, calc, …). */
  readonly?: string;
  scope?: Id;
  src: {
    stmt: Range;
    spec: Range;
    name?: Range;
    text?: Range;
    optionLists: OptionsSyntax[];
    at?: CoordSyntax;
    /** Index of the statement in source order (stable sort key). */
    order: number;
    /** True when the node is the whole statement (`\node ...;`). */
    standalone: boolean;
  };
}

export type Route =
  | { kind: "straight" }
  | { kind: "hv" } // |-
  | { kind: "vh" } // -|
  | { kind: "bend"; side: "left" | "right"; angle: number }
  | { kind: "outIn"; out: number; in: number; looseness?: number }
  | { kind: "curve"; c1: PointExpr; c2: PointExpr };

export interface IREdge {
  type: "edge";
  id: Id;
  from: AnchorRef;
  to: AnchorRef;
  route: Route;
  /** In a `draw[->] (a) -- (b) -- (c)` chain TikZ draws tips only at the path's ends. */
  tips?: { start: boolean; end: boolean };
  /** The connector as written. */
  via: "--" | "|-" | "-|" | "to" | "edge";
  command: PathCommand;
  /** Path-level options (from `\draw[...]`). */
  options: OptionEntry[];
  /** Per-connection options (`to[...]`, `edge[...]`). */
  connOptions: OptionEntry[];
  inherited: Inherited[];
  styleRefs: string[];
  readonly?: string;
  scope?: Id;
  src: {
    stmt: Range;
    fromCoord?: CoordSyntax;
    toCoord?: CoordSyntax;
    /** The connection text from the start of the operator to the end of the target coord. */
    conn: Range;
    /** Statement has exactly this one connection (so deleting = deleting the statement). */
    sole: boolean;
    pathOptions?: OptionsSyntax;
    order: number;
  };
}

export type Segment =
  | { kind: "move"; to: PointExpr }
  | { kind: "line"; to: PointExpr }
  | { kind: "hv"; to: PointExpr }
  | { kind: "vh"; to: PointExpr }
  | { kind: "curve"; c1: PointExpr; c2: PointExpr; to: PointExpr }
  | { kind: "to"; to: PointExpr; options: OptionEntry[]; isEdge: boolean }
  | { kind: "circle"; radius?: Length; options: OptionEntry[] }
  | { kind: "ellipse"; rx?: Length; ry?: Length; options: OptionEntry[] }
  | { kind: "rectangle"; to: PointExpr }
  | { kind: "grid"; to: PointExpr; options: OptionEntry[] }
  | { kind: "arc"; start: number; end: number; radius: Length; radiusY?: Length }
  | { kind: "close" };

export interface IRPath {
  type: "path";
  id: Id;
  command: PathCommand;
  options: OptionEntry[];
  inherited: Inherited[];
  styleRefs: string[];
  segments: Segment[];
  readonly?: string;
  scope?: Id;
  src: { stmt: Range; pathOptions?: OptionsSyntax; order: number };
}

export interface IRStyle {
  name: string;
  options: OptionEntry[];
  /** `.style` vs `.append style`. */
  mode: "style" | "append";
  /** Parameterised styles (`#1`) are kept but not expanded. */
  hasArgs: boolean;
  src: { entry?: OptionEntrySyntax; stmt: Range; inner?: Range; where: "tikzset" | "picture" | "scope" | "tikzstyle" };
}

export interface IRScope {
  type: "scope";
  id: Id;
  options: OptionEntry[];
  parent?: Id;
  src: { stmt: Range; bodyEnd: number; order: number; form: "env" | "group" };
}

export interface IROpaque {
  type: "opaque";
  id: Id;
  sourceText: string;
  reason: string;
  scope?: Id;
  src: { stmt: Range; order: number };
}

export interface IRForeach {
  type: "foreach";
  id: Id;
  vars: string[];
  values: string[][];
  /** Ids of the items the loop generated. */
  generated: Id[];
  src: { stmt: Range; order: number };
}

export type Item = IRNode | IREdge | IRPath | IROpaque;

export interface Diagram {
  version: 1;
  pictureOptions: OptionEntry[];
  /** Non-style keys from 	ikzset (e.g. `>=Stealth`). */
  globalOptions: OptionEntry[];
  styles: IRStyle[];
  scopes: IRScope[];
  foreachs: IRForeach[];
  /** Drawable items in source (= drawing) order. */
  items: Item[];
  /** Map from node name → id of the latest definition. */
  names: Map<string, Id>;
  /** Libraries declared in the document's \usetikzlibrary lines. */
  declaredLibraries: string[];
  /** Custom colours from \definecolor / \colorlet. */
  colors: Record<string, [number, number, number]>;
  diagnostics: Diagnostic[];
  /** Ranges of the picture for insertions. */
  picture: { range: Range; bodyStart: number; bodyEnd: number; form: "env" | "bare"; options?: OptionsSyntax };
}

export function isNode(i: Item | undefined): i is IRNode {
  return i?.type === "node";
}
export function isEdge(i: Item | undefined): i is IREdge {
  return i?.type === "edge";
}
